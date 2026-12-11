import { requireApiAuth } from "@/lib/api-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { computeBatchCategorizationPlan } from "@/lib/categorization";
import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStore, type DemoRule } from "@/lib/demo-data";

const createRuleSchema = z.object({
  pattern: z.string().min(2).max(120),
  category: z.string().min(1).max(80),
  type: z.enum(["INCOME", "EXPENSE", "TRANSFER", "INVESTMENT"]).optional(),
});

export async function GET() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    const store = getDemoStore();
    return NextResponse.json({
      rules: store.rules.slice().sort((a, b) => a.pattern.localeCompare(b.pattern)),
    });
  }
  try {
    const rules = await prisma.categorizationRule.findMany({
      orderBy: { pattern: "asc" },
    });
    return NextResponse.json({ rules });
  } catch (err) {
    console.error("GET /api/rules error:", err);
    return NextResponse.json({ error: "Failed to load rules" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  try {
    const body = await request.json();

    if (isDemoMode()) {
      const store = getDemoStore();
      if (body?.action === "apply-all") {
        const sortedRules = [...store.rules].sort(
          (a, b) => b.pattern.length - a.pattern.length
        );
        let updatedCount = 0;
        for (const tx of store.transactions) {
          const haystack = `${tx.counterparty} ${tx.description}`.toUpperCase();
          const match = sortedRules.find((r) => haystack.includes(r.pattern.toUpperCase()));
          if (match) {
            const needsCategory = match.category !== tx.category;
            const needsType = Boolean(match.type && match.type !== tx.type);
            if (needsCategory || needsType) {
              tx.category = match.category;
              if (match.type) tx.type = match.type;
              updatedCount++;
            }
          }
        }
        return NextResponse.json({ ok: true, updatedCount });
      }

      if (body?.action === "auto-categorize-uncategorized") {
        const previewOnly = Boolean(body?.previewOnly);
        const uncategorized = store.transactions.filter(
          (t) => t.category === "Uncategorized"
        );
        const plan = computeBatchCategorizationPlan(uncategorized, store.rules, {
          onlyUncategorized: true,
          includeDefaultDutchRules: true,
        });
        if (previewOnly) {
          return NextResponse.json({
            ok: true,
            previewOnly: true,
            matchCount: plan.matches.length,
            matches: plan.matches,
          });
        }
        for (const r of plan.rulesToUpsert) {
          if (!store.rules.some((x) => x.pattern === r.pattern)) {
            store.rules.push({
              id: `demo_rule_${Date.now()}_${store.rules.length}`,
              pattern: r.pattern,
              category: r.category,
              type: r.type,
            });
          }
        }
        const previousStates = plan.matches.map((m) => ({
          id: m.id,
          category: m.previousCategory,
          type: m.previousType,
        }));
        const updatedIds: string[] = [];
        for (const m of plan.matches) {
          const tx = store.transactions.find((t) => t.id === m.id);
          if (tx) {
            tx.category = m.nextCategory;
            if (m.nextType) {
              tx.type = m.nextType as DemoRule["type"] & string;
            }
            updatedIds.push(m.id);
          }
        }
        return NextResponse.json({
          ok: true,
          updatedCount: updatedIds.length,
          updatedIds,
          rulesAdded: plan.rulesToUpsert.length,
          previousStates,
          summary:
            updatedIds.length > 0
              ? `Auto-categorized ${updatedIds.length} transaction${
                  updatedIds.length === 1 ? "" : "s"
                } using Dutch merchant rules.`
              : "No uncategorized transactions matched known Dutch merchant rules.",
        });
      }

      if (body?.action === "undo-batch" && Array.isArray(body?.updates)) {
        for (const item of body.updates) {
          const tx = store.transactions.find((t) => t.id === item.id);
          if (tx) {
            tx.category = String(item.category);
            if (item.type) tx.type = item.type;
          }
        }
        return NextResponse.json({ ok: true, revertedCount: body.updates.length });
      }

      const parsed = createRuleSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: "Invalid rule payload", details: parsed.error.flatten() },
          { status: 400 }
        );
      }
      const pattern = parsed.data.pattern.trim().toUpperCase();
      const existing = store.rules.find((r) => r.pattern === pattern);
      if (existing) {
        existing.category = parsed.data.category.trim();
        existing.type = parsed.data.type ?? null;
        return NextResponse.json({ rule: existing }, { status: 201 });
      }
      const rule: DemoRule = {
        id: `demo_rule_${Date.now()}`,
        pattern,
        category: parsed.data.category.trim(),
        type: parsed.data.type ?? null,
      };
      store.rules.push(rule);
      return NextResponse.json({ rule }, { status: 201 });
    }

    // Special action: re-apply all saved rules across transactions
    if (body?.action === "apply-all") {
      const [rules, txs] = await Promise.all([
        prisma.categorizationRule.findMany(),
        prisma.transaction.findMany(),
      ]);
      const sortedRules = [...rules].sort((a, b) => b.pattern.length - a.pattern.length);
      let updatedCount = 0;

      for (const tx of txs) {
        const haystack = `${tx.counterparty} ${tx.description}`.toUpperCase();
        const match = sortedRules.find((r) => haystack.includes(r.pattern.toUpperCase()));
        if (match) {
          const needsCategory = match.category !== tx.category;
          const needsType = Boolean(match.type && match.type !== tx.type);
          if (needsCategory || needsType) {
            await prisma.transaction.update({
              where: { id: tx.id },
              data: {
                category: match.category,
                ...(match.type ? { type: match.type } : {}),
              },
            });
            updatedCount++;
          }
        }
      }

      return NextResponse.json({ ok: true, updatedCount });
    }

    // Batch smart auto-categorization across Uncategorized transactions
    if (body?.action === "auto-categorize-uncategorized") {
      const previewOnly = Boolean(body?.previewOnly);
      const [rules, uncategorizedTxs] = await Promise.all([
        prisma.categorizationRule.findMany(),
        prisma.transaction.findMany({
          where: { category: "Uncategorized" },
          select: {
            id: true,
            counterparty: true,
            description: true,
            amount: true,
            category: true,
            type: true,
          },
        }),
      ]);

      const plan = computeBatchCategorizationPlan(uncategorizedTxs, rules, {
        onlyUncategorized: true,
        includeDefaultDutchRules: true,
      });

      if (previewOnly) {
        return NextResponse.json({
          ok: true,
          previewOnly: true,
          matchCount: plan.matches.length,
          matches: plan.matches,
        });
      }

      const previousStates = plan.matches.map((m) => ({
        id: m.id,
        category: m.previousCategory,
        type: m.previousType,
      }));
      const updatedIds: string[] = [];

      await prisma.$transaction(async (client) => {
        for (const rule of plan.rulesToUpsert) {
          await client.categorizationRule.upsert({
            where: { pattern: rule.pattern },
            update: {},
            create: {
              pattern: rule.pattern,
              category: rule.category,
              type: rule.type,
            },
          });
        }

        for (const m of plan.matches) {
          await client.transaction.update({
            where: { id: m.id },
            data: {
              category: m.nextCategory,
              ...(m.nextType ? { type: m.nextType } : {}),
            },
          });
          updatedIds.push(m.id);
        }
      });

      return NextResponse.json({
        ok: true,
        updatedCount: updatedIds.length,
        updatedIds,
        rulesAdded: plan.rulesToUpsert.length,
        previousStates,
        summary:
          updatedIds.length > 0
            ? `Auto-categorized ${updatedIds.length} transaction${
                updatedIds.length === 1 ? "" : "s"
              } using Dutch merchant rules.`
            : "No uncategorized transactions matched known Dutch merchant rules.",
      });
    }

    // Undo a previous batch auto-categorization
    if (body?.action === "undo-batch" && Array.isArray(body?.updates)) {
      const undoSchema = z.array(
        z.object({
          id: z.string().min(1),
          category: z.string().min(1).max(80),
          type: z.enum(["INCOME", "EXPENSE", "TRANSFER", "INVESTMENT"]).optional(),
        })
      );
      const parsedUndo = undoSchema.safeParse(body.updates);
      if (!parsedUndo.success) {
        return NextResponse.json({ error: "Invalid undo payload" }, { status: 400 });
      }
      await prisma.$transaction(async (client) => {
        for (const item of parsedUndo.data) {
          await client.transaction.updateMany({
            where: { id: item.id },
            data: {
              category: item.category,
              ...(item.type ? { type: item.type } : {}),
            },
          });
        }
      });
      return NextResponse.json({ ok: true, revertedCount: parsedUndo.data.length });
    }

    const parsed = createRuleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid rule payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const pattern = parsed.data.pattern.trim().toUpperCase();
    const rule = await prisma.categorizationRule.upsert({
      where: { pattern },
      update: { category: parsed.data.category.trim(), type: parsed.data.type ?? null },
      create: {
        pattern,
        category: parsed.data.category.trim(),
        type: parsed.data.type ?? null,
      },
    });

    return NextResponse.json({ rule }, { status: 201 });
  } catch (err) {
    console.error("POST /api/rules error:", err);
    return NextResponse.json({ error: "Failed to save rule" }, { status: 500 });
  }
}
