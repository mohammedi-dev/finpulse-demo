import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import {
  getGmailWebhookConfig,
  regenerateGmailWebhookSecret,
} from "@/lib/integrations/gmail-webhook";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

const actionSchema = z.object({
  action: z.enum(["reveal", "regenerate"]).optional().default("reveal"),
});

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Gmail webhook secret management");
  }

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid action." }, { status: 400 });
    }

    if (parsed.data.action === "regenerate") {
      const regenerated = await regenerateGmailWebhookSecret(prisma);
      return NextResponse.json({
        secret: regenerated.secret,
        maskedSecret: regenerated.maskedSecret,
        message: "Generated a new encrypted Gmail Apps Script Bearer secret.",
      });
    }

    const cfg = await getGmailWebhookConfig(prisma);
    return NextResponse.json({
      secret: cfg.secret,
      maskedSecret: cfg.maskedSecret,
    });
  } catch (err) {
    console.error("POST /api/integrations/gmail/secret error:", err);
    return NextResponse.json(
      { error: "Failed to access Gmail webhook secret." },
      { status: 500 }
    );
  }
}
