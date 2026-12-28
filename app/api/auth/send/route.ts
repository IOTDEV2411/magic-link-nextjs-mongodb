import { NextRequest, NextResponse } from 'next/server';
import { sendMagicLinkEmail } from '@/lib/email';
import { getEnv } from '@/lib/env';
import { checkSendRateLimit, extractClientIp } from '@/lib/rate-limit';
import { createMagicLinkToken } from '@/lib/token';
import {
  flattenZodFieldErrors,
  jsonError,
  parseJsonBody,
  sendMagicLinkSchema,
  validateOrigin,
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

    const parsedInput = sendMagicLinkSchema.safeParse(parsedBody.data);
    if (!parsedInput.success) {
      return jsonError(
        400,
        'VALIDATION_ERROR',
        'Introduce una dirección de correo electrónico válida.',
        { details: flattenZodFieldErrors(parsedInput.error) }
      );
    }

    const { email } = parsedInput.data;
    const clientIp = extractClientIp(request);

    const rateLimit = await checkSendRateLimit({ email, ip: clientIp });
    if (!rateLimit.allowed) {
      return jsonError(
        429,
        'RATE_LIMITED',
        'Has superado el límite temporal de envíos. Espera unos minutos e inténtalo de nuevo.',
        {
          headers: {
            'Retry-After': String(rateLimit.retryAfterSeconds),
          },
          extra: {
            retryAfterSeconds: rateLimit.retryAfterSeconds,
          },
        }
      );
    }

    const { rawToken, expiresInMinutes } = await createMagicLinkToken(email);
    const verifyUrl = `${env.APP_URL}/auth/verify?token=${encodeURIComponent(rawToken)}`;

    await sendMagicLinkEmail({
      to: email,
      verifyUrl,
      expiresInMinutes,
    });

    // Respuesta anti-enumeración: idéntica independientemente de si el usuario ya existía.
    return NextResponse.json(
      {
        message:
          'Si el correo electrónico es válido, recibirás un enlace de acceso en unos instantes.',
        expiresInMinutes,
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
      'No fue posible procesar la solicitud de acceso en este momento.'
    );
  }
}
