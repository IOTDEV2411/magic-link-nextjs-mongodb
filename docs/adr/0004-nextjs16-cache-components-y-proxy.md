# ADR-0004: Next.js 16 `cacheComponents: true`, `<Suspense>` y `proxy.ts` como *fast path*

- **Estado:** Aceptada
- **Fecha:** 2026-12-28

## Contexto

Next.js `16.5.3` introduce cambios relevantes respecto a Next.js 14/15 verificados directamente en `node_modules/next/dist/docs/`:
- `middleware.ts` queda deprecado y se sustituye por `proxy.ts` ejecutando en runtime **Node.js** (no Edge; declarar `runtime` lanza error).
- `cookies()`, `headers()` y `searchParams` son **estrictamente asíncronos** (se eliminó la compatibilidad síncrona).
- `create-next-app@16.5.3` habilita `cacheComponents: true` y `partialPrefetching: true` por defecto en `next.config.ts`. Bajo este modo:
  - `export const dynamic = 'force-dynamic'` deja de estar soportado en Route Handlers y páginas.
  - Leer `cookies()` o `searchParams` en un Server Component fuera de un límite `<Suspense>` provoca error de build.
  - Además, en `node_modules/next/dist/server/web/next-url.js`, `NextRequest` reescribe internamente `127.0.0.1` a `localhost` en `request.url`, lo que rompería la política de origen único (`APP_URL=http://127.0.0.1:3000`) al redirigir desde `proxy.ts`.

## Decisión

1. **Mantener `cacheComponents: true` + `partialPrefetching: true` de forma idiomática:**
   - Las 4 vistas (`/`, `/login`, `/auth/verify`, `/dashboard`) prerenderizan un shell estático sin datos privados y aíslan toda lectura dinámica (`cookies()`, `searchParams`, `getActiveSession()`) en hijos `async` envueltos en `<Suspense>` con fallbacks visuales accesibles (`◐ Partial Prerender`).
   - **Prohibido** usar `'use cache'` sobre datos de sesión o de usuario.
   - Los enlaces sensibles hacia `/dashboard` utilizan `prefetch={false}` para evitar precargas innecesarias de rutas autenticadas.
2. **Route Handlers dinámicos sin `force-dynamic`:**
   - Todos los Route Handlers (`POST /api/auth/*`, `GET /api/auth/me` con `await cookies()`, `GET /api/health` leyendo `request.headers`) compilan como `ƒ (Dynamic)` sin necesitar `.env.local` ni MongoDB durante `npm run build`.
   - Todas las respuestas de autenticación (éxito y error vía `jsonError()`) emiten `Cache-Control: no-store`; `GET /api/auth/me` añade además `Vary: Cookie`.
3. **`proxy.ts` acotado como *fast path* sin sustituir autorización en servidor:**
   - `export const config = { matcher: ['/dashboard/:path*'] }` impide interceptar rutas `/api/*` o activos estáticos.
   - Valida firma y caducidad del JWT (`verifySessionJwt` con `HS256`) sin consultar MongoDB; ante ausencia o fallo, redirige a `/login?reason=auth_required` construyendo la URL sobre `APP_URL` (con fallback a `request.url`) para evitar el salto `127.0.0.1 → localhost`.
   - El Server Component de `/dashboard` y `GET /api/auth/me` validan siempre el estado real de la sesión en `sessions`.

## Consecuencias

- **Positivas:**
  - Aprovecha las capacidades nativas de Next.js 16.5.3 (`◐ Partial Prerender`) y proporciona estados de carga reales (`fn_estados_intermedios_ui`) sin sacrificar seguridad.
  - Evita redirecciones accidentales a `localhost:3000` (detectado y cubierto por `tests/unit/proxy.test.ts`).
  - `/api/auth/me` responde siempre JSON (`401`) y nunca HTML de redirección.
- **Negativas / Trade-offs:**
  - Exige disciplina en el árbol de componentes para no elevar lecturas de `cookies()`/`searchParams` fuera de `<Suspense>` y obliga a recordar el uso de `key` en `/auth/verify` cuando `<Activity>` preserva estado entre navegaciones.
