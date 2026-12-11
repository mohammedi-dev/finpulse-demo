import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { refreshPortfolioMarketPrices } from "@/lib/market-prices";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore, syncDemoInvestmentsFromPositions } from "@/lib/demo-data";

export async function POST() {
  const authError = await requireApiAuth();
  if (authError) return authError;

  if (isDemoMode()) {
    const store = getDemoStore();
    const now = new Date();
    for (const pos of store.positions) {
      pos.lastQuotedAt = now;
    }
    const enriched = syncDemoInvestmentsFromPositions();
    return NextResponse.json({
      ok: true,
      liveQuotesFetched: store.positions.length,
      totalPositions: store.positions.length,
      newInvestTotal: enriched.summary.totalMarketValue,
      ...enriched,
    });
  }

  try {
    const result = await refreshPortfolioMarketPrices(prisma);
    if (result.totalPositions === 0) {
      return NextResponse.json(
        { error: "Add at least one portfolio position before refreshing live quotes." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      liveQuotesFetched: result.liveQuotesFetched,
      totalPositions: result.totalPositions,
      newInvestTotal: result.totalMarketValue,
      ...(result.enriched ?? {}),
    });
  } catch (err) {
    console.error("POST /api/wealth/refresh-quotes error:", err);
    return NextResponse.json({ error: "Failed to refresh live quotes" }, { status: 500 });
  }
}
