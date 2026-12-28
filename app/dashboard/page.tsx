import { Suspense } from 'react';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { InlineAlert, Spinner } from '@/app/components/ui-primitives';
import {
  LogoutButton,
  RefreshPageButton,
} from '@/app/dashboard/logout-button';
import { SESSION_COOKIE_NAME, getActiveSession } from '@/lib/token';

export const metadata: Metadata = {
  title: 'Panel privado',
  description:
    'Zona privada protegida mediante proxy.ts y verificación activa de sesión en MongoDB.',
};

function formatDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(date);
}

function DashboardSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-6"
    >
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <Spinner className="h-4 w-4 text-indigo-600" />
          <span>Verificando sesión activa en el servidor...</span>
        </div>
        <div className="space-y-2.5 animate-pulse" aria-hidden="true">
          <div className="h-5 w-1/2 rounded bg-slate-200" />
          <div className="h-4 w-2/3 rounded bg-slate-100" />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse" aria-hidden="true">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 h-44" />
        <div className="rounded-2xl border border-slate-200 bg-white p-6 h-44" />
      </div>
    </div>
  );
}

async function DashboardContent() {
  const cookieStore = await cookies();
  const rawJwt = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  let activeSession = null;
  let loadError = false;

  try {
    activeSession = await getActiveSession(rawJwt);
  } catch {
    loadError = true;
  }

  if (loadError) {
    return (
      <section
        aria-label="Error al cargar la sesión"
        className="rounded-2xl border border-rose-200 bg-white p-6 shadow-xs space-y-5"
      >
        <InlineAlert
          tone="error"
          title="No se pudo verificar tu sesión en el servidor"
        >
          Ocurrió un error al consultar la colección{' '}
          <code className="font-mono text-xs">sessions</code> en MongoDB.
          Comprueba que la base de datos esté activa e inténtalo de nuevo.
        </InlineAlert>

        <div className="flex flex-wrap items-center gap-3">
          <RefreshPageButton />
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            Ir a iniciar sesión
          </Link>
        </div>
      </section>
    );
  }

  if (!activeSession) {
    return (
      <section
        aria-label="Sesión expirada o revocada"
        className="rounded-2xl border border-amber-200 bg-white p-6 shadow-xs space-y-5"
      >
        <InlineAlert tone="warning" title="Tu sesión ha expirado o fue revocada">
          Aunque tu navegador envió una cookie o accediste al panel, la sesión
          ya no figura como activa en MongoDB (pudo ser cerrada desde otro punto
          o purgada al expirar). Solicita un nuevo enlace mágico para volver a
          entrar.
        </InlineAlert>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/login?reason=session_expired"
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            Iniciar sesión de nuevo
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

  return (
    <div className="space-y-6">
      <section
        aria-label="Resumen del usuario autenticado"
        className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-xs flex flex-col sm:flex-row sm:items-start sm:justify-between gap-5"
      >
        <div className="space-y-2">
          <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-medium text-emerald-800">
            <span
              className="h-2 w-2 rounded-full bg-emerald-500"
              aria-hidden="true"
            />
            Sesión activa verificada en MongoDB
          </span>
          <h2 className="text-xl font-bold text-slate-900 break-all">
            {activeSession.user.email}
          </h2>
          <p className="text-xs text-slate-500 font-mono">
            ID de usuario: {activeSession.user.id}
          </p>
        </div>

        <LogoutButton />
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section
          aria-label="Detalles de la sesión"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
        >
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
            Datos de sesión y cuenta
          </h3>

          <dl className="space-y-3 text-sm">
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-slate-500">Correo verificado</dt>
              <dd className="font-medium text-slate-900 break-all">
                {activeSession.user.email}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-slate-500">Sesión iniciada</dt>
              <dd className="font-mono text-xs text-slate-800">
                {formatDateTime(activeSession.session.createdAt)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-slate-500">Expiración de sesión</dt>
              <dd className="font-mono text-xs text-slate-800">
                {formatDateTime(activeSession.session.expiresAt)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-slate-500">Cuenta registrada</dt>
              <dd className="font-mono text-xs text-slate-800">
                {formatDateTime(activeSession.user.createdAt)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-slate-500">Último acceso</dt>
              <dd className="font-mono text-xs text-slate-800">
                {formatDateTime(activeSession.user.lastLoginAt)}
              </dd>
            </div>
          </dl>
        </section>

        <section
          aria-label="Resumen de seguridad activa"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
        >
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
            Seguridad activa
          </h3>

          <ul className="space-y-3 text-xs text-slate-700 leading-relaxed">
            <li className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
              <p className="font-semibold text-slate-900">
                Cookie <code className="font-mono">ml_session</code> protegida
              </p>
              <p className="mt-0.5 text-slate-600">
                Configurada con <code className="font-mono">httpOnly</code> y{' '}
                <code className="font-mono">SameSite=Lax</code>: inaccesible
                desde JavaScript del navegador (mitiga robo vía XSS).
              </p>
            </li>
            <li className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
              <p className="font-semibold text-slate-900">
                Doble barrera: <code className="font-mono">proxy.ts</code> +{' '}
                <code className="font-mono">sessions</code>
              </p>
              <p className="mt-0.5 text-slate-600">
                <code className="font-mono">proxy.ts</code> valida firma y
                caducidad <code className="font-mono">HS256</code> sin BD; este
                Server Component verifica además el hash SHA-256 del{' '}
                <code className="font-mono">jti</code> activo en MongoDB.
              </p>
            </li>
            <li className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
              <p className="font-semibold text-slate-900">
                Revocación inmediata en logout
              </p>
              <p className="mt-0.5 text-slate-600">
                Al cerrar sesión se borra el registro en{' '}
                <code className="font-mono">sessions</code> (además de su índice
                TTL) y se limpia la cookie en el navegador.
              </p>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
          Zona privada autenticada
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Panel de sesión
        </h1>
        <p className="text-sm text-slate-600">
          Acceso protegido por <code className="font-mono text-xs">proxy.ts</code>{' '}
          y verificado contra la colección{' '}
          <code className="font-mono text-xs">sessions</code> en MongoDB.
        </p>
      </div>

      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardContent />
      </Suspense>
    </div>
  );
}
