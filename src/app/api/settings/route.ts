import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { maskSecret } from "@/lib/crypto";
import { getActiveTrWebhookSecret, regenerateTrWebhookSecret } from "@/lib/integrations/tr-secret";
import { getEnableBankingConfig } from "@/lib/enable-banking";
import { getApplePayConfig } from "@/lib/integrations/apple-pay";
import { buildGmailAuthUrl, getGmailConfig } from "@/lib/integrations/gmail";
import { getGmailWebhookConfig } from "@/lib/integrations/gmail-webhook";
import { getSyncHealthStatus } from "@/lib/sync-engine";
import { calculateDeductibleProgress } from "@/lib/finance";
import { getRuntimeInfo, resolveCanonicalOrigin } from "@/lib/runtime-info";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";
import { buildDemoSettingsResponse } from "@/lib/demo-data";

const settingsActionSchema = z.object({
  action: z.enum(["regenerate-tr-secret", "reveal-tr-secret"]),
});

export async function GET(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    const origin = resolveCanonicalOrigin(request);
    return NextResponse.json(buildDemoSettingsResponse(origin));
  }
  try {
    const [eb, ap, gmail, gmailWh, trRow, trSecret, recurringItems, healthcareYears, syncHealth] =
      await Promise.all([
        getEnableBankingConfig(prisma),
        getApplePayConfig(prisma),
        getGmailConfig(prisma),
        getGmailWebhookConfig(prisma),
        prisma.integrationConfig.findUnique({ where: { provider: "TRADE_REPUBLIC" } }),
        getActiveTrWebhookSecret(prisma),
        prisma.recurringItem.findMany({ orderBy: [{ kind: "asc" }, { amount: "desc" }] }),
        prisma.healthcareYear.findMany({ orderBy: { year: "asc" } }),
        getSyncHealthStatus(prisma),
      ]);

    const origin = resolveCanonicalOrigin(request);
    const runtime = getRuntimeInfo();

    const consentValidUntil = eb.row?.consentExpiresAt ?? null;
    const ingDaysUntilExpiry = consentValidUntil
      ? Math.max(0, Math.ceil((consentValidUntil.getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
      : null;

    const isLinked = Boolean(eb.creds?.sessionId && eb.meta.accountUid);
    const isExpired =
      eb.row?.status === "EXPIRED" ||
      (consentValidUntil !== null && consentValidUntil.getTime() <= Date.now());

    let enableBankingStatus: "CONNECTED" | "CONSENT_EXPIRING" | "EXPIRED" | "NOT_LINKED" =
      "NOT_LINKED";
    if (isLinked) {
      if (isExpired) {
        enableBankingStatus = "EXPIRED";
      } else if (ingDaysUntilExpiry !== null && ingDaysUntilExpiry <= 7) {
        enableBankingStatus = "CONSENT_EXPIRING";
      } else {
        enableBankingStatus = "CONNECTED";
      }
    }

    const oauthConfigured = Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    );
    const gmailConnected = Boolean(gmail.creds?.accessToken);
    const gmailWebhookConfigured = Boolean(gmailWh.row.enabled && gmailWh.secret);
    const gmailMode =
      gmailConnected && oauthConfigured
        ? "oauth"
        : gmailWebhookConfigured
        ? "apps_script"
        : "unlinked";

    return NextResponse.json({
      demoMode: false,
      localSingleUserMode: runtime.localSingleUserMode,
      allowedUserEmail: process.env.ALLOWED_USER_EMAIL || "",
      runtime,
      enableBanking: {
        configured: Boolean(eb.creds?.applicationId && eb.creds?.privateKeyPem),
        hasPrivateKey: Boolean(eb.creds?.privateKeyPem),
        applicationIdPreview: eb.creds?.applicationId
          ? maskSecret(eb.creds.applicationId)
          : null,
        connected: isLinked && !isExpired,
        status: enableBankingStatus,
        aspspName: eb.meta.aspspName,
        aspspCountry: eb.meta.aspspCountry,
        maskedIban: eb.meta.maskedIban ?? null,
        accountUid: eb.meta.accountUid ?? null,
        consentValidUntil,
        daysUntilExpiry: ingDaysUntilExpiry,
        callbackUrl: `${origin}/api/integrations/enable-banking/callback`,
        lastSyncedAt: eb.row?.lastSyncedAt ?? null,
        lastError: eb.row?.lastError ?? null,
      },
      applePay: {
        enabled: ap.row.enabled,
        status: ap.row.enabled ? "ACTIVE" : "PAUSED",
        webhookUrl: `${origin}/api/integrations/apple-pay/webhook`,
        maskedSecret: ap.maskedSecret,
        lastTapAt: ap.row.lastSyncedAt ?? null,
        totalTaps: ap.meta.totalTaps,
      },
      gmail: {
        mode: gmailMode,
        oauthConfigured,
        connected: gmailConnected,
        webhookConfigured: gmailWebhookConfigured,
        status: gmailMode !== "unlinked" ? "CONNECTED" : gmail.row?.status ?? "DISCONNECTED",
        query: gmail.meta.query,
        authUrl: buildGmailAuthUrl(`${origin}/api/sync/gmail/callback`, "finpulse"),
        lastSyncedAt: gmail.row?.lastSyncedAt ?? null,
        lastError: gmail.row?.lastError ?? null,
        webhookUrl: `${origin}/api/integrations/gmail/webhook`,
        maskedWebhookSecret: gmailWh.maskedSecret,
        webhookLastSyncedAt: gmailWh.row.lastSyncedAt ?? null,
        webhookTotalReceived: gmailWh.meta.totalReceived,
      },
      syncHealth,
      tradeRepublic: {
        webhookUrl: `${origin}/api/integrations/trade-republic`,
        maskedSecret: maskSecret(trSecret),
        status: trRow?.status ?? "CONNECTED",
        lastSyncedAt: trRow?.lastSyncedAt ?? null,
      },
      recurringItems,
      healthcareYears: healthcareYears.map((y) => calculateDeductibleProgress(y)),
    });
  } catch (err) {
    console.error("GET /api/settings error:", err);
    return NextResponse.json({ error: "Failed to load settings" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Trade Republic secret management");
  }
  try {
    const body = await request.json();
    const parsed = settingsActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid settings action" }, { status: 400 });
    }

    if (parsed.data.action === "regenerate-tr-secret") {
      const secret = await regenerateTrWebhookSecret(prisma);
      return NextResponse.json({
        secret,
        maskedSecret: maskSecret(secret),
      });
    }

    const secret = await getActiveTrWebhookSecret(prisma);
    return NextResponse.json({ secret, maskedSecret: maskSecret(secret) });
  } catch (err) {
    console.error("POST /api/settings error:", err);
    return NextResponse.json({ error: "Settings action failed" }, { status: 500 });
  }
}
