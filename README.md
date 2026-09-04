# 🔑 Magic Link — Autenticación sin contraseñas

## 🎯 Objetivo del proyecto

Implementar desde cero la **autenticación por magic link**: el usuario escribe su email, recibe un enlace de un solo uso y entra sin contraseña. Es el proyecto de referencia del mecanismo de auth que reutilizan casi todos los SaaS del curso (mailing, facturación, cursos, lotería, subastas...).

Con este proyecto el alumno aprende:

- El flujo completo de un **login passwordless**: token de un solo uso → email → verificación → sesión.
- A firmar y verificar **JWT con `jose`** y a guardarlos en cookies `httpOnly`.
- A enviar emails con **Nodemailer** contra **MailHog** en desarrollo.
- A proteger rutas con **`proxy.ts`** (el sustituto de `middleware.ts` en Next.js 16).

## 🏗️ Arquitectura

```
1. POST /api/auth/send        ──► genera token, lo guarda en MongoDB
                                  y envía el enlace por email (MailHog)
2. Usuario abre el enlace     ──► /auth/verify?token=...
3. POST /api/auth/verify      ──► valida el token (no usado, no caducado),
                                  firma un JWT y lo deja en cookie httpOnly
4. /dashboard                 ──► proxy.ts comprueba la cookie en cada petición
```

| Capa | Tecnología |
|------|------------|
| Frontend | Next.js 16 (App Router) + TypeScript + Tailwind |
| Tokens de sesión | JWT con `jose`, cookie `httpOnly` |
| Persistencia | MongoDB (driver nativo) — usuarios y tokens |
| Email | Nodemailer → MailHog (SMTP localhost:1025) |

### Estructura de carpetas

```
app/
  page.tsx                    # Landing
  login/page.tsx              # Formulario de email
  auth/verify/page.tsx        # Página que consume el token del enlace
  dashboard/page.tsx          # Zona privada
  api/auth/send/route.ts      # Genera y envía el magic link
  api/auth/verify/route.ts    # Valida el token y crea la sesión
  api/auth/me/route.ts        # Devuelve el usuario de la sesión
  api/auth/logout/route.ts    # Borra la cookie
lib/
  db.ts                       # MongoClient singleton
  token.ts                    # Generación/validación de tokens y JWT
  email.ts                    # Envío del enlace con Nodemailer
proxy.ts                      # Protege /dashboard
```

## ⚙️ Funcionalidades

- **Solicitar acceso**: formulario de email → enlace de un solo uso al correo.
- **Verificación**: el enlace caduca y solo funciona una vez.
- **Sesión persistente**: JWT en cookie httpOnly, endpoint `/api/auth/me`.
- **Logout** y protección automática de la zona privada.

## 💡 Solución

1. **El token del email no es la sesión**: es un valor aleatorio guardado en MongoDB con `expiresAt` y `used`. Al verificarlo se marca como usado y *entonces* se emite el JWT de sesión. Separar ambas cosas evita que un enlace reenviado o interceptado sirva dos veces.
2. **Cookie `httpOnly`**: el JavaScript del navegador no puede leer el JWT, lo que neutraliza el robo de sesión por XSS.
3. **La verificación se hace en un Route Handler**, no en un Server Component: en Next.js 16 las cookies solo pueden modificarse en Route Handlers o Server Actions.
4. **MailHog** hace de servidor SMTP de mentira: captura el correo y lo muestra en `localhost:8025`, sin enviar nada real.

## 🚀 Cómo ejecutar

1. Arranca MongoDB local y MailHog:

```bash
docker run -d -p 1025:1025 -p 8025:8025 mailhog/mailhog
```

2. Crea `.env.local` con `MONGODB_URI=mongodb://localhost:27017`, `JWT_SECRET=...` y la config SMTP (`localhost:1025`).
3. Instala y arranca:

```bash
npm install
npm run dev
```

4. Pide el enlace en [http://localhost:3000/login](http://localhost:3000/login) y ábrelo desde [http://localhost:8025](http://localhost:8025).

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
