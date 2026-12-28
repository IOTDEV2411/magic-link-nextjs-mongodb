'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { InlineAlert, Spinner } from '@/app/components/ui-primitives';

const MAILHOG_URL = 'http://127.0.0.1:8025';
const RESEND_COOLDOWN_SECONDS = 15;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface SendSuccessPayload {
  message?: string;
  expiresInMinutes?: number;
}

interface ApiErrorPayload {
  error?: string;
  code?: string;
  retryAfterSeconds?: number;
  details?: Record<string, string[] | undefined>;
}

type FormStatus =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'sent'; message: string; expiresInMinutes: number; email: string }
  | { kind: 'rate_limited'; message: string }
  | { kind: 'error'; message: string; code?: string; canRetry: boolean };

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  if (minutes === 0) {
    return `${seconds} s`;
  }
  return `${minutes} min ${String(seconds).padStart(2, '0')} s`;
}

function resolveContextNotice(
  reason: string | null,
  error: string | null
): { tone: 'info' | 'warning' | 'error'; title: string; body: string } | null {
  if (reason === 'auth_required') {
    return {
      tone: 'info',
      title: 'Acceso restringido',
      body: 'Necesitas iniciar sesión para entrar en el panel privado (/dashboard). Solicita un enlace mágico a continuación.',
    };
  }
  if (reason === 'session_expired') {
    return {
      tone: 'warning',
      title: 'Sesión expirada o revocada',
      body: 'Tu sesión anterior ya no está activa en el servidor. Solicita un nuevo enlace para volver a acceder.',
    };
  }
  if (error) {
    const errorMessages: Record<string, string> = {
      invalid_token:
        'El enlace de verificación no es válido. Solicita uno nuevo.',
      expired_token: 'El enlace de verificación ha caducado. Solicita uno nuevo.',
      used_token: 'El enlace de verificación ya fue utilizado. Solicita uno nuevo.',
      session_error:
        'No se pudo validar tu sesión actual. Inicia sesión de nuevo.',
    };
    return {
      tone: 'error',
      title: 'No se pudo completar el acceso',
      body:
        errorMessages[error] ??
        'Se produjo un problema con el acceso anterior. Solicita un nuevo enlace.',
    };
  }
  return null;
}

export function LoginForm({
  initialReason,
  initialError,
}: {
  initialReason: string | null;
  initialError: string | null;
}) {
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [status, setStatus] = useState<FormStatus>({ kind: 'idle' });
  const [rateLimitSeconds, setRateLimitSeconds] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);

  const contextNotice = resolveContextNotice(initialReason, initialError);

  useEffect(() => {
    if (rateLimitSeconds <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setRateLimitSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [rateLimitSeconds]);

  useEffect(() => {
    if (resendCooldown <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  function validateClientEmail(rawValue: string): string | null {
    const normalized = rawValue.trim();
    if (!normalized) {
      return 'Introduce tu correo electrónico.';
    }
    if (normalized.length > 254 || !EMAIL_PATTERN.test(normalized)) {
      return 'Introduce un correo electrónico válido (p. ej. alumno@ejemplo.com).';
    }
    return null;
  }

  async function submitEmail(targetEmail: string) {
    const clientError = validateClientEmail(targetEmail);
    if (clientError) {
      setFieldError(clientError);
      setStatus({ kind: 'idle' });
      return;
    }

    setFieldError(null);
    setStatus({ kind: 'loading' });

    const normalized = targetEmail.trim().toLowerCase();

    try {
      const response = await fetch('/api/auth/send', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: normalized }),
      });

      if (response.ok) {
        const data = (await response.json()) as SendSuccessPayload;
        setRateLimitSeconds(0);
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
        setStatus({
          kind: 'sent',
          message:
            data.message ??
            'Si el correo electrónico es válido, recibirás un enlace de acceso en unos instantes.',
          expiresInMinutes: data.expiresInMinutes ?? 15,
          email: normalized,
        });
        return;
      }

      let payload: ApiErrorPayload = {};
      try {
        payload = (await response.json()) as ApiErrorPayload;
      } catch {
        payload = {};
      }

      if (response.status === 429) {
        const headerRetry = Number.parseInt(
          response.headers.get('Retry-After') ?? '',
          10
        );
        const retrySeconds =
          Number.isFinite(headerRetry) && headerRetry > 0
            ? headerRetry
            : typeof payload.retryAfterSeconds === 'number' &&
                payload.retryAfterSeconds > 0
              ? payload.retryAfterSeconds
              : 60;
        setRateLimitSeconds(retrySeconds);
        setStatus({
          kind: 'rate_limited',
          message:
            payload.error ??
            'Has superado el límite temporal de envíos. Espera antes de volver a intentarlo.',
        });
        return;
      }

      if (response.status === 400) {
        const emailDetail = payload.details?.email?.[0];
        if (emailDetail) {
          setFieldError(emailDetail);
        }
        setStatus({
          kind: 'error',
          code: payload.code,
          message:
            payload.error ??
            'Los datos enviados no son válidos. Revisa tu dirección de correo.',
          canRetry: false,
        });
        return;
      }

      if (response.status === 403 && payload.code === 'INVALID_ORIGIN') {
        setStatus({
          kind: 'error',
          code: payload.code,
          message:
            'Origen de petición no permitido. Accede a la aplicación desde http://127.0.0.1:3000.',
          canRetry: false,
        });
        return;
      }

      setStatus({
        kind: 'error',
        code: payload.code,
        message:
          payload.error ??
          'El servidor no pudo enviar el enlace en este momento. Inténtalo de nuevo.',
        canRetry: true,
      });
    } catch {
      setStatus({
        kind: 'error',
        message:
          'Error de conexión al contactar con el servidor. Comprueba que la aplicación esté en marcha e inténtalo de nuevo.',
        canRetry: true,
      });
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status.kind === 'loading' || rateLimitSeconds > 0) {
      return;
    }
    await submitEmail(email);
  }

  function handleResetToForm() {
    setStatus({ kind: 'idle' });
    setFieldError(null);
    setResendCooldown(0);
  }

  const isSubmitting = status.kind === 'loading';
  const isRateLimited = rateLimitSeconds > 0;

  return (
    <div className="space-y-5">
      {contextNotice && status.kind !== 'sent' ? (
        <InlineAlert
          tone={contextNotice.tone}
          title={contextNotice.title}
          role={contextNotice.tone === 'error' ? 'alert' : 'status'}
        >
          {contextNotice.body}
        </InlineAlert>
      ) : null}

      {status.kind === 'sent' ? (
        <section
          aria-label="Confirmación de envío"
          className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-xs space-y-5"
        >
          <InlineAlert tone="success" title="Solicitud procesada">
            <p>{status.message}</p>
            <p className="mt-1.5 text-xs text-emerald-900">
              Correo introducido:{' '}
              <span className="font-mono font-medium">{status.email}</span> ·
              Validez aproximada: {status.expiresInMinutes} minutos.
            </p>
          </InlineAlert>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm text-slate-700">
            <p className="font-medium text-slate-900">
              Entorno local con MailHog
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Abre la bandeja de entrada local de MailHog, abre el correo más
              reciente y haz clic en el enlace para confirmarlo en{' '}
              <code className="font-mono">/auth/verify</code>.
            </p>
            <a
              href={MAILHOG_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Abrir MailHog ({MAILHOG_URL})
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={resendCooldown > 0 || isRateLimited}
              onClick={() => void submitEmail(status.email)}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              {resendCooldown > 0
                ? `Reenviar enlace en ${resendCooldown} s`
                : 'Reenviar nuevo enlace'}
            </button>

            <button
              type="button"
              onClick={handleResetToForm}
              className="inline-flex items-center justify-center rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Usar otro correo
            </button>
          </div>
        </section>
      ) : (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5"
        >
          <div className="space-y-1.5">
            <label
              htmlFor="email"
              className="block text-sm font-medium text-slate-900"
            >
              Correo electrónico
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              disabled={isSubmitting || isRateLimited}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (fieldError) {
                  setFieldError(null);
                }
              }}
              placeholder="nombre@ejemplo.com"
              aria-invalid={fieldError ? 'true' : 'false'}
              aria-describedby={fieldError ? 'email-error' : 'email-help'}
              className={`block w-full rounded-lg border px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-2xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:bg-slate-100 disabled:text-slate-500 ${
                fieldError
                  ? 'border-rose-400 bg-rose-50/40'
                  : 'border-slate-300 bg-white'
              }`}
            />
            {fieldError ? (
              <p
                id="email-error"
                role="alert"
                className="text-xs font-medium text-rose-700"
              >
                {fieldError}
              </p>
            ) : (
              <p id="email-help" className="text-xs text-slate-500">
                Normalizamos automáticamente espacios y mayúsculas antes de
                generar el enlace.
              </p>
            )}
          </div>

          {status.kind === 'rate_limited' || isRateLimited ? (
            <InlineAlert tone="warning" title="Límite temporal alcanzado (429)">
              <p>
                {status.kind === 'rate_limited'
                  ? status.message
                  : 'Has superado el límite temporal de solicitudes.'}
              </p>
              <p className="mt-1 font-mono text-xs font-semibold">
                {rateLimitSeconds > 0
                  ? `Podrás reintentar en ${formatCountdown(rateLimitSeconds)}.`
                  : 'Ya puedes volver a intentarlo.'}
              </p>
            </InlineAlert>
          ) : null}

          {status.kind === 'error' ? (
            <InlineAlert tone="error" title="No se pudo enviar el enlace">
              <p>{status.message}</p>
              {status.canRetry ? (
                <div className="mt-3">
                  <button
                    type="button"
                    disabled={isSubmitting || isRateLimited}
                    onClick={() => void submitEmail(email)}
                    className="inline-flex items-center justify-center rounded-lg bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700"
                  >
                    Reintentar envío
                  </button>
                </div>
              ) : null}
            </InlineAlert>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              disabled={isSubmitting || isRateLimited}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              {isSubmitting ? (
                <>
                  <Spinner className="h-4 w-4 text-white" />
                  <span>Enviando enlace...</span>
                </>
              ) : isRateLimited ? (
                <span>Espera {formatCountdown(rateLimitSeconds)}</span>
              ) : (
                <span>Enviar enlace de acceso</span>
              )}
            </button>

            <Link
              href="/"
              className="text-sm font-medium text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 rounded"
            >
              Volver al inicio
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}
