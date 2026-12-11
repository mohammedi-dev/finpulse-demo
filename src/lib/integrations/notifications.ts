import { PrismaClient } from "@prisma/client";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { calculateBudgetEnvelopes } from "@/lib/finance";
import { formatEuro, formatDateShort, getDaysUntil } from "@/lib/format";

export interface NotificationCredentials {
  discordWebhookUrl?: string;
  telegramBotToken?: string;
  telegramChatId?: string;
}

export interface NotificationMetadata {
  channel: "DISCORD" | "TELEGRAM";
  remindDaysBefore: number;
}

export async function getNotificationConfig(prisma: PrismaClient) {
  const row = await prisma.integrationConfig.findUnique({
    where: { provider: "NOTIFICATIONS" },
  });
  let creds: NotificationCredentials = {};
  if (row?.encryptedCredentials) {
    try {
      creds = decryptJson<NotificationCredentials>(row.encryptedCredentials);
    } catch {
      creds = {};
    }
  }
  const meta: NotificationMetadata = row?.metadataJson
    ? (JSON.parse(row.metadataJson) as NotificationMetadata)
    : { channel: "DISCORD", remindDaysBefore: 3 };

  return { row, creds, meta };
}

export async function saveNotificationConfig(
  prisma: PrismaClient,
  input: {
    enabled: boolean;
    channel: "DISCORD" | "TELEGRAM";
    remindDaysBefore: number;
    discordWebhookUrl?: string;
    telegramBotToken?: string;
    telegramChatId?: string;
  }
) {
  const { creds: existing } = await getNotificationConfig(prisma);
  const nextCreds: NotificationCredentials = {
    discordWebhookUrl:
      input.discordWebhookUrl !== undefined && input.discordWebhookUrl.trim() !== ""
        ? input.discordWebhookUrl.trim()
        : existing.discordWebhookUrl,
    telegramBotToken:
      input.telegramBotToken !== undefined && input.telegramBotToken.trim() !== ""
        ? input.telegramBotToken.trim()
        : existing.telegramBotToken,
    telegramChatId:
      input.telegramChatId !== undefined && input.telegramChatId.trim() !== ""
        ? input.telegramChatId.trim()
        : existing.telegramChatId,
  };

  const configured =
    input.channel === "DISCORD"
      ? Boolean(nextCreds.discordWebhookUrl)
      : Boolean(nextCreds.telegramBotToken && nextCreds.telegramChatId);

  return prisma.integrationConfig.upsert({
    where: { provider: "NOTIFICATIONS" },
    update: {
      enabled: input.enabled,
      status: configured && input.enabled ? "CONNECTED" : "DISCONNECTED",
      encryptedCredentials: encryptJson(nextCreds),
      metadataJson: JSON.stringify({
        channel: input.channel,
        remindDaysBefore: input.remindDaysBefore,
      }),
      lastError: null,
    },
    create: {
      provider: "NOTIFICATIONS",
      enabled: input.enabled,
      status: configured && input.enabled ? "CONNECTED" : "DISCONNECTED",
      encryptedCredentials: encryptJson(nextCreds),
      metadataJson: JSON.stringify({
        channel: input.channel,
        remindDaysBefore: input.remindDaysBefore,
      }),
    },
  });
}

export async function buildDailyDigest(prisma: PrismaClient, remindDaysBefore = 7) {
  const [accounts, openInvoices, ingConfig, envelopes, transactions] = await Promise.all([
    prisma.account.findMany(),
    prisma.invoice.findMany({
      where: { status: { in: ["OPEN", "PAYMENT_PLAN"] } },
      orderBy: { dueDate: "asc" },
    }),
    prisma.integrationConfig.findUnique({ where: { provider: "ENABLE_BANKING_ING" } }),
    prisma.budgetEnvelope.findMany({ where: { active: true } }),
    prisma.transaction.findMany({
      select: { date: true, amount: true, category: true, type: true },
    }),
  ]);

  const ingBal = accounts.find((a) => a.type === "ING")?.balance ?? 0;
  const trCashBal = accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH")?.balance ?? 0;
  const trInvestBal = accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST")?.balance ?? 0;

  const urgentBills = openInvoices.filter(
    (i) => i.reminderLevel !== "NONE" || getDaysUntil(i.dueDate) <= remindDaysBefore
  );

  const ingDaysLeft = ingConfig?.consentExpiresAt
    ? Math.max(
        0,
        Math.ceil((ingConfig.consentExpiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
      )
    : null;

  const budgetSummary = calculateBudgetEnvelopes(envelopes, transactions);
  const budgetAlerts = budgetSummary.envelopes.filter((e) => e.paceStatus !== "ON_PACE");

  const lines: string[] = [
    `**FinPulse Daily Digest**`,
    `• Net Worth: **${formatEuro(ingBal + trCashBal + trInvestBal)}** (ING ${formatEuro(
      ingBal
    )} · TR Cash ${formatEuro(trCashBal)} · ETFs ${formatEuro(trInvestBal)})`,
  ];

  if (urgentBills.length > 0) {
    lines.push(
      `• **Urgent Bills (${urgentBills.length}):** ` +
        urgentBills
          .map(
            (b) =>
              `${b.vendor} ${formatEuro(b.amount)} (due ${formatDateShort(b.dueDate)}${
                b.reminderLevel !== "NONE" ? `, ${b.reminderLevel} REMINDER` : ""
              })`
          )
          .join(" | ")
    );
  } else {
    lines.push(`• Bills: All clear — no urgent invoices within ${remindDaysBefore} days.`);
  }

  const ingExpired =
    ingConfig?.status === "EXPIRED" ||
    (ingConfig?.consentExpiresAt ? ingConfig.consentExpiresAt.getTime() <= Date.now() : false);

  if (ingExpired) {
    lines.push(
      `• **PSD2 Alert:** ING Enable Banking consent has expired — reconnect in Settings to resume live syncing.`
    );
  } else if (ingDaysLeft !== null && ingDaysLeft <= 7) {
    lines.push(
      `• **PSD2 Alert:** ING Enable Banking consent expires in ${ingDaysLeft} day${ingDaysLeft === 1 ? "" : "s"} — renew soon in Settings.`
    );
  }

  if (budgetAlerts.length > 0) {
    lines.push(
      `• **Budget Pace Alerts:** ` +
        budgetAlerts
          .map(
            (e) => `${e.category} ${formatEuro(e.spent)} / ${formatEuro(e.monthlyLimit)}`
          )
          .join(" | ")
    );
  }

  return {
    text: lines.join("\n"),
    urgentBillsCount: urgentBills.length,
    budgetAlertsCount: budgetAlerts.length,
    ingConsentWarning: ingExpired || (ingDaysLeft !== null && ingDaysLeft <= 7),
  };
}

export async function dispatchNotification(
  prisma: PrismaClient,
  messageText: string
): Promise<{ sent: boolean; channel: string; error?: string }> {
  const { creds, meta } = await getNotificationConfig(prisma);

  if (meta.channel === "DISCORD") {
    if (!creds.discordWebhookUrl) {
      return { sent: false, channel: "DISCORD", error: "Discord webhook URL not configured." };
    }
    const res = await fetch(creds.discordWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: messageText }),
    });
    if (!res.ok) {
      return { sent: false, channel: "DISCORD", error: `Discord returned HTTP ${res.status}` };
    }
    return { sent: true, channel: "DISCORD" };
  }

  if (!creds.telegramBotToken || !creds.telegramChatId) {
    return {
      sent: false,
      channel: "TELEGRAM",
      error: "Telegram Bot Token and Chat ID are required.",
    };
  }
  const tgUrl = `https://api.telegram.org/bot${encodeURIComponent(
    creds.telegramBotToken
  )}/sendMessage`;
  const res = await fetch(tgUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: creds.telegramChatId,
      text: messageText.replace(/\*\*/g, "*"),
      parse_mode: "Markdown",
    }),
  });
  if (!res.ok) {
    return { sent: false, channel: "TELEGRAM", error: `Telegram returned HTTP ${res.status}` };
  }
  return { sent: true, channel: "TELEGRAM" };
}
