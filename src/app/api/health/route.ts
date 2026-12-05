import { NextResponse } from "next/server";
import { getIntegrationReadiness, loadServerConfig } from "@/lib/config";
import { ConfigError } from "@/lib/errors";

export const runtime = "nodejs";

export async function GET() {
  try {
    const config = loadServerConfig();
    const readiness = getIntegrationReadiness(config);
    return NextResponse.json(
      {
        status: "ok",
        environment: "testnet-only",
        readiness,
      },
      { status: 200 },
    );
  } catch (error) {
    const message = error instanceof ConfigError ? error.message : "Invalid server configuration";
    return NextResponse.json({ status: "error", error: message }, { status: 503 });
  }
}
