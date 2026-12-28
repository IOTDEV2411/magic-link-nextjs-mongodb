import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, getActiveSession } from '@/lib/token';
import { jsonError } from '@/lib/validation';

export async function GET() {
  try {
    const cookieStore = await cookies();
    const rawJwt = cookieStore.get(SESSION_COOKIE_NAME)?.value;

    const activeSession = await getActiveSession(rawJwt);
    if (!activeSession) {
      return jsonError(
        401,
        'UNAUTHORIZED',
        'Sesión no autenticada o expirada.',
        {
          headers: {
            Vary: 'Cookie',
          },
        }
      );
    }

    return NextResponse.json(
      {
        user: activeSession.user,
        session: {
          createdAt: activeSession.session.createdAt,
          expiresAt: activeSession.session.expiresAt,
        },
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
          Vary: 'Cookie',
        },
      }
    );
  } catch {
    return jsonError(
      500,
      'INTERNAL_ERROR',
      'No fue posible comprobar la sesión actual.',
      {
        headers: {
          Vary: 'Cookie',
        },
      }
    );
  }
}
