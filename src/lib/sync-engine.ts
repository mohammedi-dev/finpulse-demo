import { PrismaClient } from "@prisma/client";
import {
  ENABLE_BANKING_PROVIDER,
  getEnableBankingConfig,
  syncEnableBankingIng,
} from "@/lib/enable-banking";
import { refreshPortfolioMarketPrices } from "@/lib/market-prices";
import { scanGmailInvoices, getGmailConfig } from "@/lib/integrations/gmail";
import { reconcileInvoicesWithTransactions } from "@/lib/reconcile";
import {
  buildDailyDigest,
  dispatchNotification,
  getNotificationConfig,
} from "@/lib/integrations/notifications";
import { getApplePayConfig } from "@/lib/integrations/apple-pay";
import { getGmailWebhookConfig } from "@/lib/integrations/gmail-webhook";

const ADVISORY_LOCK_KEY = 84291047;
let inMemoryLock = false;

export interface AutonomousSyncResult {
  ok: boolean;
  locked?: boolean;
  runId: string | null;
  status: "SUCCESS" | "PARTIAL" | "ERROR" | "SKIPPED_LOCKED";
  summary: string;
  ranAt: string;
  sources: {
    ing: { status: string; added: number; reconciledApplePay: number; message: string };
    etfs: { status: string; updated: number; liveQuotes: number; message: string };
    gmail: { status: string; created: number; message: string };
    invoices: { matched: number };
    alerts: { sent: boolean; skippedReason?: string };
  };
}

function isPostgresDatabase(): boolean {
  const url = (process.env.DATABASE_URL || "").toLowerCase();
  return url.startsWith("postgres://") || url.startsWith("postgresql://");
}

async function acquireSyncLock(prisma: PrismaClient): Promise<boolean> {
  if (isPostgresDatabase()) {
    try {
      const rows = await prisma.$queryRawUnsafe<Array<{ locked: boolean }>>(
        `SELECT pg_try_advisory_lock(${ADVISORY_LOCK_KEY}) AS locked`
      );
      return Boolean(rows[0]?.locked);
    } catch {
      // Fallback to in-process lock if query unavailable
    }
  }
  if (inMemoryLock) return false;
  inMemoryLock = true;
  return true;
}

async function releaseSyncLock(prisma: PrismaClient): Promise<void> {
  if (isPostgresDatabase()) {
    try {
      await prisma.$queryRawUnsafe(`SELECT pg_advisory_unlock(${ADVISORY_LOCK_KEY})`);
      return;
    } catch {
      // fallback
    }
  }
  inMemoryLock = false;
}

export async function runAutonomousSync(
  prisma: PrismaClient,
  options?: {
    trigger?: "CRON" | "MANUAL" | "GITHUB_ACTIONS";
    fetchImpl?: typeof fetch;
    sendAlerts?: boolean;
  }
): Promise<AutonomousSyncResult> {
  const trigger = options?.trigger ?? "MANUAL";
  const fetchImpl = options?.fetchImpl ?? fetch;
  const shouldSendAlerts = options?.sendAlerts ?? trigger !== "MANUAL";
  const startedAt = new Date();

  const locked = await acquireSyncLock(prisma);
  if (!locked) {
    const skippedRun = await prisma.syncRun.create({
      data: {
        trigger,
        status: "SKIPPED_LOCKED",
        summary: "Skipped overlapping sync run (advisory lock active).",
        startedAt,
        finishedAt: new Date(),
      },
    });
    return {
      ok: true,
      locked: true,
      runId: skippedRun.id,
      status: "SKIPPED_LOCKED",
      summary: "Another sync is already in progress.",
      ranAt: new Date().toISOString(),
      sources: {
        ing: { status: "SKIPPED", added: 0, reconciledApplePay: 0, message: "Locked" },
        etfs: { status: "SKIPPED", updated: 0, liveQuotes: 0, message: "Locked" },
        gmail: { status: "SKIPPED", created: 0, message: "Locked" },
        invoices: { matched: 0 },
        alerts: { sent: false, skippedReason: "Locked" },
      },
    };
  }

  try {
    const errors: string[] = [];

    // 1. ING Checking via Enable Banking (independent try/catch)
    let ingStatus = "SKIPPED";
    let ingAdded = 0;
    let ingReconciled = 0;
    let ingMessage = "Not linked";
    try {
      const eb = await getEnableBankingConfig(prisma);
      const isConnected =
        eb.row?.status === "CONNECTED" &&
        Boolean(eb.creds?.sessionId && eb.meta.accountUid);
      if (isConnected) {
        const res = await syncEnableBankingIng(prisma, fetchImpl);
        if (res.ok) {
          ingStatus = "SYNCED";
          ingAdded = res.importedCount ?? 0;
          ingReconciled = res.reconciledApplePay ?? 0;
          ingMessage = res.message;
        } else {
          ingStatus = res.expired ? "EXPIRED" : "ERROR";
          ingMessage = res.message;
          errors.push(`ING: ${res.message}`);
        }
      }
    } catch (err) {
      ingStatus = "ERROR";
      ingMessage = err instanceof Error ? err.message : "ING sync failed";
      errors.push(`ING: ${ingMessage}`);
    }

    // 2. Autonomous Live EUR ETF Prices + Daily Wealth Snapshot Upsert
    let etfStatus = "SKIPPED";
    let etfUpdated = 0;
    let etfLiveQuotes = 0;
    let etfMessage = "No portfolio positions";
    try {
      const res = await refreshPortfolioMarketPrices(prisma, fetchImpl);
      etfUpdated = res.totalPositions;
      etfLiveQuotes = res.liveQuotesFetched;
      etfStatus = res.totalPositions > 0 ? "SYNCED" : "SKIPPED";
      etfMessage =
        res.totalPositions > 0
          ? `Refreshed ${res.totalPositions} ETFs (${res.liveQuotesFetched} live)`
          : "No portfolio positions";
    } catch (err) {
      etfStatus = "ERROR";
      etfMessage = err instanceof Error ? err.message : "ETF price refresh failed";
      errors.push(`ETFs: ${etfMessage}`);
    }

    // 3. Gmail OAuth Invoice Auto-Scan (or Zero-Expiry Apps Script Push)
    let gmailStatus = "SKIPPED";
    let gmailCreated = 0;
    let gmailMessage = "Not linked";
    try {
      const oauthConfigured = Boolean(
        process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      );
      const { creds } = await getGmailConfig(prisma);
      if (oauthConfigured && creds?.accessToken) {
        const res = await scanGmailInvoices(prisma);
        if (res.ok) {
          gmailStatus = "SYNCED";
          gmailCreated = res.created ?? 0;
          gmailMessage = res.message;
        } else {
          gmailStatus = "ERROR";
          gmailMessage = res.message;
          errors.push(`Gmail: ${res.message}`);
        }
      } else {
        const gmailWh = await getGmailWebhookConfig(prisma);
        if (gmailWh.row.enabled && Boolean(gmailWh.secret)) {
          gmailStatus = "SYNCED";
          gmailCreated = 0;
          gmailMessage = "Google Apps Script (Zero-Expiry Push) active";
        } else {
          const res = await scanGmailInvoices(prisma);
          if (res.needsSetup) {
            gmailStatus = "SKIPPED";
            gmailMessage = "Not connected";
          }
        }
      }
    } catch (err) {
      gmailStatus = "ERROR";
      gmailMessage = err instanceof Error ? err.message : "Gmail scan failed";
      errors.push(`Gmail: ${gmailMessage}`);
    }

    // 4. Reconcile open invoices against outgoing ING transactions
    let matchedInvoices = 0;
    try {
      const rec = await reconcileInvoicesWithTransactions(prisma);
      matchedInvoices = rec.matchedCount;
    } catch (err) {
      errors.push(
        `Invoices: ${err instanceof Error ? err.message : "Reconciliation error"}`
      );
    }

    // 5. Proactive Daily-Deduped Consolidated Discord/Telegram Health Alert
    let alertSent = false;
    let alertSkippedReason: string | undefined;
    if (shouldSendAlerts) {
      try {
        const { row: notifRow, meta: notifMeta } = await getNotificationConfig(prisma);
        const trRow = await prisma.integrationConfig.findUnique({
          where: { provider: "TRADE_REPUBLIC" },
        });
        const todayKey = new Date().toISOString().slice(0, 10);
        const rawMeta = notifRow?.metadataJson ? JSON.parse(notifRow.metadataJson) : {};
        const alreadySentToday = rawMeta.lastAlertDate === todayKey;

        if (!notifRow?.enabled) {
          alertSkippedReason = "Notifications disabled";
        } else if (alreadySentToday) {
          alertSkippedReason = "Already sent today";
        } else {
          const digest = await buildDailyDigest(prisma, notifMeta.remindDaysBefore || 7);
          const trDaysStale = trRow?.lastSyncedAt
            ? Math.floor((Date.now() - trRow.lastSyncedAt.getTime()) / (1000 * 60 * 60 * 24))
            : null;
          const trStaleWarning = trDaysStale !== null && trDaysStale > 14;

          const extraLines = trStaleWarning
            ? [
                `• **Trade Republic Sync:** Last PC holdings sync was ${trDaysStale} days ago — run \`python scripts/tr_sync.py --v2\` if you bought/sold ETFs.`,
              ]
            : [];

          const hasActionableAlert =
            digest.urgentBillsCount > 0 ||
            digest.ingConsentWarning ||
            digest.budgetAlertsCount > 0 ||
            trStaleWarning;

          if (hasActionableAlert || trigger === "CRON") {
            const payloadText = [digest.text, ...extraLines].join("\n");
            const dispatch = await dispatchNotification(prisma, payloadText);
            if (dispatch.sent) {
              alertSent = true;
              await prisma.integrationConfig.update({
                where: { provider: "NOTIFICATIONS" },
                data: {
                  lastSyncedAt: new Date(),
                  metadataJson: JSON.stringify({
                    ...rawMeta,
                    lastAlertDate: todayKey,
                  }),
                },
              });
            } else {
              alertSkippedReason = dispatch.error;
            }
          } else {
            alertSkippedReason = "No actionable alerts";
          }
        }
      } catch (err) {
        errors.push(`Alerts: ${err instanceof Error ? err.message : "Alert error"}`);
      }
    } else {
      alertSkippedReason = "Manual sync";
    }

    const parts: string[] = [];
    if (ingStatus === "SYNCED") {
      parts.push(
        `ING (${ingAdded} new${ingReconciled ? `, ${ingReconciled} Apple Pay merged` : ""})`
      );
    }
    if (etfStatus === "SYNCED") {
      parts.push(`${etfUpdated} ETF price${etfUpdated === 1 ? "" : "s"}`);
    }
    if (gmailStatus === "SYNCED") {
      parts.push(
        gmailMessage.includes("Apps Script")
          ? "Gmail (Apps Script Push)"
          : `Gmail (${gmailCreated} bills)`
      );
    }

    const summary =
      parts.length > 0
        ? `Synced ${parts.join(", ")}`
        : errors.length > 0
        ? `Sync finished with warnings (${errors[0]})`
        : "All connected sources up to date";

    const status: "SUCCESS" | "PARTIAL" | "ERROR" =
      errors.length === 0 ? "SUCCESS" : parts.length > 0 ? "PARTIAL" : "ERROR";

    const finishedAt = new Date();
    const run = await prisma.syncRun.create({
      data: {
        trigger,
        status,
        ingStatus,
        ingAdded,
        ingReconciled,
        etfStatus,
        etfUpdated,
        gmailStatus,
        gmailCreated,
        alertSent,
        summary,
        errorDetail: errors.length > 0 ? errors.join(" | ") : null,
        startedAt,
        finishedAt,
      },
    });

    return {
      ok: status !== "ERROR",
      runId: run.id,
      status,
      summary,
      ranAt: finishedAt.toISOString(),
      sources: {
        ing: {
          status: ingStatus,
          added: ingAdded,
          reconciledApplePay: ingReconciled,
          message: ingMessage,
        },
        etfs: {
          status: etfStatus,
          updated: etfUpdated,
          liveQuotes: etfLiveQuotes,
          message: etfMessage,
        },
        gmail: {
          status: gmailStatus,
          created: gmailCreated,
          message: gmailMessage,
        },
        invoices: { matched: matchedInvoices },
        alerts: { sent: alertSent, skippedReason: alertSkippedReason },
      },
    };
  } finally {
    await releaseSyncLock(prisma);
  }
}

export async function getSyncHealthStatus(prisma: PrismaClient) {
  const [latestRun, configs, positions, apConfig, gmailWebhook] = await Promise.all([
    prisma.syncRun.findFirst({ orderBy: { startedAt: "desc" } }),
    prisma.integrationConfig.findMany(),
    prisma.portfolioPosition.findMany({ select: { lastQuotedAt: true } }),
    getApplePayConfig(prisma),
    getGmailWebhookConfig(prisma),
  ]);

  const byProvider = new Map(configs.map((c) => [c.provider, c]));
  const ebRow = byProvider.get(ENABLE_BANKING_PROVIDER);
  const gmailRow = byProvider.get("GMAIL");
  const trRow = byProvider.get("TRADE_REPUBLIC");

  const ingDaysLeft = ebRow?.consentExpiresAt
    ? Math.max(
        0,
        Math.ceil((ebRow.consentExpiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
      )
    : null;
  const ingExpired =
    ebRow?.status === "EXPIRED" ||
    (ebRow?.consentExpiresAt ? ebRow.consentExpiresAt.getTime() <= Date.now() : false);

  const trDaysStale = trRow?.lastSyncedAt
    ? Math.floor((Date.now() - trRow.lastSyncedAt.getTime()) / (1000 * 60 * 60 * 24))
    : null;

  const latestQuoteAt = positions
    .map((p) => p.lastQuotedAt)
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

  const gmailOAuthConfigured = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
  );
  const gmailOAuthActive = gmailRow?.status === "CONNECTED" && gmailOAuthConfigured;
  const gmailWebhookConfigured = Boolean(gmailWebhook.row.enabled && gmailWebhook.secret);
  const gmailAppsScriptMode = !gmailOAuthActive && gmailWebhookConfigured;

  const lastSyncedCandidates = [
    latestRun?.finishedAt,
    ebRow?.lastSyncedAt,
    latestQuoteAt,
    trRow?.lastSyncedAt,
    apConfig.row.lastSyncedAt,
    gmailWebhook.row.lastSyncedAt,
  ].filter((d): d is Date => Boolean(d));

  const lastSyncedAt =
    lastSyncedCandidates.sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

  return {
    lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
    latestRun: latestRun
      ? {
          id: latestRun.id,
          trigger: latestRun.trigger,
          status: latestRun.status,
          summary: latestRun.summary,
          finishedAt: latestRun.finishedAt?.toISOString() ?? null,
        }
      : null,
    sources: {
      ing: {
        state: ingExpired
          ? "expired"
          : ebRow?.status === "CONNECTED"
          ? ingDaysLeft !== null && ingDaysLeft <= 7
            ? "expiring"
            : "synced"
          : "unlinked",
        daysUntilExpiry: ingDaysLeft,
        lastSyncedAt: ebRow?.lastSyncedAt?.toISOString() ?? null,
      },
      etfs: {
        state: positions.length > 0 ? "synced" : "unlinked",
        count: positions.length,
        lastQuotedAt: latestQuoteAt?.toISOString() ?? null,
      },
      gmail: {
        state: gmailOAuthActive || gmailAppsScriptMode ? "synced" : "standby",
        mode: gmailOAuthActive
          ? "oauth"
          : gmailAppsScriptMode
          ? "apps_script"
          : "unlinked",
        oauthConfigured: gmailOAuthConfigured,
        webhookConfigured: gmailWebhookConfigured,
        webhookLastSyncedAt: gmailWebhook.row.lastSyncedAt?.toISOString() ?? null,
        webhookTotalReceived: gmailWebhook.meta.totalReceived,
        accounts: gmailWebhook.meta.syncedAccounts ?? [],
        lastSyncedAt:
          (gmailRow?.lastSyncedAt || gmailWebhook.row.lastSyncedAt)?.toISOString() ??
          null,
      },
      tradeRepublic: {
        state:
          trDaysStale !== null && trDaysStale > 14
            ? "stale"
            : trRow?.lastSyncedAt
            ? "synced"
            : "standby",
        daysSinceSync: trDaysStale,
        lastSyncedAt: trRow?.lastSyncedAt?.toISOString() ?? null,
      },
      applePay: {
        state: apConfig.row.enabled ? "active" : "paused",
        lastTapAt: apConfig.row.lastSyncedAt?.toISOString() ?? null,
      },
    },
  };
}
