import { roundCents } from "@/lib/finance";

export interface LiveQuoteResult {
  isin?: string;
  symbol: string;
  priceEur: number;
  changePct: number;
  source: "LIVE_YAHOO" | "FALLBACK_CACHED";
  asOf: string;
}

const ISIN_TO_YAHOO_SYMBOL: Record<string, { symbol: string; fallbackPriceEur: number }> = {
  IE00BK5BQT80: { symbol: "VWCE.DE", fallbackPriceEur: 129.4 },
  IE00B5BMR087: { symbol: "SXR8.DE", fallbackPriceEur: 562.5 },
  IE00B4L5Y983: { symbol: "EUNL.DE", fallbackPriceEur: 103.2 },
  IE00B3RBWM25: { symbol: "VGWL.DE", fallbackPriceEur: 132.1 },
  IE00B4L5YC18: { symbol: "IS3N.DE", fallbackPriceEur: 33.4 },
  IE00BKX55T58: { symbol: "VWRL.AS", fallbackPriceEur: 131.0 },
  IE00B53SZB19: { symbol: "CNDX.AS", fallbackPriceEur: 1120.0 },
  NL0010273215: { symbol: "ASML.AS", fallbackPriceEur: 685.0 },
};

async function resolveSymbolFromYahooSearch(query: string): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=5`,
      {
        signal: controller.signal,
        headers: { "User-Agent": "Mozilla/5.0 FinPulse/2.0", Accept: "application/json" },
        cache: "no-store",
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      quotes?: Array<{ symbol?: string; exchange?: string }>;
    };
    const quotes = data.quotes ?? [];
    // Prefer EUR-denominated European exchanges (.DE, .AS, .PA, .MI)
    const euroMatch = quotes.find(
      (q) =>
        q.symbol &&
        (q.symbol.endsWith(".DE") ||
          q.symbol.endsWith(".AS") ||
          q.symbol.endsWith(".PA") ||
          q.symbol.endsWith("-EUR"))
    );
    return euroMatch?.symbol || quotes[0]?.symbol || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchLiveQuoteBySymbolOrIsin(params: {
  isin?: string | null;
  ticker?: string | null;
  existingPrice?: number;
}): Promise<LiveQuoteResult | null> {
  const isinUpper = params.isin?.trim().toUpperCase() || "";
  const known = isinUpper ? ISIN_TO_YAHOO_SYMBOL[isinUpper] : undefined;

  let symbol = params.ticker?.trim().toUpperCase() || known?.symbol || "";
  if (!symbol && isinUpper) {
    symbol = (await resolveSymbolFromYahooSearch(isinUpper)) || "";
  }
  if (!symbol) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      symbol
    )}?interval=1d&range=5d`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 FinPulse/2.0", Accept: "application/json" },
      cache: "no-store",
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
          };
        }>;
      };
    };

    const meta = json.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    const prevClose = meta?.chartPreviousClose ?? price;

    if (typeof price === "number" && price > 0) {
      const changePct =
        prevClose && prevClose > 0 ? roundCents(((price - prevClose) / prevClose) * 100) : 0;
      return {
        isin: isinUpper || undefined,
        symbol,
        priceEur: roundCents(price),
        changePct,
        source: "LIVE_YAHOO",
        asOf: new Date().toISOString(),
      };
    }
    throw new Error("No price");
  } catch {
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
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchLiveEtfQuoteByIsin(
  isin: string,
  existingUnitPrice?: number
): Promise<LiveQuoteResult | null> {
  return fetchLiveQuoteBySymbolOrIsin({ isin, existingPrice: existingUnitPrice });
}
