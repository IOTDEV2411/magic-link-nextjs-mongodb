# AGENTS.md — 1.3.50-magic-link (Magic Link)

Guía operativa y arquitectónica para desarrollar la **TAREA_06** del máster MISEIA (CodeCrypto): autenticación sin contraseñas (*passwordless*) mediante *magic link* con Next.js 16 (App Router), TypeScript, Tailwind CSS, `jose` (JWT en cookie `httpOnly`), MongoDB (driver nativo) y Nodemailer + MailHog.

---

## 1. Reglas de trabajo y gobernanza

- **Cero skills de terceros:** NO usar ni instalar ninguna skill externa ni `skills.sh`.
- **Decidir antes de implementar:** analizar, proponer opciones con una recomendación clara y esperar aprobación explícita del alumno antes de pasar de fase. Aprobar una fase no autoriza las siguientes; un punto aplazado no se toca.
- **Control de versiones:** NO ejecutar `git commit` ni `git push` salvo petición expresa del alumno. Los commits llevan autoría del alumno (`simeonvega24@gmail.com`).
- **No tocar ficheros fuera de alcance:** no modificar `..\..\CLAUDE.md`. En `README.md`, preservar intacto el bloque `<!-- BEGIN cc:que-se-valora --> ... <!-- END cc:que-se-valora -->` (solo se retiraría en una eventual copia de portafolio en GitHub).
- **Verificación real:** ejecutar literalmente cada comando antes de documentarlo en `README.md` y usar valores reales en los ejemplos.
- **Contraste con el curso:** cuando el alumno contraste con vídeos o capturas del curso, responder leyendo los ficheros reales del repositorio indicando qué coincide, qué difiere y por qué; registrar cada corrección en `docs/uso-de-ia.md`.
- **Sin diálogos nativos del navegador:** prohibido usar `alert()` / `confirm()` en la UI (Chrome puede bloquearlos sin avisar); usar estados y controles inline en React.

---

## 2. Reglas de Next.js 16 (`create-next-app`)

> **Obligación previa a Fase 2:** inmediatamente después de inicializar el proyecto con `create-next-app` (Next.js 16) y **antes de escribir cualquier archivo de código fuente**, leer la documentación local instalada en `node_modules/next/dist/docs/` (en especial `proxy.ts`, cookies en Route Handlers, `searchParams` asíncrono y APIs de App Router en Next.js 16). No asumir comportamiento heredado de Next.js 14/15.

Al ejecutar `create-next-app` en Fase 2, integrar en esta sección el bloque generado para agentes de Next.js 16:

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

## 3. Entorno de desarrollo (Windows nativo) y CI (GitLab sin Docker)

### Entorno local verificado (2026-12-27)
- **Ruta del repositorio:** `D:\COURSES\CODECRYPTO\MISEIA\TAREAS\TAREA_06\1.3.50-magic-link` (NTFS compartido, `core.filemode=false`, `core.autocrlf=input`, `user.email` local `simeonvega24@gmail.com`).
- **Codificación y saltos de línea:** todos los ficheros de texto en **UTF-8 sin BOM** y **LF** (forzado mediante `.gitattributes` con `* text=auto eol=lf`).
- **Runtime:** Next.js 16 corre en **Windows nativo** (NO dentro de Docker).
  - **Node:** `v24.18.0` | **npm:** `11.16.0` | **Puerto `3000`:** libre.
  - **Shell estándar:** PowerShell. Usar `curl.exe` y `Get-ChildItem -Force` (no asumir bash, `ls -lha` ni encadenamiento `&&` en Windows PowerShell 5.1).
  - **Procesos en segundo plano:** detener `next dev`/`next start` puede dejar Node vivo; verificar con `netstat -ano | findstr :3000` y cerrar con `taskkill /PID <pid> /T /F`.
- **MongoDB nativo:** servicio de Windows en ejecución en `127.0.0.1:27017`.
- **MailHog en Docker Desktop** (engine `29.10.2`), vinculado estrictamente a loopback:
  - SMTP: `127.0.0.1:1025`
  - UI web: `http://127.0.0.1:8025`
- **Origen único:** usar exclusivamente `http://127.0.0.1:3000` en configuración, enlaces del correo, `curl.exe` y navegador (nunca mezclar con `localhost`, para evitar discrepancias de cookies).
- **Secretos y variables de entorno:**
  - `.env.example` commiteado con todas las variables necesarias y valores de ejemplo seguros (sin secretos reales).
  - `.env`, `.env.local` y `.env*.local` ignorados en `.gitignore`.

### CI en GitLab (`gitlab.codecrypto.academy`)
- **Runner:** `tags: [cloudrun]` obligatorio en todos los jobs (sin esa etiqueta el job queda *stuck*).
- **Ejecutor shell sin Docker:** ignora `image:` y `services:`. Hay Node y npm disponibles, y los scripts se ejecutan con `pipefail` (evitar comandos inexistentes dentro de `$(...)`).
- **Diagnóstico inicial obligatorio en CI:** el primer paso del script debe imprimir `node -v`, `npm -v` y `uname -a` para trazabilidad del entorno del runner.
- **Test runner fijado:** **Vitest** con `@vitest/coverage-v8` (reporters `text`, `text-summary`, `cobertura`).
- **MongoDB en tests/CI:** usar `mongodb-memory-server` (con descarga cacheada dentro de `$CI_PROJECT_DIR` vía `MONGOMS_DOWNLOAD_DIR`) para no depender de Docker ni de un servicio externo.
- **Email en tests/CI:** abstraer el envío en `lib/email.ts` para usar `jsonTransport` de Nodemailer en entorno de test (sin necesidad de MailHog en CI).
- **Validaciones en cada push:**
  1. Diagnóstico del runner (`node -v`, `npm -v`, `uname -a`).
  2. ESLint + comprobación de tipos (`tsc --noEmit`).
  3. Tests automatizados con Vitest + reporte de cobertura (`text`, `text-summary`, `cobertura`).
  4. Umbrales objetivo de cobertura: **>60 % en dominio (`lib/`)** y **>40 % global**, reportados en el log de GitLab (`coverage:` regex) y en `README.md`.
  5. Último pipeline en verde antes de entregar.

---

## 4. Arquitectura y estructura prevista

Separación estricta de responsabilidades (`API ≠ lógica de dominio ≠ acceso a datos/infra ≠ presentación`):

```text
app/
  page.tsx                    # Landing (estado sesión anónima/autenticada/cerrada)
  login/page.tsx              # Solicitud de magic link
  auth/verify/page.tsx        # Confirmación explícita del enlace («Confirmar acceso»)
  dashboard/page.tsx          # Zona privada autenticada (Server Component verifica sesión en MongoDB)
  api/
    auth/
      send/route.ts           # Valida Origin/email, aplica rate limit MongoDB, invalida previos, guarda SHA-256 y envía email
      verify/route.ts         # Valida Origin, consume token atómicamente, crea/obtiene usuario, crea sesión en MongoDB y emite JWT httpOnly
      me/route.ts             # Verifica JWT + sesión activa en MongoDB y devuelve el usuario
      logout/route.ts         # Valida Origin, revoca/borra sesión en MongoDB y elimina cookie
    health/route.ts           # Estado de la aplicación + ping real a MongoDB
lib/
  db.ts                       # MongoClient singleton + inicialización de índices (TTL en magic_link_tokens, sessions y rate_limits; únicos)
  token.ts                    # Generación criptográfica, SHA-256, consumo atómico, clasificación de errores y JWT HS256 con jose (jti)
  email.ts                    # Abstracción Nodemailer (SMTP MailHog en dev, jsonTransport en tests)
  rate-limit.ts               # Rate limiting persistido en MongoDB con índice TTL (por email e IP con fallback seguro)
  validation.ts               # Validación de entradas con Zod 4.6.7 (email.trim().toLowerCase(), Origin vs APP_URL) y formato uniforme de errores HTTP
proxy.ts                      # Sustituto de middleware.ts en Next.js 16: matcher /dashboard/:path*, fast path con jwtVerify sin BD
docs/
  adr/                        # Architecture Decision Records (Contexto / Decisión / Consecuencias)
  uso-de-ia.md                # Registro auditable de uso de IA (prompts, cambios y verificaciones)
  benchmarks.md               # Mediciones reproducibles (>=2 pasadas): índice único en tokenHash vs escaneo y/o carrera concurrente
```

*(Estructura sin `src/`, verificada frente a `node_modules/next/dist/docs/` en Fase 2).*

### Flujo principal
1. `POST /api/auth/send` → valida `Origin` frente a `APP_URL`, normaliza `email.trim().toLowerCase()` y aplica rate limit en MongoDB → invalida tokens previos sin usar del mismo email → genera token con `crypto.randomBytes(32)` → guarda **solo el hash SHA-256** en `magic_link_tokens` (`used: false`, `expiresAt` con índice TTL) → construye enlace siempre con `APP_URL` (`http://127.0.0.1:3000/auth/verify?token=...`) y lo envía mediante `lib/email.ts` → responde con mensaje anti-enumeración (nunca devuelve ni loguea el token en claro).
2. El usuario abre `/auth/verify?token=...` → la UI **no** consume el token automáticamente en `useEffect`; muestra el botón **«Confirmar acceso»**.
3. Al confirmar, el cliente invoca `POST /api/auth/verify` → valida `Origin`, hashea el token recibido con SHA-256 → ejecuta un único `findOneAndUpdate` atómico (`used: false`, `expiresAt > now`). Solo si devuelve `null`, ejecuta un `findOne({ tokenHash })` de solo lectura para clasificar el error (`invalid`, `used` o `expired`; tras la purga TTL de ~60 s un token vencido responde `invalid`) → crea/actualiza usuario en MongoDB → registra sesión en colección `sessions` guardando el **hash SHA-256 del `jti`** con índice TTL en `expiresAt` → firma JWT HS256 con `jose` (incluyendo `jti`) y establece cookie `httpOnly`.
4. `proxy.ts` (con `matcher` acotado a `/dashboard/:path*`) intercepta `/dashboard` → **fast path sin BD** verificando firma y caducidad del JWT con `jose` (`jwtVerify`); si falla, redirige a `/login` (sin interceptar `/api/*`). El Server Component de `/dashboard` valida además que el `jti` siga activo en `sessions`.
5. `GET /api/auth/me` verifica JWT y existencia activa de la sesión en `sessions` antes de devolver la identidad autenticada; `POST /api/auth/logout` valida `Origin`, elimina/revoca la sesión en `sessions` y limpia la cookie.

---

## 5. Decisiones técnicas base (invariantes)

1. **Sesión JWT híbrida con revocación server-side (`jose` HS256 en cookie `httpOnly`, nunca `localStorage`):**
   - Aunque una demo inicial en clase mencionara `localStorage`, el JWT se almacena exclusivamente en cookie `httpOnly` para mitigar robo de sesión vía XSS.
   - El JWT HS256 incluye el claim `jti` y se valida contra la colección `sessions` en MongoDB, donde se almacena únicamente el **hash SHA-256 del `jti`** con índice **TTL** en `expiresAt`.
   - **`JWT_SECRET` >= 32 bytes obligatorio (*fail-fast*):** validar la longitud en bytes al iniciar/firmar; nunca arrancar con secretos débiles o valores por defecto inseguros.
   - Opciones de cookie: `httpOnly: true`, `sameSite: 'lax'`, `path: '/'`, y `secure` gobernado por `COOKIE_SECURE` (`false` en `.env.local` sobre HTTP local `127.0.0.1:3000`, `true` en producción HTTPS).
   - Las cookies solo se modifican en Route Handlers (`verify` y `logout`), nunca en Server Components.
   - En `POST /api/auth/logout`, revocar/borrar la sesión correspondiente en `sessions` y limpiar la cookie.
2. **Driver nativo `mongodb` `7.10.1`, consumo atómico y clasificación de errores:**
   - Versión instalada verificada: `mongodb` `7.10.1` (y `zod` `4.6.7` para validación de esquemas y entorno). **Prohibido** leer `result.value` sin `includeResultMetadata: true` (en `mongodb` `7.10.1` `findOneAndUpdate` retorna `WithId<TSchema> | null` directamente).
   - El consumo del magic link ocurre primero en **una única operación atómica `findOneAndUpdate`** con filtro `{ tokenHash, used: false, expiresAt: { $gt: now } }` y actualización `{ $set: { used: true, usedAt: now } }` para eliminar condiciones de carrera en peticiones concurrentes.
   - **Clasificación de error en `/api/auth/verify`:** solo si `findOneAndUpdate` devuelve `null`, ejecutar un `findOne({ tokenHash })` de solo lectura para distinguir `invalid`, `used` y `expired` (nota explícita: tras la purga del hilo TTL de MongoDB cada ~60 s, un token vencido ya purgado responderá `invalid`).
3. **Seguridad del magic link y endurecimiento HTTP:**
   - Entropía criptográfica: `crypto.randomBytes(32)` (256 bits).
   - Persistencia segura: guardar únicamente el hash **SHA-256** del token en `magic_link_tokens` (nunca almacenar, devolver en API ni loguear el token en claro).
   - **Invalidación de tokens previos:** al emitir un nuevo magic link en `/api/auth/send`, invalidar los tokens previos sin usar del mismo email normalizado (`email.trim().toLowerCase()`).
   - **Respuesta anti-enumeración** en `/api/auth/send` y construcción del enlace **siempre** desde `APP_URL=http://127.0.0.1:3000` (prohibido leer cabeceras `Host` o `x-forwarded-host`).
   - **Protección CSRF / Origin:** validar la cabecera `Origin` frente a `APP_URL` en los endpoints `POST` (`/api/auth/send`, `/api/auth/verify`, `/api/auth/logout`).
   - Caducidad doble: índice **TTL** en `expiresAt` (`expireAfterSeconds: 0`) en `magic_link_tokens` para purga automática **más** validación explícita `expiresAt > now` en la consulta (el hilo TTL de MongoDB corre cada ~60 s).
   - **Rate limiting persistido en MongoDB con índice TTL** por email y por IP (con fallback seguro de IP en local), devolviendo `429 Too Many Requests` con cabecera `Retry-After`.
4. **Protección contra React StrictMode y escáneres de correo en `/auth/verify`:**
   - Nunca disparar `POST /api/auth/verify` dentro de `useEffect` al montar la página (evita doble ejecución en React StrictMode y consumo involuntario por pre-fetching de clientes/antispam de correo).
   - Exigir acción explícita del usuario mediante el botón **«Confirmar acceso»**, bloqueado durante la petición en vuelo.
5. **`proxy.ts` en Next.js 16 (fast path) + validación server-side:**
   - **`matcher` acotado estrictamente a `/dashboard/:path*`** (nunca interceptar ni redirigir rutas `/api/*` a HTML).
   - `proxy.ts` actúa como *fast path* sin acceso a BD: verifica firma y caducidad del JWT con `jose` (`jwtVerify`), nunca la mera existencia de la cookie.
   - `/api/auth/me`, `/api/auth/logout` y el Server Component de `/dashboard` validan además que la sesión (`jti` hasheado) siga activa en la colección `sessions` de MongoDB.
6. **Validaciones, normalización y errores HTTP consistentes:**
   - Normalizar siempre el correo con `email.trim().toLowerCase()`.
   - Validar todas las entradas (formato de email, JSON inválido, token faltante o mal formado, `Origin` inválido) devolviendo `400`/`403`/`422` con cuerpo JSON estructurado (`{ error, code }`), `401` en acceso no autenticado, `429` en límite excedido; nunca devolver `500` silenciosos ni filtrar trazas internas.
   - Endpoint extra `GET /api/health` con ping real a MongoDB (`200` si OK, `503` si BD inaccesible). Sin OpenAPI.
7. **Estados intermedios de UI (`fn_estados_intermedios_ui` — SÍ APLICA):**
   Mapear e implementar explícitamente todos los estados en las 4 vistas:
   - **`/` (Landing):** carga inicial de estado de sesión, estado anónimo (CTA a `/login`), estado autenticado (acceso a `/dashboard`), aviso explícito de sesión cerrada (estado vacío/logout).
   - **`/login`:** formulario limpio, validación de email (cliente + respuesta `400` del servidor), estado `loading` enviando enlace, confirmación de envío con acceso a MailHog y opción de reenvío/reintento, error de red/servidor y estado `429` (rate limit con espera).
   - **`/auth/verify`:** estado sin token en URL (error + enlace a `/login`), confirmación explícita con botón «Confirmar acceso», estado `loading` verificando, éxito con redirección a `/dashboard`, y mensajes específicos de error para **token inválido**, **token ya usado** y **token caducado**, todos con botón de **reintento / solicitar nuevo enlace**.
   - **`/dashboard`:** estado `loading` al cargar sesión/usuario, vista autenticada con datos de sesión y botón de cerrar sesión (con estado `loading` y manejo de error/reintento), y estado de sesión expirada/vacía con enlace a `/login`.

---

## 6. Objetivo de rúbrica (`microproyecto-software-v1` v1.1) y documentación

Objetivo de calificación: **9/10 en Funcionalidad** (al cubrir `fn_estados_intermedios_ui` aunque el deploy público quede aplazado) + **10/10 en Calidad** + **10/10 en Documentación** + **10/10 en Vídeo** = **`9,65 → 10/10` ponderado**.

### Entregables obligatorios de documentación y calidad
- **`README.md`:** propósito, diagrama **Mermaid** (flujo principal y flujos de error), instalación, arranque en `http://127.0.0.1:3000`, lista completa de endpoints en orden con comandos `curl.exe` probados (incluidos casos de error `400`/`401`/`429`), comandos de tests y cobertura (con badges/resumen), decisiones clave, enlaces al trío documental e instrucciones de despliegue local verificables (`npm run build` + `npm start` + comprobación con `curl.exe` para `dc_instrucciones_deploy`).
- **`docs/adr/`:** ADRs numerados (`0001-...md`, `0002-...md`, ...) con formato estricto **Contexto / Decisión / Consecuencias**. Incluir explícitamente en Fase 6 el *trust boundary* de `x-forwarded-for` / `x-real-ip` en `lib/rate-limit.ts` al ejecutarse sin un *reverse proxy* de confianza delante (en despliegue real detrás de proxy debe restringirse la lectura solo a proxies confiables o usar el socket remoto).
- **`docs/uso-de-ia.md`:** registro continuo desde Fase 1:
  - Agente de Fase 1: **Antigravity CLI 1.6.4** con **`gemini-4-neon-xhigh`**.
  - Agente de Fases 2–6: **Antigravity CLI 1.6.4** con **Gemini Neon (XHigh)**.
  - Incluir prompt original, prompt mejorado, tabla `borrador → cambio → motivo` (propuestas rechazadas o corregidas) y evidencias de verificación.
- **`docs/benchmarks.md`:** método, ejecución repetida al menos 2 veces, tabla con resultados, conclusión y límites de la medición; medir **índice único en `tokenHash` vs escaneo sin índice** y/o **carrera concurrente sobre el mismo token**.
- **Pruebas de mutación manual antes de entregar:** romper temporalmente una regla crítica en una copia/prueba local y verificar que el test correspondiente falla.

---

## 7. Criterios para el vídeo demo (lecciones TAREA_01..TAREA_05)

- **Duración objetivo:** **6:00–6:45** (nunca >7:30; límite duro de rúbrica: 8:00). Añadir un **+25 %** al tiempo estimado del guion al ensayar.
- **Orden estricto del guion:**
  1. **Problema y objetivo** (≈30 s).
  2. **Diagrama de arquitectura Mermaid** (≈30 s).
  3. **Código a pantalla completa ANTES de la demo** (45–60 s): abrir un único archivo clave (p. ej. `lib/token.ts` con SHA-256 + `findOneAndUpdate` atómico, o `proxy.ts` con `jwtVerify`) y explicar en voz alta el porqué de la decisión técnica.
  4. **Demo interactiva + casos de error** (**topada en 2:30**, terminando antes del minuto 5:00): flujo UI completo (`/login` → MailHog → `/auth/verify` «Confirmar acceso» → `/dashboard` → logout) + al menos dos casos de error anunciados explícitamente en voz alta y dejados visibles unos segundos (p. ej. email inválido `400`, reutilización de magic link ya consumido, acceso sin sesión `401`/redirección). Comandos `curl.exe` preparados en el historial de PowerShell.
  5. **Verificación en vivo** (≈45 s): tests + cobertura en verde, pipeline de GitLab en verde y colección en MongoDB Compass (**refrescada antes de mostrarla**, enseñando `tokenHash` SHA-256 y `used: true`).
  6. **Cierre con diapositivas** (≈40–50 s, fuera del repo): decir literalmente **«qué logré»**, **«qué aprendí»**, **«qué mejoraría»** y **«próximos pasos»**.

---

## 8. Plan de fases y decisiones cerradas

### Fases de trabajo
1. **Fase 1 (completada):** lectura de `README.md` y `..\..\CLAUDE.md`, creación de `AGENTS.md` y cierre de las 3 decisiones arquitectónicas.
2. **Fase 2 (completada):** inicialización con `create-next-app` (Next.js 16.5.3, sin `src/`), integración de `<!-- BEGIN:nextjs-agent-rules -->`, lectura de `node_modules/next/dist/docs/`, `.gitattributes` (LF), `.env.example`, `.gitignore`, instalación de dependencias (`mongodb` 7.10.1, `jose` 6.3.1, `nodemailer` 11.4.1, `zod` 4.6.7, `vitest` 4.1.12, `mongodb-memory-server` 12.1.0) y verificación de `next typegen`, ESLint y `tsc --noEmit`.
3. **Fase 3 (completada):** capa de dominio, persistencia e infraestructura (`lib/env.ts`, `lib/db.ts`, `lib/token.ts`, `lib/email.ts`, `lib/rate-limit.ts`, `lib/validation.ts`), Route Handlers (`/api/auth/*`, `/api/health`) y `proxy.ts`.
4. **Fase 4 (completada):** interfaz de usuario en `/`, `/login`, `/auth/verify` y `/dashboard` con Tailwind CSS v4, `<Suspense>` para `cacheComponents: true` (`◐ Partial Prerender`) y todos los estados intermedios explícitos (`fn_estados_intermedios_ui`).
5. **Fase 5 (completada):** cabecera `Referrer-Policy: no-referrer` en `/auth/verify`, suite de tests con Vitest (`vitest.config.ts`, `@vitest/coverage-v8`, `mongodb-memory-server`, `jsonTransport`, 8 archivos / 32 tests), cobertura (`93.03%` global / `93.25%` en `lib/`), `.gitlab-ci.yml` (`tags: [cloudrun]` con paso diagnóstico `node -v`, `npm -v`, `uname -a`, `cat /etc/os-release || true`) y script reproducible `scripts/benchmark-magic-link.mjs`.
6. **Fase 6 (completada):** documentación (`README.md` preservando `cc:que-se-valora` e indicando despliegue público aplazado, 5 ADRs en `docs/adr/`, `docs/uso-de-ia.md` con prueba de mutación manual verificada y revertida, `docs/benchmarks.md` con 2 pasadas reales y `docs/guion-video.md`). Pendiente únicamente: verificación final de `npm start` por el alumno si desea repetirla, `git commit` / `git push` a GitLab `cloudrun` y grabación del vídeo demo.

### Decisiones cerradas (aprobadas antes de Fase 2)
1. **Modelo de sesión JWT híbrida con revocación server-side:** JWT HS256 firmado con `jose` en cookie `httpOnly` con claim `jti` + colección `sessions` en MongoDB (hash SHA-256 del `jti` + índice TTL en `expiresAt`). `proxy.ts` hace fast path sin BD (`jwtVerify`); `/api/auth/me`, `/api/auth/logout` y el Server Component de `/dashboard` comprueban sesión activa en `sessions`; `logout` revoca en MongoDB y limpia la cookie.
2. **Extras pertinentes aprobados (sin OpenAPI):** `rate limiting` persistido en MongoDB con TTL (fallback de IP seguro en local), `GET /api/health` (ping real a MongoDB), índice TTL en `magic_link_tokens`, hash SHA-256 del token e invalidación de tokens previos sin usar del mismo email al emitir uno nuevo.
3. **Despliegue público:** confirmado **aplazado** (constará explícitamente en `README.md`; con `fn_estados_intermedios_ui` cubierto se alcanza `9,65 → 10/10` ponderado).

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
