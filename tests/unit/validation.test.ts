import { describe, expect, it } from 'vitest';
import {
  emailSchema,
  flattenZodFieldErrors,
  hexTokenSchema,
  jsonError,
  normalizeEmail,
  parseJsonBody,
  sendMagicLinkSchema,
  validateOrigin,
  verifyTokenSchema,
} from '@/lib/validation';

describe('lib/validation.ts — esquemas Zod v4, errores JSON y Origin', () => {
  it('normaliza email con trim().toLowerCase() y rechaza correos inválidos', () => {
    expect(normalizeEmail('  Alumno.Test@Ejemplo.COM  ')).toBe(
      'alumno.test@ejemplo.com'
    );

    const ok = sendMagicLinkSchema.safeParse({
      email: '  Usuario+Demo@Magic-Link.LOCAL  ',
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.email).toBe('usuario+demo@magic-link.local');
    }

    const invalidInputs = ['', '   ', 'sin-arroba', 'a@', '@b.com', 'a@b', `${'a'.repeat(250)}@x.co`];
    for (const bad of invalidInputs) {
      const result = emailSchema.safeParse(bad);
      expect(result.success).toBe(false);
    }

    const badObj = sendMagicLinkSchema.safeParse({ email: 'invalido' });
    expect(badObj.success).toBe(false);
    if (!badObj.success) {
      const flattened = flattenZodFieldErrors(badObj.error);
      expect(flattened.email?.length).toBeGreaterThan(0);
    }
  });

  it('valida formato hex de 64 caracteres para tokens y normaliza a minúsculas', () => {
    const upperHex64 = 'ABCDEF0123456789'.repeat(4);
    const parsed = verifyTokenSchema.safeParse({ token: `  ${upperHex64}  ` });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.token).toBe(upperHex64.toLowerCase());
    }

    expect(hexTokenSchema.safeParse('a'.repeat(63)).success).toBe(false);
    expect(hexTokenSchema.safeParse('a'.repeat(65)).success).toBe(false);
    expect(hexTokenSchema.safeParse('g'.repeat(64)).success).toBe(false);
    expect(hexTokenSchema.safeParse('').success).toBe(false);
  });

  it('parsea JSON válido y rechaza payloads mal formados o no-objeto con 400 + no-store', async () => {
    const validReq = new Request('http://127.0.0.1:3000/api/auth/send', {
      method: 'POST',
      body: JSON.stringify({ email: 'a@b.com' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const okResult = await parseJsonBody(validReq);
    expect(okResult.ok).toBe(true);

    for (const rawBody of ['{roto', '[]', '"texto"', 'null']) {
      const badReq = new Request('http://127.0.0.1:3000/api/auth/send', {
        method: 'POST',
        body: rawBody,
      });
      const res = await parseJsonBody(badReq);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.response.status).toBe(400);
        expect(res.response.headers.get('Cache-Control')).toBe('no-store');
        const body = await res.response.json();
        expect(body.code).toBe('INVALID_JSON');
      }
    }
  });

  it('valida Origin estrictamente frente a APP_URL y contempla curl.exe sin cabeceras de navegador', () => {
    const appUrl = 'http://127.0.0.1:3000';
    const makeReq = (headers: Record<string, string> = {}) =>
      new Request(`${appUrl}/api/auth/send`, { method: 'POST', headers });

    // Coincidente
    expect(validateOrigin(makeReq({ Origin: appUrl }), appUrl).ok).toBe(true);

    // Rechazos por Origin distinto / nulo / mezcla localhost
    expect(
      validateOrigin(makeReq({ Origin: 'https://evil.example' }), appUrl).ok
    ).toBe(false);
    expect(validateOrigin(makeReq({ Origin: 'null' }), appUrl).ok).toBe(false);
    expect(
      validateOrigin(makeReq({ Origin: 'http://localhost:3000' }), appUrl).ok
    ).toBe(false);

    // Sin Origin + Sec-Fetch-Site
    expect(
      validateOrigin(makeReq({ 'Sec-Fetch-Site': 'cross-site' }), appUrl).ok
    ).toBe(false);
    expect(
      validateOrigin(makeReq({ 'Sec-Fetch-Site': 'same-origin' }), appUrl).ok
    ).toBe(true);

    // Sin Origin + Referer
    expect(
      validateOrigin(makeReq({ Referer: 'https://evil.example/form' }), appUrl).ok
    ).toBe(false);
    expect(
      validateOrigin(makeReq({ Referer: 'url-invalida' }), appUrl).ok
    ).toBe(false);
    expect(
      validateOrigin(makeReq({ Referer: `${appUrl}/login` }), appUrl).ok
    ).toBe(true);

    // Las 3 cabeceras ausentes (curl.exe local / cliente CLI)
    expect(validateOrigin(makeReq({}), appUrl).ok).toBe(true);
  });

  it('jsonError incluye Cache-Control: no-store, estructura uniforme y cabeceras adicionales', async () => {
    const response = jsonError(429, 'RATE_LIMITED', 'Demasiadas peticiones.', {
      headers: { 'Retry-After': '45' },
      extra: { retryAfterSeconds: 45 },
    });

    expect(response.status).toBe(429);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Retry-After')).toBe('45');

    const body = await response.json();
    expect(body).toEqual({
      error: 'Demasiadas peticiones.',
      code: 'RATE_LIMITED',
      retryAfterSeconds: 45,
    });
  });
});
