import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { runAutonomousSync } from "@/lib/sync-engine";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

function timingSafeBearerMatch(header: string, secret: string): boolean {
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim() || "";
  if (!token || !secret) return false;
  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
  if (isDemoMode()) {
    return demoModeDisabledResponse("Autonomous sync cron");
  }
  try {
    const cronSecret = process.env.CRON_SECRET?.trim() || "";
    const authHeader = request.headers.get("authorization") || "";

    if (!cronSecret || !timingSafeBearerMatch(authHeader, cronSecret)) {
      return NextResponse.json(
        { error: "Unauthorized: valid CRON_SECRET Bearer token required." },
        { status: 401 }
      );
    }

    const triggerHeader = request.headers.get("x-finpulse-trigger") || "";
    const trigger =
      triggerHeader.toUpperCase() === "GITHUB_ACTIONS" ? "GITHUB_ACTIONS" : "CRON";

    const result = await runAutonomousSync(prisma, {
      trigger,
      sendAlerts: true,
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error("GET /api/cron/sync-all error:", err);
    return NextResponse.json(
      { ok: false, error: "Autonomous cron sync failed" },
      { status: 500 }
    );
  }
}
