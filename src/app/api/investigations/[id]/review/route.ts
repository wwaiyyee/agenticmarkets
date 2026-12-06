import { createReviewHandler } from "@/lib/investigation-review";
import { dispatchApproval } from "@/lib/approval-dispatch";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const review = createReviewHandler({ dispatch: dispatchApproval });
export async function POST(http: Request, context: { params: Promise<{ id: string }> }) { return review(http, (await context.params).id); }
