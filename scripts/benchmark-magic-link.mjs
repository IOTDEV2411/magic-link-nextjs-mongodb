import { createHash, randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';

const PASSES = Number.parseInt(process.env.BENCH_PASSES ?? '2', 10);
const DOC_COUNT = Number.parseInt(process.env.BENCH_DOCS ?? '2500', 10);
const LOOKUP_COUNT = Number.parseInt(process.env.BENCH_LOOKUPS ?? '300', 10);
const RACE_WAVES = Number.parseInt(process.env.BENCH_RACE_WAVES ?? '15', 10);
const RACE_CONCURRENCY = Number.parseInt(
  process.env.BENCH_RACE_CONCURRENCY ?? '10',
  10
);

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function percentile(sortedValues, p) {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1)
  );
  return sortedValues[idx];
}

function summarizeMs(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    avg: sum / sorted.length,
  };
}

function fmt(ms) {
  return `${ms.toFixed(3)} ms`;
}

async function measureLookups(collection, sampleHashes) {
  // Warmup mínimo para estabilizar JIT y caché del driver
  for (let i = 0; i < Math.min(20, sampleHashes.length); i += 1) {
    await collection.findOne({ tokenHash: sampleHashes[i] });
  }

  const samples = [];
  for (const tokenHash of sampleHashes) {
    const start = performance.now();
    const doc = await collection.findOne({ tokenHash });
    const elapsed = performance.now() - start;
    if (!doc) {
      throw new Error('Documento esperado no encontrado durante el benchmark.');
    }
    samples.push(elapsed);
  }

  const explain = await collection
    .find({ tokenHash: sampleHashes[0] })
    .explain('executionStats');
  const stage =
    explain?.queryPlanner?.winningPlan?.inputStage?.stage ??
    explain?.queryPlanner?.winningPlan?.stage ??
    'UNKNOWN';
  const docsExamined = explain?.executionStats?.totalDocsExamined ?? -1;

  return {
    ...summarizeMs(samples),
    stage,
    docsExamined,
  };
}

async function consumeAtomically(collection, rawToken) {
  const now = new Date();
  const tokenHash = sha256(rawToken);
  const consumed = await collection.findOneAndUpdate(
    { tokenHash, used: false, expiresAt: { $gt: now } },
    { $set: { used: true, usedAt: now } },
    { returnDocument: 'after' }
  );
  if (consumed) {
    return 'OK';
  }
  const existing = await collection.findOne({ tokenHash });
  if (!existing) return 'TOKEN_INVALID';
  if (existing.used) return 'TOKEN_USED';
  if (existing.expiresAt <= now) return 'TOKEN_EXPIRED';
  return 'TOKEN_INVALID';
}

async function runPass(db, passNumber) {
  const suffix = `p${passNumber}_${randomBytes(3).toString('hex')}`;
  const indexedCol = db.collection(`bench_indexed_${suffix}`);
  const unindexedCol = db.collection(`bench_unindexed_${suffix}`);
  const raceCol = db.collection(`bench_race_${suffix}`);

  await indexedCol.createIndex(
    { tokenHash: 1 },
    { unique: true, name: 'idx_bench_token_hash_unique' }
  );
  await raceCol.createIndex(
    { tokenHash: 1 },
    { unique: true, name: 'idx_bench_race_hash_unique' }
  );

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60_000);
  const docs = [];
  for (let i = 0; i < DOC_COUNT; i += 1) {
    const raw = randomBytes(32).toString('hex');
    docs.push({
      email: `user${i}@example.com`,
      tokenHash: sha256(raw),
      used: false,
      createdAt: now,
      expiresAt,
    });
  }

  await indexedCol.insertMany(docs);
  await unindexedCol.insertMany(docs);

  const step = Math.max(1, Math.floor(DOC_COUNT / LOOKUP_COUNT));
  const sampleHashes = [];
  for (let i = 0; i < LOOKUP_COUNT; i += 1) {
    sampleHashes.push(docs[(i * step) % DOC_COUNT].tokenHash);
  }

  const indexedStats = await measureLookups(indexedCol, sampleHashes);
  const unindexedStats = await measureLookups(unindexedCol, sampleHashes);

  // Carrera concurrente sobre el mismo token (W olas x C peticiones paralelas)
  const waveLatencies = [];
  let totalSuccess = 0;
  let totalTokenUsed = 0;
  let totalOther = 0;

  for (let wave = 0; wave < RACE_WAVES; wave += 1) {
    const rawToken = randomBytes(32).toString('hex');
    await raceCol.insertOne({
      email: `race${wave}@example.com`,
      tokenHash: sha256(rawToken),
      used: false,
      createdAt: now,
      expiresAt,
    });

    const start = performance.now();
    const outcomes = await Promise.all(
      Array.from({ length: RACE_CONCURRENCY }, () =>
        consumeAtomically(raceCol, rawToken)
      )
    );
    waveLatencies.push(performance.now() - start);

    const okCount = outcomes.filter((o) => o === 'OK').length;
    const usedCount = outcomes.filter((o) => o === 'TOKEN_USED').length;
    const otherCount = outcomes.length - okCount - usedCount;
    if (okCount !== 1 || usedCount !== RACE_CONCURRENCY - 1 || otherCount !== 0) {
      throw new Error(
        `Invariante de carrera roto en ola ${wave}: OK=${okCount}, TOKEN_USED=${usedCount}, OTHER=${otherCount}`
      );
    }
    totalSuccess += okCount;
    totalTokenUsed += usedCount;
    totalOther += otherCount;
  }

  const raceStats = summarizeMs(waveLatencies);

  await Promise.all([
    indexedCol.drop(),
    unindexedCol.drop(),
    raceCol.drop(),
  ]);

  return {
    passNumber,
    indexedStats,
    unindexedStats,
    speedupP50: unindexedStats.p50 / Math.max(indexedStats.p50, 0.0001),
    speedupP95: unindexedStats.p95 / Math.max(indexedStats.p95, 0.0001),
    raceStats,
    totalSuccess,
    totalTokenUsed,
    totalOther,
  };
}

async function main() {
  const mongod = await MongoMemoryServer.create();
  const client = new MongoClient(mongod.getUri());

  try {
    await client.connect();
    const db = client.db(`magic_link_bench_${randomBytes(3).toString('hex')}`);

    console.log('=== Benchmark Magic Link (mongodb-memory-server aislado) ===');
    console.log(
      `Parámetros: pasadas=${PASSES}, docs=${DOC_COUNT}, lookups=${LOOKUP_COUNT}, olas_carrera=${RACE_WAVES}x${RACE_CONCURRENCY}`
    );
    console.log(`Runtime: Node ${process.version} (${process.platform}/${process.arch})`);
    console.log('');

    for (let pass = 1; pass <= PASSES; pass += 1) {
      const result = await runPass(db, pass);
      console.log(`--- Pasada ${result.passNumber} ---`);
      console.log(
        `  Índice único (tokenHash) [${result.indexedStats.stage}, docsExamined=${result.indexedStats.docsExamined}]: p50=${fmt(result.indexedStats.p50)} | p95=${fmt(result.indexedStats.p95)} | avg=${fmt(result.indexedStats.avg)}`
      );
      console.log(
        `  Sin índice   (tokenHash) [${result.unindexedStats.stage}, docsExamined=${result.unindexedStats.docsExamined}]: p50=${fmt(result.unindexedStats.p50)} | p95=${fmt(result.unindexedStats.p95)} | avg=${fmt(result.unindexedStats.avg)}`
      );
      console.log(
        `  Mejora relativa: p50=${result.speedupP50.toFixed(2)}x | p95=${result.speedupP95.toFixed(2)}x`
      );
      console.log(
        `  Carrera concurrente (${RACE_WAVES} olas x ${RACE_CONCURRENCY}): OK=${result.totalSuccess}/${RACE_WAVES}, TOKEN_USED=${result.totalTokenUsed}/${RACE_WAVES * (RACE_CONCURRENCY - 1)}, otros=${result.totalOther} | ola p50=${fmt(result.raceStats.p50)} | p95=${fmt(result.raceStats.p95)}`
      );
      console.log('');
    }
  } finally {
    await client.close();
    await mongod.stop();
  }
}

await main();
