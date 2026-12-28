'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { InlineAlert, Spinner } from '@/app/components/ui-primitives';

interface VerifySuccessPayload {
  user?: {
    email?: string;
  };
}

interface VerifyErrorPayload {
  error?: string;
  code?: string;
}

type VerifyState =
  | { kind: 'ready' }
  | { kind: 'loading' }
  | { kind: 'success'; email: string }
  | {
      kind: 'token_error';
      code: 'TOKEN_INVALID' | 'TOKEN_USED' | 'TOKEN_EXPIRED';
      title: string;
      message: string;
      hint: string;
    }
  | {
      kind: 'transient_error';
      title: string;
      message: string;
      canRetry: boolean;
    };

function mapTokenError(
  code: string | undefined,
  serverMessage: string | undefined
): Extract<VerifyState, { kind: 'token_error' }> {
  if (code === 'TOKEN_USED') {
    return {
      kind: 'token_error',
      code: 'TOKEN_USED',
      title: 'Enlace ya utilizado',
      message:
        serverMessage ??
        'Este enlace de acceso ya fue consumido o quedó invalidado al solicitar uno más reciente.',
      hint: 'Cada magic link funciona una única vez. Solicita un nuevo enlace para entrar.',
    };
  }

  if (code === 'TOKEN_EXPIRED') {
    return {
      kind: 'token_error',
      code: 'TOKEN_EXPIRED',
      title: 'Enlace caducado',
      message:
        serverMessage ??
        'Este enlace de acceso ha superado su ventana de validez.',
      hint: 'Por seguridad los enlaces caducan automáticamente. Solicita uno nuevo en segundos.',
    };
  }

  return {
    kind: 'token_error',
    code: 'TOKEN_INVALID',
    title: 'Enlace no válido',
    message: serverMessage ?? 'El enlace de acceso no es válido.',
    hint: 'Comprueba que copiaste la URL completa. Si el enlace caducó hace más de un minuto, MongoDB ya lo habrá purgado mediante su índice TTL.',
  };
}

export function VerifyAccessClient({ token }: { token: string | null }) {
  const router = useRouter();
  const [state, setState] = useState<VerifyState>({ kind: 'ready' });

  if (!token) {
    return (
      <section
        aria-label="Enlace incompleto"
        className="rounded-2xl border border-rose-200 bg-white p-6 shadow-xs space-y-5"
      >
        <InlineAlert tone="error" title="Falta el token de verificación">
          Esta URL no incluye el parámetro{' '}
          <code className="font-mono text-xs">?token=...</code> necesario para
          verificar tu identidad. Abre el enlace completo desde tu correo o
          solicita uno nuevo.
        </InlineAlert>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            Solicitar nuevo enlace
          </Link>
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            Volver al inicio
          </Link>
        </div>
      </section>
    );
  }

  // Nunca auto-consumir en useEffect: solo se dispara al pulsar «Confirmar acceso».
  async function handleConfirmAccess() {
    if (state.kind === 'loading' || state.kind === 'success') {
      return;
    }

    setState({ kind: 'loading' });

    try {
      const response = await fetch('/api/auth/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ token }),
      });

      if (response.ok) {
        const data = (await response.json()) as VerifySuccessPayload;
        setState({
          kind: 'success',
          email: data.user?.email ?? 'tu cuenta',
        });
        router.replace('/dashboard');
        router.refresh();
        return;
      }

      let payload: VerifyErrorPayload = {};
      try {
        payload = (await response.json()) as VerifyErrorPayload;
      } catch {
        payload = {};
      }

      if (response.status === 400 || response.status === 401) {
        if (
          payload.code === 'TOKEN_USED' ||
          payload.code === 'TOKEN_EXPIRED' ||
          payload.code === 'TOKEN_INVALID' ||
          payload.code === 'VALIDATION_ERROR'
        ) {
          setState(mapTokenError(payload.code, payload.error));
          return;
        }
      }

      if (response.status === 403 && payload.code === 'INVALID_ORIGIN') {
        setState({
          kind: 'transient_error',
          title: 'Origen de petición no permitido (403)',
          message:
            'Abre el enlace en http://127.0.0.1:3000 para que coincida con el origen configurado (APP_URL).',
          canRetry: false,
        });
        return;
      }

      setState({
        kind: 'transient_error',
        title: 'Error temporal del servidor',
        message:
          payload.error ??
          'No fue posible completar la verificación en este momento. Puedes reintentar con este mismo enlace.',
        canRetry: true,
      });
    } catch {
      setState({
        kind: 'transient_error',
        title: 'Error de conexión',
        message:
          'No se pudo contactar con el servidor para verificar el enlace. Comprueba tu conexión y reintenta.',
        canRetry: true,
      });
    }
  }

  return (
    <section
      aria-label="Confirmación de enlace mágico"
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5"
    >
      {state.kind === 'success' ? (
        <div className="space-y-4">
          <InlineAlert tone="success" title="Acceso confirmado">
            <div className="flex items-center gap-2">
              <Spinner className="h-4 w-4 text-emerald-700 shrink-0" />
              <span>
                Sesión iniciada para{' '}
                <strong className="font-semibold">{state.email}</strong>.
                Redirigiendo a tu panel privado...
              </span>
            </div>
          </InlineAlert>

          <Link
            href="/dashboard"
            prefetch={false}
            className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            Ir al panel ahora
          </Link>
        </div>
      ) : null}

      {state.kind === 'token_error' ? (
        <div className="space-y-5">
          <InlineAlert tone="error" title={state.title}>
            <p>{state.message}</p>
            <p className="mt-1.5 text-xs text-rose-900/90">{state.hint}</p>
            <p className="mt-2 font-mono text-[11px] text-rose-800">
              Código: {state.code}
            </p>
          </InlineAlert>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/login"
              className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Solicitar nuevo enlace
            </Link>
            <Link
              href="/"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Volver al inicio
            </Link>
          </div>
        </div>
      ) : null}

      {state.kind === 'transient_error' ? (
        <div className="space-y-5">
          <InlineAlert tone="error" title={state.title}>
            {state.message}
          </InlineAlert>

          <div className="flex flex-wrap items-center gap-3">
            {state.canRetry ? (
              <button
                type="button"
                onClick={() => void handleConfirmAccess()}
                className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              >
                Reintentar verificación
              </button>
            ) : null}

            <Link
              href="/login"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Solicitar nuevo enlace
            </Link>
          </div>
        </div>
      ) : null}

      {state.kind === 'ready' || state.kind === 'loading' ? (
        <div className="space-y-5">
          <InlineAlert tone="info" title="Enlace detectado y listo para confirmar">
            Al pulsar <strong>Confirmar acceso</strong> se consumirá este enlace
            de un solo uso, se creará una sesión revocable en MongoDB y se
            emitirá tu cookie <code className="font-mono text-xs">ml_session</code>{' '}
            (<code className="font-mono text-xs">httpOnly</code>).
          </InlineAlert>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={state.kind === 'loading'}
              onClick={() => void handleConfirmAccess()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              {state.kind === 'loading' ? (
                <>
                  <Spinner className="h-4 w-4 text-white" />
                  <span>Verificando enlace...</span>
                </>
              ) : (
                <span>Confirmar acceso</span>
              )}
            </button>

            <Link
              href="/login"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Cancelar
            </Link>
          </div>
        </div>
      ) : null}
    </section>
  );
}
