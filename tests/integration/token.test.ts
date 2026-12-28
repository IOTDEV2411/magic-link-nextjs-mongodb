import { SignJWT } from 'jose';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { getCollections } from '@/lib/db';
import { getJwtSecretBytes, resetEnvCache } from '@/lib/env';
import {
  SESSION_COOKIE_NAME,
  consumeMagicLinkToken,
  createMagicLinkToken,
  createSession,
  generateOpaqueToken,
  getActiveSession,
  hashValue,
  revokeSession,
  upsertUserByEmail,
  verifySessionJwt,
} from '@/lib/token';
import {
  startIsolatedMongo,
  type IsolatedMongoHandle,
} from '@/tests/helpers/mongo-memory';
import { applyTestEnv } from '@/tests/helpers/test-env';

describe('lib/token.ts — SHA-256, consumo atómico concurrente y sesión híbrida revocable', () => {
  let mongo: IsolatedMongoHandle;
  let restoreEnv: (() => void) | null = null;

  beforeAll(async () => {
    restoreEnv = applyTestEnv();
    mongo = await startIsolatedMongo();
  });

  beforeEach(async () => {
    await mongo.clearCollections();
  });

  afterAll(async () => {
    await mongo?.stop();
    restoreEnv?.();
  });

  it('genera tokens hex de 64 caracteres, persiste solo tokenHash SHA-256 e invalida enlaces previos del mismo email', async () => {
    const first = await createMagicLinkToken('  Alumno@Example.COM ');
    expect(first.rawToken).toMatch(/^[0-9a-f]{64}$/);
    expect(generateOpaqueToken()).not.toBe(first.rawToken);

    const { magicLinkTokens } = await getCollections();
    const persistedFirst = await magicLinkTokens.findOne({
      tokenHash: hashValue(first.rawToken),
    });

    expect(persistedFirst).not.toBeNull();
    expect(persistedFirst?.email).toBe('alumno@example.com');
    expect(persistedFirst?.used).toBe(false);
    // Verificar que el token en claro no aparece en ninguna propiedad del documento
    expect(JSON.stringify(persistedFirst)).not.toContain(first.rawToken);

    // Emitir un segundo enlace para el mismo correo invalida el primero
    const second = await createMagicLinkToken('alumno@example.com');
    const firstAfterSecond = await magicLinkTokens.findOne({
      tokenHash: hashValue(first.rawToken),
    });
    expect(firstAfterSecond?.used).toBe(true);
    expect(firstAfterSecond?.invalidatedAt).toBeInstanceOf(Date);

    const consumeFirst = await consumeMagicLinkToken(first.rawToken);
    expect(consumeFirst).toEqual({ ok: false, reason: 'used' });

    const consumeSecond = await consumeMagicLinkToken(second.rawToken);
    expect(consumeSecond.ok).toBe(true);
    if (consumeSecond.ok) {
      expect(consumeSecond.email).toBe('alumno@example.com');
    }
  });

  it('resuelve una carrera concurrente de 10 verificaciones paralelas con exactamente 1 éxito y 9 TOKEN_USED', async () => {
    const { rawToken } = await createMagicLinkToken('race@example.com');

    const results = await Promise.all(
      Array.from({ length: 10 }, () => consumeMagicLinkToken(rawToken))
    );

    const successes = results.filter((r) => r.ok);
    const usedErrors = results.filter((r) => !r.ok && r.reason === 'used');

    expect(successes).toHaveLength(1);
    expect(usedErrors).toHaveLength(9);
  });

  it('clasifica correctamente TOKEN_EXPIRED (sin purga TTL aún) y TOKEN_INVALID (inexistente)', async () => {
    const issuedAt = new Date('2026-01-01T10:00:00.000Z');
    const { rawToken } = await createMagicLinkToken('exp@example.com', issuedAt);

    // 20 minutos después (> MAGIC_LINK_TTL_MINUTES = 15), el documento aún existe
    const afterExpiry = new Date(issuedAt.getTime() + 20 * 60_000);
    const expiredResult = await consumeMagicLinkToken(rawToken, afterExpiry);
    expect(expiredResult).toEqual({ ok: false, reason: 'expired' });

    const missingResult = await consumeMagicLinkToken('0'.repeat(64));
    expect(missingResult).toEqual({ ok: false, reason: 'invalid' });
  });

  it('persiste solo jtiHash SHA-256 en sessions, valida JWT HS256 y revoca inmediatamente con revokeSession()', async () => {
    const user = await upsertUserByEmail('  Sesion@Example.COM  ');
    const sameUser = await upsertUserByEmail('sesion@example.com');
    expect(sameUser.id).toBe(user.id);

    const created = await createSession({ id: user.id, email: user.email });
    const { sessions } = await getCollections();
    const sessionDoc = await sessions.findOne({
      jtiHash: hashValue(created.jti),
    });

    expect(sessionDoc).not.toBeNull();
    expect(JSON.stringify(sessionDoc)).not.toContain(created.jti);

    const jwtPayload = await verifySessionJwt(created.jwt);
    expect(jwtPayload?.sub).toBe(user.id);
    expect(jwtPayload?.email).toBe('sesion@example.com');
    expect(jwtPayload?.jti).toBe(created.jti);

    // getActiveSession funciona tanto con string como con CookieReader
    const activeByString = await getActiveSession(created.jwt);
    expect(activeByString?.user.email).toBe('sesion@example.com');

    const activeByReader = await getActiveSession({
      cookies: {
        get(name: string) {
          return name === SESSION_COOKIE_NAME ? { value: created.jwt } : undefined;
        },
      },
    });
    expect(activeByReader?.session.jti).toBe(created.jti);

    // Revocar sesión borra el registro de MongoDB e invalida getActiveSession de inmediato
    await expect(revokeSession(created.jti)).resolves.toBe(true);
    await expect(revokeSession(created.jti)).resolves.toBe(false);
    await expect(getActiveSession(created.jwt)).resolves.toBeNull();
  });

  it('verifySessionJwt rechaza firma alterada, expiración, claims vacíos y falla fail-fast con JWT_SECRET inválido', async () => {
    const secret = getJwtSecretBytes();
    const nowSec = Math.floor(Date.now() / 1000);

    const emptyEmailJwt = await new SignJWT({ email: '   ' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-ok')
      .setIssuedAt(nowSec)
      .setExpirationTime(nowSec + 600)
      .sign(secret);

    const expiredJwt = await new SignJWT({ email: 'ok@example.com' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-exp')
      .setIssuedAt(nowSec - 600)
      .setExpirationTime(nowSec - 10)
      .sign(secret);

    const validJwt = await new SignJWT({ email: 'ok@example.com' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-valid')
      .setIssuedAt(nowSec)
      .setExpirationTime(nowSec + 600)
      .sign(secret);

    const tamperedJwt = `${validJwt.slice(0, -4)}zzzz`;

    await expect(verifySessionJwt(emptyEmailJwt)).resolves.toBeNull();
    await expect(verifySessionJwt(expiredJwt)).resolves.toBeNull();
    await expect(verifySessionJwt(tamperedJwt)).resolves.toBeNull();
    await expect(verifySessionJwt('')).resolves.toBeNull();

    // Fail-fast si JWT_SECRET se degrada por debajo de 32 bytes
    const prevSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'corto';
    resetEnvCache();
    try {
      await expect(verifySessionJwt(validJwt)).rejects.toThrow(/JWT_SECRET/);
    } finally {
      process.env.JWT_SECRET = prevSecret;
      resetEnvCache();
    }
  });
});
