import type { ReactNode } from 'react';

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={`animate-spin ${className}`}
      viewBox="0 0 24 24"
      fill="none"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-90"
        fill="currentColor"
        d="M4 12a8 8 0 018-8v3.5a4.5 4.5 0 00-4.5 4.5H4z"
      />
    </svg>
  );
}

type AlertTone = 'info' | 'success' | 'warning' | 'error';

const ALERT_STYLES: Record<AlertTone, string> = {
  info: 'border-indigo-200 bg-indigo-50 text-indigo-950',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-950',
  warning: 'border-amber-200 bg-amber-50 text-amber-950',
  error: 'border-rose-200 bg-rose-50 text-rose-950',
};

export function InlineAlert({
  tone,
  title,
  children,
  role = tone === 'error' ? 'alert' : 'status',
}: {
  tone: AlertTone;
  title?: string;
  children: ReactNode;
  role?: 'alert' | 'status';
}) {
  return (
    <div
      role={role}
      aria-live={role === 'alert' ? 'assertive' : 'polite'}
      className={`rounded-xl border px-4 py-3.5 text-sm leading-relaxed ${ALERT_STYLES[tone]}`}
    >
      {title ? <p className="font-semibold mb-1">{title}</p> : null}
      <div>{children}</div>
    </div>
  );
}

export function CardSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
    >
      <div className="flex items-center gap-2.5 text-sm text-slate-600">
        <Spinner className="h-4 w-4 text-indigo-600" />
        <span>{label}</span>
      </div>
      <div className="space-y-2.5 animate-pulse" aria-hidden="true">
        <div className="h-4 w-2/3 rounded bg-slate-200" />
        <div className="h-4 w-full rounded bg-slate-100" />
        <div className="h-10 w-44 rounded-lg bg-slate-200" />
      </div>
    </div>
  );
}
