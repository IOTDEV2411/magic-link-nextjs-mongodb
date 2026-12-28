'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { InlineAlert, Spinner } from '@/app/components/ui-primitives';

interface LogoutErrorPayload {
  error?: string;
  code?: string;
}

export function LogoutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleLogout() {
    if (loading) {
      return;
    }

    setLoading(true);
    setErrorMessage(null);

    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });

      if (response.ok) {
        router.replace('/?loggedOut=1');
        router.refresh();
        return;
      }

      let payload: LogoutErrorPayload = {};
      try {
        payload = (await response.json()) as LogoutErrorPayload;
      } catch {
        payload = {};
      }

      setErrorMessage(
        payload.error ??
          'No fue posible cerrar la sesión en este momento. Inténtalo de nuevo.'
      );
      setLoading(false);
    } catch {
      setErrorMessage(
        'Error de conexión al cerrar la sesión. Comprueba que el servidor esté activo y reintenta.'
      );
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col sm:items-end gap-3">
      <button
        type="button"
        disabled={loading}
        onClick={() => void handleLogout()}
        className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        {loading ? (
          <>
            <Spinner className="h-4 w-4 text-white" />
            <span>Cerrando sesión...</span>
          </>
        ) : (
          <span>Cerrar sesión</span>
        )}
      </button>

      {errorMessage ? (
        <div className="w-full sm:max-w-xs">
          <InlineAlert tone="error" title="Error al cerrar sesión">
            <p>{errorMessage}</p>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="mt-2 inline-flex items-center justify-center rounded-md bg-rose-700 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700"
            >
              Reintentar
            </button>
          </InlineAlert>
        </div>
      ) : null}
    </div>
  );
}

export function RefreshPageButton() {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);

  function handleRefresh() {
    setRefreshing(true);
    router.refresh();
    window.setTimeout(() => setRefreshing(false), 600);
  }

  return (
    <button
      type="button"
      disabled={refreshing}
      onClick={handleRefresh}
      className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
    >
      {refreshing ? (
        <>
          <Spinner className="h-4 w-4 text-white" />
          <span>Reintentando...</span>
        </>
      ) : (
        <span>Reintentar comprobación</span>
      )}
    </button>
  );
}
