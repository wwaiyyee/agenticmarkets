import { sleep } from "workflow";

/** Only an opaque ID crosses Workflow's persisted argument boundary. */
export async function evaluatePredictionWorkflow(scheduleId: string): Promise<void> {
  "use workflow";
  const schedule = await loadEvaluationSchedule(scheduleId);
  if (schedule.status === "COMPLETED" || schedule.status === "BLOCKED") return;
  // The closing five-minute candle is published after the window ends; wait for it before observing.
  const delay = Date.parse(schedule.observationEnd) + CANDLE_SETTLE_MS - Date.now();
  if (delay > 0) await sleep(delay);
  for (let attempt = 1; attempt <= EVALUATION_ATTEMPTS; attempt++) {
    if (await performPredictionEvaluation(scheduleId, attempt === EVALUATION_ATTEMPTS) === "DONE") return;
    await sleep(RETRY_DELAY_MS);
  }
}

const CANDLE_SETTLE_MS = 6 * 60_000, RETRY_DELAY_MS = 5 * 60_000, EVALUATION_ATTEMPTS = 4;

async function loadEvaluationSchedule(scheduleId: string) {
  "use step";
  const { COLLECTIONS, getCollection } = await import("@/lib/mongodb");
  const { EvaluationScheduleSchema } = await import("./steps/schedule-evaluation");
  const { Sha256HexSchema } = await import("@/shared/schemas");
  const { FatalError } = await import("workflow");
  if (!Sha256HexSchema.safeParse(scheduleId).success) throw new FatalError("Invalid evaluation reference");
  try {
    const collection = await getCollection(COLLECTIONS.evaluationSchedules);
    const row = EvaluationScheduleSchema.parse(await collection.findOne({ scheduleId }));
    return { observationEnd: row.observationEnd, status: row.status };
  } catch { throw new FatalError("Evaluation schedule unavailable"); }
}

/** No unconfigured source or incomplete signature proof may create a terminal evaluation. */
async function performPredictionEvaluation(scheduleId: string, final: boolean): Promise<"DONE" | "RETRY"> {
  "use step";
  const { COLLECTIONS, getCollection } = await import("@/lib/mongodb");
  const { createServiceRegistry } = await import("@/lib/services");
  const { loadServerConfig } = await import("@/lib/config");
  const { createSaucerSwapPriceObserver } = await import("@/modules/ai/reputation/saucerswap-price-observer");
  const { recordBlockedEvaluation } = await import("./steps/schedule-evaluation");
  const { runScheduledEvaluation } = await import("./steps/run-evaluation");
  const services = createServiceRegistry();
  return runScheduledEvaluation(scheduleId, {
    schedules: () => getCollection(COLLECTIONS.evaluationSchedules), investigations: () => getCollection(COLLECTIONS.investigations),
    evaluations: () => getCollection(COLLECTIONS.evaluations),
    web3Service: services.web3, ensService: services.ens,
    priceObserver: createSaucerSwapPriceObserver({ apiKey: loadServerConfig().SAUCERSWAP_API_KEY }),
    block: (id, reason) => recordBlockedEvaluation(id, reason),
  }, final);
}
performPredictionEvaluation.maxRetries = 0;
