# ADR-0003: Verificación explícita («Confirmar acceso») y `Referrer-Policy: no-referrer` en `/auth/verify`

- **Estado:** Aceptada
- **Fecha:** 2026-12-27

## Contexto

Cuando el usuario abre `/auth/verify?token=...` desde su cliente de correo, existen dos problemas muy frecuentes en producción y desarrollo:
1. **Consumo involuntario del token:** en desarrollo, React StrictMode monta los efectos dos veces (`useEffect` se dispara dos veces seguidas), por lo que un auto-consumo al cargar provocaría que la segunda llamada fallara con `TOKEN_USED`. Además, numerosos clientes de correo, pasarelas antispam y navegadores realizan peticiones `GET` previas (*link prefetching* / escaneo de seguridad) sobre los enlaces entrantes, quemando el token antes de que el usuario haga clic.
2. **Fuga del parámetro `?token=...` en `Referer`:** al viajar el token en la *query string* de `/auth/verify?token=...`, cualquier navegación o recurso saliente desde esa página podría enviar la URL completa en la cabecera HTTP `Referer`.

## Decisión

1. **Prohibido auto-consumir en `useEffect`:** la página `/auth/verify` (`app/auth/verify/page.tsx` y `app/auth/verify/verify-client.tsx`) lee `searchParams` en servidor dentro de `<Suspense>` y renderiza un estado de confirmación explícita con el botón **«Confirmar acceso»**. Solo un clic explícito del usuario dispara `POST /api/auth/verify` (bloqueando el botón durante la petición en vuelo y enviando el token en el cuerpo JSON).
2. **Política estricta `Referrer-Policy: no-referrer` en `/auth/verify`:** configurada en `next.config.ts` mediante `async headers()` para `source: '/auth/verify'`, garantizando que el navegador no envíe la cabecera `Referer` desde esta ruta.
3. **Verificación mediante `GET` (no `HEAD -I`):** al comprobar la cabecera en desarrollo local (`next dev`), `curl.exe -I` (`HEAD`) no devolvió `Referrer-Policy`, mientras que una petición `GET` (`curl.exe -sS -D - -o NUL "http://127.0.0.1:3000/auth/verify?token=prueba"`) sí devolvió `HTTP/1.1 200 OK`, `Referrer-Policy: no-referrer` y `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate`. Tanto la documentación como los scripts de verificación usan explícitamente `GET -D - -o NUL`.

## Consecuencias

- **Positivas:**
  - Inmunidad completa ante doble montaje de React StrictMode y frente a escáneres corporativos de correo que solo hacen `GET` sin ejecutar interacción humana.
  - Impide que `?token=...` se filtre a terceros o a otras rutas vía `Referer`.
  - Mantiene todos los estados intermedios visibles y testeables en la UI (`sin token`, `listo`, `verificando`, `éxito`, `TOKEN_INVALID`, `TOKEN_USED`, `TOKEN_EXPIRED` y error transitorio con reintento).
- **Negativas / Trade-offs:**
  - Requiere un clic adicional del usuario tras abrir el correo (coste UX mínimo y ampliamente estándar en autenticación *passwordless* moderna).
  - La URL con `?token=...` sigue quedando registrada en el historial local del navegador mientras la página esté abierta (posible mejora futura: limpiar la query con `window.history.replaceState` tras leer el token o usar un flujo con código corto adicional).
