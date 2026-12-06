import { sleep } from "workflow";

/** Only an opaque ID crosses Workflow's persisted argument boundary. */
export async function evaluatePredictionWorkflow(scheduleId: string): Promise<void> {
  "use workflow";
  const schedule = await loadEvaluationSchedule(scheduleId);
  if (schedule.status === "COMPLETED" || schedule.status === "BLOCKED") return;
  const delay = Date.parse(schedule.observationEnd) - Date.now();
  if (delay > 0) await sleep(delay);
  await performPredictionEvaluation(scheduleId);
}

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
async function performPredictionEvaluation(scheduleId: string): Promise<void> {
  "use step";
  const { COLLECTIONS, getCollection } = await import("@/lib/mongodb");
  const collection = await getCollection(COLLECTIONS.evaluationSchedules);
  // Q01/E04 remain owner-approved external prerequisites. Keep an explicit recoverable blocked
  // schedule instead of fabricating an observer, changing a forecast to INVALID, or anchoring a score.
  await collection.updateOne({ scheduleId, status: { $ne: "COMPLETED" } }, { $set: { status: "BLOCKED", blockedReason: "Historical outcome adapter and original forecast signature integration require acceptance" } });
}
performPredictionEvaluation.maxRetries = 0;
