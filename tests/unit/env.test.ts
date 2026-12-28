import { afterEach, describe, expect, it } from 'vitest';
import { getEnv, getJwtSecretBytes, parseEnv, resetEnvCache } from '@/lib/env';
import { applyTestEnv, buildTestEnv } from '@/tests/helpers/test-env';

describe('lib/env.ts — validación fail-fast con Zod v4', () => {
  let restoreEnv: (() => void) | null = null;

  afterEach(() => {
    restoreEnv?.();
    restoreEnv = null;
    resetEnvCache();
  });

  it('parsea correctamente una configuración completa y válida', () => {
    const raw = buildTestEnv({
      APP_URL: 'https://auth.example.com',
      COOKIE_SECURE: 'true',
      SMTP_PORT: '587',
      MAGIC_LINK_TTL_MINUTES: '10',
      SESSION_TTL_HOURS: '12',
      RATE_LIMIT_MAX_EMAIL: '3',
      RATE_LIMIT_MAX_IP: '15',
      RATE_LIMIT_WINDOW_MINUTES: '30',
    });

    const parsed = parseEnv(raw);

    expect(parsed.APP_URL).toBe('https://auth.example.com');
    expect(parsed.COOKIE_SECURE).toBe(true);
    expect(parsed.SMTP_PORT).toBe(587);
    expect(parsed.MAGIC_LINK_TTL_MINUTES).toBe(10);
    expect(parsed.SESSION_TTL_HOURS).toBe(12);
    expect(parsed.RATE_LIMIT_MAX_EMAIL).toBe(3);
    expect(parsed.RATE_LIMIT_MAX_IP).toBe(15);
    expect(parsed.RATE_LIMIT_WINDOW_MINUTES).toBe(30);
  });

  it('falla fail-fast cuando faltan variables obligatorias', () => {
    expect(() => parseEnv({})).toThrow(/Configuración de entorno inválida/);
    expect(() => parseEnv(buildTestEnv({ MONGODB_URI: undefined }))).toThrow(
      /MONGODB_URI/
    );
    expect(() => parseEnv(buildTestEnv({ SMTP_HOST: '' }))).toThrow(/SMTP_HOST/);
  });

  it('rechaza JWT_SECRET menor de 32 bytes UTF-8', () => {
    const shortSecret = 'a'.repeat(31);
    expect(() => parseEnv(buildTestEnv({ JWT_SECRET: shortSecret }))).toThrow(
      /32 bytes/
    );
    expect(() => getJwtSecretBytes({ JWT_SECRET: shortSecret })).toThrow(
      /32 bytes/
    );

    const exact32Bytes = 'k'.repeat(32);
    expect(parseEnv(buildTestEnv({ JWT_SECRET: exact32Bytes })).JWT_SECRET).toBe(
      exact32Bytes
    );
  });

  it('rechaza el placeholder literal de .env.example y variantes changeme', () => {
    const forbiddenSecrets = [
      'reemplaza-este-ejemplo-por-un-secreto-de-al-menos-32-bytes',
      'changeme-this-is-definitely-longer-than-32-bytes',
      'CHANGE_ME_123456789012345678901234567890',
      'replace-me-with-something-over-32-bytes',
      'your-secret-key-with-at-least-32-bytes-here',
      'placeholder-secret-that-looks-long-enough-1234',
    ];

    for (const secret of forbiddenSecrets) {
      expect(() => parseEnv(buildTestEnv({ JWT_SECRET: secret }))).toThrow(
        /JWT_SECRET/
      );
      expect(() => getJwtSecretBytes({ JWT_SECRET: secret })).toThrow(
        /JWT_SECRET/
      );
    }
  });

  it('valida APP_URL estrictamente (HTTP/HTTPS canónico sin barra final ni ruta)', () => {
    expect(() =>
      parseEnv(buildTestEnv({ APP_URL: 'http://127.0.0.1:3000/' }))
    ).toThrow(/APP_URL/);
    expect(() =>
      parseEnv(buildTestEnv({ APP_URL: 'http://127.0.0.1:3000/login' }))
    ).toThrow(/APP_URL/);
    expect(() =>
      parseEnv(buildTestEnv({ APP_URL: 'ftp://127.0.0.1:3000' }))
    ).toThrow(/APP_URL/);
    expect(() => parseEnv(buildTestEnv({ APP_URL: 'no-es-url' }))).toThrow(
      /APP_URL/
    );
  });

  it('parsea COOKIE_SECURE estrictamente como "true" o "false"', () => {
    expect(parseEnv(buildTestEnv({ COOKIE_SECURE: 'false' })).COOKIE_SECURE).toBe(
      false
    );
    expect(parseEnv(buildTestEnv({ COOKIE_SECURE: 'true' })).COOKIE_SECURE).toBe(
      true
    );

    for (const bad of ['1', '0', 'yes', 'TRUE', 'False', '']) {
      expect(() => parseEnv(buildTestEnv({ COOKIE_SECURE: bad }))).toThrow(
        /COOKIE_SECURE/
      );
    }
  });

  it('cachea getEnv() y permite invalidar caché con resetEnvCache()', () => {
    restoreEnv = applyTestEnv({ MAGIC_LINK_TTL_MINUTES: '20' });
    const first = getEnv();
    expect(first.MAGIC_LINK_TTL_MINUTES).toBe(20);

    process.env.MAGIC_LINK_TTL_MINUTES = '30';
    expect(getEnv().MAGIC_LINK_TTL_MINUTES).toBe(20);

    resetEnvCache();
    expect(getEnv().MAGIC_LINK_TTL_MINUTES).toBe(30);
    expect(getJwtSecretBytes().byteLength).toBeGreaterThanOrEqual(32);
  });
});
