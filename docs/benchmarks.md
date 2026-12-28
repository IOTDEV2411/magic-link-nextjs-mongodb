# Benchmarks reproducibles — `1.3.50-magic-link`

Justificación cuantitativa de dos decisiones técnicas clave del dominio de autenticación ([ADR-0002](adr/0002-magic-link-hash-consumo-atomico.md)):
1. **Índice único en `magic_link_tokens.tokenHash`** frente a escaneo completo de colección sin índice (`COLLSCAN`).
2. **Consumo atómico en una sola operación `findOneAndUpdate`** bajo carrera concurrente sobre el mismo enlace de un solo uso.

---

## 1. Método y reproducibilidad

- **Script:** `scripts/benchmark-magic-link.mjs` (excluido del bundle de Next.js y de la cobertura de Vitest).
- **Entorno de ejecución:**
  - **Runtime:** Node `v24.18.0` (`win32/x64`, Windows nativo).
  - **Motor MongoDB:** `mongodb-memory-server 12.1.0` (`mongod 8.3.16`) + driver oficial `mongodb 7.10.1` en una base de datos temporal aislada (no toca la BD local `magic_link`).
  - **Duración total de la corrida documentada:** `6.429 s`.
- **Parámetros:**
  - `BENCH_PASSES=2` (dos pasadas completas independientes, en colecciones limpias recién creadas).
  - `BENCH_DOCS=2500` documentos sintéticos por colección (tokens de 32 bytes hasheados con SHA-256).
  - `BENCH_LOOKUPS=300` búsquedas `findOne({ tokenHash })` por colección y pasada (tras 20 consultas de *warmup* para estabilizar JIT y caché del driver).
  - `BENCH_RACE_WAVES=15` olas × `BENCH_RACE_CONCURRENCY=10` invocaciones paralelas (`Promise.all`) sobre el mismo token usando el patrón atómico `findOneAndUpdate({ tokenHash, used: false, expiresAt: { $gt: now } }, { $set: { used: true, usedAt: now } })` + clasificación `findOne` tras `null`.
- **Comando exacto en PowerShell:**

```powershell
node .\scripts\benchmark-magic-link.mjs
```

---

## 2. Resultados medidos (2 pasadas)

### 2.1. Búsqueda por `tokenHash`: índice único (`EXPRESS_IXSCAN`) vs sin índice (`COLLSCAN`)

| Pasada | Estrategia | Plan MongoDB (`explain`) | `docsExamined` | `p50` | `p95` | Media (`avg`) | Mejora relativa (`p50` / `p95`) |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **1** | **Índice único en `tokenHash`** | `EXPRESS_IXSCAN` | `1` | `1.410 ms` | `2.075 ms` | `1.444 ms` | **`2.36x` / `2.59x`** |
| **1** | Sin índice en `tokenHash` | `COLLSCAN` | `2 500` | `3.326 ms` | `5.378 ms` | `3.306 ms` | baseline |
| **2** | **Índice único en `tokenHash`** | `EXPRESS_IXSCAN` | `1` | `0.876 ms` | `1.673 ms` | `0.964 ms` | **`2.89x` / `2.80x`** |
| **2** | Sin índice en `tokenHash` | `COLLSCAN` | `2 500` | `2.534 ms` | `4.675 ms` | `2.641 ms` | baseline |

### 2.2. Carrera concurrente sobre un mismo token (`15 olas × 10 peticiones paralelas = 150 intentos/pasada`)

| Pasada | Olas × Concurrencia | Éxitos (`OK`) | Rechazos esperados (`TOKEN_USED`) | Inconsistencias (`otros`) | Latencia ola `p50` | Latencia ola `p95` |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **1** | `15 × 10` | `15 / 15` | `135 / 135` | `0` | `9.310 ms` | `35.857 ms` |
| **2** | `15 × 10` | `15 / 15` | `135 / 135` | `0` | `7.083 ms` | `10.951 ms` |

---

## 3. Conclusiones

1. **Impacto del índice único en `tokenHash`:** incluso con una colección pequeña de `2 500` documentos, el índice único reduce los documentos examinados de `2 500` a **`1`** (`EXPRESS_IXSCAN`) y acelera la verificación entre **`2.36x` y `2.89x`** en `p50` (y entre **`2.59x` y `2.80x`** en `p95`). Con volúmenes productivos (decenas o cientos de miles de tokens activos), el coste de `COLLSCAN` crece linealmente `O(N)` mientras que la búsqueda indexada permanece `O(log N)`.
2. **Atomicidad sin doble consumo:** en las `30` olas concurrentes acumuladas (`300` peticiones paralelas totales en las dos pasadas), `findOneAndUpdate` concedió exactamente **`1` acceso por token** y clasificó las **`9` peticiones competidoras** como `TOKEN_USED`, con **`0` dobles consumos** y latencias de ola de `7–9 ms` en `p50`.
3. **Estabilidad entre pasadas:** aunque los tiempos absolutos caen de la Pasada 1 a la Pasada 2 por calentamiento de V8 y del proceso `mongod`, la ventaja relativa del índice (`~2.4x–2.9x`) y la invariante de concurrencia (`1 OK / 9 TOKEN_USED`) se mantienen de forma consistente.

---

## 4. Límites de la medición

- **Motor en memoria local sin red:** `mongodb-memory-server` corre en loopback sobre el mismo equipo, sin latencia TCP real ni TLS; en producción con MongoDB remoto se añadirá el RTT de red a todas las operaciones.
- **Conjunto sintético de `2 500` documentos:** suficiente para demostrar el cambio de plan (`COLLSCAN` → `EXPRESS_IXSCAN`) y la mejora relativa sin penalizar el tiempo de ejecución local; en colecciones mayores la brecha a favor del índice será aún más pronunciada.
- **Variabilidad del sistema anfitrión (Windows/antivirus):** la carga en segundo plano del sistema operativo y el análisis en tiempo real en NTFS pueden hacer oscilar los milisegundos absolutos entre corridas independientes (p. ej., en una corrida previa con carga de `next build`/Vitest en paralelo los `p50` absolutos fueron `~2.8–3.2 ms` indexado vs `~6.8–7.4 ms` sin índice, manteniendo igualmente una mejora relativa de `2.12x–2.60x`). Por ello el análisis se apoya en la repetición de pasadas, el plan `explain('executionStats')` y la mejora relativa.
