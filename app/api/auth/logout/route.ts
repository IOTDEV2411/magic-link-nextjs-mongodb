import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { getEnv } from '@/lib/env';
import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookieConfig,
  revokeSession,
  verifySessionJwt,
} from '@/lib/token';
import { jsonError, validateOrigin } from '@/lib/validation';

export async function POST(request: NextRequest) {
  try {
    const env = getEnv();

    const originCheck = validateOrigin(request, env.APP_URL);
    if (!originCheck.ok) {
      return jsonError(
        403,
        'INVALID_ORIGIN',
        originCheck.reason ?? 'Origen de petición no permitido.'
      );
    }

    const cookieStore = await cookies();
    const rawJwt = cookieStore.get(SESSION_COOKIE_NAME)?.value;

    if (rawJwt) {
      const payload = await verifySessionJwt(rawJwt);
      if (payload) {
        await revokeSession(payload.jti);
      }
    }

    cookieStore.set(
      SESSION_COOKIE_NAME,
      '',
      buildClearSessionCookieConfig(env.COOKIE_SECURE)
    );

    return NextResponse.json(
      {
        message: 'Sesión cerrada correctamente.',
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch {
    return jsonError(
      500,
      'INTERNAL_ERROR',
      'No fue posible cerrar la sesión en este momento.'
    );
  }
}
