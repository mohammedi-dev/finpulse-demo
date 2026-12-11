#!/usr/bin/env node
/**
 * Vercel build orchestrator:
 * - Always runs prepare-prisma.mjs and `prisma generate` so `@prisma/client` types exist.
 * - In DEMO_MODE=true (zero-DB public showcase), skips `prisma db push` and `prisma/seed.ts`.
 * - In normal production mode, pushes schema and seeds if empty, then builds Next.js.
 */
import { execSync } from "child_process";

function run(cmd) {
  execSync(cmd, { stdio: "inherit" });
}

const isDemo =
  process.env.DEMO_MODE === "true" ||
  process.env.NEXT_PUBLIC_DEMO_MODE === "true";

run("node scripts/prepare-prisma.mjs");
run("npx prisma generate");

if (isDemo) {
  console.log("[vercel-build] DEMO_MODE=true — skipping prisma db push and seed.");
} else {
  run("npx prisma db push --accept-data-loss");
  run("npx tsx prisma/seed.ts --if-empty");
}

run("npx next build");
