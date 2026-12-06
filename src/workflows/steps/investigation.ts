import { FatalError } from "workflow";
import { z } from "zod";
import { COLLECTIONS, getCollection } from "@/lib/mongodb";
import { executeInvestigation } from "@/lib/run-investigation";
import { EvmAddressSchema } from "@/shared/schemas";

export async function performInvestigation(id: string): Promise<void> {
  "use step";
  try {
    z.uuid().parse(id);
    const collection = await getCollection(COLLECTIONS.investigations);
    const row = await collection.findOne({ kind: "INVESTIGATION_V1", investigationId: id });
    if (!row) throw new Error("Request missing");
    const owner = EvmAddressSchema.parse(row.userAddress);
    await executeInvestigation({ investigationId: id, userAddress: owner });
  } catch {
    throw new FatalError("Stored investigation unavailable. Inspect persisted evidence before retrying.");
  }
}
// Provider/model work must not be silently repeated after an uncertain outcome.
performInvestigation.maxRetries = 0;
