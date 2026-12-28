import { isIP } from 'node:net';
import { getCollections } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { normalizeEmail } from '@/lib/validation';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  scope?: 'ip' | 'email';
}

export interface RateLimitCheckOptions {
  email: string;
  ip: string;
  now?: Date;
  maxEmail?: number;
  maxIp?: number;
  windowMinutes?: number;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

/**
 * Extrae una IP válida sin confiar ciegamente en cadenas `x-forwarded-for` multi-valor:
 * prioriza `x-real-ip` si es una IP válida; si no, valida los candidatos de
 * `x-forwarded-for` y toma únicamente la última dirección IP válida (la añadida por el
 * salto de proxy más cercano, evitando falsificación del primer valor); en ausencia de
 * cabecera IP válida (entorno local directo), devuelve el fallback seguro `'local'`.
 */
export function extractClientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp && isIP(realIp) !== 0) {
    return realIp;
  }

  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const candidates = forwardedFor
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0 && isIP(part) !== 0);

    if (candidates.length > 0) {
      return candidates[candidates.length - 1];
    }
  }

  return 'local';
}

async function incrementBucket(
  bucketKey: string,
  maxRequests: number,
  windowStart: Date,
  expiresAt: Date,
  now: Date
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const { rateLimits } = await getCollections();
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((expiresAt.getTime() - now.getTime()) / 1000)
  );

  const attemptUpdate = () =>
    rateLimits.findOneAndUpdate(
      { key: bucketKey },
      {
        $inc: { count: 1 },
        $setOnInsert: {
          key: bucketKey,
          windowStart,
          expiresAt,
        },
      },
      {
        upsert: true,
        returnDocument: 'after',
      }
    );

  let record;
  try {
    record = await attemptUpdate();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      record = await attemptUpdate();
    } else {
      throw error;
    }
  }

  const count = record?.count ?? 1;
  return {
    allowed: count <= maxRequests,
    retryAfterSeconds,
  };
}

/**
 * Aplica rate limiting de ventana fija persistido en MongoDB (con índice TTL en
 * `expiresAt`) tanto por IP como por email normalizado.
 */
export async function checkSendRateLimit(
  options: RateLimitCheckOptions
): Promise<RateLimitResult> {
  const env = getEnv();
  const now = options.now ?? new Date();
  const windowMinutes = options.windowMinutes ?? env.RATE_LIMIT_WINDOW_MINUTES;
  const maxIp = options.maxIp ?? env.RATE_LIMIT_MAX_IP;
  const maxEmail = options.maxEmail ?? env.RATE_LIMIT_MAX_EMAIL;

  const windowMs = windowMinutes * 60_000;
  const windowIndex = Math.floor(now.getTime() / windowMs);
  const windowStart = new Date(windowIndex * windowMs);
  const expiresAt = new Date((windowIndex + 1) * windowMs);

  const normalizedIp = options.ip.trim() || 'local';
  const normalizedEmail = normalizeEmail(options.email);

  // Primero comprobar IP para evitar que una IP abusiva agote la cuota de un email ajeno.
  const ipBucket = await incrementBucket(
    `ip:${normalizedIp}:${windowIndex}`,
    maxIp,
    windowStart,
    expiresAt,
    now
  );
  if (!ipBucket.allowed) {
    return {
      allowed: false,
      retryAfterSeconds: ipBucket.retryAfterSeconds,
      scope: 'ip',
    };
  }

  const emailBucket = await incrementBucket(
    `email:${normalizedEmail}:${windowIndex}`,
    maxEmail,
    windowStart,
    expiresAt,
    now
  );
  if (!emailBucket.allowed) {
    return {
      allowed: false,
      retryAfterSeconds: emailBucket.retryAfterSeconds,
      scope: 'email',
    };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
  };
}
