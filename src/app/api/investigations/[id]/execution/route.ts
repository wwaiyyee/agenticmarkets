import { createUserSwapVerificationHandler } from "@/lib/user-swap-verification";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const verify = createUserSwapVerificationHandler();
/** Verify the owner's MetaMask transaction for this investigation's prepared Sepolia intent. */
export async function POST(http: Request, context: { params: Promise<{ id: string }> }) { return verify(http, (await context.params).id); }
