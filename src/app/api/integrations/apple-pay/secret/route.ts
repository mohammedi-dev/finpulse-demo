import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import {
  getApplePayConfig,
  regenerateApplePaySecret,
} from "@/lib/integrations/apple-pay";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

const secretActionSchema = z.object({
  action: z.enum(["reveal", "regenerate"]).optional().default("regenerate"),
});

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Apple Pay secret management");
  }

  try {
    const raw = await request.json().catch(() => ({}));
    const parsed = secretActionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid secret action." }, { status: 400 });
    }

    if (parsed.data.action === "reveal") {
      const cfg = await getApplePayConfig(prisma);
      return NextResponse.json({
        secret: cfg.secret,
        maskedSecret: cfg.maskedSecret,
      });
    }

    const regenerated = await regenerateApplePaySecret(prisma);
    return NextResponse.json({
      secret: regenerated.secret,
      maskedSecret: regenerated.maskedSecret,
      message: "Generated a new encrypted Apple Pay webhook Bearer secret.",
    });
  } catch (err) {
    console.error("POST /api/integrations/apple-pay/secret error:", err);
    return NextResponse.json(
      { error: "Failed to manage Apple Pay secret." },
      { status: 500 }
    );
  }
}
