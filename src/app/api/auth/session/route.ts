import { createAuthHandlers } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return createAuthHandlers().handleSession(request);
}
