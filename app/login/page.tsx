import { Suspense } from 'react';
import type { Metadata } from 'next';
import { CardSkeleton } from '@/app/components/ui-primitives';
import { LoginForm } from '@/app/login/login-form';

export const metadata: Metadata = {
  title: 'Solicitar acceso',
  description:
    'Solicita un enlace mágico de un solo uso para iniciar sesión sin contraseña.',
};

function firstParam(
  value: string | string[] | undefined
): string | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const reason = firstParam(params.reason);
  const error = firstParam(params.error);

  return <LoginForm initialReason={reason} initialError={error} />;
}

export default function LoginPage({ searchParams }: PageProps<'/login'>) {
  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
          Inicio de sesión sin contraseña
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Solicita tu enlace mágico
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Te enviaremos un enlace de un solo uso con caducidad limitada para
          acceder a tu panel privado.
        </p>
      </div>

      <Suspense
        fallback={<CardSkeleton label="Preparando formulario de acceso..." />}
      >
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
