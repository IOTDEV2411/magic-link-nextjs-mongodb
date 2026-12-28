import { randomBytes } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  clearDbTestOverride,
  configureDbForTests,
  ensureIndexes,
  getDb,
} from '@/lib/db';

export interface IsolatedMongoHandle {
  mongod: MongoMemoryServer;
  uri: string;
  dbName: string;
  clearCollections: () => Promise<void>;
  stop: () => Promise<void>;
}

/**
 * Levanta una instancia aislada de `mongodb-memory-server` con nombre de BD único,
 * sin tocar nunca la instancia local `127.0.0.1:27017` ni la BD `magic_link`.
 */
export async function startIsolatedMongo(): Promise<IsolatedMongoHandle> {
  const mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  const dbName = `magic_link_test_${randomBytes(4).toString('hex')}`;

  await configureDbForTests(uri, dbName);
  await ensureIndexes();

  return {
    mongod,
    uri,
    dbName,
    async clearCollections() {
      const db = await getDb();
      await Promise.all([
        db.collection('users').deleteMany({}),
        db.collection('magic_link_tokens').deleteMany({}),
        db.collection('sessions').deleteMany({}),
        db.collection('rate_limits').deleteMany({}),
      ]);
    },
    async stop() {
      await clearDbTestOverride();
      await mongod.stop();
    },
  };
}
