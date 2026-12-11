# FinPulse — Personal Finance, Healthcare & Wealth OS

> **Obsidian-themed Dutch personal finance command center** built with Next.js App Router, TypeScript, Prisma + Neon Postgres, PSD2 Open Banking (RS256 JWT), real-time iOS Shortcuts Apple Pay webhooks, zero-expiry Gmail invoice parsing, and a zero-database interactive `DEMO_MODE`.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-finpulse--demo.vercel.app-10b981?style=for-the-badge)](https://finpulse-demo.vercel.app)
![Next.js 15](https://img.shields.io/badge/Next.js-15-09090b?style=for-the-badge)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6?style=for-the-badge)
![Prisma + Neon](https://img.shields.io/badge/Prisma-Neon%20Postgres-00e599?style=for-the-badge)

---

## Live Interactive Demo

Try the full dashboard immediately in zero-database **Demo Mode** (100% synthetic Dutch personal finance dataset—no login required, external webhooks disabled):

- **Live Demo:** [https://finpulse-demo.vercel.app](https://finpulse-demo.vercel.app)
- **Interactive Features Enabled:** Forecast scenario sliders, Transaction Inspector Drawer, `⌘K` Command Palette, Privacy Mode (`H`), inline categorization + rule suggestions, simulated `Mark Paid`, and simulated `Sync All`.

---

## Demo Mode Showcase

### Financial Command Center (`1440×900`)
*True Available Cash, 30-day ING checking runway projection, Safe-to-Spend daily pulse, live sync health popover, healthcare deductible tracking, and goal pace indicators.*

![FinPulse Overview Desktop](public-showcase/screenshots/overview-desktop.png)

### Transactions Ledger & Slide-Over Inspector (`1440×900`)
*Filterable ledger with custom month switcher, inline categorization + auto-rule suggestions, Apple Pay pending settlement badges, and detail inspector drawer.*

![FinPulse Transactions Inspector Drawer](public-showcase/screenshots/transactions-drawer-desktop.png)

### Wealth & Trade Republic Portfolio (`1440×900`)
*Stacked historical net worth progression, asset allocation donut, live EUR ETF valuation by ISIN (`VWCE.DE`, `SXR8.DE`), and interactive compound growth projector.*

![FinPulse Wealth Desktop](public-showcase/screenshots/wealth-desktop.png)

### 2027 Forecast & Dutch Zorgtoeslag Guard (`1440×900`)
*Scenario presets, 8% Vakantiegeld modeling, 10-term tuition schedule, and live Belastingdienst toetsingsinkomen threshold guard (excluding tax-free DUO).*

![FinPulse Forecast Desktop](public-showcase/screenshots/forecast-desktop.png)

### Mobile Command Center (`390×844`)
*Responsive glass top bar, mobile navigation drawer, and zero horizontal overflow across all 6 routes.*

![FinPulse Overview Mobile](public-showcase/screenshots/overview-mobile.png)

---

## Architecture & Engineering Highlights

- **Frontend & Design System:** Next.js 15 App Router, React 19, Tailwind CSS v4, Framer Motion (`layoutId` springs, numeric tickers), Recharts, and `cmdk` Command Palette (`⌘K`).
- **Database & Dual-Engine Schema:** Prisma ORM with automatic SQLite (local dev/testing) and Neon PostgreSQL (production) switching via `scripts/prepare-prisma.mjs` + `scripts/vercel-build.mjs`.
- **PSD2 Open Banking (Enable Banking):** RS256 JWT client assertions signed with stored RSA private keys, 90-day consent tracking, continuation-key pagination, and stable IBAN matching across rotated account UIDs.
- **Real-Time Apple Pay Webhook + ±4-Day Reconciliation:** Bearer-authenticated `/api/integrations/apple-pay/webhook` for iOS Shortcuts card taps; records instant `Apple Pay · Pending` rows and automatically merges/settles them when ING bank settlements arrive within ±4 days (zero duplicate subtraction).
- **Zero-Expiry Gmail Invoice Scanner:** Privacy-first in-memory Dutch invoice parser (Infomedics, FBTO, dental & *eigen risico*) supporting both Google OAuth (`gmail.readonly`) and a zero-expiry Google Apps Script push webhook (`/api/integrations/gmail/webhook`) with multi-layer deduplication and parenthesized Gmail search queries.
- **Security & Secret Hygiene:** AES-256-GCM authenticated encryption (`src/lib/crypto.ts`) for all stored connector keys and webhook secrets, timing-safe Bearer verification (`crypto.timingSafeEqual`), Auth.js v5 route/API enforcement, and isolated `DEMO_MODE=true` gating that returns `403` on external side-effect endpoints.
- **Automated Verification:** 59 Vitest unit + isolated SQLite API integration tests (`npm run test`), TypeScript strict checks (`npx tsc --noEmit`), ESLint (`npm run lint`), and Playwright E2E responsive verification (`tests/e2e/finpulse.spec.ts`).

---

## Quick Start

### Option 1: Instant Zero-Database Demo Mode (Recommended for Evaluation)

Run the entire UI and interactive API layer locally with **no `.env` or database setup**:

```bash
npm ci
```

**macOS / Linux:**
```bash
DEMO_MODE=true NEXT_PUBLIC_DEMO_MODE=true npm run build
DEMO_MODE=true NEXT_PUBLIC_DEMO_MODE=true npm run start
```

**Windows PowerShell:**
```powershell
$env:DEMO_MODE="true"; $env:NEXT_PUBLIC_DEMO_MODE="true"; npm run build
$env:DEMO_MODE="true"; $env:NEXT_PUBLIC_DEMO_MODE="true"; npm run start
```

Open [http://localhost:3000](http://localhost:3000) — you will land directly on the synthetic Overview dashboard.

---

### Option 2: Full Local SQLite / Production Postgres Setup

1. Copy `.env.example` to `.env` and set your secrets:
   ```bash
   cp .env.example .env
   ```
2. Generate Prisma Client, push schema, and seed synthetic sample data:
   ```bash
   npm ci
   npx prisma generate
   npx prisma db push
   npx tsx prisma/seed.ts
   npm run dev
   ```

---

## Environment Variables (`.env.example`)

| Variable | Purpose | Required in `DEMO_MODE`? |
| --- | --- | --- |
| `DEMO_MODE` / `NEXT_PUBLIC_DEMO_MODE` | Enables zero-DB synthetic mode & bypasses Auth gate | Yes (`"true"`) |
| `DATABASE_URL` | SQLite (`file:./dev.db`) or Neon PostgreSQL URL | No |
| `ENCRYPTION_KEY` | 64-char hex key for AES-256-GCM connector encryption | No |
| `AUTH_SECRET` / `ALLOWED_USER_EMAIL` / `APP_ACCESS_PASSWORD` | Auth.js v5 session & single-owner vault lock | No |
| `LOCAL_SINGLE_USER_MODE` | Set `"true"` for local dev without OAuth sign-in | No |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional Google OAuth & Gmail API read-only scope | No |
| `TR_SYNC_SECRET` / `CRON_SECRET` | Bearer secrets for Trade Republic sync & Vercel Cron | No |

---

## Verification Suite

```bash
npx tsc --noEmit      # TypeScript strict check
npm run lint          # ESLint
npm run test          # Vitest unit + isolated SQLite API integration tests
npm run test:e2e      # Playwright E2E browser & responsive layout tests
npm run build         # Production Next.js build
```
