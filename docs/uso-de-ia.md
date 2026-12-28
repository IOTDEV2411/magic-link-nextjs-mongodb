# Registro de uso de IA — `1.3.50-magic-link`

Registro auditable de cómo se utilizó la asistencia de IA durante el desarrollo de la **TAREA_06** (máster MISEIA), siguiendo un enfoque **spec-first en 6 fases** con aprobación explícita entre fases, verificación real de comandos y revisión crítica de cada borrador.

---

## 1. Herramientas, agentes y flujo de trabajo

- **Entorno:** Windows nativo (`Node v24.18.0`, `npm 11.16.0`, PowerShell, MongoDB `127.0.0.1:27017`, MailHog en Docker `127.0.0.1:1025`/`8025`).
- **Metodología:** desarrollo incremental en 6 fases (Gobernanza → Scaffolding Next.js 16 → Backend/API/`proxy.ts` → UI con estados intermedios → Testing/CI/Benchmark → Documentación y guion de vídeo), deteniéndose al cierre de cada fase para auditoría y aprobación del alumno antes de avanzar.
- **Agentes y modelos utilizados:**

| Fase | Alcance principal | CLI / Agente | Modelo registrado |
| :---: | :--- | :--- | :--- |
| **Fase 1** | Lectura de `README.md` y `..\..\CLAUDE.md`, creación de `AGENTS.md` y cierre de 3 decisiones arquitectónicas | Antigravity CLI `1.6.4` | `gemini-4-neon-xhigh` (Gemini Neon XHigh) |
| **Fase 2** | Scaffolding Next.js `16.5.3` sin `src/`, lectura de `node_modules/next/dist/docs/`, `.gitattributes`, `.gitignore`, `.env.example` y dependencias | Antigravity CLI `1.6.4` | Gemini Neon (XHigh) |
| **Fase 3** | `lib/*`, 5 Route Handlers (`/api/auth/*`, `/api/health`) y `proxy.ts` | Antigravity CLI `1.6.4` | Gemini Neon (XHigh) |
| **Fase 4** | Retoques de cierre de Fase 3 + UI completa (`/`, `/login`, `/auth/verify`, `/dashboard`) con `<Suspense>` y estados intermedios | Antigravity CLI `1.6.4` | Gemini Neon (XHigh) |
| **Fase 5** | `Referrer-Policy: no-referrer`, `vitest.config.ts`, 32 tests (unitarios + integración), cobertura V8 (`93.03%`), `.gitlab-ci.yml` y `scripts/benchmark-magic-link.mjs` | Antigravity CLI `1.6.4` | Gemini Neon (XHigh) |
| **Fase 6** | `README.md`, 5 ADRs en `docs/adr/`, `docs/benchmarks.md`, `docs/uso-de-ia.md`, `docs/guion-video.md` y prueba de mutación manual | Antigravity CLI `1.6.4` | Gemini Neon (XHigh) |

---

## 2. Evolución del prompting (prompt original → prompt mejorado)

- **Prompt inicial genérico (evitado):** pedir «implementa una app de magic link en Next.js con MongoDB y MailHog» suele generar código basado en Next.js 14 (`middleware.ts` Edge, `cookies()` síncrono), `localStorage` para el JWT, consumo automático en `useEffect` (roto con React StrictMode), secretos débiles por defecto y CI con `services: [mongo]` que falla en runners shell sin Docker.
- **Prompt mejorado (spec-first en 6 fases):**
  1. Exigió leer primero `README.md` y `..\..\CLAUDE.md`, prohibió skills de terceros y separó las decisiones abiertas antes de escribir código.
  2. Impulsó la lectura obligatoria de `node_modules/next/dist/docs/` tras `create-next-app@16.5.3` y verificación de tipos reales en `node_modules/` (`mongodb 7.10.1`, `zod 4.6.7`, `nodemailer 11.4.1`, `vitest 4.1.12`).
  3. Acotó cada fase con criterios de salida verificables (`npm run lint`, `npm run typecheck`, `npm run test:coverage`, `npm run build`, `curl.exe` real, `BOM=False` / `CR=0`) y controles de gobernanza (`.env.local` en denylist, sin `git commit`/`git push` automáticos).

---

## 3. Revisión crítica: tabla `Borrador → Cambio → Motivo`

| Área | Borrador / Propuesta inicial | Cambio aplicado | Motivo (evidencia verificada) |
| :--- | :--- | :--- | :--- |
| **Gobernanza y denylist de comandos** | Intentos de reescritura de `npx skills` con `--yes` o consulta de configuración global sin filtro | Endurecimiento de `denylist` por regex, abstención por historial, política de cero skills de terceros y respeto estricto al bloqueo duro en `unsandboxed(...)` (confirmado también en `git config --global --get user.name` y en `.env.local`) | Evitar instalación no autorizada de skills externas y garantizar que ningún comando/secreto protegido sea eludido ni expuesto. |
| **Sesión JWT** | Propuesta inicial de Fase 1: JWT 100 % stateless (`Opción 1A`) o demos iniciales con `localStorage` | Sesión JWT **híbrida revocable**: cookie `ml_session` `httpOnly` + `SameSite=Lax` + `COOKIE_SECURE`, `jose` HS256 con `jti` y colección `sessions` con `jtiHash` SHA-256 + TTL | Mitiga XSS (`httpOnly`) y permite revocación inmediata en servidor al ejecutar `POST /api/auth/logout` ([ADR-0001](adr/0001-sesion-jwt-httponly-revocable.md)). |
| **Validación de `JWT_SECRET`** | Exigir únicamente longitud `>= 32` bytes | Rechazo explícito en `lib/env.ts` del placeholder literal de `.env.example` (58 bytes: `reemplaza-este-ejemplo-por-un-secreto-de-al-menos-32-bytes`) y variantes `changeme` / `replace-me` | El placeholder de ejemplo tiene 58 bytes y habría pasado una comprobación solo por longitud. |
| **Dependencias (`mongodb`, `zod`, `nodemailer`, `vitest`)** | Instalar `mongodb@^6.22.0` + `mongodb-memory-server@^10.4.3`, `@types/nodemailer`, `vitest@^5` o APIs de Zod v3 | `mongodb 7.10.1` + `mongodb-memory-server 12.1.0` (`>=20.19.0`, **0 vulnerabilidades**), `zod 4.6.7` (`z.email()`, `error`, `z.flattenError`), `nodemailer 11.4.1` (tipos propios integrados, sin `@types/nodemailer`), `vitest 4.1.12` | `mongodb 6.22.0` + `mms 10.4.3` arrojaban 3 vulnerabilidades críticas en `npm audit`; `mongodb 8.0.0` exige `node >=22.24.0` (riesgo en `cloudrun`); `@types/nodemailer 8.0.2` quedaba desfasado frente a `nodemailer 11.4.1`. |
| **Next.js `16.5.3` (`cacheComponents`, `typegen`, `AGENTS.md`)** | Usar `export const dynamic = 'force-dynamic'` en Route Handlers y `tsc --noEmit` directo | Mantener `cacheComponents: true` sin `force-dynamic`, envolver lecturas dinámicas en `<Suspense>`, ejecutar `next typegen && tsc --noEmit`, y conservar el bloque `<!-- BEGIN:nextjs-agent-upgrade -->` (+8 líneas) auto-insertado por `next dev` en `AGENTS.md` | En Next.js 16.5.3 con `cacheComponents: true`, `force-dynamic` provoca error de build; `next typegen` genera `PageProps`/`next-env.d.ts` en CI; retirar el bloque autogenerado solo recrea diffs sucios en `next dev`. |
| **Bug detectado en `lib/env.ts` (`APP_URL`)** | `z.url().refine(v => new URL(v)...)` sin `try/catch` | Envolver `new URL(value)` en `try/catch` devolviendo `false` | Detectado por `tests/unit/env.test.ts`: en Zod v4 `.refine()` se ejecuta aunque `z.url()` haya fallado, lanzando `TypeError: Invalid URL` en vez del error estructurado de `APP_URL`. |
| **Bug detectado en `proxy.ts` (`127.0.0.1 → localhost`)** | Redirigir con `new URL('/login?reason=auth_required', request.url)` | Anclar la base de redirección a `APP_URL` (`http://127.0.0.1:3000`) con fallback a `request.url` | Detectado por `tests/unit/proxy.test.ts`: `NextURL` en `node_modules/next/dist/server/web/next-url.js` reescribe `127.0.0.1` a `localhost`, lo que rompería el origen único y dispararía `403 INVALID_ORIGIN` en `POST`. |
| **Rate limit y cabeceras HTTP** | Evaluar email antes que IP; usar defaults de Nodemailer; omitir `Vary` en `/api/auth/me` y verificar `Referrer-Policy` con `curl -I` | Orden **IP → email** + *trust boundary* de `x-forwarded-for`/`x-real-ip` documentado en [ADR-0005](adr/0005-rate-limit-mongodb-y-ci-sin-docker.md); timeouts SMTP `5000`/`5000`/`10000` ms en `lib/email.ts`; `Vary: Cookie` en `/api/auth/me` + `Cache-Control: no-store` confirmado en `jsonError()`; `sub`/`email`/`jti` no vacíos en `verifySessionJwt()`; verificación de `Referrer-Policy: no-referrer` con `GET -D - -o NUL` | Evita que una IP abusiva agote cuota ajena, acota bloqueos SMTP si MailHog cae, impide cacheo cruzado por cookie y evita el falso negativo de `HEAD -I` en `next dev` (que no emitió `Referrer-Policy`). |
| **Fricciones menores de entorno** | Dudas sobre `node_modules/next/dist/docs/` oculto en VS Code, *sticky scroll* en `.gitlab-ci.yml` y aviso `configLoader: 'native'` en `vitest.config.ts` | Comprobado `dist/docs/` vía CLI (solo oculto por filtros del explorador del editor); descartada duplicidad visual en `.gitlab-ci.yml` causada por *sticky scroll*; anotado el aviso de Vite en `vitest.config.ts` como deuda menor opcional | Evita refactorizaciones innecesarias basadas en artefactos visuales del IDE o advertencias informativas sin impacto funcional. |

---

## 4. Prueba de mutación manual (verificación real de eficacia de los tests)

Para comprobar que la suite detecta regresiones críticas de seguridad y no pasa «por accidente», se ejecutó una mutación temporal en `lib/token.ts` dentro de `consumeMagicLinkToken()`:

1. **Mutación aplicada:** se eliminó temporalmente la condición `used: false` del filtro atómico de `magicLinkTokens.findOneAndUpdate(...)` (simulando un fallo de protección frente a reutilización y condiciones de carrera).
2. **Ejecución sobre el código mutado (`npx vitest run tests/integration/token.test.ts`):**
   - **Resultado literal:** `mutation_exit=1` — **2 tests fallaron de inmediato** (`2 failed | 3 passed (5)`):
     - `genera tokens hex de 64 caracteres, persiste solo tokenHash SHA-256 e invalida enlaces previos del mismo email` → `AssertionError: expected { ok: true, ... } to deeply equal { ok: false, reason: 'used' }`.
     - `resuelve una carrera concurrente de 10 verificaciones paralelas con exactamente 1 éxito y 9 TOKEN_USED` → `AssertionError: expected [ { ok: true, ... }, ... ] to have a length of 1 but got 10`.
3. **Reversión y re-verificación:** se restauró `used: false` en `lib/token.ts` y se volvió a ejecutar `npx vitest run tests/integration/token.test.ts`:
   - **Resultado literal:** `revert_exit=0` — **`Test Files 1 passed (1) | Tests 5 passed (5)`** en `6.68 s` (confirmado también en la suite completa `npm run test` con `32/32` en verde).

---

## 5. Evidencias de verificación

- **Análisis estático y tipos:** `npm run lint` (`eslint`, `exit=0`) y `npm run typecheck` (`next typegen && tsc --noEmit`, `exit=0`).
- **Suite automatizada y cobertura V8:** `npm run test:coverage` (`vitest 4.1.12`, 8 archivos, **32/32 tests**, cobertura global **`93.03%` líneas / `93.07%` statements / `85.16%` branches / `95.65%` functions**; dominio `lib/`: **`93.25%` líneas / `93.30%` statements**; artefacto `coverage/cobertura-coverage.xml`).
- **Build de producción y pruebas `curl.exe` reales:** `npm run build` (`exit=0`, 4 páginas `◐ Partial Prerender`, 5 APIs + `Proxy` `ƒ Dynamic`) y ejecución literal de los endpoints contra `next start -H 127.0.0.1 -p 3000` verificando `200`, `307`, `400`, `401`, `403`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` y `Vary: Cookie`.
- **Benchmark cuantitativo:** 2 pasadas independientes ejecutadas con `node .\scripts\benchmark-magic-link.mjs` (documentadas en [docs/benchmarks.md](benchmarks.md)).
