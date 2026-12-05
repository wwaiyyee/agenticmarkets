import { NextResponse } from "next/server";
import { getIntegrationReadiness, loadServerConfig } from "@/lib/config";

export const runtime = "nodejs";

export async function GET() {
  try {
    const config = loadServerConfig();
    const readiness = getIntegrationReadiness(config);
    return NextResponse.json(
      {
        status: "ok",
        environment: "testnet-only",
        readinessBasis: "CONFIGURATION_ONLY",
        liveVerification: "NOT_PERFORMED",
        readiness,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ status: "error", error: "Invalid server configuration" }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  }
}
