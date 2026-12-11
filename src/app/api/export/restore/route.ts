import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

const backupSchema = z.object({
  app: z.literal("FinPulse"),
  data: z.object({
    accounts: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        type: z.string(),
        iban: z.string().nullable().optional(),
        currency: z.string().default("EUR"),
        balance: z.number(),
        apy: z.number().default(0),
      })
    ),
    recurringItems: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.string(),
        amount: z.number(),
        frequency: z.string().default("MONTHLY"),
        category: z.string(),
        isVariable: z.boolean().default(false),
        activeMonths: z.string().default("1,2,3,4,5,6,7,8,9,10,11,12"),
        notes: z.string().nullable().optional(),
        active: z.boolean().default(true),
      })
    ),
    healthcareYears: z.array(
      z.object({
        year: z.number().int(),
        deductibleLimit: z.number(),
        deductibleUsed: z.number().default(0),
        deductiblePending: z.number().default(0),
        deductibleReserved: z.number().default(0),
        monthlyReserveTarget: z.number().default(33.33),
        dentalLimit: z.number().default(0),
        dentalUsed: z.number().default(0),
        dentalCoveragePct: z.number().default(75),
      })
    ),
    savingsGoals: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        targetAmount: z.number(),
        currentAmount: z.number().default(0),
        deadline: z.string(),
        priority: z.number().int().default(1),
        notes: z.string().nullable().optional(),
      })
    ),
    categorizationRules: z
      .array(
        z.object({
          pattern: z.string(),
          category: z.string(),
          type: z.string().nullable().optional(),
        })
      )
      .optional()
      .default([]),
  }),
});

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Backup restore");
  }
  try {
    const json = await request.json();
    const parsed = backupSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid FinPulse JSON backup format.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const d = parsed.data.data;

    await prisma.$transaction(async (client) => {
      for (const acc of d.accounts) {
        await client.account.upsert({
          where: { id: acc.id },
          update: {
            name: acc.name,
            type: acc.type,
            iban: acc.iban ?? null,
            balance: acc.balance,
            apy: acc.apy,
          },
          create: {
            id: acc.id,
            name: acc.name,
            type: acc.type,
            iban: acc.iban ?? null,
            currency: acc.currency,
            balance: acc.balance,
            apy: acc.apy,
          },
        });
      }

      for (const rec of d.recurringItems) {
        await client.recurringItem.upsert({
          where: { id: rec.id },
          update: {
            name: rec.name,
            kind: rec.kind,
            amount: rec.amount,
            frequency: rec.frequency,
            category: rec.category,
            isVariable: rec.isVariable,
            activeMonths: rec.activeMonths,
            notes: rec.notes ?? null,
            active: rec.active,
          },
          create: {
            id: rec.id,
            name: rec.name,
            kind: rec.kind,
            amount: rec.amount,
            frequency: rec.frequency,
            category: rec.category,
            isVariable: rec.isVariable,
            activeMonths: rec.activeMonths,
            notes: rec.notes ?? null,
            active: rec.active,
          },
        });
      }

      for (const hc of d.healthcareYears) {
        await client.healthcareYear.upsert({
          where: { year: hc.year },
          update: {
            deductibleLimit: hc.deductibleLimit,
            deductibleUsed: hc.deductibleUsed,
            deductiblePending: hc.deductiblePending,
            deductibleReserved: hc.deductibleReserved,
            monthlyReserveTarget: hc.monthlyReserveTarget,
            dentalLimit: hc.dentalLimit,
            dentalUsed: hc.dentalUsed,
            dentalCoveragePct: hc.dentalCoveragePct,
          },
          create: hc,
        });
      }

      for (const goal of d.savingsGoals) {
        await client.savingsGoal.upsert({
          where: { id: goal.id },
          update: {
            name: goal.name,
            targetAmount: goal.targetAmount,
            currentAmount: goal.currentAmount,
            deadline: new Date(goal.deadline),
            priority: goal.priority,
            notes: goal.notes ?? null,
          },
          create: {
            id: goal.id,
            name: goal.name,
            targetAmount: goal.targetAmount,
            currentAmount: goal.currentAmount,
            deadline: new Date(goal.deadline),
            priority: goal.priority,
            notes: goal.notes ?? null,
          },
        });
      }

      for (const rule of d.categorizationRules) {
        await client.categorizationRule.upsert({
          where: { pattern: rule.pattern.toUpperCase() },
          update: { category: rule.category, type: rule.type ?? null },
          create: {
            pattern: rule.pattern.toUpperCase(),
            category: rule.category,
            type: rule.type ?? null,
          },
        });
      }
    });

    return NextResponse.json({
      ok: true,
      restored: {
        accounts: d.accounts.length,
        recurringItems: d.recurringItems.length,
        healthcareYears: d.healthcareYears.length,
        savingsGoals: d.savingsGoals.length,
        categorizationRules: d.categorizationRules.length,
      },
    });
  } catch (err) {
    console.error("POST /api/export/restore error:", err);
    return NextResponse.json({ error: "Failed to restore backup" }, { status: 500 });
  }
}
