import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { saveEnableBankingConfig } from "@/lib/enable-banking";
import { demoModeDisabledResponse, isDemoMode } from "@/lib/demo-mode";

const configSchema = z.object({
  applicationId: z.string().trim().min(3, "Application ID is required").max(200),
  privateKeyPem: z.string().max(16000).optional(),
  aspspName: z.string().trim().min(1).max(80).optional(),
  aspspCountry: z.string().trim().length(2).optional(),
});

export async function POST(request: NextRequest) {
  const authError = await requireApiAuth();
  if (authError) return authError;
  if (isDemoMode()) {
    return demoModeDisabledResponse("Enable Banking configuration");
  }

  try {
    const body = await request.json();
    const parsed = configSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Invalid Enable Banking configuration payload.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    await saveEnableBankingConfig(prisma, parsed.data);

    return NextResponse.json({
      ok: true,
      message: "Enable Banking Application ID & RSA private key encrypted and saved.",
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to save Enable Banking configuration.";
    const status =
      msg.includes("Invalid PEM") ||
      msg.includes("Unsupported key type") ||
      msg.includes("Could not parse RSA") ||
      msg.includes("required")
        ? 400
        : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
