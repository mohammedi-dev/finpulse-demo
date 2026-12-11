import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { runAutonomousSync } from "@/lib/sync-engine";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

export async function POST() {
  const authError = await requireApiAuth();
  if (authError) return authError;

  if (isDemoMode()) {
    const store = getDemoStore();
    const now = new Date();
    store.ingLastSyncedAt = now;
    store.trLastSyncedAt = now;
    for (const pos of store.positions) {
      pos.lastQuotedAt = now;
    }
    store.lastSyncRun = {
      id: `demo_run_${Date.now()}`,
      trigger: "MANUAL",
      status: "SUCCESS",
      summary: "Demo Sync: refreshed synthetic ING, 2 ETF quotes & Gmail Apps Script Push",
      finishedAt: now,
    };
    return NextResponse.json({
      ok: true,
      demoMode: true,
      runId: store.lastSyncRun.id,
      status: "SUCCESS",
      summary: store.lastSyncRun.summary,
      ranAt: now.toISOString(),
      sources: {
        ing: { status: "SYNCED", added: 0, reconciledApplePay: 0, message: "Demo ING synced" },
        etfs: { status: "SYNCED", updated: store.positions.length, liveQuotes: store.positions.length, message: "Refreshed synthetic ETF quotes" },
        gmail: { status: "SYNCED", created: 0, message: "Google Apps Script (Zero-Expiry Push) active" },
        invoices: { matched: 0 },
        alerts: { sent: false, skippedReason: "Demo Mode" },
      },
    });
  }

  try {
    const result = await runAutonomousSync(prisma, {
      trigger: "MANUAL",
      sendAlerts: false,
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error("POST /api/sync/all error:", err);
    return NextResponse.json(
      { ok: false, error: "Autonomous sync failed" },
      { status: 500 }
    );
  }
}
