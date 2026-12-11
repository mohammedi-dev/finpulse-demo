import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { roundCents } from "@/lib/finance";
import { enrichPositions, syncInvestmentsFromPositions } from "@/lib/portfolio";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore, syncDemoInvestmentsFromPositions } from "@/lib/demo-data";

const createPositionSchema = z.object({
  name: z.string().min(1).max(140),
  isin: z.string().max(24).optional().nullable(),
  ticker: z.string().max(24).optional().nullable(),
  assetType: z.enum(["ETF", "STOCK", "CRYPTO", "BOND"]).default("ETF"),
  quantity: z.number().min(0),
  avgEntryPrice: z.number().min(0),
  currentPrice: z.number().min(0).optional(),
  targetWeightPct: z.number().min(0).max(100).default(0),
  notes: z.string().max(300).optional().nullable(),
});

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return NextResponse.json(enrichPositions(getDemoStore().positions));
  }

  try {
    const rows = await prisma.portfolioPosition.findMany({ orderBy: { createdAt: "asc" } });
    return NextResponse.json(enrichPositions(rows));
  } catch (err) {
    console.error("GET /api/wealth/positions error:", err);
    return NextResponse.json({ error: "Failed to load portfolio positions" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;

  try {
    const body = await request.json();
    const parsed = createPositionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid portfolio position", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (isDemoMode()) {
      const store = getDemoStore();
      const position = {
        id: `demo_pos_${Date.now()}`,
        name: d.name.trim(),
        isin: d.isin?.trim().toUpperCase() || null,
        ticker: d.ticker?.trim().toUpperCase() || null,
        assetType: d.assetType,
        quantity: d.quantity,
        avgEntryPrice: roundCents(d.avgEntryPrice),
        currentPrice: roundCents(d.currentPrice ?? d.avgEntryPrice),
        dailyChangePct: 0,
        targetWeightPct: d.targetWeightPct,
        lastQuotedAt: new Date(),
        notes: d.notes?.trim() || null,
        createdAt: new Date(),
      };
      store.positions.push(position);
      const synced = syncDemoInvestmentsFromPositions();
      return NextResponse.json({ position, ...synced }, { status: 201 });
    }

    const position = await prisma.portfolioPosition.create({
      data: {
        name: d.name.trim(),
        isin: d.isin?.trim().toUpperCase() || null,
        ticker: d.ticker?.trim().toUpperCase() || null,
        assetType: d.assetType,
        quantity: d.quantity,
        avgEntryPrice: roundCents(d.avgEntryPrice),
        currentPrice: roundCents(d.currentPrice ?? d.avgEntryPrice),
        targetWeightPct: d.targetWeightPct,
        notes: d.notes?.trim() || null,
      },
    });

    const synced = await syncInvestmentsFromPositions();
    return NextResponse.json({ position, ...synced }, { status: 201 });
  } catch (err) {
    console.error("POST /api/wealth/positions error:", err);
    return NextResponse.json({ error: "Failed to create position" }, { status: 500 });
  }
}
