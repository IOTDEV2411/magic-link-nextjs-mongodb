import { NextRequest } from 'next/server';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

interface StoredCookie {
  name: string;
  value: string;
  httpOnly?: boolean;
  sameSite?: string;
  path?: string;
  secure?: boolean;
  maxAge?: number;
}

const cookieJar = new Map<string, StoredCookie>();

// Mock mínimo únicamente de `next/headers` (cookies()) para ejecutar Route Handlers en Vitest
// manteniendo reales MongoDB (mongodb-memory-server), jose, validation, rate-limit y Nodemailer jsonTransport.
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get(name: string) {
      const entry = cookieJar.get(name);
      return entry ? { name: entry.name, value: entry.value } : undefined;
    },
    set(
      name: string,
      value: string,
      options?: Omit<StoredCookie, 'name' | 'value'>
    ) {
      cookieJar.set(name, { name, value, ...options });
    },
    delete(name: string) {
      cookieJar.delete(name);
    },
  })),
}));

import { POST as logoutPost } from '@/app/api/auth/logout/route';
import { GET as meGet } from '@/app/api/auth/me/route';
import { POST as sendPost } from '@/app/api/auth/send/route';
import { POST as verifyPost } from '@/app/api/auth/verify/route';
import { GET as healthGet } from '@/app/api/health/route';
import * as dbModule from '@/lib/db';
import {
  createJsonTestTransporter,
  resetEmailTransporter,
  setEmailTransporterForTests,
} from '@/lib/email';
import { resetEnvCache } from '@/lib/env';
import { SESSION_COOKIE_NAME, createMagicLinkToken } from '@/lib/token';
import {
  startIsolatedMongo,
  type IsolatedMongoHandle,
} from '@/tests/helpers/mongo-memory';
import { applyTestEnv } from '@/tests/helpers/test-env';

function extractTokenFromEmailPayload(rawJsonMessage: string): string {
  const parsed = JSON.parse(rawJsonMessage) as { text?: string };
  const match = parsed.text?.match(
    /http:\/\/127\.0\.0\.1:3000\/auth\/verify\?token=([0-9a-f]{64})/
  );
  if (!match?.[1]) {
    throw new Error('No se encontró el token en el correo enviado.');
  }
  return match[1];
}

describe('Route Handlers (/api/auth/* y /api/health) — integración end-to-end', () => {
  let mongo: IsolatedMongoHandle;
  let restoreEnv: (() => void) | null = null;
  let sentEmails: string[] = [];

  beforeAll(async () => {
    restoreEnv = applyTestEnv({
      APP_URL: 'http://127.0.0.1:3000',
      COOKIE_SECURE: 'false',
      RATE_LIMIT_MAX_EMAIL: '3',
      RATE_LIMIT_MAX_IP: '10',
      RATE_LIMIT_WINDOW_MINUTES: '15',
      EMAIL_TRANSPORT: 'json',
    });
    mongo = await startIsolatedMongo();
  });

  beforeEach(async () => {
    cookieJar.clear();
    sentEmails = [];
    await mongo.clearCollections();

    const jsonTransporter = createJsonTestTransporter();
    setEmailTransporterForTests({
      async sendMail(options) {
        const result = await jsonTransporter.sendMail(options);
        if (typeof result.message === 'string') {
          sentEmails.push(result.message);
        }
        return result;
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetEmailTransporter();
  });

  afterAll(async () => {
    await mongo?.stop();
    restoreEnv?.();
  });

  it('flujo completo: send → verify → me → logout → me 401 (revocación server-side)', async () => {
    // 1. Solicitar enlace mágico (usuario nuevo)
    const sendRes1 = await sendPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://127.0.0.1:3000',
          'x-real-ip': '203.0.113.10',
        },
        body: JSON.stringify({ email: '  Flujo@Example.COM ' }),
      })
    );

    expect(sendRes1.status).toBe(200);
    expect(sendRes1.headers.get('Cache-Control')).toBe('no-store');
    const sendBody1 = await sendRes1.json();
    expect(sendBody1.expiresInMinutes).toBe(15);
    expect(sendBody1.token).toBeUndefined();
    expect(sentEmails).toHaveLength(1);

    const rawToken = extractTokenFromEmailPayload(sentEmails[0]);
    expect(JSON.stringify(sendBody1)).not.toContain(rawToken);

    // 2. Verificar enlace y obtener cookie ml_session httpOnly
    const verifyRes = await verifyPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://127.0.0.1:3000',
        },
        body: JSON.stringify({ token: rawToken }),
      })
    );

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.headers.get('Cache-Control')).toBe('no-store');
    const verifyBody = await verifyRes.json();
    expect(verifyBody.user.email).toBe('flujo@example.com');

    const storedCookie = cookieJar.get(SESSION_COOKIE_NAME);
    expect(storedCookie?.value).toBeTruthy();
    expect(storedCookie?.httpOnly).toBe(true);
    expect(storedCookie?.sameSite).toBe('lax');
    expect(storedCookie?.path).toBe('/');
    expect(storedCookie?.secure).toBe(false);
    expect(storedCookie?.maxAge).toBe(24 * 3600);

    const savedJwtValue = storedCookie!.value;

    // 3. Reutilizar el mismo token responde 401 TOKEN_USED
    const reuseRes = await verifyPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://127.0.0.1:3000',
        },
        body: JSON.stringify({ token: rawToken }),
      })
    );
    expect(reuseRes.status).toBe(401);
    expect((await reuseRes.json()).code).toBe('TOKEN_USED');

    // 4. Anti-enumeración: send para usuario existente devuelve exactamente el mismo cuerpo
    const sendRes2 = await sendPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://127.0.0.1:3000',
          'x-real-ip': '203.0.113.10',
        },
        body: JSON.stringify({ email: 'flujo@example.com' }),
      })
    );
    expect(sendRes2.status).toBe(200);
    expect(await sendRes2.json()).toEqual(sendBody1);

    // 5. GET /api/auth/me devuelve usuario y cabeceras Cache-Control: no-store + Vary: Cookie
    const meRes = await meGet();
    expect(meRes.status).toBe(200);
    expect(meRes.headers.get('Cache-Control')).toBe('no-store');
    expect(meRes.headers.get('Vary')).toBe('Cookie');
    const meBody = await meRes.json();
    expect(meBody.user.email).toBe('flujo@example.com');
    expect(meBody.session.jti).toBeUndefined();

    // 6. POST /api/auth/logout limpia cookie (maxAge: 0) y borra sesión en MongoDB
    const logoutRes = await logoutPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/logout', {
        method: 'POST',
        headers: { Origin: 'http://127.0.0.1:3000' },
      })
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('Cache-Control')).toBe('no-store');
    expect(cookieJar.get(SESSION_COOKIE_NAME)?.maxAge).toBe(0);
    expect(cookieJar.get(SESSION_COOKIE_NAME)?.value).toBe('');

    const { sessions } = await dbModule.getCollections();
    expect(await sessions.countDocuments()).toBe(0);

    // 7. Reinyectar el JWT antiguo demuestra revocación server-side real -> 401 JSON sin redirect
    cookieJar.set(SESSION_COOKIE_NAME, {
      name: SESSION_COOKIE_NAME,
      value: savedJwtValue,
    });
    const meAfterLogout = await meGet();
    expect(meAfterLogout.status).toBe(401);
    expect(meAfterLogout.headers.get('Cache-Control')).toBe('no-store');
    expect(meAfterLogout.headers.get('Vary')).toBe('Cookie');
    expect((await meAfterLogout.json()).code).toBe('UNAUTHORIZED');
  });

  it('aplica 400, 403 y 429 + Retry-After en POST /api/auth/send', async () => {
    const badOrigin = await sendPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({ email: 'a@example.com' }),
      })
    );
    expect(badOrigin.status).toBe(403);
    expect((await badOrigin.json()).code).toBe('INVALID_ORIGIN');

    const badJson = await sendPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalido',
      })
    );
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).code).toBe('INVALID_JSON');

    const badEmail = await sendPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'correo-mal' }),
      })
    );
    expect(badEmail.status).toBe(400);
    expect((await badEmail.json()).code).toBe('VALIDATION_ERROR');

    // Superar RATE_LIMIT_MAX_EMAIL = 3 devuelve 429 con Retry-After > 0
    for (let i = 0; i < 3; i += 1) {
      const okRes = await sendPost(
        new NextRequest('http://127.0.0.1:3000/api/auth/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-real-ip': `198.51.100.${i + 1}`,
          },
          body: JSON.stringify({ email: 'limit@example.com' }),
        })
      );
      expect(okRes.status).toBe(200);
    }

    const limitedRes = await sendPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-real-ip': '198.51.100.99',
        },
        body: JSON.stringify({ email: 'limit@example.com' }),
      })
    );
    expect(limitedRes.status).toBe(429);
    const retryAfter = Number.parseInt(
      limitedRes.headers.get('Retry-After') ?? '0',
      10
    );
    expect(retryAfter).toBeGreaterThan(0);
    expect((await limitedRes.json()).code).toBe('RATE_LIMITED');
  });

  it('diferencia errores 400/401/403 y respeta COOKIE_SECURE=true en POST /api/auth/verify y logout', async () => {
    const badOriginVerify = await verifyPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/verify', {
        method: 'POST',
        headers: { Origin: 'http://localhost:3000' },
        body: JSON.stringify({ token: 'a'.repeat(64) }),
      })
    );
    expect(badOriginVerify.status).toBe(403);

    const missingToken = await verifyPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/verify', {
        method: 'POST',
        body: JSON.stringify({}),
      })
    );
    expect(missingToken.status).toBe(400);
    expect((await missingToken.json()).code).toBe('VALIDATION_ERROR');

    const malformedToken = await verifyPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/verify', {
        method: 'POST',
        body: JSON.stringify({ token: 'no-hex-64' }),
      })
    );
    expect(malformedToken.status).toBe(400);
    expect((await malformedToken.json()).code).toBe('TOKEN_INVALID');

    const unknownToken = await verifyPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/verify', {
        method: 'POST',
        body: JSON.stringify({ token: 'e'.repeat(64) }),
      })
    );
    expect(unknownToken.status).toBe(401);
    expect((await unknownToken.json()).code).toBe('TOKEN_INVALID');

    // Token expirado (emitido en el pasado, aún presente en MongoDB)
    const pastDate = new Date(Date.now() - 30 * 60_000);
    const expired = await createMagicLinkToken('expired@example.com', pastDate);
    const expiredRes = await verifyPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/verify', {
        method: 'POST',
        body: JSON.stringify({ token: expired.rawToken }),
      })
    );
    expect(expiredRes.status).toBe(401);
    expect((await expiredRes.json()).code).toBe('TOKEN_EXPIRED');

    // COOKIE_SECURE=true en verify y rechazo de Origin inválido en logout
    const prevSecure = process.env.COOKIE_SECURE;
    process.env.COOKIE_SECURE = 'true';
    resetEnvCache();
    try {
      const fresh = await createMagicLinkToken('secure@example.com');
      const secureRes = await verifyPost(
        new NextRequest('http://127.0.0.1:3000/api/auth/verify', {
          method: 'POST',
          body: JSON.stringify({ token: fresh.rawToken }),
        })
      );
      expect(secureRes.status).toBe(200);
      expect(cookieJar.get(SESSION_COOKIE_NAME)?.secure).toBe(true);
    } finally {
      process.env.COOKIE_SECURE = prevSecure;
      resetEnvCache();
    }

    const badOriginLogout = await logoutPost(
      new NextRequest('http://127.0.0.1:3000/api/auth/logout', {
        method: 'POST',
        headers: { Origin: 'https://evil.example' },
      })
    );
    expect(badOriginLogout.status).toBe(403);
    expect((await badOriginLogout.json()).code).toBe('INVALID_ORIGIN');
  });

  it('GET /api/health responde 200 con MongoDB conectado y 503 sin filtrar URI/credenciales si falla', async () => {
    const okRes = await healthGet(
      new NextRequest('http://127.0.0.1:3000/api/health')
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    const okBody = await okRes.json();
    expect(okBody.status).toBe('ok');
    expect(okBody.database).toBe('connected');

    vi.spyOn(dbModule, 'pingDatabase').mockRejectedValueOnce(
      new Error('mongodb://admin:SuperSecretPass@10.0.0.5:27017 connection refused')
    );

    const failRes = await healthGet(
      new NextRequest('http://127.0.0.1:3000/api/health')
    );
    expect(failRes.status).toBe(503);
    expect(failRes.headers.get('Cache-Control')).toBe('no-store');
    const failBody = await failRes.json();
    expect(failBody.status).toBe('error');
    expect(failBody.database).toBe('disconnected');
    expect(failBody.code).toBe('DATABASE_UNAVAILABLE');
    const serialized = JSON.stringify(failBody);
    expect(serialized).not.toContain('SuperSecretPass');
    expect(serialized).not.toContain('mongodb://');
  });
});
