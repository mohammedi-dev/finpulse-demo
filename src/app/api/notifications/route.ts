import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  buildDailyDigest,
  dispatchNotification,
  getNotificationConfig,
  saveNotificationConfig,
} from "@/lib/integrations/notifications";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";
import { buildDemoDashboard } from "@/lib/demo-data";

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    enabled: z.boolean(),
    channel: z.enum(["DISCORD", "TELEGRAM"]),
    remindDaysBefore: z.number().int().min(1).max(14).default(3),
    discordWebhookUrl: z.string().optional(),
    telegramBotToken: z.string().optional(),
    telegramChatId: z.string().optional(),
  }),
  z.object({
    action: z.literal("preview"),
  }),
  z.object({
    action: z.literal("test"),
  }),
]);

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return NextResponse.json({
      enabled: false,
      status: "DEMO_MASKED",
      channel: "DISCORD",
      remindDaysBefore: 3,
      hasDiscordWebhook: false,
      hasTelegramConfig: false,
      lastSyncedAt: null,
    });
  }
  try {
    const { row, creds, meta } = await getNotificationConfig(prisma);
    return NextResponse.json({
      enabled: row?.enabled ?? false,
      status: row?.status ?? "DISCONNECTED",
      channel: meta.channel,
      remindDaysBefore: meta.remindDaysBefore,
      hasDiscordWebhook: Boolean(creds.discordWebhookUrl),
      hasTelegramConfig: Boolean(creds.telegramBotToken && creds.telegramChatId),
      lastSyncedAt: row?.lastSyncedAt ?? null,
    });
  } catch (err) {
    console.error("GET /api/notifications error:", err);
    return NextResponse.json({ error: "Failed to load notifications config" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid notification request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (isDemoMode()) {
      if (parsed.data.action === "preview") {
        const dash = buildDemoDashboard();
        const open = dash.invoices.filter((i) => i.status !== "PAID");
        const text = [
          `**FinPulse Daily Digest (Demo Mode)**`,
          `• True Available Cash: €${dash.kpis.trueAvailableCash.toFixed(2)}`,
          `• Total Net Worth: €${dash.kpis.totalNetWorth.toFixed(2)}`,
          `• Open Bills: ${open.length} (€${dash.kpis.openBillsTotal.toFixed(2)})`,
          `• Monthly Free Cashflow: €${dash.kpis.monthlyFreeCashFlow.toFixed(2)}`,
        ].join("\n");
        return NextResponse.json({
          ok: true,
          digest: {
            text,
            urgentBillsCount: open.length,
            ingConsentWarning: false,
            budgetAlertsCount: 0,
          },
        });
      }
      return demoModeDisabledResponse("Alert webhook configuration & test dispatch");
    }

    if (parsed.data.action === "save") {
      await saveNotificationConfig(prisma, parsed.data);
      return NextResponse.json({
        ok: true,
        message: "Notification settings encrypted (AES-256-GCM) and saved.",
      });
    }

    const { meta } = await getNotificationConfig(prisma);
    const digest = await buildDailyDigest(prisma, meta.remindDaysBefore || 7);

    if (parsed.data.action === "preview") {
      return NextResponse.json({ ok: true, digest });
    }

    const result = await dispatchNotification(prisma, digest.text);
    return NextResponse.json({ ok: result.sent, digest, dispatch: result });
  } catch (err) {
    console.error("POST /api/notifications error:", err);
    return NextResponse.json({ error: "Notification action failed" }, { status: 500 });
  }
}
