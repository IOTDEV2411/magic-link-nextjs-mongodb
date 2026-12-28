import { NextResponse } from 'next/server';
import { z } from 'zod';

export interface ApiErrorBody {
  error: string;
  code: string;
  details?: Record<string, string[] | undefined>;
}

export function normalizeEmail(rawEmail: string): string {
  return rawEmail.trim().toLowerCase();
}

export const emailSchema = z
  .string({ error: 'El correo electrónico es obligatorio.' })
  .trim()
  .toLowerCase()
  .min(1, { error: 'El correo electrónico es obligatorio.' })
  .max(254, { error: 'El correo electrónico excede la longitud máxima permitida.' })
  .pipe(z.email({ error: 'Introduce un correo electrónico válido.' }));

export const sendMagicLinkSchema = z.object({
  email: emailSchema,
});

export const hexTokenSchema = z
  .string({ error: 'El token de verificación es obligatorio.' })
  .trim()
  .regex(/^[0-9a-f]{64}$/i, {
    error: 'El enlace de acceso no tiene un formato de token válido.',
  })
  .transform((value) => value.toLowerCase());

export const verifyTokenSchema = z.object({
  token: hexTokenSchema,
});

export function jsonError(
  status: number,
  code: string,
  error: string,
  options?: {
    details?: Record<string, string[] | undefined>;
    headers?: HeadersInit;
    extra?: Record<string, unknown>;
  }
): NextResponse<ApiErrorBody> {
  const headers = new Headers(options?.headers);
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'no-store');
  }

  const body: ApiErrorBody & Record<string, unknown> = {
    error,
    code,
    ...(options?.details ? { details: options.details } : {}),
    ...(options?.extra ?? {}),
  };

  return NextResponse.json(body, { status, headers });
}

export async function parseJsonBody(
  request: Request
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse<ApiErrorBody> }> {
  try {
    const data: unknown = await request.json();
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      return {
        ok: false,
        response: jsonError(
          400,
          'INVALID_JSON',
          'El cuerpo de la petición debe ser un objeto JSON válido.'
        ),
      };
    }
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: jsonError(
        400,
        'INVALID_JSON',
        'El cuerpo de la petición no contiene JSON válido.'
      ),
    };
  }
}

export function flattenZodFieldErrors(
  error: z.ZodError
): Record<string, string[] | undefined> {
  return z.flattenError(error).fieldErrors;
}

export interface OriginValidationResult {
  ok: boolean;
  reason?: string;
}

/**
 * Validación estricta de Origin frente a APP_URL para endpoints POST (defensa CSRF
 * complementaria a SameSite=Lax):
 * 1. Si llega cabecera `Origin`, debe coincidir exactamente con `new URL(appUrl).origin`.
 *    Esto rechaza cualquier petición cross-origin de navegador (incluido `Origin: null`
 *    o `http://localhost:3000` cuando APP_URL es `http://127.0.0.1:3000`).
 * 2. Si `Origin` está ausente pero `Sec-Fetch-Site` indica petición de navegador y NO es
 *    `same-origin`, se rechaza.
 * 3. Si `Origin` está ausente pero `Referer` está presente, su origen debe coincidir
 *    exactamente con `APP_URL`.
 * 4. Si `Origin`, `Referer` y `Sec-Fetch-Site` están todos ausentes (p. ej. clientes CLI
 *    locales como `curl.exe` o tests de integración directos sin cabecera Origin), se
 *    permite la petición. Los navegadores modernos envían siempre `Origin` y/o
 *    `Sec-Fetch-Site` en peticiones `POST` cross-origin, y además la cookie usa `SameSite=Lax`.
 */
export function validateOrigin(
  request: Request,
  appUrl: string
): OriginValidationResult {
  const expectedOrigin = new URL(appUrl).origin;
  const originHeader = request.headers.get('origin');

  if (originHeader !== null) {
    if (originHeader.trim() !== expectedOrigin) {
      return {
        ok: false,
        reason: 'La cabecera Origin no coincide con el origen permitido.',
      };
    }
    return { ok: true };
  }

  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite !== null && secFetchSite.trim().toLowerCase() !== 'same-origin') {
    return {
      ok: false,
      reason: 'Petición cross-site rechazada por política de origen.',
    };
  }

  const refererHeader = request.headers.get('referer');
  if (refererHeader !== null) {
    try {
      const refererOrigin = new URL(refererHeader).origin;
      if (refererOrigin !== expectedOrigin) {
        return {
          ok: false,
          reason: 'La cabecera Referer no coincide con el origen permitido.',
        };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        reason: 'La cabecera Referer no es una URL válida.',
      };
    }
  }

  return { ok: true };
}
