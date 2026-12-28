import { Suspense } from 'react';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { CardSkeleton, InlineAlert } from '@/app/components/ui-primitives';
import { SESSION_COOKIE_NAME, getActiveSession } from '@/lib/token';

function firstParam(
  value: string | string[] | undefined
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function HomeSessionSection({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const loggedOut = firstParam(params.loggedOut) === '1';

  const cookieStore = await cookies();
  const rawJwt = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  let activeSession = null;
  let sessionCheckError = false;

  if (rawJwt) {
    try {
      activeSession = await getActiveSession(rawJwt);
    } catch {
      sessionCheckError = true;
    }
  }

  return (
    <div className="space-y-4">
      {loggedOut && !activeSession ? (
        <InlineAlert tone="success" title="Sesión cerrada correctamente">
          Tu cookie <code className="font-mono text-xs">ml_session</code> ha sido
          eliminada y la sesión ha quedado revocada en el servidor. Puedes volver
          a entrar cuando lo necesites solicitando un nuevo enlace mágico.
        </InlineAlert>
      ) : null}

      {sessionCheckError ? (
        <InlineAlert tone="error" title="No se pudo comprobar tu sesión">
          Ha ocurrido un problema temporal al consultar el estado de la sesión.
          Puedes intentarlo de nuevo recargando la página o acceder desde{' '}
          <Link href="/login" className="underline font-medium">
            la pantalla de acceso
          </Link>
          .
        </InlineAlert>
      ) : activeSession ? (
        <section
          aria-label="Sesión activa"
          className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-medium text-emerald-800">
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              Sesión activa
            </span>
            <span className="text-xs text-slate-500 font-mono">
              ml_session · httpOnly
            </span>
          </div>

          <div className="space-y-1">
            <p className="text-sm text-slate-600">Conectado como</p>
            <p className="text-lg font-semibold text-slate-900 break-all">
              {activeSession.user.email}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/dashboard"
              prefetch={false}
              className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Ir al panel privado
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Cambiar de cuenta
            </Link>
          </div>
        </section>
      ) : (
        <section
          aria-label="Sin sesión iniciada"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
              <span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />
              Sin sesión activa
            </span>
            <span className="text-xs text-slate-500">Acceso sin contraseña</span>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            Introduce tu correo electrónico para recibir un enlace mágico de un
            solo uso. No necesitas recordar ni almacenar ninguna contraseña.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/login"
              className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Iniciar sesión con Magic Link
            </Link>
            <Link
              href="/dashboard"
              prefetch={false}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Probar ruta protegida (/dashboard)
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

export default function HomePage({ searchParams }: PageProps<'/'>) {
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
          Autenticación passwordless · Next.js 16 + MongoDB
        </p>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900">
          Acceso seguro mediante enlace mágico de un solo uso
        </h1>
        <p className="text-base text-slate-600 max-w-2xl leading-relaxed">
          Flujo completo sin contraseñas: token aleatorio de 256 bits almacenado
          como hash SHA-256 con TTL, confirmación explícita anti-escáneres,
          consumo atómico y sesión JWT HS256 revocable en cookie{' '}
          <code className="font-mono text-sm text-slate-800">httpOnly</code>.
        </p>
      </section>

      <Suspense
        fallback={<CardSkeleton label="Comprobando estado de tu sesión..." />}
      >
        <HomeSessionSection searchParams={searchParams} />
      </Suspense>

      <section
        aria-label="Cómo funciona"
        className="grid grid-cols-1 sm:grid-cols-3 gap-4"
      >
        <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-1.5">
          <p className="text-xs font-mono font-semibold text-indigo-600">01 · ENVÍO</p>
          <h2 className="text-sm font-semibold text-slate-900">
            Solicita tu enlace
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Se invalida cualquier enlace previo, se guarda solo el hash SHA-256
            con expiración TTL y se envía el correo a MailHog.
          </p>
        </article>

        <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-1.5">
          <p className="text-xs font-mono font-semibold text-indigo-600">
            02 · CONFIRMACIÓN
          </p>
          <h2 className="text-sm font-semibold text-slate-900">
            Consumo atómico explícito
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            La verificación exige pulsar «Confirmar acceso» y consume el token
            en una única operación atómica en MongoDB.
          </p>
        </article>

        <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-1.5">
          <p className="text-xs font-mono font-semibold text-indigo-600">03 · SESIÓN</p>
          <h2 className="text-sm font-semibold text-slate-900">
            JWT híbrido revocable
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            <code className="font-mono">proxy.ts</code> valida firma y caducidad
            como fast path; el servidor valida además el <code className="font-mono">jti</code>{' '}
            activo en <code className="font-mono">sessions</code>.
          </p>
        </article>
      </section>
    </div>
  );
}
