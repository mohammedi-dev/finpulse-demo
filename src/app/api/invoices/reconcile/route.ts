import { requireApiAuth } from "@/lib/api-auth";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { reconcileInvoicesWithTransactions } from "@/lib/reconcile";
import { isDemoMode } from "@/lib/demo-mode";

export async function POST() {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return NextResponse.json({ matchedCount: 0, matchedInvoiceIds: [] });
  }
  try {
    const result = await reconcileInvoicesWithTransactions(prisma);
    return NextResponse.json(result);
  } catch (err) {
    console.error("POST /api/invoices/reconcile error:", err);
    return NextResponse.json({ error: "Failed to reconcile invoices" }, { status: 500 });
  }
}
