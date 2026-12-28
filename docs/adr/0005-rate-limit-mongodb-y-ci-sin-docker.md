# ADR-0005: Rate limiting persistido en MongoDB (trust boundary de IP) y estrategia CI sin Docker

- **Estado:** Aceptada
- **Fecha:** 2026-12-28

## Contexto

Se necesitan dos piezas críticas de robustez y calidad:
1. **Protección contra abuso en `POST /api/auth/send`:** un límite en memoria (`Map`) se pierde al reiniciar el proceso y no escala entre réplicas. Además, en entornos sin un *reverse proxy* de confianza delante, confiar ingenuamente en `x-forwarded-for` permite falsificar la IP de origen.
2. **Integración continua en GitLab (`gitlab.codecrypto.academy`):** el runner compartido `tags: [cloudrun]` usa ejecutor **shell sin Docker** (ignora `image:` y `services:` y falla ante comandos inexistentes en subshells por `pipefail`), por lo que el pipeline no puede levantar contenedores de MongoDB ni de MailHog.

## Decisión

1. **Rate limiting atómico en MongoDB (`lib/rate-limit.ts`):**
   - Ventana fija persistida en la colección `rate_limits` con clave única `{scope}:{id}:{windowIndex}` (`idx_rate_limits_key_unique`) e índice TTL `expireAfterSeconds: 0` en `expiresAt`.
   - Incremento atómico vía `findOneAndUpdate(..., { $inc: { count: 1 }, $setOnInsert: ... }, { upsert: true, returnDocument: 'after' })` con reintento único ante colisión inicial `E11000`.
   - **Orden de evaluación IP → email:** se comprueba primero la cuota de IP y luego la de email para que una IP abusiva no agote la cuota del correo de un tercero. Al exceder el límite se responde `429 RATE_LIMITED` con cabecera `Retry-After`.
   - **Extracción de IP y *trust boundary*:** `extractClientIp()` valida direcciones con `node:net` `isIP()`, priorizando `x-real-ip`, luego la última IP válida en `x-forwarded-for` y cayendo a `'local'` si no hay cabecera válida. **Límite de confianza (*trust boundary*):** cuando la app corre directamente expuesta sin un *reverse proxy* confiable delante (o en desarrollo local), un cliente puede falsificar `x-real-ip` o `x-forwarded-for`; por tanto, en un despliegue productivo real detrás de Nginx/Traefik/Cloudflare debe restringirse la confianza en esas cabeceras únicamente a proxies autorizados (que sobrescriban/añadan la IP del cliente en el borde) o derivar la IP del socket remoto.
2. **Estrategia CI sin Docker (`.gitlab-ci.yml`):**
   - Un único stage `verify` con `tags: [cloudrun]`, paso diagnóstico inicial (`node -v`, `npm -v`, `uname -a`, `cat /etc/os-release || true`), y ejecución de `npm ci`, `npm run lint`, `npm run typecheck`, `npm run test:coverage` y `npm run build`.
   - **MongoDB en tests y CI:** `mongodb-memory-server 12.1.0` aislado (nunca toca la BD local `magic_link`) con descarga cacheada en `$CI_PROJECT_DIR/.cache/mongodb-binaries` (vía `MONGOMS_DOWNLOAD_DIR`) y caché `.npm/` asociada a `package-lock.json`.
   - **Email en tests y CI:** abstracción `lib/email.ts` con `jsonTransport: true` de Nodemailer (sin necesidad de MailHog en CI) y timeouts SMTP explícitos (`5000`/`5000`/`10000` ms) en desarrollo.
   - **Vitest secuencial (`fileParallelism: false`) + cobertura V8:** evita arrancar múltiples procesos `mongod` en paralelo, reporta `text`, `text-summary` y `cobertura` (`coverage/cobertura-coverage.xml`) y captura el porcentaje con `coverage: '/Lines\s*:\s*(\d+(?:\.\d+)?)%/'`.

## Consecuencias

- **Positivas:**
  - El rate limiting sobrevive a reinicios del servidor Next.js, purga sus ventanas vencidas automáticamente por TTL y protege la cuota individual de cada email frente a inundaciones desde una misma IP.
  - El pipeline de GitLab es 100 % autocontenido en el runner shell `cloudrun`, sin depender de Docker ni de secretos externos en `.env.local` (los tests generan un `JWT_SECRET` efímero aleatorio en memoria).
  - La cobertura alcanza `93.03 %` global de líneas y `93.25 %` en `lib/`, muy por encima de los umbrales de la rúbrica (`>40 %` global / `>60 %` dominio).
- **Negativas / Trade-offs:**
  - La ventana fija permite ráfagas breves en el cambio de minuto de ventana frente a una ventana deslizante (*sliding window*), asumido como compromiso adecuado por simplicidad y atomicidad en una sola operación MongoDB.
  - Mientras no exista un *reverse proxy* de confianza delante, la defensa por email y la validación estricta de `Origin` actúan como segunda barrera frente a *spoofing* de cabeceras IP.
  - La primera ejecución en un runner sin caché descarga el binario de `mongod` (~80 MB); las ejecuciones posteriores reutilizan `.cache/mongodb-binaries/`.
