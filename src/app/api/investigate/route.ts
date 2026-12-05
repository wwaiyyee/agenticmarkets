import { NextResponse } from "next/server";

export const runtime = "nodejs";

/** Prototype providers include unverified networks and estimated liquidity.
 * Keep them outside the live request path until authenticated integration. */
export async function POST() {
  return NextResponse.json({
    error: "Live investigations require authenticated orchestration and network-verified evidence adapters.",
    code: "INVESTIGATION_UNAVAILABLE",
  }, { status: 503, headers: { "Cache-Control": "no-store" } });
}
