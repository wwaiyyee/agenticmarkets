import "server-only";
import { MongoClient, type Collection, type Db, type Document, type IndexDescription } from "mongodb";
import { loadServerConfig, requireDatabaseConfig } from "./config";

export const COLLECTIONS = {
  investigations: "investigations",
  workflowRuns: "workflow_runs",
  reputations: "reputations",
  evaluations: "evaluations",
  agents: "agents",
  identityHistory: "identity_history",
  predictions: "predictions",
  auditEvents: "audit_events",
  quotes: "quotes",
  executions: "executions",
  authNonces: "auth_nonces",
  sessions: "sessions",
} as const;

export type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS];

export const COLLECTION_INDEXES: Record<CollectionName, IndexDescription[]> = {
  [COLLECTIONS.investigations]: [
    { key: { investigationId: 1 }, name: "uniq_investigation_id", unique: true },
    { key: { userAddress: 1, createdAt: -1 }, name: "idx_owner_created" },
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

type GlobalMongoState = {
  __auraMongoPromise?: Promise<{ client: MongoClient; uri: string }>;
  __auraIndexesReady?: Promise<void>;
};

const globalState = globalThis as typeof globalThis & GlobalMongoState;

export async function getMongoClient(): Promise<MongoClient> {
  const { uri } = requireDatabaseConfig(loadServerConfig());
  if (!globalState.__auraMongoPromise) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    globalState.__auraMongoPromise = client.connect().then(connected => ({ client: connected, uri }));
  }
  const active = await globalState.__auraMongoPromise;
  if (active.uri !== uri) {
    const replacement = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    globalState.__auraMongoPromise = replacement.connect().then(connected => ({ client: connected, uri }));
    return (await globalState.__auraMongoPromise).client;
  }
  return active.client;
}

export async function ensureDatabaseIndexes(db: Db): Promise<void> {
  for (const [collectionName, indexes] of Object.entries(COLLECTION_INDEXES) as [CollectionName, IndexDescription[]][]) {
    if (indexes.length > 0) {
      await db.collection(collectionName).createIndexes(indexes);
    }
  }
}

export async function getMongoDb(): Promise<Db> {
  const { database } = requireDatabaseConfig(loadServerConfig());
  const client = await getMongoClient();
  const db = client.db(database);
  if (!globalState.__auraIndexesReady) {
    globalState.__auraIndexesReady = ensureDatabaseIndexes(db).catch(error => {
      globalState.__auraIndexesReady = undefined;
      throw error;
    });
  }
  await globalState.__auraIndexesReady;
  return db;
}

export async function getCollection<TSchema extends Document = Document>(
  name: CollectionName,
): Promise<Collection<TSchema>> {
  const db = await getMongoDb();
  return db.collection<TSchema>(name);
}
