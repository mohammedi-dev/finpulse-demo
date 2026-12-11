import { requireApiAuth } from "@/lib/api-auth";
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  buildGmailAuthUrl,
  getGmailConfig,
  scanGmailInvoices,
} from "@/lib/integrations/gmail";
import {
  getGmailWebhookConfig,
  sendGmailWebhookTestPing,
} from "@/lib/integrations/gmail-webhook";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";
import { buildDemoGmailStatus, getDemoStore } from "@/lib/demo-data";

const gmailActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update-query"),
    query: z.string().min(2).max(240),
  }),
  z.object({
    action: z.literal("sync"),
  }),
  z.object({
    action: z.literal("test-webhook-ping"),
  }),
]);

export async function GET(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return NextResponse.json(buildDemoGmailStatus());
  }
  try {
    const [{ row, creds, meta }, gmailWh] = await Promise.all([
      getGmailConfig(prisma),
      getGmailWebhookConfig(prisma),
    ]);
    const redirectUri = `${request.nextUrl.origin}/api/sync/gmail/callback`;
    const authUrl = buildGmailAuthUrl(redirectUri, crypto.randomBytes(8).toString("hex"));
    const oauthConfigured = Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    );
    const connected = Boolean(creds?.accessToken);
    const webhookConfigured = Boolean(gmailWh.row.enabled && gmailWh.secret);
    const mode =
      connected && oauthConfigured
        ? "oauth"
        : webhookConfigured
        ? "apps_script"
        : "unlinked";

    return NextResponse.json({
      provider: "GMAIL",
      mode,
      oauthConfigured,
      connected,
      webhookConfigured,
      status: mode !== "unlinked" ? "CONNECTED" : row?.status ?? "DISCONNECTED",
      query: meta.query,
      authUrl,
      lastSyncedAt: (row?.lastSyncedAt || gmailWh.row.lastSyncedAt) ?? null,
      webhookLastSyncedAt: gmailWh.row.lastSyncedAt ?? null,
      webhookTotalReceived: gmailWh.meta.totalReceived,
      lastError: row?.lastError ?? null,
    });
  } catch (err) {
    console.error("GET /api/sync/gmail error:", err);
    return NextResponse.json({ error: "Failed to check Gmail status" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = gmailActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid Gmail sync request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (parsed.data.action === "test-webhook-ping") {
      if (isDemoMode()) {
        return demoModeDisabledResponse("Gmail webhook test ping");
      }
      const ping = await sendGmailWebhookTestPing(prisma);
      return NextResponse.json(ping);
    }

    if (parsed.data.action === "update-query") {
      if (isDemoMode()) {
        const store = getDemoStore();
        store.gmailQuery = parsed.data.query.trim();
        return NextResponse.json({ ok: true, query: store.gmailQuery });
      }
      const { meta } = await getGmailConfig(prisma);
      await prisma.integrationConfig.upsert({
        where: { provider: "GMAIL" },
        update: {
          metadataJson: JSON.stringify({ ...meta, query: parsed.data.query.trim() }),
        },
        create: {
          provider: "GMAIL",
          enabled: false,
          status: "DISCONNECTED",
          metadataJson: JSON.stringify({ query: parsed.data.query.trim() }),
        },
      });
      return NextResponse.json({ ok: true, query: parsed.data.query.trim() });
    }

    if (isDemoMode()) {
      const status = buildDemoGmailStatus();
      return NextResponse.json({
        ok: true,
        mode: "apps_script",
        pushMode: true,
        lastWebhookAt: status.webhookLastSyncedAt,
        totalReceived: status.webhookTotalReceived,
        message: "Google Apps Script (Zero-Expiry Push) active.",
      });
    }

    const oauthConfigured = Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    );
    const [{ creds }, gmailWh] = await Promise.all([
      getGmailConfig(prisma),
      getGmailWebhookConfig(prisma),
    ]);

    if (oauthConfigured && creds?.accessToken) {
      const result = await scanGmailInvoices(prisma);
      return NextResponse.json(
        { ...result, mode: "oauth", pushMode: false },
        { status: result.ok || result.needsSetup ? 200 : 502 }
      );
    }

    if (gmailWh.row.enabled && gmailWh.secret) {
      return NextResponse.json({
        ok: true,
        mode: "apps_script",
        pushMode: true,
        lastWebhookAt: gmailWh.row.lastSyncedAt?.toISOString() ?? null,
        totalReceived: gmailWh.meta.totalReceived,
        message: gmailWh.row.lastSyncedAt
          ? "Google Apps Script (Zero-Expiry Push) active."
          : "Google Apps Script (Zero-Expiry Push) ready — waiting for next Apps Script trigger.",
      });
    }

    const result = await scanGmailInvoices(prisma);
    return NextResponse.json(result, { status: result.ok || result.needsSetup ? 200 : 502 });
  } catch (err) {
    console.error("POST /api/sync/gmail error:", err);
    return NextResponse.json({ error: "Gmail sync failed" }, { status: 500 });
  }
}
