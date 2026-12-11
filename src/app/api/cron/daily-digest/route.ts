import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getEnableBankingConfig,
  syncEnableBankingIng,
} from "@/lib/enable-banking";
import { scanGmailInvoices } from "@/lib/integrations/gmail";
import { reconcileInvoicesWithTransactions } from "@/lib/reconcile";
import {
  buildDailyDigest,
  dispatchNotification,
  getNotificationConfig,
} from "@/lib/integrations/notifications";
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
    return demoModeDisabledResponse("Daily digest cron");
  }
  try {
    const cronSecret = process.env.CRON_SECRET?.trim() || "";
    const isLocal = process.env.LOCAL_SINGLE_USER_MODE === "true";
    const authHeader = request.headers.get("authorization") || "";

    if (!isLocal && !timingSafeBearerMatch(authHeader, cronSecret)) {
      return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
    }

    const ebConfig = await getEnableBankingConfig(prisma);
    const shouldSyncIng =
      ebConfig.row?.status === "CONNECTED" &&
      Boolean(ebConfig.creds?.sessionId && ebConfig.meta.accountUid) &&
      (!ebConfig.row.consentExpiresAt ||
        ebConfig.row.consentExpiresAt.getTime() > Date.now());

    const [ingResult, gmailResult] = await Promise.all([
      shouldSyncIng
        ? syncEnableBankingIng(prisma).catch((e) => ({ ok: false, message: String(e) }))
        : Promise.resolve({
            ok: false,
            skipped: true,
            message: "Enable Banking ING not connected or consent expired.",
          }),
      scanGmailInvoices(prisma).catch((e) => ({ ok: false, message: String(e) })),
    ]);

    const reconciled = await reconcileInvoicesWithTransactions(prisma);
    const { row, meta } = await getNotificationConfig(prisma);
    const digest = await buildDailyDigest(prisma, meta.remindDaysBefore || 7);

    let dispatch = { sent: false, channel: meta.channel, skipped: true } as Record<
      string,
      unknown
    >;
    if (row?.enabled) {
      dispatch = await dispatchNotification(prisma, digest.text);
      if (dispatch.sent) {
        await prisma.integrationConfig.update({
          where: { provider: "NOTIFICATIONS" },
          data: { lastSyncedAt: new Date() },
        });
      }
    }

    return NextResponse.json({
      ok: true,
      ranAt: new Date().toISOString(),
      ing: ingResult,
      gmail: gmailResult,
      reconciledCount: reconciled.matchedCount,
      digest,
      dispatch,
    });
  } catch (err) {
    console.error("GET /api/cron/daily-digest error:", err);
    return NextResponse.json({ error: "Daily digest cron failed" }, { status: 500 });
  }
}
