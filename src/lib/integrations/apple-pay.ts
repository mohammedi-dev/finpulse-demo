import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { decryptJson, encryptJson, maskSecret } from "@/lib/crypto";
import { categorizeTransaction } from "@/lib/parsers/ing-csv";
import { roundCents } from "@/lib/finance";

export const APPLE_PAY_PROVIDER = "APPLE_PAY_SHORTCUT";
const DOUBLE_FIRE_WINDOW_MS = 60 * 1000;

export interface ApplePayCredentials {
  applePaySecret: string;
}

export interface ApplePayMetadata {
  totalTaps: number;
  reconciledTaps: number;
}

export interface ApplePayTapInput {
  merchant: string;
  amount: number | string;
  card?: string;
  date?: string;
  note?: string;
  isRefund?: boolean;
}

export function generateApplePaySecret(): string {
  return `ap_live_${crypto.randomBytes(20).toString("hex")}`;
}

export function timingSafeTokenEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided.trim(), "utf8");
  const b = Buffer.from(expected.trim(), "utf8");
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

/**
 * Parses messy iOS Shortcuts amount values into a signed EUR number.
 * Examples:
 * - "€12,50" -> -12.5
 * - "€ 12.50" -> -12.5
 * - "-12,50" -> -12.5
 * - "12.50 EUR" -> -12.5
 * - "1.250,75" -> -1250.75
 * - 4.25 -> -4.25
 * - { amount: "€12,50", isRefund: true } -> +12.5
 */
export function parseApplePayAmount(
  input: number | string,
  isRefund = false
): number {
  let numeric: number;

  if (typeof input === "number") {
    numeric = input;
  } else {
    const raw = input
      .trim()
      .replace(/[€$£]/g, "")
      .replace(/\bEUR\b/gi, "")
      .replace(/\s+/g, "");

    if (!raw) {
      throw new Error("Amount is empty.");
    }

    let normalized = raw;
    const hasComma = normalized.includes(",");
    const hasDot = normalized.includes(".");

    if (hasComma && hasDot) {
      // Determine decimal separator by whichever appears last
      if (normalized.lastIndexOf(",") > normalized.lastIndexOf(".")) {
        // European: 1.250,75 -> 1250.75
        normalized = normalized.replace(/\./g, "").replace(",", ".");
      } else {
        // US: 1,250.75 -> 1250.75
        normalized = normalized.replace(/,/g, "");
      }
    } else if (hasComma) {
      normalized = normalized.replace(",", ".");
    }

    numeric = Number.parseFloat(normalized);
  }

  if (!Number.isFinite(numeric) || numeric === 0) {
    throw new Error(`Invalid Apple Pay amount: "${String(input)}"`);
  }

  const abs = Math.abs(numeric);
  const signed = isRefund ? abs : -abs;
  return roundCents(signed);
}

export async function getApplePayConfig(prisma: PrismaClient) {
  let row = await prisma.integrationConfig.findUnique({
    where: { provider: APPLE_PAY_PROVIDER },
  });

  let creds: ApplePayCredentials | null = null;
  if (row?.encryptedCredentials) {
    try {
      creds = decryptJson<ApplePayCredentials>(row.encryptedCredentials);
    } catch {
      creds = null;
    }
  }

  // Auto-provision an encrypted secret on first access so Apple Pay is ready out-of-the-box
  if (!creds?.applePaySecret) {
    const generated =
      process.env.APPLE_PAY_SYNC_SECRET?.trim() || generateApplePaySecret();
    creds = { applePaySecret: generated };
    row = await prisma.integrationConfig.upsert({
      where: { provider: APPLE_PAY_PROVIDER },
      update: {
        encryptedCredentials: encryptJson(creds),
      },
      create: {
        provider: APPLE_PAY_PROVIDER,
        enabled: true,
        status: "CONNECTED",
        encryptedCredentials: encryptJson(creds),
        metadataJson: JSON.stringify({ totalTaps: 0, reconciledTaps: 0 }),
      },
    });
  }

  let meta: ApplePayMetadata = { totalTaps: 0, reconciledTaps: 0 };
  if (row?.metadataJson) {
    try {
      const parsed = JSON.parse(row.metadataJson) as Partial<ApplePayMetadata>;
      meta = {
        totalTaps: parsed.totalTaps ?? 0,
        reconciledTaps: parsed.reconciledTaps ?? 0,
      };
    } catch {
      // default meta
    }
  }

  return {
    row: row!,
    secret: creds.applePaySecret,
    maskedSecret: maskSecret(creds.applePaySecret),
    meta,
  };
}

export async function regenerateApplePaySecret(prisma: PrismaClient) {
  const newSecret = generateApplePaySecret();
  const existing = await prisma.integrationConfig.findUnique({
    where: { provider: APPLE_PAY_PROVIDER },
  });

  await prisma.integrationConfig.upsert({
    where: { provider: APPLE_PAY_PROVIDER },
    update: {
      encryptedCredentials: encryptJson<ApplePayCredentials>({
        applePaySecret: newSecret,
      }),
    },
    create: {
      provider: APPLE_PAY_PROVIDER,
      enabled: existing?.enabled ?? true,
      status: existing?.status ?? "CONNECTED",
      encryptedCredentials: encryptJson<ApplePayCredentials>({
        applePaySecret: newSecret,
      }),
      metadataJson:
        existing?.metadataJson ?? JSON.stringify({ totalTaps: 0, reconciledTaps: 0 }),
    },
  });

  return { secret: newSecret, maskedSecret: maskSecret(newSecret) };
}

export async function setApplePayEnabled(prisma: PrismaClient, enabled: boolean) {
  await getApplePayConfig(prisma);
  return prisma.integrationConfig.update({
    where: { provider: APPLE_PAY_PROVIDER },
    data: {
      enabled,
      status: enabled ? "CONNECTED" : "PAUSED",
    },
  });
}

export async function verifyApplePayBearer(
  prisma: PrismaClient,
  authHeader: string
): Promise<{ authorized: boolean; enabled: boolean }> {
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim() || "";
  if (!token) return { authorized: false, enabled: false };

  const { row, secret } = await getApplePayConfig(prisma);
  const authorized = timingSafeTokenEqual(token, secret);
  return { authorized, enabled: row.enabled };
}

export async function ingestApplePayTap(
  prisma: PrismaClient,
  input: ApplePayTapInput
) {
  const merchant = input.merchant.trim();
  if (!merchant) {
    throw new Error("Merchant name is required.");
  }

  const amount = parseApplePayAmount(input.amount, Boolean(input.isRefund));
  let tapDate = new Date();
  if (input.date && input.date.trim()) {
    const parsed = new Date(input.date.trim());
    if (!Number.isNaN(parsed.getTime())) {
      tapDate = parsed;
    }
  }

  const [ingAccount, rules, apConfig] = await Promise.all([
    prisma.account.findFirst({ where: { type: "ING" } }),
    prisma.categorizationRule.findMany(),
    getApplePayConfig(prisma),
  ]);

  if (!ingAccount) {
    throw new Error("ING Checking account not found.");
  }

  // 60-second double-fire idempotency guard (identical merchant + exact amount)
  const cutoff = new Date(Date.now() - DOUBLE_FIRE_WINDOW_MS);
  const recentTaps = await prisma.transaction.findMany({
    where: {
      accountId: ingAccount.id,
      source: "apple_pay_shortcut",
      createdAt: { gte: cutoff },
    },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  const duplicate = recentTaps.find(
    (t) =>
      t.counterparty.toLowerCase() === merchant.toLowerCase() &&
      Math.abs(t.amount - amount) <= 0.01
  );

  if (duplicate) {
    return {
      deduplicated: true,
      transaction: duplicate,
      accountBalance: ingAccount.balance,
    };
  }

  const descParts = [
    input.note?.trim(),
    input.card?.trim() ? `Apple Pay (${input.card.trim()})` : "Apple Pay tap",
  ].filter(Boolean);
  const description = descParts.join(" · ");

  const categorized = categorizeTransaction(merchant, description, amount, rules);
  const nextBalance = roundCents(ingAccount.balance + amount);
  const now = new Date();

  const created = await prisma.$transaction(async (tx) => {
    const inserted = await tx.transaction.create({
      data: {
        accountId: ingAccount.id,
        date: tapDate,
        counterparty: merchant,
        description,
        amount,
        type: categorized.type,
        category: categorized.category,
        mutationCode: "AP",
        source: "apple_pay_shortcut",
        reconciliationStatus: "pending_settlement",
      },
      include: {
        account: { select: { id: true, name: true, type: true } },
      },
    });

    await tx.account.update({
      where: { id: ingAccount.id },
      data: {
        balance: nextBalance,
        lastSyncedAt: now,
      },
    });

    await tx.integrationConfig.update({
      where: { provider: APPLE_PAY_PROVIDER },
      data: {
        lastSyncedAt: now,
        metadataJson: JSON.stringify({
          totalTaps: apConfig.meta.totalTaps + 1,
          reconciledTaps: apConfig.meta.reconciledTaps,
        }),
      },
    });

    return inserted;
  });

  return {
    deduplicated: false,
    transaction: created,
    accountBalance: nextBalance,
  };
}
