import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { purgeSeedTransactions } from "../src/lib/seed-cleanup";

if (!process.env.DATABASE_URL) {
  const envPath = path.join(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const requireLiveSyncData = process.argv.includes("--only-if-live");
  const prisma = new PrismaClient();

  try {
    const result = await purgeSeedTransactions(prisma, {
      dryRun,
      requireLiveSyncData,
    });
    console.log(
      JSON.stringify(
        {
          mode: dryRun ? "dry-run" : "execute",
          requireLiveSyncData,
          ...result,
        },
        null,
        2
      )
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Seed purge failed:", err);
  process.exit(1);
});
