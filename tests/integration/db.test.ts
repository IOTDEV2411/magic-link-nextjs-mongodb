import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureIndexes, getDb, pingDatabase } from '@/lib/db';
import {
  startIsolatedMongo,
  type IsolatedMongoHandle,
} from '@/tests/helpers/mongo-memory';
import { applyTestEnv } from '@/tests/helpers/test-env';

describe('lib/db.ts — índices idempotentes, TTL y ping real (mongodb-memory-server)', () => {
  let mongo: IsolatedMongoHandle;
  let restoreEnv: (() => void) | null = null;

  beforeAll(async () => {
    restoreEnv = applyTestEnv();
    mongo = await startIsolatedMongo();
  });

  afterAll(async () => {
    await mongo?.stop();
    restoreEnv?.();
  });

  it('ensureIndexes() es idempotente y crea los 9 índices esperados (incluidos 3 TTL con expireAfterSeconds: 0)', async () => {
    const db = await getDb();
    await ensureIndexes(db);
    await ensureIndexes(db);

    const [userIdx, tokenIdx, sessionIdx, rateIdx] = await Promise.all([
      db.collection('users').indexes(),
      db.collection('magic_link_tokens').indexes(),
      db.collection('sessions').indexes(),
      db.collection('rate_limits').indexes(),
    ]);

    const byName = <T extends { name?: string }>(list: T[]) =>
      new Map(list.map((idx) => [idx.name ?? '', idx]));

    const usersMap = byName(userIdx);
    expect(usersMap.get('idx_users_email_unique')?.unique).toBe(true);

    const tokensMap = byName(tokenIdx);
    expect(tokensMap.get('idx_magic_tokens_hash_unique')?.unique).toBe(true);
    expect(tokensMap.get('idx_magic_tokens_email_used')).toBeDefined();
    expect(
      tokensMap.get('idx_magic_tokens_expires_ttl')?.expireAfterSeconds
    ).toBe(0);

    const sessionsMap = byName(sessionIdx);
    expect(sessionsMap.get('idx_sessions_jti_hash_unique')?.unique).toBe(true);
    expect(sessionsMap.get('idx_sessions_user_id')).toBeDefined();
    expect(sessionsMap.get('idx_sessions_expires_ttl')?.expireAfterSeconds).toBe(
      0
    );

    const rateMap = byName(rateIdx);
    expect(rateMap.get('idx_rate_limits_key_unique')?.unique).toBe(true);
    expect(rateMap.get('idx_rate_limits_expires_ttl')?.expireAfterSeconds).toBe(
      0
    );

    // 9 índices propios (excluyendo _id_ de cada una de las 4 colecciones)
    const customCount =
      userIdx.length -
      1 +
      (tokenIdx.length - 1) +
      (sessionIdx.length - 1) +
      (rateIdx.length - 1);
    expect(customCount).toBe(9);
  });

  it('pingDatabase() responde true contra MongoDB activo', async () => {
    await expect(pingDatabase()).resolves.toBe(true);
  });
});
