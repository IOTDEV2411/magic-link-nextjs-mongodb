import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME, verifySessionJwt } from '@/lib/token';

/**
 * Construye la URL de redirección a `/login?reason=auth_required` respetando
 * el origen canónico `APP_URL` cuando está configurado (en Next.js 16 `NextURL`
 * normaliza `127.0.0.1` a `localhost` dentro de `request.url`, lo que rompería
 * el origen único y la validación estricta de `Origin`).
 */
function buildLoginRedirectUrl(request: NextRequest): URL {
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      return new URL('/login?reason=auth_required', appUrl);
    } catch {
      // Fallback a request.url si APP_URL no fuese parseable.
    }
  }
  return new URL('/login?reason=auth_required', request.url);
}

export async function proxy(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.redirect(buildLoginRedirectUrl(request));
  }

  const payload = await verifySessionJwt(token);
  if (!payload) {
    return NextResponse.redirect(buildLoginRedirectUrl(request));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard/:path*'],
};
