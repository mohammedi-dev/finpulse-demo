import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { decryptJson, encryptJson } from "@/lib/crypto";

interface TrSecretCreds {
  webhookSecret: string;
}

export async function getActiveTrWebhookSecret(prisma: PrismaClient): Promise<string> {
  const row = await prisma.integrationConfig.findUnique({
    where: { provider: "TRADE_REPUBLIC" },
  });
  if (row?.encryptedCredentials) {
    try {
      const parsed = decryptJson<TrSecretCreds>(row.encryptedCredentials);
      if (parsed.webhookSecret) return parsed.webhookSecret;
    } catch {
      // fall back to env
    }
  }
  return process.env.TR_SYNC_SECRET || "";
}

export async function regenerateTrWebhookSecret(prisma: PrismaClient): Promise<string> {
  const newSecret = `tr_finpulse_${crypto.randomBytes(20).toString("hex")}`;
  await prisma.integrationConfig.upsert({
    where: { provider: "TRADE_REPUBLIC" },
    update: {
      encryptedCredentials: encryptJson<TrSecretCreds>({ webhookSecret: newSecret }),
      enabled: true,
      status: "CONNECTED",
    },
    create: {
      provider: "TRADE_REPUBLIC",
      enabled: true,
      status: "CONNECTED",
      encryptedCredentials: encryptJson<TrSecretCreds>({ webhookSecret: newSecret }),
      metadataJson: JSON.stringify({ syncMode: "WEBHOOK" }),
    },
  });
  return newSecret;
}
