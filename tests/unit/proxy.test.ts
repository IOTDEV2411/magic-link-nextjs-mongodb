import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getJwtSecretBytes } from '@/lib/env';
import { SESSION_COOKIE_NAME } from '@/lib/token';
import { config, proxy } from '@/proxy';
import { applyTestEnv, createEphemeralJwtSecret } from '@/tests/helpers/test-env';

async function signCustomJwt(
  claims: Record<string, unknown>,
  options: { alg?: string; secret?: Uint8Array; expOffsetSeconds?: number } = {}
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + (options.expOffsetSeconds ?? 3600);
  return new SignJWT(claims)
    .setProtectedHeader({ alg: options.alg ?? 'HS256', typ: 'JWT' })
    .setIssuedAt(nowSec)
    .setExpirationTime(expSec)
    .sign(options.secret ?? getJwtSecretBytes());
}

describe('proxy.ts — fast path stateless en /dashboard/:path*', () => {
  let restoreEnv: (() => void) | null = null;

  beforeEach(() => {
    restoreEnv = applyTestEnv();
  });

  afterEach(() => {
    restoreEnv?.();
    restoreEnv = null;
  });

  it('acota el matcher estrictamente a /dashboard/:path* sin interceptar /api/*', () => {
    expect(config.matcher).toEqual(['/dashboard/:path*']);
  });

  it('redirige a /login?reason=auth_required cuando falta la cookie de sesión', async () => {
    const request = new NextRequest('http://127.0.0.1:3000/dashboard');
    const response = await proxy(request);

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'http://127.0.0.1:3000/login?reason=auth_required'
    );
  });

  it('redirige a /login?reason=auth_required con JWT manipulado, expirado o firmado con otro secreto', async () => {
    const expiredJwt = await signCustomJwt(
      { sub: '507f1f77bcf86cd799439011', email: 'a@example.com', jti: 'jti-1' },
      { expOffsetSeconds: -60 }
    );
    const wrongSecretJwt = await signCustomJwt(
      { sub: '507f1f77bcf86cd799439011', email: 'a@example.com', jti: 'jti-2' },
      { secret: new TextEncoder().encode(createEphemeralJwtSecret()) }
    );
    const wrongAlgJwt = await signCustomJwt(
      { sub: '507f1f77bcf86cd799439011', email: 'a@example.com', jti: 'jti-3' },
      { alg: 'HS384' }
    );
    const emptyClaimJwt = await signCustomJwt({
      sub: '   ',
      email: 'a@example.com',
      jti: 'jti-4',
    });

    for (const badToken of [
      'no-es-un-jwt',
      expiredJwt,
      wrongSecretJwt,
      wrongAlgJwt,
      emptyClaimJwt,
    ]) {
      const request = new NextRequest('http://127.0.0.1:3000/dashboard/perfil', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${badToken}` },
      });
      const response = await proxy(request);
      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toBe(
        'http://127.0.0.1:3000/login?reason=auth_required'
      );
    }
  });

  it('permite el paso cuando el JWT HS256 es válido y vigente sin acceder a BD', async () => {
    const validJwt = await signCustomJwt({
      sub: '507f1f77bcf86cd799439011',
      email: 'alumno@example.com',
      jti: 'b'.repeat(64),
    });

    const request = new NextRequest('http://127.0.0.1:3000/dashboard', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${validJwt}` },
    });
    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });
});
