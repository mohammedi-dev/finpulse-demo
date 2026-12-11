import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { getSyncHealthStatus } from "@/lib/sync-engine";
import { isDemoMode } from "@/lib/demo-mode";
import { buildDemoSyncHealth } from "@/lib/demo-data";

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;

  if (isDemoMode()) {
    return NextResponse.json(buildDemoSyncHealth());
  }

  try {
    const health = await getSyncHealthStatus(prisma);
    return NextResponse.json(health);
  } catch (err) {
    console.error("GET /api/sync/status error:", err);
    return NextResponse.json(
      { error: "Failed to load sync status" },
      { status: 500 }
    );
  }
}
