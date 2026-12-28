import { z } from 'zod';

const LITERAL_PLACEHOLDER_SECRET =
  'reemplaza-este-ejemplo-por-un-secreto-de-al-menos-32-bytes';

const INSECURE_SECRET_PATTERNS = [
  /changeme/i,
  /change[-_]?me/i,
  /reemplaza[-_]?este/i,
  /replace[-_]?me/i,
  /^your[-_]?secret/i,
  /^placeholder/i,
  /^example[-_]?secret/i,
  /^default[-_]?secret/i,
];

function parsePositiveInt(name: string, min: number, max: number) {
  return z
    .string({ error: `${name} es obligatorio.` })
    .trim()
    .regex(/^\d+$/, { error: `${name} debe ser un entero positivo.` })
    .transform((value) => Number.parseInt(value, 10))
    .refine((value) => Number.isSafeInteger(value) && value >= min && value <= max, {
      error: `${name} debe estar entre ${min} y ${max}.`,
    });
}

export const jwtSecretSchema = z
  .string({ error: 'JWT_SECRET es obligatorio.' })
  .refine((value) => Buffer.byteLength(value, 'utf8') >= 32, {
    error: 'JWT_SECRET debe tener al menos 32 bytes en UTF-8.',
  })
  .refine((value) => value.trim() !== LITERAL_PLACEHOLDER_SECRET, {
    error: 'JWT_SECRET no puede usar el valor placeholder de .env.example.',
  })
  .refine(
    (value) => !INSECURE_SECRET_PATTERNS.some((pattern) => pattern.test(value.trim())),
    {
      error: 'JWT_SECRET contiene un patrón de secreto inseguro o de ejemplo.',
    }
  );

const appUrlSchema = z
  .string({ error: 'APP_URL es obligatorio.' })
  .trim()
  .refine((value) => !value.endsWith('/'), {
    error: 'APP_URL no debe terminar con barra final (/).',
  })
  .pipe(z.url({ error: 'APP_URL debe ser una URL válida.' }))
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return (
          (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
          parsed.pathname === '/' &&
          parsed.search === '' &&
          parsed.hash === '' &&
          parsed.origin === value
        );
      } catch {
        return false;
      }
    },
    {
      error:
        'APP_URL debe ser un origen HTTP/HTTPS canónico sin ruta ni barra final (p. ej. http://127.0.0.1:3000).',
    }
  );

const envSchema = z.object({
  APP_URL: appUrlSchema,
  MONGODB_URI: z
    .string({ error: 'MONGODB_URI es obligatorio.' })
    .trim()
    .refine(
      (value) =>
        value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
      {
        error: 'MONGODB_URI debe comenzar por mongodb:// o mongodb+srv://.',
      }
    ),
  MONGODB_DB: z
    .string({ error: 'MONGODB_DB es obligatorio.' })
    .trim()
    .min(1, { error: 'MONGODB_DB no puede estar vacío.' }),
  JWT_SECRET: jwtSecretSchema,
  COOKIE_SECURE: z
    .enum(['true', 'false'], {
      error: 'COOKIE_SECURE debe ser exactamente "true" o "false".',
    })
    .transform((value) => value === 'true'),
  SMTP_HOST: z
    .string({ error: 'SMTP_HOST es obligatorio.' })
    .trim()
    .min(1, { error: 'SMTP_HOST no puede estar vacío.' }),
  SMTP_PORT: parsePositiveInt('SMTP_PORT', 1, 65535),
  SMTP_FROM: z
    .string({ error: 'SMTP_FROM es obligatorio.' })
    .trim()
    .pipe(z.email({ error: 'SMTP_FROM debe ser una dirección de correo válida.' })),
  MAGIC_LINK_TTL_MINUTES: parsePositiveInt('MAGIC_LINK_TTL_MINUTES', 1, 1440),
  SESSION_TTL_HOURS: parsePositiveInt('SESSION_TTL_HOURS', 1, 720),
  RATE_LIMIT_MAX_EMAIL: parsePositiveInt('RATE_LIMIT_MAX_EMAIL', 1, 1000),
  RATE_LIMIT_MAX_IP: parsePositiveInt('RATE_LIMIT_MAX_IP', 1, 10000),
  RATE_LIMIT_WINDOW_MINUTES: parsePositiveInt('RATE_LIMIT_WINDOW_MINUTES', 1, 1440),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function parseEnv(
  source: Record<string, string | undefined> = process.env
): AppEnv {
  const result = envSchema.safeParse({
    APP_URL: source.APP_URL,
    MONGODB_URI: source.MONGODB_URI,
    MONGODB_DB: source.MONGODB_DB,
    JWT_SECRET: source.JWT_SECRET,
    COOKIE_SECURE: source.COOKIE_SECURE,
    SMTP_HOST: source.SMTP_HOST,
    SMTP_PORT: source.SMTP_PORT,
    SMTP_FROM: source.SMTP_FROM,
    MAGIC_LINK_TTL_MINUTES: source.MAGIC_LINK_TTL_MINUTES,
    SESSION_TTL_HOURS: source.SESSION_TTL_HOURS,
    RATE_LIMIT_MAX_EMAIL: source.RATE_LIMIT_MAX_EMAIL,
    RATE_LIMIT_MAX_IP: source.RATE_LIMIT_MAX_IP,
    RATE_LIMIT_WINDOW_MINUTES: source.RATE_LIMIT_WINDOW_MINUTES,
  });

  if (!result.success) {
    const flattened = z.flattenError(result.error);
    const details = Object.entries(flattened.fieldErrors)
      .map(([key, messages]) => `${key}: ${(messages ?? []).join('; ')}`)
      .join(' | ');
    throw new Error(`Configuración de entorno inválida: ${details}`);
  }

  return result.data;
}

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function getJwtSecretBytes(
  source: Record<string, string | undefined> = process.env
): Uint8Array {
  if (source === process.env && cachedEnv) {
    return new TextEncoder().encode(cachedEnv.JWT_SECRET);
  }
  const parsed = jwtSecretSchema.safeParse(source.JWT_SECRET);
  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => issue.message).join('; ');
    throw new Error(`Configuración inválida de JWT_SECRET: ${message}`);
  }
  return new TextEncoder().encode(parsed.data);
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
