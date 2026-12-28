import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { getEnv } from '@/lib/env';
import {
  SESSION_COOKIE_NAME,
  buildSessionCookieConfig,
  consumeMagicLinkToken,
  createSession,
  upsertUserByEmail,
} from '@/lib/token';
import {
  flattenZodFieldErrors,
  jsonError,
  parseJsonBody,
  validateOrigin,
  verifyTokenSchema,
} from '@/lib/validation';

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

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return parsedBody.response;
    }

    const parsedInput = verifyTokenSchema.safeParse(parsedBody.data);
    if (!parsedInput.success) {
      const rawToken =
        typeof (parsedBody.data as Record<string, unknown>).token === 'string'
          ? ((parsedBody.data as Record<string, unknown>).token as string).trim()
          : '';

      if (rawToken.length > 0) {
        return jsonError(
          400,
          'TOKEN_INVALID',
          'El enlace de acceso no es válido.',
          { details: flattenZodFieldErrors(parsedInput.error) }
        );
      }

      return jsonError(
        400,
        'VALIDATION_ERROR',
        'El token de verificación es obligatorio.',
        { details: flattenZodFieldErrors(parsedInput.error) }
      );
    }

    const now = new Date();
    const consumed = await consumeMagicLinkToken(parsedInput.data.token, now);
    if (!consumed.ok) {
      if (consumed.reason === 'used') {
        return jsonError(
          401,
          'TOKEN_USED',
          'Este enlace de acceso ya ha sido utilizado. Solicita uno nuevo.'
        );
      }
      if (consumed.reason === 'expired') {
        return jsonError(
          401,
          'TOKEN_EXPIRED',
          'Este enlace de acceso ha caducado. Solicita uno nuevo.'
        );
      }
      return jsonError(
        401,
        'TOKEN_INVALID',
        'El enlace de acceso no es válido.'
      );
    }

    const user = await upsertUserByEmail(consumed.email, now);
    const session = await createSession(
      { id: user.id, email: user.email },
      now
    );

    const cookieStore = await cookies();
    cookieStore.set(
      SESSION_COOKIE_NAME,
      session.jwt,
      buildSessionCookieConfig(session.maxAgeSeconds, env.COOKIE_SECURE)
    );

    return NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email,
          createdAt: user.createdAt.toISOString(),
          lastLoginAt: user.lastLoginAt.toISOString(),
        },
        session: {
          expiresAt: session.expiresAt.toISOString(),
        },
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
      'No fue posible verificar el enlace de acceso en este momento.'
    );
  }
}
