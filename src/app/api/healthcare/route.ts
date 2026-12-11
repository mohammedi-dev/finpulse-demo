import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { calculateDeductibleProgress, roundCents } from "@/lib/finance";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

const upsertHealthcareSchema = z.object({
  year: z.number().int().min(2024).max(2035),
  deductibleLimit: z.number().min(0),
  deductibleUsed: z.number().min(0).optional(),
  deductiblePending: z.number().min(0).optional(),
  deductibleReserved: z.number().min(0).optional(),
  monthlyReserveTarget: z.number().min(0).optional(),
  dentalLimit: z.number().min(0).optional(),
  dentalUsed: z.number().min(0).optional(),
  dentalCoveragePct: z.number().min(0).max(100).optional(),
});

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    const store = getDemoStore();
    return NextResponse.json({
      years: store.healthcareYears
        .slice()
        .sort((a, b) => a.year - b.year)
        .map((y) => calculateDeductibleProgress(y)),
    });
  }
  try {
    const years = await prisma.healthcareYear.findMany({ orderBy: { year: "asc" } });
    return NextResponse.json({
      years: years.map((y) => calculateDeductibleProgress(y)),
    });
  } catch (err) {
    console.error("GET /api/healthcare error:", err);
    return NextResponse.json({ error: "Failed to load healthcare config" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = upsertHealthcareSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid healthcare configuration", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (isDemoMode()) {
      const store = getDemoStore();
      const existing = store.healthcareYears.find((y) => y.year === d.year);
      const limit = roundCents(d.deductibleLimit);
      const defaultMonthly = roundCents(limit / 12);
      if (existing) {
        existing.deductibleLimit = limit;
        if (d.deductibleUsed !== undefined) existing.deductibleUsed = roundCents(d.deductibleUsed);
        if (d.deductiblePending !== undefined) existing.deductiblePending = roundCents(d.deductiblePending);
        if (d.deductibleReserved !== undefined) existing.deductibleReserved = roundCents(d.deductibleReserved);
        if (d.monthlyReserveTarget !== undefined) existing.monthlyReserveTarget = roundCents(d.monthlyReserveTarget);
        if (d.dentalLimit !== undefined) existing.dentalLimit = roundCents(d.dentalLimit);
        if (d.dentalUsed !== undefined) existing.dentalUsed = roundCents(d.dentalUsed);
        if (d.dentalCoveragePct !== undefined) existing.dentalCoveragePct = d.dentalCoveragePct;
        return NextResponse.json({ year: calculateDeductibleProgress(existing) });
      }
      const created = {
        year: d.year,
        deductibleLimit: limit,
        deductibleUsed: roundCents(d.deductibleUsed ?? 0),
        deductiblePending: roundCents(d.deductiblePending ?? 0),
        deductibleReserved: roundCents(d.deductibleReserved ?? 0),
        monthlyReserveTarget: roundCents(d.monthlyReserveTarget ?? defaultMonthly),
        dentalLimit: roundCents(d.dentalLimit ?? 0),
        dentalUsed: roundCents(d.dentalUsed ?? 0),
        dentalCoveragePct: d.dentalCoveragePct ?? 75,
      };
      store.healthcareYears.push(created);
      return NextResponse.json({ year: calculateDeductibleProgress(created) });
    }
    const existing = await prisma.healthcareYear.findUnique({ where: { year: d.year } });
    const limit = roundCents(d.deductibleLimit);
    const defaultMonthly = roundCents(limit / 12);

    const saved = await prisma.healthcareYear.upsert({
      where: { year: d.year },
      update: {
        deductibleLimit: limit,
        deductibleUsed:
          d.deductibleUsed !== undefined ? roundCents(d.deductibleUsed) : existing?.deductibleUsed ?? 0,
        deductiblePending:
          d.deductiblePending !== undefined
            ? roundCents(d.deductiblePending)
            : existing?.deductiblePending ?? 0,
        deductibleReserved:
          d.deductibleReserved !== undefined
            ? roundCents(d.deductibleReserved)
            : existing?.deductibleReserved ?? 0,
        monthlyReserveTarget:
          d.monthlyReserveTarget !== undefined
            ? roundCents(d.monthlyReserveTarget)
            : existing?.monthlyReserveTarget ?? defaultMonthly,
        dentalLimit:
          d.dentalLimit !== undefined ? roundCents(d.dentalLimit) : existing?.dentalLimit ?? 0,
        dentalUsed:
          d.dentalUsed !== undefined ? roundCents(d.dentalUsed) : existing?.dentalUsed ?? 0,
        dentalCoveragePct:
          d.dentalCoveragePct !== undefined
            ? d.dentalCoveragePct
            : existing?.dentalCoveragePct ?? 75,
      },
      create: {
        year: d.year,
        deductibleLimit: limit,
        deductibleUsed: roundCents(d.deductibleUsed ?? 0),
        deductiblePending: roundCents(d.deductiblePending ?? 0),
        deductibleReserved: roundCents(d.deductibleReserved ?? 0),
        monthlyReserveTarget: roundCents(d.monthlyReserveTarget ?? defaultMonthly),
        dentalLimit: roundCents(d.dentalLimit ?? 0),
        dentalUsed: roundCents(d.dentalUsed ?? 0),
        dentalCoveragePct: d.dentalCoveragePct ?? 75,
      },
    });

    return NextResponse.json({ year: calculateDeductibleProgress(saved) });
  } catch (err) {
    console.error("PUT /api/healthcare error:", err);
    return NextResponse.json({ error: "Failed to save healthcare config" }, { status: 500 });
  }
}
