# ADR-0002: Persistencia con hash SHA-256, invalidación previa y consumo atómico de magic links

- **Estado:** Aceptada
- **Fecha:** 2026-12-27

## Contexto

Un *magic link* equivale temporalmente a una credencial de acceso: quien posea el enlace antes de su caducidad puede autenticarse como el titular del correo. Un diseño ingenuo (leer el token en claro de BD, comprobar `if (!doc.used)` en memoria y luego ejecutar `updateOne`) introduce tres problemas críticos:
1. **Exposición en base de datos o logs:** almacenar o loguear el token en claro permite secuestrar sesiones si se compromete una copia de seguridad o un log.
2. **Condición de carrera (*TOCTOU*):** dos peticiones concurrentes con el mismo token pueden leer `used: false` antes de que ninguna lo marque como usado, emitiendo dos sesiones con un enlace de un solo uso.
3. **Enlaces obsoletos acumulativos:** si un usuario solicita varios enlaces seguidos, mantener activos los anteriores amplía la ventana de ataque.

## Decisión

Implementar el ciclo de vida de tokens en `lib/token.ts` sobre `mongodb 7.10.1` con las siguientes invariantes:

1. **Entropía y almacenamiento solo por hash:** cada token se genera con `crypto.randomBytes(32).toString('hex')` (256 bits, 64 caracteres hexadecimales). En la colección `magic_link_tokens` se guarda únicamente `tokenHash = sha256(rawToken)` con índice único (`idx_magic_tokens_hash_unique`); el token en claro nunca se almacena en MongoDB, nunca se devuelve en la API y nunca se escribe en `console.*`.
2. **Invalidación de tokens previos:** antes de insertar un nuevo enlace para un email normalizado (`email.trim().toLowerCase()`), se marcan como `used: true` (con marca `invalidatedAt`) todos los enlaces previos sin usar de ese mismo correo (`idx_magic_tokens_email_used`).
3. **Consumo atómico en una única operación `findOneAndUpdate`:**
   `findOneAndUpdate({ tokenHash, used: false, expiresAt: { $gt: now } }, { $set: { used: true, usedAt: now } }, { returnDocument: 'after' })`. En `mongodb 7.10.1` esta llamada retorna directamente `WithId<MagicLinkTokenDocument> | null` (prohibido leer `result.value`).
4. **Clasificación de error solo tras `null`:** únicamente cuando `findOneAndUpdate` devuelve `null`, se ejecuta un `findOne({ tokenHash })` de solo lectura para distinguir `TOKEN_INVALID` (inexistente), `TOKEN_USED` (ya consumido o invalidado) y `TOKEN_EXPIRED` (caducado).
5. **Caducidad doble (negocio + TTL):** además de validar `expiresAt > now` en el filtro atómico, se crea un índice TTL (`expireAfterSeconds: 0`) en `expiresAt` para purga automática.

## Consecuencias

- **Positivas:**
  - Elimina condiciones de carrera: bajo 10 peticiones simultáneas sobre el mismo enlace (`Promise.all`), exactamente 1 tiene éxito y las 9 restantes reciben `TOKEN_USED` (verificado en tests de integración, benchmark y prueba de mutación manual).
  - Un volcado de la colección `magic_link_tokens` no permite reconstruir enlaces válidos (hash SHA-256 de secreto de 256 bits).
  - La búsqueda por índice único examina 1 único documento (`EXPRESS_IXSCAN`) en lugar de escanear la colección completa (`COLLSCAN`), con mejoras de 2.36x–2.89x medidas en `docs/benchmarks.md`.
- **Negativas / Trade-offs:**
  - El hilo TTL en segundo plano de MongoDB corre aproximadamente cada 60 segundos; una vez purgado un token caducado, el `findOne` posterior devuelve `null` y el endpoint responde `TOKEN_INVALID` en lugar de `TOKEN_EXPIRED`. Este comportamiento se documenta explícitamente en la UI y en el README.
  - Exige una segunda consulta de solo lectura únicamente en el camino de error (`null`), sin afectar la atomicidad ni la latencia del camino feliz.
