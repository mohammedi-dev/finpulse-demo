-- CreateTable
CREATE TABLE "PortfolioPosition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "isin" TEXT,
    "ticker" TEXT,
    "name" TEXT NOT NULL,
    "assetType" TEXT NOT NULL DEFAULT 'ETF',
    "quantity" REAL NOT NULL DEFAULT 0,
    "avgEntryPrice" REAL NOT NULL DEFAULT 0,
    "currentPrice" REAL NOT NULL DEFAULT 0,
    "dailyChangePct" REAL NOT NULL DEFAULT 0,
    "targetWeightPct" REAL NOT NULL DEFAULT 0,
    "lastQuotedAt" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
