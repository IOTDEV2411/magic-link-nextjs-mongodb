import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { ObjectId } from 'mongodb';
import { getCollections } from '@/lib/db';
import { getEnv, getJwtSecretBytes } from '@/lib/env';
import { normalizeEmail } from '@/lib/validation';

export const SESSION_COOKIE_NAME = 'ml_session';

export interface SessionJwtPayload {
  sub: string;
  email: string;
  jti: string;
  iat: number;
  exp: number;
}

export interface ActiveSession {
  user: {
    id: string;
    email: string;
    createdAt: string;
    lastLoginAt: string;
  };
  session: {
    jti: string;
    createdAt: string;
    expiresAt: string;
  };
}

export type ConsumeMagicLinkResult =
  | { ok: true; email: string; tokenId: string }
  | { ok: false; reason: 'invalid' | 'used' | 'expired' };

export interface CookieReader {
  cookies: {
    get(name: string): { value: string } | undefined;
  };
}

export function generateOpaqueToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashValue(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export async function createMagicLinkToken(
  email: string,
  now: Date = new Date()
): Promise<{ rawToken: string; expiresAt: Date; expiresInMinutes: number }> {
  const env = getEnv();
  const normalizedEmail = normalizeEmail(email);
  const { magicLinkTokens } = await getCollections();

  // Invalida cualquier enlace previo sin usar del mismo email antes de emitir uno nuevo.
  await magicLinkTokens.updateMany(
    { email: normalizedEmail, used: false },
    { $set: { used: true, invalidatedAt: now } }
  );

  const rawToken = generateOpaqueToken();
  const tokenHash = hashValue(rawToken);
  const expiresAt = new Date(
    now.getTime() + env.MAGIC_LINK_TTL_MINUTES * 60_000
  );

  await magicLinkTokens.insertOne({
    email: normalizedEmail,
    tokenHash,
    used: false,
    createdAt: now,
    expiresAt,
  });

  return {
    rawToken,
    expiresAt,
    expiresInMinutes: env.MAGIC_LINK_TTL_MINUTES,
  };
}

/**
 * Consume un magic link en una única operación atómica `findOneAndUpdate`.
 * Solo si devuelve `null` realiza un `findOne` de solo lectura para clasificar
 * `invalid` / `used` / `expired` (tras la purga TTL de ~60 s de MongoDB, un token
 * vencido ya borrado se clasificará como `invalid`).
 */
export async function consumeMagicLinkToken(
  rawToken: string,
  now: Date = new Date()
): Promise<ConsumeMagicLinkResult> {
  const tokenHash = hashValue(rawToken);
  const { magicLinkTokens } = await getCollections();

  const consumed = await magicLinkTokens.findOneAndUpdate(
    {
      tokenHash,
      used: false,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        used: true,
        usedAt: now,
      },
    },
    {
      returnDocument: 'after',
    }
  );

  if (consumed && consumed._id) {
    return {
      ok: true,
      email: consumed.email,
      tokenId: consumed._id.toHexString(),
    };
  }

  const existing = await magicLinkTokens.findOne({ tokenHash });
  if (!existing) {
    return { ok: false, reason: 'invalid' };
  }
  if (existing.used) {
    return { ok: false, reason: 'used' };
  }
  if (existing.expiresAt <= now) {
    return { ok: false, reason: 'expired' };
  }

  return { ok: false, reason: 'invalid' };
}

export async function upsertUserByEmail(
  email: string,
  now: Date = new Date()
): Promise<{
  id: string;
  email: string;
  createdAt: Date;
  lastLoginAt: Date;
}> {
  const normalizedEmail = normalizeEmail(email);
  const { users } = await getCollections();

  const user = await users.findOneAndUpdate(
    { email: normalizedEmail },
    {
      $set: {
        updatedAt: now,
        lastLoginAt: now,
      },
      $setOnInsert: {
        email: normalizedEmail,
        createdAt: now,
      },
    },
    {
      upsert: true,
      returnDocument: 'after',
    }
  );

  if (!user || !user._id) {
    throw new Error('No fue posible crear o recuperar el usuario.');
  }

  return {
    id: user._id.toHexString(),
    email: user.email,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export async function createSession(
  user: { id: string; email: string },
  now: Date = new Date()
): Promise<{ jwt: string; jti: string; expiresAt: Date; maxAgeSeconds: number }> {
  const env = getEnv();
  const { sessions } = await getCollections();

  const jti = generateOpaqueToken();
  const jtiHash = hashValue(jti);
  const maxAgeSeconds = env.SESSION_TTL_HOURS * 3600;
  const expiresAt = new Date(now.getTime() + maxAgeSeconds * 1000);

  await sessions.insertOne({
    userId: new ObjectId(user.id),
    email: user.email,
    jtiHash,
    createdAt: now,
    expiresAt,
  });

  const iatSeconds = Math.floor(now.getTime() / 1000);
  const expSeconds = Math.floor(expiresAt.getTime() / 1000);

  const jwt = await new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setJti(jti)
    .setIssuedAt(iatSeconds)
    .setExpirationTime(expSeconds)
    .sign(getJwtSecretBytes());

  return {
    jwt,
    jti,
    expiresAt,
    maxAgeSeconds,
  };
}

/**
 * Validación stateless del JWT (algoritmo HS256, firma y caducidad) sin acceso a BD.
 * Pensada como fast path en `proxy.ts` y primer filtro antes de consultar `sessions`.
 */
export async function verifySessionJwt(
  token: string
): Promise<SessionJwtPayload | null> {
  if (!token || typeof token !== 'string') {
    return null;
  }

  // Fail-fast si JWT_SECRET falta o es inseguro/corto (<32 bytes).
  const secret = getJwtSecretBytes();

  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ['HS256'],
    });

    if (
      typeof payload.sub !== 'string' ||
      payload.sub.trim().length === 0 ||
      typeof payload.email !== 'string' ||
      payload.email.trim().length === 0 ||
      typeof payload.jti !== 'string' ||
      payload.jti.trim().length === 0 ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }

    return {
      sub: payload.sub,
      email: payload.email,
      jti: payload.jti,
      iat: payload.iat,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export async function getActiveSession(
  requestOrCookie: string | undefined | CookieReader,
  now: Date = new Date()
): Promise<ActiveSession | null> {
  const rawJwt =
    typeof requestOrCookie === 'string' || requestOrCookie === undefined
      ? requestOrCookie
      : requestOrCookie.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (!rawJwt) {
    return null;
  }

  const payload = await verifySessionJwt(rawJwt);
  if (!payload || !ObjectId.isValid(payload.sub)) {
    return null;
  }

  const { sessions, users } = await getCollections();
  const jtiHash = hashValue(payload.jti);

  const session = await sessions.findOne({
    jtiHash,
    expiresAt: { $gt: now },
  });

  if (!session || session.userId.toHexString() !== payload.sub) {
    return null;
  }

  const user = await users.findOne({ _id: session.userId });
  if (!user || !user._id) {
    return null;
  }

  return {
    user: {
      id: user._id.toHexString(),
      email: user.email,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt.toISOString(),
    },
    session: {
      jti: payload.jti,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
    },
  };
}

export async function revokeSession(jti: string): Promise<boolean> {
  if (!jti) {
    return false;
  }
  const { sessions } = await getCollections();
  const result = await sessions.deleteOne({ jtiHash: hashValue(jti) });
  return result.deletedCount > 0;
}

export function buildSessionCookieConfig(
  maxAgeSeconds: number,
  secure: boolean
) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure,
    maxAge: maxAgeSeconds,
  };
}

export function buildClearSessionCookieConfig(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure,
    maxAge: 0,
  };
}
