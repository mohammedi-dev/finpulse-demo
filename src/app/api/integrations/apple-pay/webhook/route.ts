import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  ingestApplePayTap,
  verifyApplePayBearer,
} from "@/lib/integrations/apple-pay";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

const applePayPayloadSchema = z
  .object({
    merchant: z.string().trim().min(1).max(160).optional(),
    name: z.string().trim().min(1).max(160).optional(),
    amount: z.union([z.number(), z.string().trim().min(1).max(60)]),
    card: z.string().trim().max(120).optional(),
    date: z.string().trim().max(80).optional(),
    note: z.string().trim().max(300).optional(),
    isRefund: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.merchant || v.name), {
    message: "Either 'merchant' or 'name' must be provided.",
    path: ["merchant"],
  });

export async function POST(request: NextRequest) {
  if (isDemoMode()) {
    return demoModeDisabledResponse("Apple Pay webhook");
  }
  try {
    const authHeader = request.headers.get("authorization") || "";
    const auth = await verifyApplePayBearer(prisma, authHeader);

    if (!auth.authorized) {
      return NextResponse.json(
        { error: "Unauthorized: invalid or missing Apple Pay Bearer token." },
        { status: 401 }
      );
    }

    if (!auth.enabled) {
      return NextResponse.json(
        { error: "Apple Pay Instant Sync is currently paused in FinPulse Settings." },
        { status: 403 }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = applePayPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Invalid Apple Pay webhook payload.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const merchant = (parsed.data.merchant || parsed.data.name || "").trim();
    const result = await ingestApplePayTap(prisma, {
      merchant,
      amount: parsed.data.amount,
      card: parsed.data.card,
      date: parsed.data.date,
      note: parsed.data.note,
      isRefund: parsed.data.isRefund,
    });

    return NextResponse.json(
      {
        ok: true,
        deduplicated: result.deduplicated,
        transaction: result.transaction,
        accountBalance: result.accountBalance,
      },
      { status: result.deduplicated ? 200 : 201 }
    );
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to process Apple Pay webhook.";
    const status = msg.includes("Invalid Apple Pay amount") || msg.includes("required") ? 400 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
