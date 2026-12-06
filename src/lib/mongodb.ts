import "server-only";
import { MongoClient, type Collection, type Db, type Document, type IndexDescription } from "mongodb";
import { loadServerConfig, requireDatabaseConfig } from "./config";

export const COLLECTIONS = {
  investigations: "investigations",
  workflowRuns: "workflow_runs",
  reputations: "reputations",
  evaluations: "evaluations",
  evaluationSchedules: "evaluation_schedules",
  agents: "agents",
  identityHistory: "identity_history",
  predictions: "predictions",
  auditEvents: "audit_events",
  quotes: "quotes",
  executions: "executions",
  authNonces: "auth_nonces",
  sessions: "sessions",
  rateLimits: "rate_limits",
  feePayments: "fee_payments",
} as const;

export type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS];

export const COLLECTION_INDEXES: Record<CollectionName, IndexDescription[]> = {
  // _id is the payment's transaction hash, so a payment can be recorded only once.
  [COLLECTIONS.feePayments]: [
    { key: { investigationId: 1, purpose: 1 }, name: "idx_fee_investigation_purpose" },
  ],
  [COLLECTIONS.rateLimits]: [
    { key: { expiresAt: 1 }, name: "ttl_rate_limit", expireAfterSeconds: 0 },
  ],
  [COLLECTIONS.investigations]: [
    { key: { investigationId: 1 }, name: "uniq_investigation_id", unique: true },
    { key: { userAddress: 1, createdAt: -1 }, name: "idx_owner_created" },
    { key: { userAddress: 1, createdAt: -1, investigationId: -1 }, name: "idx_owner_history_cursor" },
  ],
  [COLLECTIONS.workflowRuns]: [
    { key: { workflowKey: 1 }, name: "uniq_workflow_key", unique: true },
    { key: { runId: 1 }, name: "uniq_run_id", unique: true },
    { key: { status: 1 }, name: "idx_workflow_status" },
  ],
  [COLLECTIONS.reputations]: [
    { key: { ensName: 1, identityVersion: 1 }, name: "uniq_agent_version", unique: true },
  ],
  [COLLECTIONS.evaluations]: [
    { key: { evaluationId: 1 }, name: "uniq_evaluation_id", unique: true },
    { key: { predictionId: 1 }, name: "uniq_prediction_id", unique: true },
  ],
  [COLLECTIONS.evaluationSchedules]: [
    { key: { scheduleId: 1 }, name: "uniq_schedule_id", unique: true },
    { key: { predictionId: 1 }, name: "idx_prediction_id" },
    { key: { status: 1, observationEnd: 1 }, name: "idx_status_observation" },
  ],
  [COLLECTIONS.agents]: [
    { key: { ensName: 1, network: 1 }, name: "uniq_agent_network", unique: true },
    { key: { expiresAt: 1 }, name: "ttl_agent_cache", expireAfterSeconds: 0 },
  ],
  [COLLECTIONS.identityHistory]: [
    { key: { ensName: 1, network: 1, resolvedAtBlock: 1 }, name: "uniq_identity_snapshot", unique: true },
  ],
  [COLLECTIONS.predictions]: [
    { key: { predictionId: 1 }, name: "uniq_prediction_id", unique: true },
    { key: { commitmentHash: 1 }, name: "idx_commitment_hash" },
    { key: { status: 1, dueAt: 1 }, name: "idx_status_due" },
  ],
  [COLLECTIONS.auditEvents]: [
    { key: { eventId: 1 }, name: "uniq_event_id", unique: true },
    {
      key: { topicId: 1, sequenceNumber: 1 },
      name: "uniq_verified_topic_seq",
      unique: true,
      partialFilterExpression: { state: "VERIFIED", sequenceNumber: { $exists: true } },
    },
    { key: { state: 1 }, name: "idx_audit_state" },
  ],
  [COLLECTIONS.quotes]: [
    { key: { quoteId: 1 }, name: "uniq_quote_id", unique: true },
    { key: { expiresAt: 1 }, name: "idx_quote_expires" },
  ],
  [COLLECTIONS.executions]: [
    { key: { executionId: 1 }, name: "uniq_execution_id", unique: true },
    { key: { intentId: 1 }, name: "uniq_intent_id", unique: true },
    {
      key: { network: 1, transactionRef: 1 },
      name: "uniq_network_tx_ref",
      unique: true,
      partialFilterExpression: { transactionRef: { $type: "string" } },
    },
    { key: { expiresAt: 1 }, name: "idx_execution_expires" },
  ],
  [COLLECTIONS.authNonces]: [
    { key: { nonceDigest: 1 }, name: "uniq_nonce_digest", unique: true },
    { key: { expiresAt: 1 }, name: "ttl_nonce_expiry", expireAfterSeconds: 0 },
  ],
  [COLLECTIONS.sessions]: [
    { key: { sessionTokenDigest: 1 }, name: "uniq_session_digest", unique: true },
    { key: { expiresAt: 1 }, name: "ttl_session_expiry", expireAfterSeconds: 0 },
  ],
};

export async function ensureDatabaseIndexes(db: Db): Promise<void> {
  for (const [collectionName, indexes] of Object.entries(COLLECTION_INDEXES) as [CollectionName, IndexDescription[]][]) {
    if (indexes.length > 0) {
      await db.collection(collectionName).createIndexes(indexes);
    }
  }
}

/** Share concurrent initialization, but allow the next request to retry a failure. */
export function createMongoAccess(connect: (uri: string) => Promise<MongoClient>) {
  const clients = new Map<string, Promise<MongoClient>>();
  const databases = new WeakMap<MongoClient, Map<string, Promise<Db>>>();

  function client(uri: string): Promise<MongoClient> {
    const existing = clients.get(uri);
    if (existing) return existing;
    const pending = connect(uri).catch(error => {
      clients.delete(uri);
      throw error;
    });
    clients.set(uri, pending);
    return pending;
  }

  async function database(uri: string, name: string): Promise<Db> {
    const connected = await client(uri);
    let cache = databases.get(connected);
    if (!cache) {
      cache = new Map();
      databases.set(connected, cache);
    }
    const existing = cache.get(name);
    if (existing) return existing;
    const db = connected.db(name);
    const pending = ensureDatabaseIndexes(db).then(() => db).catch(error => {
      cache.delete(name);
      throw error;
    });
    cache.set(name, pending);
    return pending;
  }

  return { client, database };
}

type GlobalMongoState = { __auraMongoAccess?: ReturnType<typeof createMongoAccess> };
const globalState = globalThis as typeof globalThis & GlobalMongoState;
const access = globalState.__auraMongoAccess ??= createMongoAccess(async uri => {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    return await client.connect();
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
});

export async function getMongoClient(): Promise<MongoClient> {
  const { uri } = requireDatabaseConfig(loadServerConfig());
  return access.client(uri);
}

export async function getMongoDb(): Promise<Db> {
  const { uri, database } = requireDatabaseConfig(loadServerConfig());
  return access.database(uri, database);
}

export async function getCollection<TSchema extends Document = Document>(
  name: CollectionName,
): Promise<Collection<TSchema>> {
  const db = await getMongoDb();
  return db.collection<TSchema>(name);
}
