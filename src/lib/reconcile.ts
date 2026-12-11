import { PrismaClient } from "@prisma/client";
import { roundCents } from "./finance";

export interface ReconcileMatch {
  invoiceId: string;
  vendor: string;
  amount: number;
  transactionId: string;
  transactionDate: Date;
  matchReason: "PAYMENT_REFERENCE" | "VENDOR_AND_AMOUNT";
}

export interface IncomingSettledTransaction {
  accountId: string;
  amount: number;
  date: Date;
  counterparty: string;
  description: string;
  counterpartyIban?: string | null;
  category: string;
  type: string;
  mutationCode?: string | null;
  externalHash?: string | null;
  externalId?: string | null;
  source: string;
}

export interface ApplePayReconcileResult {
  reconciled: boolean;
  mergedTransactionId?: string;
}

const FOUR_DAYS_MS = 4 * 24 * 60 * 60 * 1000;

function normalizeDigits(str: string | null | undefined): string {
  return (str ?? "").replace(/\D/g, "");
}

function normalizeMerchantTokens(str: string): string[] {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !["bv", "nv", "nl", "pin", "pas", "betaalautomaat"].includes(token));
}

function computeMerchantSimilarity(a: string, b: string): number {
  const normA = a.toLowerCase().trim();
  const normB = b.toLowerCase().trim();
  if (!normA || !normB) return 0;
  if (normA === normB) return 100;
  if (normA.includes(normB) || normB.includes(normA)) return 80;

  const tokensA = normalizeMerchantTokens(normA);
  const tokensB = new Set(normalizeMerchantTokens(normB));
  if (tokensA.length === 0 || tokensB.size === 0) return 0;

  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) {
      overlap++;
      continue;
    }
    for (const bt of tokensB) {
      if ((t.length >= 3 && bt.startsWith(t)) || (bt.length >= 3 && t.startsWith(bt))) {
        overlap += 0.7;
        break;
      }
    }
  }
  return Math.round((overlap / Math.max(tokensA.length, tokensB.size)) * 75);
}

/**
 * Reconciles an incoming official settled ING transaction (from Enable Banking or CSV/Excel/PDF import)
 * against pending Apple Pay iOS Shortcut transactions on the same account:
 * - Exact same signed amount (within €0.01)
 * - Within ±4 days of the tap date
 * - Prefers strongest fuzzy merchant match when multiple same-amount taps exist
 *
 * When matched, upgrades/merges the pending record into the official settled transaction so
 * zero duplicate rows are created and account balances are never double-subtracted.
 */
export async function reconcilePendingApplePayTransaction(
  prisma: PrismaClient,
  incoming: IncomingSettledTransaction
): Promise<ApplePayReconcileResult> {
  const windowStart = new Date(incoming.date.getTime() - FOUR_DAYS_MS);
  const windowEnd = new Date(incoming.date.getTime() + FOUR_DAYS_MS);

  const candidates = await prisma.transaction.findMany({
    where: {
      accountId: incoming.accountId,
      source: "apple_pay_shortcut",
      reconciliationStatus: "pending_settlement",
      date: {
        gte: windowStart,
        lte: windowEnd,
      },
    },
    orderBy: { date: "desc" },
  });

  const amountMatches = candidates.filter(
    (c) => Math.abs(c.amount - incoming.amount) <= 0.01
  );

  if (amountMatches.length === 0) {
    return { reconciled: false };
  }

  const incomingHaystack = `${incoming.counterparty} ${incoming.description}`;
  const ranked = amountMatches
    .map((candidate) => {
      const candidateHaystack = `${candidate.counterparty} ${candidate.description}`;
      const similarity = Math.max(
        computeMerchantSimilarity(candidate.counterparty, incoming.counterparty),
        computeMerchantSimilarity(candidateHaystack, incomingHaystack)
      );
      const timeDiffMs = Math.abs(candidate.date.getTime() - incoming.date.getTime());
      return { candidate, similarity, timeDiffMs };
    })
    .sort((a, b) => {
      if (b.similarity !== a.similarity) return b.similarity - a.similarity;
      return a.timeDiffMs - b.timeDiffMs;
    });

  const winner = ranked[0].candidate;

  await prisma.transaction.update({
    where: { id: winner.id },
    data: {
      date: incoming.date,
      counterparty: incoming.counterparty,
      description: incoming.description,
      counterpartyIban: incoming.counterpartyIban ?? winner.counterpartyIban,
      amount: roundCents(incoming.amount),
      type: incoming.type,
      category:
        incoming.category && incoming.category !== "Uncategorized"
          ? incoming.category
          : winner.category,
      mutationCode: incoming.mutationCode ?? winner.mutationCode,
      externalHash: incoming.externalHash ?? winner.externalHash,
      externalId: incoming.externalId ?? winner.externalId,
      source: incoming.source,
      reconciliationStatus: "settled",
    },
  });

  return { reconciled: true, mergedTransactionId: winner.id };
}

/**
 * Recalculates HealthcareYear deductiblePending from all OPEN/PAYMENT_PLAN deductible invoices,
 * ensuring healthcare cards stay strictly accurate after invoice mutations.
 */
export async function syncHealthcareYearStats(prisma: PrismaClient, year: number) {
  const existing = await prisma.healthcareYear.findUnique({ where: { year } });
  if (!existing) return null;

  const openDeductibleInvoices = await prisma.invoice.findMany({
    where: {
      isDeductible: true,
      deductibleYear: year,
      status: { in: ["OPEN", "PAYMENT_PLAN"] },
    },
    include: { installments: true },
  });

  let pending = 0;
  for (const inv of openDeductibleInvoices) {
    if (inv.status === "OPEN") {
      pending += inv.amount;
    } else if (inv.status === "PAYMENT_PLAN") {
      pending += inv.installments
        .filter((i) => i.status !== "PAID")
        .reduce((sum, i) => sum + i.amount, 0);
    }
  }

  return prisma.healthcareYear.update({
    where: { year },
    data: {
      deductiblePending: roundCents(pending),
    },
  });
}

/**
 * Automatically reconciles OPEN invoices against unlinked outgoing ING transactions
 * by matching paymentReference OR vendor keyword + exact amount (within €0.01).
 */
export async function reconcileInvoicesWithTransactions(
  prisma: PrismaClient
): Promise<{ matchedCount: number; matches: ReconcileMatch[] }> {
  const openInvoices = await prisma.invoice.findMany({
    where: { status: "OPEN" },
    orderBy: { dueDate: "asc" },
  });

  if (openInvoices.length === 0) {
    return { matchedCount: 0, matches: [] };
  }

  const candidateTxs = await prisma.transaction.findMany({
    where: {
      invoiceId: null,
      amount: { lt: 0 },
    },
    orderBy: { date: "desc" },
  });

  const usedTxIds = new Set<string>();
  const matches: ReconcileMatch[] = [];

  for (const inv of openInvoices) {
    const invRef = normalizeDigits(inv.paymentReference);
    const vendorToken = inv.vendor.split(/\s+/)[0]?.toLowerCase() ?? "";

    let matchedTx = null as (typeof candidateTxs)[number] | null;
    let reason: "PAYMENT_REFERENCE" | "VENDOR_AND_AMOUNT" | null = null;

    // 1. Exact payment reference match
    if (invRef.length >= 10) {
      matchedTx =
        candidateTxs.find(
          (tx) =>
            !usedTxIds.has(tx.id) &&
            normalizeDigits(`${tx.description} ${tx.counterparty}`).includes(invRef)
        ) ?? null;
      if (matchedTx) reason = "PAYMENT_REFERENCE";
    }

    // 2. Vendor keyword + exact amount match
    if (!matchedTx && vendorToken.length >= 3) {
      matchedTx =
        candidateTxs.find((tx) => {
          if (usedTxIds.has(tx.id)) return false;
          const amountClose = Math.abs(Math.abs(tx.amount) - inv.amount) <= 0.01;
          if (!amountClose) return false;
          const haystack = `${tx.counterparty} ${tx.description}`.toLowerCase();
          return haystack.includes(vendorToken);
        }) ?? null;
      if (matchedTx) reason = "VENDOR_AND_AMOUNT";
    }

    if (matchedTx && reason) {
      usedTxIds.add(matchedTx.id);

      await prisma.$transaction(async (txClient) => {
        await txClient.invoice.update({
          where: { id: inv.id },
          data: {
            status: "PAID",
            paidAt: matchedTx!.date,
            paidFromAccountId: matchedTx!.accountId,
          },
        });

        await txClient.transaction.update({
          where: { id: matchedTx!.id },
          data: { invoiceId: inv.id },
        });

        if (inv.isDeductible && inv.deductibleYear) {
          const hc = await txClient.healthcareYear.findUnique({
            where: { year: inv.deductibleYear },
          });
          if (hc) {
            await txClient.healthcareYear.update({
              where: { year: inv.deductibleYear },
              data: {
                deductibleUsed: roundCents(Math.min(hc.deductibleLimit, hc.deductibleUsed + inv.amount)),
                deductiblePending: roundCents(Math.max(0, hc.deductiblePending - inv.amount)),
              },
            });
          }
        }

        if (inv.isDental) {
          const year = inv.dueDate.getUTCFullYear();
          const hc = await txClient.healthcareYear.findUnique({ where: { year } });
          if (hc && hc.dentalLimit > 0) {
            const covered = roundCents(inv.amount * (hc.dentalCoveragePct / 100));
            await txClient.healthcareYear.update({
              where: { year },
              data: {
                dentalUsed: roundCents(Math.min(hc.dentalLimit, hc.dentalUsed + covered)),
              },
            });
          }
        }
      });

      matches.push({
        invoiceId: inv.id,
        vendor: inv.vendor,
        amount: inv.amount,
        transactionId: matchedTx.id,
        transactionDate: matchedTx.date,
        matchReason: reason,
      });
    }
  }

  return { matchedCount: matches.length, matches };
}
