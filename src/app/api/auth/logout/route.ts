import { createAuthHandlers } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return createAuthHandlers().handleLogout(request);
}
