import { Suspense } from 'react';
import type { Metadata } from 'next';
import { CardSkeleton } from '@/app/components/ui-primitives';
import { VerifyAccessClient } from '@/app/auth/verify/verify-client';

export const metadata: Metadata = {
  title: 'Confirmar acceso',
  description:
    'Confirma explícitamente tu enlace mágico de un solo uso para iniciar sesión.',
};

function firstParam(
  value: string | string[] | undefined
): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

async function VerifyContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const token = firstParam(params.token);

  return <VerifyAccessClient key={token ?? 'missing'} token={token} />;
}

export default function VerifyPage({ searchParams }: PageProps<'/auth/verify'>) {
  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
          Verificación de enlace de un solo uso
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Confirma tu acceso
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          El enlace no se consume automáticamente al abrir esta página para
          protegerte frente a escáneres de correo y cargas duplicadas.
        </p>
      </div>

      <Suspense
        fallback={<CardSkeleton label="Preparando verificación del enlace..." />}
      >
        <VerifyContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
