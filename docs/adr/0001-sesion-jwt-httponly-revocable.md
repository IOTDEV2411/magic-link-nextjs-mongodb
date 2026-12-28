# ADR-0001: Sesión JWT híbrida (`jose` HS256) en cookie `httpOnly` con revocación server-side

- **Estado:** Aceptada
- **Fecha:** 2026-12-27

## Contexto

La aplicación implementa autenticación sin contraseñas (*magic link*) en Next.js 16 (App Router). Una vez verificado el enlace de un solo uso, se requiere mantener la sesión autenticada entre peticiones tanto para la zona privada (`/dashboard`) como para los endpoints de API (`/api/auth/me`, `/api/auth/logout`).

Al evaluar alternativas surgieron dos riesgos habituales en demos iniciales:
1. Guardar el JWT en `localStorage` lo expone a robo directo ante cualquier vulnerabilidad XSS.
2. Usar un JWT 100 % *stateless* impide invalidar una sesión de forma real al hacer *logout*: aunque el navegador borre la cookie, una copia previa del token seguiría siendo válida hasta alcanzar `exp`.

## Decisión

Adoptar un **modelo de sesión JWT híbrida con revocación server-side**:

1. **Almacenamiento exclusivo en cookie `httpOnly` (`ml_session`):** nunca en `localStorage`. Opciones explícitas: `httpOnly: true`, `sameSite: 'lax'`, `path: '/'`, `maxAge` derivado de `SESSION_TTL_HOURS`, y `secure` gobernado por la variable booleana estricta `COOKIE_SECURE` (`false` en HTTP local `127.0.0.1:3000`, `true` en producción HTTPS). Las cookies solo se escriben o limpian en Route Handlers (`verify` y `logout`), nunca en Server Components.
2. **Firma HS256 con `jose` y `JWT_SECRET` fail-fast:** los tokens incluyen `sub`, `email`, `jti`, `iat` y `exp`, verificados fijando explícitamente `algorithms: ['HS256']` y exigiendo que `sub`, `email` y `jti` sean strings no vacíos. `lib/env.ts` valida *fail-fast* que `JWT_SECRET` tenga al menos 32 bytes UTF-8 y rechaza placeholders como el valor de `.env.example` o variantes `changeme`.
3. **Revocación server-side en MongoDB (`sessions`):** cada sesión genera un `jti` aleatorio de 256 bits (`crypto.randomBytes(32)`) y persiste únicamente su hash SHA-256 (`jtiHash`, con índice único) junto a `userId` y `expiresAt` (con índice TTL `expireAfterSeconds: 0`).
4. **Doble verificación:** `proxy.ts` valida firma y caducidad sin tocar BD (*fast path*), mientras que `GET /api/auth/me`, `POST /api/auth/logout` y el Server Component de `/dashboard` comprueban que el `jtiHash` siga activo en `sessions`. Al hacer `POST /api/auth/logout`, se elimina el registro en `sessions` y se limpia la cookie (`Max-Age=0`).

## Consecuencias

- **Positivas:**
  - Mitiga robo de sesión por XSS al impedir lectura de la cookie desde JavaScript del navegador.
  - Garantiza revocación inmediata en *logout* o cierre forzoso: reinyectar un JWT antiguo devuelve `401 UNAUTHORIZED` de inmediato.
  - Si se filtrara la colección `sessions`, el atacante solo vería hashes SHA-256 de `jti` y no los tokens JWT firmados.
  - La limpieza de sesiones expiradas es automática gracias al índice TTL en `expiresAt`.
- **Negativas / Trade-offs:**
  - Añade una consulta indexada por `jtiHash` a MongoDB en `/api/auth/me` y en la carga de `/dashboard` frente a un esquema puramente *stateless*.
  - En `proxy.ts` (sin acceso a BD), una sesión recién revocada cuya cookie no haya sido borrada aún supera el *fast path* y es detenida inmediatamente por el Server Component de `/dashboard` (mostrando el estado de sesión expirada/revocada).
