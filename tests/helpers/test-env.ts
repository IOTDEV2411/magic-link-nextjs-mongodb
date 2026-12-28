import { randomBytes } from 'node:crypto';
import { resetEnvCache } from '@/lib/env';

const ENV_KEYS = [
  'APP_URL',
  'MONGODB_URI',
  'MONGODB_DB',
  'JWT_SECRET',
  'COOKIE_SECURE',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_FROM',
  'MAGIC_LINK_TTL_MINUTES',
  'SESSION_TTL_HOURS',
  'RATE_LIMIT_MAX_EMAIL',
  'RATE_LIMIT_MAX_IP',
  'RATE_LIMIT_WINDOW_MINUTES',
  'EMAIL_TRANSPORT',
] as const;

export type TestEnvOverrides = Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>;

export function createEphemeralJwtSecret(): string {
  return randomBytes(32).toString('hex');
}

export function buildTestEnv(
  overrides: TestEnvOverrides = {}
): Record<string, string | undefined> {
  return {
    APP_URL: 'http://127.0.0.1:3000',
    MONGODB_URI: 'mongodb://127.0.0.1:27017',
    MONGODB_DB: 'magic_link_unit_test',
    JWT_SECRET: createEphemeralJwtSecret(),
    COOKIE_SECURE: 'false',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '1025',
    SMTP_FROM: 'no-reply@magic-link.local',
    MAGIC_LINK_TTL_MINUTES: '15',
    SESSION_TTL_HOURS: '24',
    RATE_LIMIT_MAX_EMAIL: '5',
    RATE_LIMIT_MAX_IP: '20',
    RATE_LIMIT_WINDOW_MINUTES: '15',
    EMAIL_TRANSPORT: 'json',
    ...overrides,
  };
}

export function applyTestEnv(overrides: TestEnvOverrides = {}): () => void {
  const previous = new Map<string, string | undefined>();
  const nextValues = buildTestEnv(overrides);

  for (const key of ENV_KEYS) {
    previous.set(key, process.env[key]);
    const val = nextValues[key];
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
  resetEnvCache();

  return () => {
    for (const key of ENV_KEYS) {
      const prev = previous.get(key);
      if (prev === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev;
      }
    }
    resetEnvCache();
  };
}
