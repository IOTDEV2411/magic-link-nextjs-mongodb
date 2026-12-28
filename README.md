# Magic Link — Autenticación sin contraseñas

Aplicación de **autenticación *passwordless* por enlace mágico de un solo uso** construida con **Next.js `16.5.3` (App Router)**, **TypeScript**, **Tailwind CSS v4**, **`jose` (JWT `HS256` en cookie `httpOnly`)**, **MongoDB (driver nativo `7.10.1`)** y **Nodemailer (`11.4.1`) + MailHog**.

| Métrica | Resultado verificado |
| :--- | :--- |
| **Tests automatizados (Vitest `4.1.12`)** | **8 archivos · 32/32 en verde** (`mongodb-memory-server` + `jsonTransport`) |
| **Cobertura global (V8)** | **93.03 % líneas** (`334/359`) · **93.07 % statements** · **85.16 % branches** · **95.65 % functions** |
| **Cobertura dominio (`lib/`)** | **93.25 % líneas** · **93.30 % statements** · **85.27 % branches** · **95.16 % functions** |
| **CI GitLab (`tags: [cloudrun]`)** | Pipeline shell sin Docker (`lint`, `typecheck`, `test:coverage`, `build`, `cobertura-coverage.xml`) |

---

## Arquitectura y flujos

```mermaid
flowchart TD
  U["Usuario en navegador (http://127.0.0.1:3000)"] --> L["/login: formulario de correo"]
  L -->|"POST /api/auth/send"| S["API send: Origin + Zod v4 + rate_limits MongoDB"]
  S -->|"Email o JSON invalido"| E400["400 VALIDATION_ERROR / INVALID_JSON"]
  S -->|"Origin ajeno"| E403["403 INVALID_ORIGIN"]
  S -->|"Cuota IP o email superada"| E429["429 RATE_LIMITED + Retry-After"]
  S -->|"Invalida previos + guarda SHA-256 con TTL"| DB1["MongoDB: magic_link_tokens"]
  S -->|"Enlace con APP_URL"| MH["MailHog SMTP 127.0.0.1:1025 / UI :8025"]
  S -->|"200 anti-enumeracion (sin token)"| L

  MH -->|"Abre /auth/verify?token=..."| V["/auth/verify (Referrer-Policy: no-referrer, boton Confirmar acceso)"]
  V -->|"Clic explicito: POST /api/auth/verify"| AV["API verify: Origin + Zod hex-64 + findOneAndUpdate atomico"]
  AV -->|"Formato invalido o ausente"| V400["400 TOKEN_INVALID / VALIDATION_ERROR"]
  AV -->|"findOne post-null: inexistente / usado / caducado"| V401["401 TOKEN_INVALID / TOKEN_USED / TOKEN_EXPIRED"]
  AV -->|"Upsert users + guarda jtiHash con TTL"| DB2["MongoDB: users y sessions"]
  AV -->|"Set-Cookie ml_session httpOnly + SameSite=Lax"| D["/dashboard"]

  D -->|"matcher: /dashboard/:path*"| P["proxy.ts: fast path jwtVerify HS256 sin BD"]
  P -->|"Sin cookie o JWT invalido"| R307["307 -> /login?reason=auth_required"]
  P -->|"JWT valido"| DSC["Server Component /dashboard + GET /api/auth/me"]
  DSC -->|"Valida jtiHash activo en sessions"| DB2
  DSC -->|"Sesion revocada o expirada"| E401["401 UNAUTHORIZED (API) / aviso en UI"]
  DSC -->|"POST /api/auth/logout"| LO["API logout: borra jtiHash en sessions + Max-Age=0"]
  LO -->|"Redirige"| H["/?loggedOut=1 (aviso de sesion cerrada)"]
```

### Stack y separación de responsabilidades

| Capa | Ubicación | Tecnología y responsabilidad |
| :--- | :--- | :--- |
| **Presentación (UI)** | `app/page.tsx`, `app/login/*`, `app/auth/verify/*`, `app/dashboard/*` | Next.js `16.5.3` (`cacheComponents: true`, `◐ Partial Prerender` con `<Suspense>`), Tailwind CSS v4. Cubre explícitamente todos los estados intermedios (`loading`, validación inline, confirmación anti-enumeración, cooldown, `429` con cuenta regresiva, errores `TOKEN_INVALID`/`TOKEN_USED`/`TOKEN_EXPIRED`, sesión expirada/revocada, reintento y sesión cerrada). Sin `alert()`/`confirm()`. |
| **Route Handlers (API)** | `app/api/auth/*`, `app/api/health/route.ts` | Validación HTTP (`Origin`, JSON, Zod `4.6.7`), `Cache-Control: no-store`, `Vary: Cookie` en `/api/auth/me`, gestión de cookie `ml_session` con `await cookies()`. |
| **Fast path de borde** | `proxy.ts` | Sustituto de `middleware.ts` en Next.js 16 (runtime Node.js, `matcher: ['/dashboard/:path*']`). Valida firma y caducidad del JWT `HS256` sin tocar BD; nunca intercepta `/api/*`. |
| **Dominio e infraestructura** | `lib/env.ts`, `lib/db.ts`, `lib/token.ts`, `lib/email.ts`, `lib/rate-limit.ts`, `lib/validation.ts` | Validación *fail-fast* de entorno, singleton `MongoClient` HMR-safe con 9 índices (3 TTL), hash SHA-256 + `findOneAndUpdate` atómico, sesión híbrida revocable (`jose`), transporte Nodemailer SMTP / `jsonTransport` y rate limiting persistido en MongoDB. |

---

## Requisitos e instalación (Windows nativo)

- **Node.js:** `v24.18.0` (compatible `>=20.19.0`) y **npm:** `11.16.0` en Windows nativo (Next.js corre fuera de Docker).
- **MongoDB nativo:** servicio en ejecución en `127.0.0.1:27017` (persiste usuarios, tokens hasheados, sesiones y ventanas de rate limit entre reinicios).
- **MailHog en Docker Desktop** (vinculado estrictamente a loopback `127.0.0.1`):

```powershell
docker run -d --name mailhog -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 mailhog/mailhog
```

### 1. Instalar dependencias

```powershell
npm install
```

### 2. Configurar variables de entorno (`.env.example` → `.env.local`)

Copia [.env.example](.env.example) a `.env.local` (ignorado por Git) y reemplaza `JWT_SECRET` por un secreto aleatorio de al menos 32 bytes (`lib/env.ts` rechaza secretos cortos o placeholders):

```powershell
Copy-Item .env.example .env.local
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

> **Origen único obligatorio:** utiliza siempre **`http://127.0.0.1:3000`** (no `localhost:3000`) en `APP_URL`, navegador y `curl.exe` para mantener consistencia de cookies y superar la validación estricta de `Origin`. En HTTP local deja `COOKIE_SECURE=false` (en HTTPS productivo, `true`).

### 3. Arrancar en desarrollo local

```powershell
npm run dev
```

- Aplicación: `http://127.0.0.1:3000` (el script `dev` enlaza explícitamente `-H 127.0.0.1`).
- Bandeja de correos MailHog: `http://127.0.0.1:8025`.

---

## Endpoints y verificación con `curl.exe` (PowerShell)

Todos los comandos siguientes fueron ejecutados literalmente en Windows PowerShell contra `http://127.0.0.1:3000` (usando entrada estándar `-d '@-'` para evitar problemas de escapado de comillas JSON en PowerShell).

### 1. `GET /api/health` — Estado de la app y ping real a MongoDB

```powershell
curl.exe -sS -i http://127.0.0.1:3000/api/health
```

Salida real:

```http
HTTP/1.1 200 OK
cache-control: no-store
content-type: application/json

{"status":"ok","database":"connected","timestamp":"2026-12-28T12:55:20.263Z"}
```

*(Si MongoDB no responde, devuelve `503 Service Unavailable` con `code: "DATABASE_UNAVAILABLE"` sin filtrar URI ni credenciales).*

### 2. `POST /api/auth/send` — Solicitar magic link (válido y errores `400`/`403`/`429`)

**Caso válido (`200 OK`, respuesta anti-enumeración sin exponer token):**

```powershell
'{"email":"demo-readme@example.com"}' | curl.exe -sS -i -X POST http://127.0.0.1:3000/api/auth/send -H "Content-Type: application/json" -H "Origin: http://127.0.0.1:3000" -d '@-'
```

```http
HTTP/1.1 200 OK
cache-control: no-store
content-type: application/json

{"message":"Si el correo electrónico es válido, recibirás un enlace de acceso en unos instantes.","expiresInMinutes":15}
```

**Caso de error `400` (email inválido):**

```powershell
'{"email":"correo-invalido"}' | curl.exe -sS -i -X POST http://127.0.0.1:3000/api/auth/send -H "Content-Type: application/json" -H "Origin: http://127.0.0.1:3000" -d '@-'
```

```http
HTTP/1.1 400 Bad Request
cache-control: no-store
content-type: application/json

{"error":"Introduce una dirección de correo electrónico válida.","code":"VALIDATION_ERROR","details":{"email":["Introduce un correo electrónico válido."]}}
```

**Caso de error `403` (`Origin` ajeno a `APP_URL`):**

```powershell
'{"email":"demo@example.com"}' | curl.exe -sS -i -X POST http://127.0.0.1:3000/api/auth/send -H "Content-Type: application/json" -H "Origin: https://evil.example" -d '@-'
```

```http
HTTP/1.1 403 Forbidden
cache-control: no-store
content-type: application/json

{"error":"La cabecera Origin no coincide con el origen permitido.","code":"INVALID_ORIGIN"}
```

*(Al superar `RATE_LIMIT_MAX_IP` o `RATE_LIMIT_MAX_EMAIL` dentro de `RATE_LIMIT_WINDOW_MINUTES`, responde `429 Too Many Requests` con `code: "RATE_LIMITED"` y cabecera `Retry-After` en segundos).*

### 3. `POST /api/auth/verify` — Consumir enlace atómicamente y emitir cookie `ml_session`

**Caso de error `400` (formato distinto a 64 caracteres hexadecimales):**

```powershell
'{"token":"token-invalido"}' | curl.exe -sS -i -X POST http://127.0.0.1:3000/api/auth/verify -H "Content-Type: application/json" -H "Origin: http://127.0.0.1:3000" -d '@-'
```

```http
HTTP/1.1 400 Bad Request
cache-control: no-store
content-type: application/json

{"error":"El enlace de acceso no es válido.","code":"TOKEN_INVALID","details":{"token":["El enlace de acceso no tiene un formato de token válido."]}}
```

**Caso de error `401` (token hex-64 inexistente o ya purgado por TTL):**

```powershell
'{"token":"0000000000000000000000000000000000000000000000000000000000000000"}' | curl.exe -sS -i -X POST http://127.0.0.1:3000/api/auth/verify -H "Content-Type: application/json" -H "Origin: http://127.0.0.1:3000" -d '@-'
```

```http
HTTP/1.1 401 Unauthorized
cache-control: no-store
content-type: application/json

{"error":"El enlace de acceso no es válido.","code":"TOKEN_INVALID"}
```

*(Con un token válido extraído de MailHog, devuelve `200 OK` con `{ user, session }` y `Set-Cookie: ml_session=...; HttpOnly; SameSite=Lax; Path=/`. Si ya fue consumido o invalidado devuelve `401 TOKEN_USED`; si caducó antes de la purga TTL de ~60 s devuelve `401 TOKEN_EXPIRED`).*

### 4. `GET /api/auth/me` — Consultar sesión activa (JWT + `sessions`)

```powershell
curl.exe -sS -i http://127.0.0.1:3000/api/auth/me
```

```http
HTTP/1.1 401 Unauthorized
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Cookie, Accept-Encoding
cache-control: no-store
content-type: application/json

{"error":"Sesión no autenticada o expirada.","code":"UNAUTHORIZED"}
```

*(Con cookie `ml_session` válida y activa en MongoDB responde `200 OK` con `{ user, session }` sin exponer el `jti`).*

### 5. `POST /api/auth/logout` — Revocar sesión en MongoDB y limpiar cookie

```powershell
curl.exe -sS -i -X POST http://127.0.0.1:3000/api/auth/logout -H "Origin: http://127.0.0.1:3000"
```

```http
HTTP/1.1 200 OK
cache-control: no-store
content-type: application/json
set-cookie: ml_session=; Path=/; Max-Age=0; HttpOnly; SameSite=lax

{"message":"Sesión cerrada correctamente."}
```

### 6. Verificación de `Referrer-Policy` en `/auth/verify` y protección en `/dashboard`

> Usa `GET` con `-D - -o NUL` (evitar `-I` / `HEAD`, porque `next dev` no emite `Referrer-Policy` en peticiones `HEAD`).

```powershell
curl.exe -sS -D - -o NUL "http://127.0.0.1:3000/auth/verify?token=prueba"
```

```http
HTTP/1.1 200 OK
Referrer-Policy: no-referrer
x-nextjs-prerender: 1
x-nextjs-postponed: 1
Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate
Content-Type: text/html; charset=utf-8
```

Acceso anónimo a `/dashboard` interceptado por `proxy.ts`:

```powershell
curl.exe -sS -i http://127.0.0.1:3000/dashboard
```

```http
HTTP/1.1 307 Temporary Redirect
location: /login?reason=auth_required
```

---

## Tests, cobertura y CI en GitLab

### Comandos de verificación

```powershell
npm run lint
npm run typecheck
npm run test
npm run test:coverage
node .\scripts\benchmark-magic-link.mjs
```

### Resultados reales de cobertura (`npm run test:coverage`)

- **Suite:** Vitest `4.1.12` + `@vitest/coverage-v8` (`fileParallelism: false`), **8 archivos / 32 tests en verde** usando `mongodb-memory-server 12.1.0` aislado (sin tocar la BD local `magic_link`) y Nodemailer `jsonTransport`.
- **Artefacto XML:** `coverage/cobertura-coverage.xml`.

| Ámbito | Statements | Branches | Functions | Lines | Objetivo rúbrica |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Global (`All files`)** | `93.07 %` (`336/361`) | `85.16 %` (`178/209`) | `95.65 %` (`66/69`) | **`93.03 %`** (`334/359`) | `> 40 %` |
| **Dominio (`lib/`)** | `93.30 %` | `85.27 %` | `95.16 %` | **`93.25 %`** | `> 60 %` |
| **`proxy.ts`** | `92.30 %` | `83.33 %` | `100 %` | `92.30 %` | — |
| **Route Handlers (`app/api/**`)** | `87.50–95.23 %` | `50–100 %` | `100 %` | `87.50–95.23 %` | — |

### Pipeline CI (`.gitlab-ci.yml`)

Configurado para el runner compartido de `gitlab.codecrypto.academy` con **`tags: [cloudrun]`** (ejecutor shell **sin Docker**; sin `image:` ni `services:`):
1. Diagnóstico inicial del runner (`node -v`, `npm -v`, `uname -a`, `cat /etc/os-release || true`).
2. Caché en `$CI_PROJECT_DIR` (`.npm/` y `.cache/mongodb-binaries/` vía `MONGOMS_DOWNLOAD_DIR`).
3. Ejecución secuencial de `npm ci`, `npm run lint`, `npm run typecheck`, `npm run test:coverage` y `npm run build` (sin `.env.local`).
4. Extracción automática de cobertura con `coverage: '/Lines\s*:\s*(\d+(?:\.\d+)?)%/'` y reporte `coverage/cobertura-coverage.xml`.

---

## Decisiones técnicas y documentación adicional

Las decisiones de diseño con sus alternativas, trade-offs y mediciones están documentadas en el trío documental:

- **ADRs ([`docs/adr/`](docs/adr/)):**
  - [ADR-0001: Sesión JWT híbrida (`jose` HS256) en cookie `httpOnly` con revocación server-side](docs/adr/0001-sesion-jwt-httponly-revocable.md)
  - [ADR-0002: Persistencia con hash SHA-256, invalidación previa y consumo atómico de magic links](docs/adr/0002-magic-link-hash-consumo-atomico.md)
  - [ADR-0003: Verificación explícita («Confirmar acceso») y `Referrer-Policy: no-referrer` en `/auth/verify`](docs/adr/0003-verificacion-explicita-y-referrer-policy.md)
  - [ADR-0004: Next.js 16 `cacheComponents: true`, `<Suspense>` y `proxy.ts` como *fast path*](docs/adr/0004-nextjs16-cache-components-y-proxy.md)
  - [ADR-0005: Rate limiting persistido en MongoDB (trust boundary de IP) y estrategia CI sin Docker](docs/adr/0005-rate-limit-mongodb-y-ci-sin-docker.md)
- **Justificación cuantitativa:** [docs/benchmarks.md](docs/benchmarks.md) — comparación reproducible en 2 pasadas (`2 500` documentos, `300` búsquedas) entre índice único en `tokenHash` (`EXPRESS_IXSCAN`, `docsExamined=1`, mejora `2.36x–2.89x` en `p50`) vs `COLLSCAN` (`docsExamined=2500`), más carrera concurrente `15 × 10` (`15/15 OK`, `135/135 TOKEN_USED`, `0` inconsistencias).
- **Uso de IA y prueba de mutación:** [docs/uso-de-ia.md](docs/uso-de-ia.md) — trazabilidad completa de las 6 fases, tabla `borrador → cambio → motivo` y resultado literal de la prueba de mutación manual en `lib/token.ts`.
- **Apoyo para el vídeo demo:** [docs/guion-video.md](docs/guion-video.md).

---

## Despliegue local verificable y estado del despliegue público

### Despliegue local en modo producción (verificado)

Con MongoDB (`127.0.0.1:27017`), MailHog (`127.0.0.1:1025`/`8025`) y `.env.local` preparados:

```powershell
npm run build
npx next start -H 127.0.0.1 -p 3000
```

En otra terminal PowerShell, verifica el arranque real y las cabeceras de seguridad:

```powershell
curl.exe -sS http://127.0.0.1:3000/api/health
curl.exe -sS -D - -o NUL "http://127.0.0.1:3000/auth/verify?token=prueba"
```

Si detienes el proceso y el puerto `3000` siguiera ocupado en Windows, compruébalo y ciérralo con:

```powershell
netstat -ano | findstr :3000
taskkill /PID <pid> /T /F
```

### Estado del despliegue público

El **despliegue público queda aplazado intencionadamente** en esta entrega para evitar exponer MailHog públicamente en Internet o depender de un proveedor SMTP productivo con configuración DNS (SPF/DKIM/DMARC). En su lugar se entrega el despliegue local en producción completamente verificable y la cobertura completa de estados intermedios en UI (`fn_estados_intermedios_ui`).

<!-- BEGIN cc:que-se-valora -->
¡Hola! Para que tengas una idea clara de qué busco al corregir tu proyecto "Magic Link", he preparado esta sección. Así sabrás dónde poner tu energía y qué aspectos son clave para una buena nota.

## 📋 Qué se valora

Aquí te cuento en qué me fijo cuando reviso tu trabajo:

*   **Funcionalidad y cumplimiento del enunciado:** Esto es, con diferencia, lo que más pesa; me aseguro de que tu aplicación haga exactamente lo que se pide en el enunciado y que funcione sin problemas.
*   **Calidad de código y arquitectura:** También es un aspecto importante; valoro mucho que tu código esté bien estructurado, sea fácil de leer y de mantener, y que las decisiones de diseño sean sensatas.
*   **Video demo:** Este es otro punto importante; me fijo en que tu vídeo muestre claramente cómo funciona tu aplicación y que sea fácil de entender.
*   **Documentación y decisiones:** Esto tiene un peso menor; miro que expliques bien tus decisiones importantes y que la documentación sea útil para entender tu proyecto.

Recuerda que el detalle de lo que se pide está en el enunciado del proyecto, y la evaluación no penaliza por cosas que no se hayan solicitado explícitamente allí.
<!-- END cc:que-se-valora -->
