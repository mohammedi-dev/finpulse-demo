import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { ingestApplePayTap } from "@/lib/integrations/apple-pay";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

export async function POST() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Apple Pay test tap");
  }

  try {
    const result = await ingestApplePayTap(prisma, {
      merchant: "Albert Heijn (Test Tap)",
      amount: "€4,25",
      card: "ING Betaalpas",
      note: "Simulated iOS Shortcut tap",
    });

    return NextResponse.json(
      {
        ok: true,
        deduplicated: result.deduplicated,
        transaction: result.transaction,
        accountBalance: result.accountBalance,
        message: result.deduplicated
          ? "Test tap deduplicated (identical tap within 60 seconds)."
          : "Recorded test Apple Pay tap: Albert Heijn (Test Tap) -€4.25.",
      },
      { status: result.deduplicated ? 200 : 201 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Test Apple Pay tap failed.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
