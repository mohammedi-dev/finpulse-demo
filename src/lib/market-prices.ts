import { PrismaClient } from "@prisma/client";
import { roundCents } from "@/lib/finance";
import { enrichPositions } from "@/lib/portfolio";

export interface MarketQuote {
  isin?: string;
  symbol: string;
  priceEur: number;
  changePct: number;
  source: "LIVE_YAHOO" | "FALLBACK_CACHED";
  asOf: string;
}

const ISIN_TO_EUR_SYMBOL: Record<string, { symbol: string; fallbackPriceEur: number }> = {
  IE00BK5BQT80: { symbol: "VWCE.DE", fallbackPriceEur: 129.4 },
  IE00B5BMR087: { symbol: "SXR8.DE", fallbackPriceEur: 562.5 },
  IE00B4L5Y983: { symbol: "EUNL.DE", fallbackPriceEur: 103.2 },
  IE00B3RBWM25: { symbol: "VGWL.DE", fallbackPriceEur: 132.1 },
  IE00B4L5YC18: { symbol: "IS3N.DE", fallbackPriceEur: 33.4 },
  IE00BKX55T58: { symbol: "VWRL.AS", fallbackPriceEur: 131.0 },
  IE00B53SZB19: { symbol: "CNDX.AS", fallbackPriceEur: 1120.0 },
  NL0010273215: { symbol: "ASML.AS", fallbackPriceEur: 685.0 },
};

export function parseYahooChartResponse(
  json: unknown,
  symbol: string,
  isin?: string
): MarketQuote | null {
  const payload = json as {
    chart?: {
      result?: Array<{
        meta?: {
          regularMarketPrice?: number;
          chartPreviousClose?: number;
          previousClose?: number;
          currency?: string;
        };
      }>;
    };
  };

  const meta = payload?.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  const prevClose = meta?.chartPreviousClose ?? meta?.previousClose ?? price;

  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    return null;
  }

  const changePct =
    typeof prevClose === "number" && prevClose > 0
      ? roundCents(((price - prevClose) / prevClose) * 100)
      : 0;

  return {
    isin: isin || undefined,
    symbol,
    priceEur: roundCents(price),
    changePct,
    source: "LIVE_YAHOO",
    asOf: new Date().toISOString(),
  };
}

async function fetchYahooChartWithRetry(
  symbol: string,
  fetchImpl: typeof fetch,
  retries = 2
): Promise<unknown | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?interval=1d&range=5d`;

  for (let attempt = 0; attempt < retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetchImpl(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 FinPulse/3.0",
          Accept: "application/json",
        },
        cache: "no-store",
      });
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // retry once
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export async function fetchEurMarketQuote(
  params: {
    isin?: string | null;
    ticker?: string | null;
    existingPrice?: number;
  },
  fetchImpl: typeof fetch = fetch
): Promise<MarketQuote | null> {
  const isinUpper = params.isin?.trim().toUpperCase() || "";
  const known = isinUpper ? ISIN_TO_EUR_SYMBOL[isinUpper] : undefined;
  const symbol = params.ticker?.trim().toUpperCase() || known?.symbol || "";

  if (!symbol) return null;

  const json = await fetchYahooChartWithRetry(symbol, fetchImpl, 2);
  if (json) {
    const parsed = parseYahooChartResponse(json, symbol, isinUpper || undefined);
    if (parsed) return parsed;
  }

  const fallback =
    params.existingPrice && params.existingPrice > 0
      ? roundCents(params.existingPrice)
      : known?.fallbackPriceEur ?? 0;

  if (fallback <= 0) return null;

  return {
    isin: isinUpper || undefined,
    symbol,
    priceEur: fallback,
    changePct: 0,
    source: "FALLBACK_CACHED",
    asOf: new Date().toISOString(),
  };
}

/**
 * Upserts a single daily WealthSnapshot for the current UTC calendar day so autonomous
 * syncs keep historical net worth fresh without creating duplicate intraday rows.
 */
export async function upsertDailyWealthSnapshot(
  prisma: PrismaClient,
  input: {
    ingBalance: number;
    trCashBalance: number;
    trInvestBalance: number;
    source: string;
    positionsJson: string | null;
    now?: Date;
  }
) {
  const now = input.now ?? new Date();
  const dayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  );
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

  const totalNetWorth = roundCents(
    input.ingBalance + input.trCashBalance + input.trInvestBalance
  );

  const existingToday = await prisma.wealthSnapshot.findFirst({
    where: {
      date: { gte: dayStart, lt: dayEnd },
    },
    orderBy: { date: "desc" },
  });

  if (existingToday) {
    return prisma.wealthSnapshot.update({
      where: { id: existingToday.id },
      data: {
        date: now,
        ingBalance: roundCents(input.ingBalance),
        trCashBalance: roundCents(input.trCashBalance),
        trInvestBalance: roundCents(input.trInvestBalance),
        totalNetWorth,
        source: input.source,
        positionsJson: input.positionsJson ?? existingToday.positionsJson,
      },
    });
  }

  return prisma.wealthSnapshot.create({
    data: {
      date: now,
      ingBalance: roundCents(input.ingBalance),
      trCashBalance: roundCents(input.trCashBalance),
      trInvestBalance: roundCents(input.trInvestBalance),
      totalNetWorth,
      source: input.source,
      positionsJson: input.positionsJson,
    },
  });
}

export async function refreshPortfolioMarketPrices(
  prisma: PrismaClient,
  fetchImpl: typeof fetch = fetch
) {
  const rows = await prisma.portfolioPosition.findMany({
    orderBy: { createdAt: "asc" },
  });

  if (rows.length === 0) {
    return {
      ok: true,
      liveQuotesFetched: 0,
      totalPositions: 0,
      totalMarketValue: 0,
      snapshotId: null as string | null,
    };
  }

  let liveQuotesFetched = 0;
  const now = new Date();

  for (const pos of rows) {
    const quote = await fetchEurMarketQuote(
      {
        isin: pos.isin,
        ticker: pos.ticker,
        existingPrice: pos.currentPrice || pos.avgEntryPrice,
      },
      fetchImpl
    );

    if (!quote) continue;
    if (quote.source === "LIVE_YAHOO") liveQuotesFetched++;

    await prisma.portfolioPosition.update({
      where: { id: pos.id },
      data: {
        ticker: pos.ticker || quote.symbol,
        currentPrice: quote.priceEur,
        dailyChangePct: quote.changePct,
        lastQuotedAt: now,
      },
    });
  }

  const refreshedRows = await prisma.portfolioPosition.findMany({
    orderBy: { createdAt: "asc" },
  });
  const enriched = enrichPositions(refreshedRows);
  const totalInvest = enriched.summary.totalMarketValue;

  const accounts = await prisma.account.findMany();
  const ingAcc = accounts.find((a) => a.type === "ING");
  const trCashAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
  const trInvestAcc = accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST");

  if (trInvestAcc) {
    await prisma.account.update({
      where: { id: trInvestAcc.id },
      data: { balance: totalInvest, lastSyncedAt: now },
    });
  }

  const snapshot = await upsertDailyWealthSnapshot(prisma, {
    ingBalance: roundCents(ingAcc?.balance ?? 0),
    trCashBalance: roundCents(trCashAcc?.balance ?? 0),
    trInvestBalance: totalInvest,
    source: "AUTO_PRICE",
    positionsJson: JSON.stringify(
      enriched.positions.map((p) => ({
        isin: p.isin || undefined,
        name: p.name,
        quantity: p.quantity,
        value: p.marketValue,
      }))
    ),
    now,
  });

  return {
    ok: true,
    liveQuotesFetched,
    totalPositions: refreshedRows.length,
    totalMarketValue: totalInvest,
    snapshotId: snapshot.id,
    enriched,
  };
}
