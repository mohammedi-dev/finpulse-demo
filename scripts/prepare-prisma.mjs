#!/usr/bin/env node
/**
 * Automatically adapts prisma/schema.prisma provider between SQLite (local dev/tests)
 * and PostgreSQL (Vercel + Neon / Prisma Postgres production) based on DATABASE_URL.
 */
import fs from "fs";
import path from "path";

const schemaPath = path.join(process.cwd(), "prisma", "schema.prisma");
const dbUrl = process.env.DATABASE_URL || "";
const isPostgres =
  dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://");

let schema = fs.readFileSync(schemaPath, "utf8");
const targetProvider = isPostgres ? "postgresql" : "sqlite";

let updated = schema.replace(
  /provider\s*=\s*"(sqlite|postgresql)"/,
  `provider = "${targetProvider}"`
);

// For Neon / pooled Postgres on Vercel, attach directUrl when DATABASE_URL_UNPOOLED is present
if (isPostgres && process.env.DATABASE_URL_UNPOOLED) {
  if (!/directUrl\s*=/.test(updated)) {
    updated = updated.replace(
      /url\s*=\s*env\("DATABASE_URL"\)/,
      `url       = env("DATABASE_URL")\n  directUrl = env("DATABASE_URL_UNPOOLED")`
    );
  }
} else {
  updated = updated.replace(/\n\s*directUrl\s*=\s*env\("DATABASE_URL_UNPOOLED"\)/g, "");
}

if (updated !== schema) {
  fs.writeFileSync(schemaPath, updated, "utf8");
  console.log(`[prepare-prisma] Configured Prisma datasource for "${targetProvider}"`);
} else {
  console.log(`[prepare-prisma] Prisma datasource already "${targetProvider}"`);
}
