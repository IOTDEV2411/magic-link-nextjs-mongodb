import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { checkSendRateLimit, extractClientIp } from '@/lib/rate-limit';
import {
  startIsolatedMongo,
  type IsolatedMongoHandle,
} from '@/tests/helpers/mongo-memory';
import { applyTestEnv } from '@/tests/helpers/test-env';

describe('lib/rate-limit.ts — ventana fija atómica en MongoDB y extractClientIp()', () => {
  let mongo: IsolatedMongoHandle;
  let restoreEnv: (() => void) | null = null;

  beforeAll(async () => {
    restoreEnv = applyTestEnv({
      RATE_LIMIT_MAX_EMAIL: '3',
      RATE_LIMIT_MAX_IP: '2',
      RATE_LIMIT_WINDOW_MINUTES: '15',
    });
    mongo = await startIsolatedMongo();
  });

  beforeEach(async () => {
    await mongo.clearCollections();
  });

  afterAll(async () => {
    await mongo?.stop();
    restoreEnv?.();
  });

  it('extractClientIp() prioriza x-real-ip, valida x-forwarded-for multi-valor con isIP() y cae a "local"', () => {
    const reqRealIp = new Request('http://127.0.0.1:3000/api/auth/send', {
      headers: {
        'x-real-ip': '203.0.113.42',
        'x-forwarded-for': '198.51.100.1, 198.51.100.2',
      },
    });
    expect(extractClientIp(reqRealIp)).toBe('203.0.113.42');

    const reqIpv6 = new Request('http://127.0.0.1:3000/api/auth/send', {
      headers: { 'x-real-ip': '2001:db8::1' },
    });
    expect(extractClientIp(reqIpv6)).toBe('2001:db8::1');

    // En x-forwarded-for multi-valor toma la última IP válida (salto de proxy más cercano)
    const reqMultiXff = new Request('http://127.0.0.1:3000/api/auth/send', {
      headers: { 'x-forwarded-for': '1.2.3.4, basura, 198.51.100.99' },
    });
    expect(extractClientIp(reqMultiXff)).toBe('198.51.100.99');

    const reqInvalidXff = new Request('http://127.0.0.1:3000/api/auth/send', {
      headers: { 'x-forwarded-for': 'not-an-ip, another-bad-value' },
    });
    expect(extractClientIp(reqInvalidXff)).toBe('local');

    const reqNoHeaders = new Request('http://127.0.0.1:3000/api/auth/send');
    expect(extractClientIp(reqNoHeaders)).toBe('local');
  });

  it('evalúa IP antes que email para que una IP abusiva no agote la cuota de un tercero', async () => {
    const now = new Date('2026-01-01T12:00:00.000Z');
    const abusiveIp = '203.0.113.50';

    // Agotar cuota de IP (maxIp = 2) con dos correos distintos
    const r1 = await checkSendRateLimit({
      email: 'uno@example.com',
      ip: abusiveIp,
      now,
      maxIp: 2,
      maxEmail: 2,
    });
    const r2 = await checkSendRateLimit({
      email: 'dos@example.com',
      ip: abusiveIp,
      now,
      maxIp: 2,
      maxEmail: 2,
    });
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);

    // El tercer intento desde la misma IP hacia victima@example.com se bloquea por IP
    const blockedByIp = await checkSendRateLimit({
      email: 'victima@example.com',
      ip: abusiveIp,
      now,
      maxIp: 2,
      maxEmail: 2,
    });
    expect(blockedByIp.allowed).toBe(false);
    expect(blockedByIp.scope).toBe('ip');
    expect(blockedByIp.retryAfterSeconds).toBeGreaterThan(0);

    // Desde otra IP legítima, victima@example.com conserva intacta su cuota de 2 envíos
    const legit1 = await checkSendRateLimit({
      email: 'victima@example.com',
      ip: '198.51.100.10',
      now,
      maxIp: 10,
      maxEmail: 2,
    });
    const legit2 = await checkSendRateLimit({
      email: 'victima@example.com',
      ip: '198.51.100.11',
      now,
      maxIp: 10,
      maxEmail: 2,
    });
    const blockedByEmail = await checkSendRateLimit({
      email: 'victima@example.com',
      ip: '198.51.100.12',
      now,
      maxIp: 10,
      maxEmail: 2,
    });

    expect(legit1.allowed).toBe(true);
    expect(legit2.allowed).toBe(true);
    expect(blockedByEmail.allowed).toBe(false);
    expect(blockedByEmail.scope).toBe('email');
    expect(blockedByEmail.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('tolera inserción concurrente inicial (E11000) y reinicia al cambiar de ventana temporal', async () => {
    const now = new Date('2026-01-01T13:00:00.000Z');
    const burst = await Promise.all(
      Array.from({ length: 6 }, () =>
        checkSendRateLimit({
          email: 'burst@example.com',
          ip: '198.51.100.77',
          now,
          maxIp: 10,
          maxEmail: 3,
          windowMinutes: 15,
        })
      )
    );

    const allowedCount = burst.filter((r) => r.allowed).length;
    const deniedCount = burst.filter((r) => !r.allowed).length;
    expect(allowedCount).toBe(3);
    expect(deniedCount).toBe(3);

    // En la siguiente ventana temporal vuelve a permitir
    const nextWindow = new Date(now.getTime() + 16 * 60_000);
    const afterWindow = await checkSendRateLimit({
      email: 'burst@example.com',
      ip: '198.51.100.77',
      now: nextWindow,
      maxIp: 10,
      maxEmail: 3,
      windowMinutes: 15,
    });
    expect(afterWindow.allowed).toBe(true);
  });
});
