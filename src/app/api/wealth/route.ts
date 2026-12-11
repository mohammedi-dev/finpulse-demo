import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  deduplicateSnapshotsByDay,
  reconcileEtfPositions,
  roundCents,
  type EtfPositionLike,
} from "@/lib/finance";
import { enrichPositions } from "@/lib/portfolio";
import { isDemoMode } from "@/lib/demo-mode";
import { buildDemoWealthResponse, getDemoStore } from "@/lib/demo-data";

const updateWealthSchema = z.object({
  ingBalance: z.number().min(0).optional(),
  trCashBalance: z.number().min(0),
  trInvestBalance: z.number().min(0),
  trCashApy: z.number().min(0).max(20).optional(),
  date: z.string().optional(),
});

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return NextResponse.json(buildDemoWealthResponse());
  }
  try {
    const [accounts, snapshots, trConfig, dbPositions] = await Promise.all([
      prisma.account.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.wealthSnapshot.findMany({ orderBy: { date: "asc" } }),
      prisma.integrationConfig.findUnique({ where: { provider: "TRADE_REPUBLIC" } }),
      prisma.portfolioPosition.findMany({ orderBy: { createdAt: "asc" } }),
    ]);

    const trInvestAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");
    const enrichedPortfolio = enrichPositions(dbPositions);

    const latestSnap = snapshots[snapshots.length - 1] ?? null;
    let rawPositions: EtfPositionLike[] = enrichedPortfolio.positions.map((p) => ({
      isin: p.isin || undefined,
      name: p.name,
      quantity: p.quantity,
      value: p.marketValue,
    }));

    if (rawPositions.length === 0 && latestSnap?.positionsJson) {
      try {
        rawPositions = JSON.parse(latestSnap.positionsJson);
      } catch {
        rawPositions = [];
      }
    }

    const reconciledPositions = reconcileEtfPositions(
      rawPositions,
      trInvestAcc?.balance ?? 0
    );
    const chartSnapshots = deduplicateSnapshotsByDay(snapshots);

    return NextResponse.json({
      accounts,
      snapshots,
      chartSnapshots,
      positions: reconciledPositions.rows,
      portfolioPositions: enrichedPortfolio.positions,
      portfolioSummary: enrichedPortfolio.summary,
      positionsTotal: reconciledPositions.total,
      positionsDrift: reconciledPositions.drift,
      trIntegration: {
        status: trConfig?.status ?? "CONNECTED",
        lastSyncedAt: trConfig?.lastSyncedAt ?? null,
      },
    });
  } catch (err) {
    console.error("GET /api/wealth error:", err);
    return NextResponse.json({ error: "Failed to load wealth data" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = updateWealthSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid wealth update payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (isDemoMode()) {
      const store = getDemoStore();
      const ingAcc = store.accounts.find((a) => a.type === "ING");
      const trCashAcc = store.accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
      const trInvestAcc = store.accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");
      const now = d.date ? new Date(d.date) : new Date();
      const finalIng = roundCents(d.ingBalance ?? ingAcc?.balance ?? 0);
      const finalTrCash = roundCents(d.trCashBalance);
      const finalTrInvest = roundCents(d.trInvestBalance);
      const totalNetWorth = roundCents(finalIng + finalTrCash + finalTrInvest);
      if (ingAcc && d.ingBalance !== undefined) {
        ingAcc.balance = finalIng;
        ingAcc.lastSyncedAt = now;
      }
      if (trCashAcc) {
        trCashAcc.balance = finalTrCash;
        if (d.trCashApy !== undefined) trCashAcc.apy = roundCents(d.trCashApy);
        trCashAcc.lastSyncedAt = now;
      }
      if (trInvestAcc) {
        trInvestAcc.balance = finalTrInvest;
        trInvestAcc.lastSyncedAt = now;
      }
      const latestSnap = store.snapshots[store.snapshots.length - 1];
      const snapshot = {
        id: `demo_snap_${Date.now()}`,
        date: now,
        ingBalance: finalIng,
        trCashBalance: finalTrCash,
        trInvestBalance: finalTrInvest,
        totalNetWorth,
        source: "MANUAL",
        positionsJson: latestSnap?.positionsJson ?? null,
        createdAt: now,
      };
      store.snapshots.push(snapshot);
      return NextResponse.json({ snapshot }, { status: 201 });
    }

    const accounts = await prisma.account.findMany();
    const ingAcc = accounts.find((a) => a.type === "ING");
    const trCashAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
    const trInvestAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");

    const now = d.date ? new Date(d.date) : new Date();
    const finalIng = roundCents(d.ingBalance ?? ingAcc?.balance ?? 0);
    const finalTrCash = roundCents(d.trCashBalance);
    const finalTrInvest = roundCents(d.trInvestBalance);
    const totalNetWorth = roundCents(finalIng + finalTrCash + finalTrInvest);

    const latestSnap = await prisma.wealthSnapshot.findFirst({
      orderBy: { date: "desc" },
    });

    const snapshot = await prisma.$transaction(async (client) => {
      if (ingAcc && d.ingBalance !== undefined) {
        await client.account.update({
          where: { id: ingAcc.id },
          data: { balance: finalIng, lastSyncedAt: now },
        });
      }
      if (trCashAcc) {
        await client.account.update({
          where: { id: trCashAcc.id },
          data: {
            balance: finalTrCash,
            apy: d.trCashApy !== undefined ? roundCents(d.trCashApy) : trCashAcc.apy,
            lastSyncedAt: now,
          },
        });
      }
      if (trInvestAcc) {
        await client.account.update({
          where: { id: trInvestAcc.id },
          data: { balance: finalTrInvest, lastSyncedAt: now },
        });
      }

      return client.wealthSnapshot.create({
        data: {
          date: now,
          ingBalance: finalIng,
          trCashBalance: finalTrCash,
          trInvestBalance: finalTrInvest,
          totalNetWorth,
          source: "MANUAL",
          positionsJson: latestSnap?.positionsJson ?? null,
        },
      });
    });

    return NextResponse.json({ snapshot }, { status: 201 });
  } catch (err) {
    console.error("POST /api/wealth error:", err);
    return NextResponse.json({ error: "Failed to log wealth snapshot" }, { status: 500 });
  }
}

const patchApySchema = z.object({
  trCashApy: z.number().min(0).max(20),
});

export async function PATCH(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = patchApySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid APY value", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    if (isDemoMode()) {
      const store = getDemoStore();
      const trCashAcc = store.accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
      if (!trCashAcc) {
        return NextResponse.json({ error: "Trade Republic Cash account not found" }, { status: 404 });
      }
      trCashAcc.apy = roundCents(parsed.data.trCashApy);
      return NextResponse.json({ ok: true, apy: trCashAcc.apy });
    }
    const trCashAcc = await prisma.account.findFirst({
      where: { type: "TRADE_REPUBLIC_CASH" },
    });
    if (!trCashAcc) {
      return NextResponse.json({ error: "Trade Republic Cash account not found" }, { status: 404 });
    }
    const updated = await prisma.account.update({
      where: { id: trCashAcc.id },
      data: { apy: roundCents(parsed.data.trCashApy) },
    });
    return NextResponse.json({ ok: true, apy: updated.apy });
  } catch (err) {
    console.error("PATCH /api/wealth error:", err);
    return NextResponse.json({ error: "Failed to update APY" }, { status: 500 });
  }
}
