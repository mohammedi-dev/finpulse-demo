import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { roundCents } from "@/lib/finance";
import { getActiveTrWebhookSecret } from "@/lib/integrations/tr-secret";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

const webhookSchema = z
  .object({
    dryRun: z.boolean().optional(),
    cashBalance: z.number().min(0).optional(),
    investmentsBalance: z.number().min(0).optional(),
    timestamp: z.string().optional(),
    positions: z
      .array(
        z.object({
          isin: z.string().optional(),
          ticker: z.string().optional(),
          name: z.string().min(1),
          quantity: z.number().optional(),
          avgEntryPrice: z.number().optional(),
          currentPrice: z.number().optional(),
          value: z.number().min(0),
        })
      )
      .optional(),
    syncPositions: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.dryRun === true ||
      (typeof v.cashBalance === "number" && typeof v.investmentsBalance === "number"),
    {
      message: "cashBalance and investmentsBalance are required unless dryRun is true.",
    }
  );

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function POST(request: NextRequest) {
  if (isDemoMode()) {
    return demoModeDisabledResponse("Trade Republic webhook");
  }
  try {
    const authHeader = request.headers.get("authorization") || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const providedToken = match?.[1]?.trim() || "";
    const expectedSecret = await getActiveTrWebhookSecret(prisma);

    if (!expectedSecret || !providedToken || !timingSafeEquals(providedToken, expectedSecret)) {
      return NextResponse.json(
        { error: "Unauthorized: Invalid or missing Trade Republic Bearer token." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const parsed = webhookSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid webhook payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;

    if (d.dryRun) {
      const trCash = await prisma.account.findFirst({
        where: { type: "TRADE_REPUBLIC_CASH" },
        select: { id: true, balance: true, lastSyncedAt: true },
      });
      return NextResponse.json({
        ok: true,
        dryRun: true,
        verified: true,
        message:
          "Trade Republic webhook authenticated & reachable (dry-run — no balances modified).",
        accountFound: Boolean(trCash),
      });
    }

    const syncTime = d.timestamp ? new Date(d.timestamp) : new Date();
    if (Number.isNaN(syncTime.getTime())) {
      return NextResponse.json({ error: "Invalid timestamp format" }, { status: 400 });
    }

    const accounts = await prisma.account.findMany();
    const ingAcc = accounts.find((a) => a.type === "ING");
    const trCashAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
    const trInvestAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");

    const ingBal = roundCents(ingAcc?.balance ?? 0);
    const cashBal = roundCents(d.cashBalance ?? 0);
    const investBal = roundCents(d.investmentsBalance ?? 0);
    const totalNetWorth = roundCents(ingBal + cashBal + investBal);

    const snapshot = await prisma.$transaction(async (client) => {
      if (trCashAcc) {
        await client.account.update({
          where: { id: trCashAcc.id },
          data: { balance: cashBal, lastSyncedAt: syncTime },
        });
      }
      if (trInvestAcc) {
        await client.account.update({
          where: { id: trInvestAcc.id },
          data: { balance: investBal, lastSyncedAt: syncTime },
        });
      }

      await client.integrationConfig.upsert({
        where: { provider: "TRADE_REPUBLIC" },
        update: {
          enabled: true,
          status: "CONNECTED",
          lastSyncedAt: syncTime,
          lastError: null,
        },
        create: {
          provider: "TRADE_REPUBLIC",
          enabled: true,
          status: "CONNECTED",
          lastSyncedAt: syncTime,
          metadataJson: JSON.stringify({ syncMode: "WEBHOOK" }),
        },
      });

      if (d.syncPositions && d.positions && d.positions.length > 0) {
        const syncedIds: string[] = [];
        for (const p of d.positions) {
          const isin = p.isin?.trim().toUpperCase() || null;
          const qty = p.quantity && p.quantity > 0 ? p.quantity : 1;
          const unitPrice =
            p.currentPrice && p.currentPrice > 0
              ? roundCents(p.currentPrice)
              : qty > 0
              ? roundCents(p.value / qty)
              : 0;
          const avgBuy =
            p.avgEntryPrice && p.avgEntryPrice > 0
              ? roundCents(p.avgEntryPrice)
              : unitPrice;

          const existingPos = isin
            ? await client.portfolioPosition.findFirst({ where: { isin } })
            : await client.portfolioPosition.findFirst({ where: { name: p.name } });

          if (existingPos) {
            await client.portfolioPosition.update({
              where: { id: existingPos.id },
              data: {
                name: p.name,
                ticker: p.ticker || existingPos.ticker,
                quantity: qty,
                avgEntryPrice: avgBuy > 0 ? avgBuy : existingPos.avgEntryPrice,
                currentPrice: unitPrice > 0 ? unitPrice : existingPos.currentPrice,
                targetWeightPct:
                  d.positions.length === 1 ? 100 : existingPos.targetWeightPct,
                lastQuotedAt: syncTime,
              },
            });
            syncedIds.push(existingPos.id);
          } else {
            const created = await client.portfolioPosition.create({
              data: {
                isin,
                ticker: p.ticker || null,
                name: p.name,
                assetType: "ETF",
                quantity: qty,
                avgEntryPrice: avgBuy,
                currentPrice: unitPrice,
                targetWeightPct: d.positions.length === 1 ? 100 : 0,
                lastQuotedAt: syncTime,
              },
            });
            syncedIds.push(created.id);
          }
        }

        // Remove stale/sold/seed positions not present in authoritative Trade Republic sync
        if (syncedIds.length > 0) {
          await client.portfolioPosition.deleteMany({
            where: { id: { notIn: syncedIds } },
          });
        }
      }

      return client.wealthSnapshot.create({
        data: {
          date: syncTime,
          ingBalance: ingBal,
          trCashBalance: cashBal,
          trInvestBalance: investBal,
          totalNetWorth,
          source: "WEBHOOK",
          positionsJson: d.positions ? JSON.stringify(d.positions) : null,
        },
      });
    });

    return NextResponse.json({
      ok: true,
      syncedAt: syncTime.toISOString(),
      snapshot,
    });
  } catch (err) {
    console.error("POST /api/integrations/trade-republic error:", err);
    return NextResponse.json({ error: "Trade Republic webhook failed" }, { status: 500 });
  }
}
