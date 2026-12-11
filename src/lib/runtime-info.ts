import type { NextRequest } from "next/server";
import { isDemoMode } from "@/lib/demo-mode";

export interface RuntimeInfo {
  storageEngine: "demo" | "neon" | "postgres" | "sqlite";
  storageLabel: string;
  storageBadge: string;
  encryptionLabel: string;
  isProduction: boolean;
  localSingleUserMode: boolean;
  demoMode: boolean;
}

export function getRuntimeInfo(): RuntimeInfo {
  const demoMode = isDemoMode();
  if (demoMode) {
    return {
      storageEngine: "demo",
      storageLabel: "Synthetic Demo Store",
      storageBadge: "Demo · Synthetic Data",
      encryptionLabel: "Simulated Demo Mode (Zero DB)",
      isProduction: process.env.NODE_ENV === "production",
      localSingleUserMode: true,
      demoMode: true,
    };
  }

  const dbUrl = (process.env.DATABASE_URL || "").toLowerCase();
  const isPostgres =
    dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://");
  const isNeon = isPostgres && (dbUrl.includes("neon.tech") || Boolean(process.env.NEON_PROJECT_ID));

  const storageEngine: RuntimeInfo["storageEngine"] = isNeon
    ? "neon"
    : isPostgres
    ? "postgres"
    : "sqlite";

  const storageLabel =
    storageEngine === "neon"
      ? "Neon Postgres (EU)"
      : storageEngine === "postgres"
      ? "PostgreSQL Cloud"
      : "SQLite Local Store";

  const storageBadge =
    storageEngine === "neon"
      ? "Neon Postgres"
      : storageEngine === "postgres"
      ? "Postgres Vault"
      : "SQLite Local";

  return {
    storageEngine,
    storageLabel,
    storageBadge,
    encryptionLabel: "AES-256-GCM encrypted connectors",
    isProduction: process.env.NODE_ENV === "production",
    localSingleUserMode: process.env.LOCAL_SINGLE_USER_MODE === "true",
    demoMode: false,
  };
}

export function resolveCanonicalOrigin(request?: NextRequest): string {
  const configured = (process.env.AUTH_URL || process.env.NEXTAUTH_URL || "").trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  if (request) {
    const fwdHost = request.headers.get("x-forwarded-host");
    const fwdProto = request.headers.get("x-forwarded-proto") || "https";
    if (fwdHost && !fwdHost.includes("localhost")) {
      return `${fwdProto}://${fwdHost}`.replace(/\/$/, "");
    }
    return request.nextUrl.origin.replace(/\/$/, "");
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return "http://localhost:3000";
}
