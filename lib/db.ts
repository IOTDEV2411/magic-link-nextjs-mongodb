import { Collection, Db, MongoClient, ObjectId } from 'mongodb';
import { getEnv } from '@/lib/env';

export interface UserDocument {
  _id?: ObjectId;
  email: string;
  createdAt: Date;
  updatedAt: Date;
  lastLoginAt: Date;
}

export interface MagicLinkTokenDocument {
  _id?: ObjectId;
  email: string;
  tokenHash: string;
  used: boolean;
  createdAt: Date;
  expiresAt: Date;
  usedAt?: Date;
  invalidatedAt?: Date;
}

export interface SessionDocument {
  _id?: ObjectId;
  userId: ObjectId;
  email: string;
  jtiHash: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface RateLimitDocument {
  _id?: ObjectId;
  key: string;
  count: number;
  windowStart: Date;
  expiresAt: Date;
}

export interface DatabaseCollections {
  users: Collection<UserDocument>;
  magicLinkTokens: Collection<MagicLinkTokenDocument>;
  sessions: Collection<SessionDocument>;
  rateLimits: Collection<RateLimitDocument>;
}

interface MongoGlobalState {
  client: MongoClient | null;
  clientPromise: Promise<MongoClient> | null;
  indexesPromise: Promise<void> | null;
  testOverride: { uri: string; dbName: string } | null;
}

const globalForMongo = globalThis as typeof globalThis & {
  __magicLinkMongoState?: MongoGlobalState;
};

function getMongoState(): MongoGlobalState {
  if (!globalForMongo.__magicLinkMongoState) {
    globalForMongo.__magicLinkMongoState = {
      client: null,
      clientPromise: null,
      indexesPromise: null,
      testOverride: null,
    };
  }
  return globalForMongo.__magicLinkMongoState;
}

function resolveConnectionTarget(): { uri: string; dbName: string } {
  const state = getMongoState();
  if (state.testOverride) {
    return state.testOverride;
  }
  const env = getEnv();
  return { uri: env.MONGODB_URI, dbName: env.MONGODB_DB };
}

export async function getMongoClient(): Promise<MongoClient> {
  const state = getMongoState();
  if (state.client) {
    return state.client;
  }

  if (!state.clientPromise) {
    const { uri } = resolveConnectionTarget();
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 5000,
    });
    state.clientPromise = client
      .connect()
      .then((connected) => {
        state.client = connected;
        return connected;
      })
      .catch((error) => {
        state.clientPromise = null;
        state.client = null;
        throw error;
      });
  }

  return state.clientPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClient();
  const { dbName } = resolveConnectionTarget();
  return client.db(dbName);
}

export async function ensureIndexes(db?: Db): Promise<void> {
  const state = getMongoState();
  if (db) {
    await createAllIndexes(db);
    return;
  }

  if (!state.indexesPromise) {
    state.indexesPromise = getDb()
      .then((database) => createAllIndexes(database))
      .catch((error) => {
        state.indexesPromise = null;
        throw error;
      });
  }

  await state.indexesPromise;
}

async function createAllIndexes(db: Db): Promise<void> {
  await Promise.all([
    db
      .collection<UserDocument>('users')
      .createIndex({ email: 1 }, { unique: true, name: 'idx_users_email_unique' }),

    db
      .collection<MagicLinkTokenDocument>('magic_link_tokens')
      .createIndex(
        { tokenHash: 1 },
        { unique: true, name: 'idx_magic_tokens_hash_unique' }
      ),
    db
      .collection<MagicLinkTokenDocument>('magic_link_tokens')
      .createIndex({ email: 1, used: 1 }, { name: 'idx_magic_tokens_email_used' }),
    db
      .collection<MagicLinkTokenDocument>('magic_link_tokens')
      .createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0, name: 'idx_magic_tokens_expires_ttl' }
      ),

    db
      .collection<SessionDocument>('sessions')
      .createIndex(
        { jtiHash: 1 },
        { unique: true, name: 'idx_sessions_jti_hash_unique' }
      ),
    db
      .collection<SessionDocument>('sessions')
      .createIndex({ userId: 1 }, { name: 'idx_sessions_user_id' }),
    db
      .collection<SessionDocument>('sessions')
      .createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0, name: 'idx_sessions_expires_ttl' }
      ),

    db
      .collection<RateLimitDocument>('rate_limits')
      .createIndex({ key: 1 }, { unique: true, name: 'idx_rate_limits_key_unique' }),
    db
      .collection<RateLimitDocument>('rate_limits')
      .createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0, name: 'idx_rate_limits_expires_ttl' }
      ),
  ]);
}

export async function getCollections(): Promise<DatabaseCollections> {
  const db = await getDb();
  await ensureIndexes();
  return {
    users: db.collection<UserDocument>('users'),
    magicLinkTokens: db.collection<MagicLinkTokenDocument>('magic_link_tokens'),
    sessions: db.collection<SessionDocument>('sessions'),
    rateLimits: db.collection<RateLimitDocument>('rate_limits'),
  };
}

export async function pingDatabase(): Promise<boolean> {
  const db = await getDb();
  const result = await db.admin().command({ ping: 1 });
  return result?.ok === 1;
}

/**
 * Permite inyectar una instancia aislada de MongoDB en tests (mongodb-memory-server)
 * sin tocar la base de datos local `magic_link`.
 */
export async function configureDbForTests(
  uri: string,
  dbName: string
): Promise<void> {
  await closeDb();
  const state = getMongoState();
  state.testOverride = { uri, dbName };
}

export async function clearDbTestOverride(): Promise<void> {
  await closeDb();
  const state = getMongoState();
  state.testOverride = null;
}

export async function closeDb(): Promise<void> {
  const state = getMongoState();
  const clientToClose = state.client;
  state.client = null;
  state.clientPromise = null;
  state.indexesPromise = null;
  if (clientToClose) {
    await clientToClose.close();
  }
}
