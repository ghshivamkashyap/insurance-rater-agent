import { MongoClient, type Db } from "mongodb";
import { getEnv } from "@/lib/env";
import { Repository } from "@/lib/storage/repository";

/**
 * One MongoClient per server process. Cached on globalThis because Next.js may load this module
 * in more than one bundle (instrumentation vs. route handlers) and re-evaluates it on dev hot reloads.
 */
const g = globalThis as typeof globalThis & {
  __raterMongo?: Promise<MongoClient>;
  __raterRepo?: Promise<Repository>;
};

function connect(): Promise<MongoClient> {
  if (!g.__raterMongo) {
    const { MONGODB_URI } = getEnv();
    const client = new MongoClient(MONGODB_URI, {
      serverSelectionTimeoutMS: 10_000,
      appName: "insurance-rater-agent",
    });
    g.__raterMongo = client.connect().catch((err) => {
      g.__raterMongo = undefined; // allow a retry on the next request
      throw err;
    });
  }
  return g.__raterMongo;
}

export async function getDb(): Promise<Db> {
  const client = await connect();
  return client.db(getEnv().MONGODB_DB);
}

/** The storage boundary used by routes and the worker (indexes ensured once per process). */
export function getRepository(): Promise<Repository> {
  if (!g.__raterRepo) {
    g.__raterRepo = getDb()
      .then(async (db) => {
        const repo = new Repository(db);
        await repo.ensureIndexes();
        return repo;
      })
      .catch((err) => {
        g.__raterRepo = undefined;
        throw err;
      });
  }
  return g.__raterRepo;
}
