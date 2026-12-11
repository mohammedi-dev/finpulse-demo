import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  ingestGmailWebhookInvoice,
  verifyGmailWebhookBearer,
} from "@/lib/integrations/gmail-webhook";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

const gmailWebhookSchema = z.object({
  subject: z.string().trim().min(1).max(300),
  from: z.string().trim().min(1).max(200),
  date: z.string().trim().max(80).optional(),
  snippet: z.string().max(12000).optional(),
  body: z.string().max(24000).optional(),
  pdfText: z.string().max(24000).optional(),
  messageId: z.string().trim().max(180).optional(),
  paymentReference: z.string().trim().max(80).optional(),
});

export async function POST(request: NextRequest) {
  if (isDemoMode()) {
    return demoModeDisabledResponse("Gmail webhook");
  }
  try {
    const authHeader = request.headers.get("authorization") || "";
    const authorized = await verifyGmailWebhookBearer(prisma, authHeader);
    if (!authorized) {
      return NextResponse.json(
        { error: "Unauthorized: invalid or missing Gmail webhook Bearer token." },
        { status: 401 }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = gmailWebhookSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Invalid Gmail webhook payload.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const result = await ingestGmailWebhookInvoice(prisma, parsed.data);
    return NextResponse.json(result, {
      status: result.deduplicated || result.skipped ? 200 : 201,
    });
  } catch (err) {
    console.error("POST /api/integrations/gmail/webhook error:", err);
    return NextResponse.json(
      { error: "Failed to process Gmail invoice webhook." },
      { status: 500 }
    );
  }
}
