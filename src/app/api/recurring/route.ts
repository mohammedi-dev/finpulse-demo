import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { roundCents } from "@/lib/finance";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore } from "@/lib/demo-data";

const createRecurringSchema = z.object({
  name: z.string().min(1).max(120),
  kind: z.enum(["INCOME", "EXPENSE"]),
  amount: z.number().min(0),
  frequency: z.enum(["MONTHLY", "ANNUAL", "VARIABLE"]).default("MONTHLY"),
  category: z.string().min(1).max(60),
  isVariable: z.boolean().default(false),
  activeMonths: z.string().default("1,2,3,4,5,6,7,8,9,10,11,12"),
  notes: z.string().max(300).optional().nullable(),
  active: z.boolean().default(true),
});

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return NextResponse.json({ items: getDemoStore().recurringItems });
  }
  try {
    const items = await prisma.recurringItem.findMany({
      orderBy: [{ kind: "asc" }, { amount: "desc" }],
    });
    return NextResponse.json({ items });
  } catch (err) {
    console.error("GET /api/recurring error:", err);
    return NextResponse.json({ error: "Failed to load recurring items" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();
    const parsed = createRecurringSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid recurring item", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (isDemoMode()) {
      const store = getDemoStore();
      const item = {
        id: `demo_rec_${Date.now()}`,
        name: d.name.trim(),
        kind: d.kind,
        amount: roundCents(d.amount),
        frequency: d.frequency,
        category: d.category.trim(),
        isVariable: d.isVariable || d.frequency === "VARIABLE",
        activeMonths: d.activeMonths,
        notes: d.notes?.trim() || null,
        active: d.active,
      };
      store.recurringItems.push(item);
      return NextResponse.json({ item }, { status: 201 });
    }
    const item = await prisma.recurringItem.create({
      data: {
        name: d.name.trim(),
        kind: d.kind,
        amount: roundCents(d.amount),
        frequency: d.frequency,
        category: d.category.trim(),
        isVariable: d.isVariable || d.frequency === "VARIABLE",
        activeMonths: d.activeMonths,
        notes: d.notes?.trim() || null,
        active: d.active,
      },
    });
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    console.error("POST /api/recurring error:", err);
    return NextResponse.json({ error: "Failed to create recurring item" }, { status: 500 });
  }
}
