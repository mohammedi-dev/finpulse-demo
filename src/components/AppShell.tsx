"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  LayoutDashboard,
  ArrowLeftRight,
  FileText,
  TrendingUp,
  Sliders,
  Settings,
  Eye,
  EyeOff,
  Search,
  Menu,
  X,
  ArrowUpRight,
} from "lucide-react";
import { cn } from "@/lib/format";
import { usePrivacy } from "@/components/PrivacyContext";
import { CommandPalette } from "@/components/CommandPalette";

const NAV_ITEMS = [
  { href: "/", label: "Overview", shortLabel: "Home", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", shortLabel: "Txns", icon: ArrowLeftRight },
  { href: "/invoices", label: "Invoices", shortLabel: "Bills", icon: FileText },
  { href: "/wealth", label: "Wealth & TR", shortLabel: "Wealth", icon: TrendingUp },
  { href: "/forecast", label: "Forecast", shortLabel: "Plan", icon: Sliders },
  { href: "/settings", label: "Settings", shortLabel: "Config", icon: Settings },
];

function BrandEmblem({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <div
      className={cn(
        "flex items-center justify-center rounded-lg border border-white/[0.12] bg-gradient-to-b from-white/[0.09] to-white/[0.02] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]",
        size === "sm" ? "h-7 w-7" : "h-8 w-8"
      )}
    >
      <svg
        viewBox="0 0 20 20"
        fill="none"
        className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"}
        aria-hidden="true"
      >
        <path
          d="M3.5 13.5L7.5 9.5L10.5 12L16.5 5.5"
          stroke="#F8FAFC"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16.5" cy="5.5" r="2" fill="#34D399" />
      </svg>
    </div>
  );
}

export function AppShell({
  children,
  storageLabel = "SQLite Local Store",
  demoMode = false,
}: {
  children: React.ReactNode;
  storageLabel?: string;
  demoMode?: boolean;
}) {
  const pathname = usePathname();
  const { privacyMode, togglePrivacyMode } = usePrivacy();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [syncLabel, setSyncLabel] = useState<"Synced" | "Expiring" | "Needs Auth">("Synced");

  useEffect(() => {
    let active = true;
    async function loadHealth() {
      if (pathname?.startsWith("/auth/")) return;
      try {
        const res = await fetch("/api/sync/status", { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = await res.json();
        const ingState = data?.sources?.ing?.state;
        if (ingState === "expired") setSyncLabel("Needs Auth");
        else if (ingState === "expiring") setSyncLabel("Expiring");
        else setSyncLabel("Synced");
      } catch {
        // silent
      }
    }
    loadHealth();
    const onUpdated = () => loadHealth();
    window.addEventListener("finpulse:sync-updated", onUpdated);
    return () => {
      active = false;
      window.removeEventListener("finpulse:sync-updated", onUpdated);
    };
  }, [pathname]);

  if (pathname?.startsWith("/auth/")) {
    return <main className="min-h-screen bg-[#07080B]">{children}</main>;
  }

  const isDemo =
    demoMode || process.env.NEXT_PUBLIC_DEMO_MODE === "true";

  const shortStorage = storageLabel.includes("Neon")
    ? "Neon EU"
    : storageLabel.includes("Postgres")
    ? "Postgres"
    : "Local DB";

  return (
    <div className="relative flex min-h-screen bg-[#07080B] text-slate-50">
      {/* Whisper-subtle Obsidian Institutional Top Radial Ambient Sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[440px] bg-[radial-gradient(60%_40%_at_50%_0%,rgba(120,140,255,0.055),transparent_70%)]"
      />

      {/* Desktop Workspace Rail (#0A0C10) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-white/[0.06] bg-[#0A0C10] lg:flex">
        {/* Brand Header */}
        <div className="flex h-15 items-center justify-between px-4">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-lg py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
          >
            <BrandEmblem />
            <div className="flex items-baseline gap-1.5">
              <span className="text-[14px] font-semibold tracking-[-0.025em] text-zinc-50">
                FinPulse
              </span>
              <span className="text-[10px] font-medium text-zinc-400">Wealth OS</span>
            </div>
          </Link>
        </div>

        {/* Slim Unified Search Trigger + Minimal Privacy Strip */}
        <div className="space-y-1.5 px-3 pt-1 pb-3">
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            data-testid="cmd-palette-trigger"
            className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.025] px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:border-white/[0.12] hover:bg-white/[0.04] hover:text-zinc-200 focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5 text-zinc-500" />
              <span>Search or jump…</span>
            </span>
            <kbd className="font-mono text-[10px] text-zinc-500">⌘K</kbd>
          </button>

          <button
            type="button"
            onClick={togglePrivacyMode}
            data-testid="privacy-mode-toggle"
            className={cn(
              "flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30",
              privacyMode
                ? "bg-emerald-500/[0.09] text-emerald-300"
                : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
            )}
          >
            <span className="flex items-center gap-2">
              {privacyMode ? (
                <EyeOff className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              <span>{privacyMode ? "Balances Masked" : "Privacy"}</span>
            </span>
            <kbd className="font-mono text-[10px] opacity-65">H</kbd>
          </button>
        </div>

        <div className="mx-3 border-t border-white/[0.05]" />

        {/* Primary Workspace Navigation */}
        <nav className="flex-1 space-y-0.5 px-2.5 py-3" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30",
                  active ? "text-white" : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
                )}
              >
                {active && (
                  <motion.div
                    layoutId="active-nav-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-white/[0.07]"
                  >
                    <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-r-full bg-emerald-400" />
                  </motion.div>
                )}
                <Icon
                  className={cn(
                    "relative z-10 h-4 w-4 shrink-0 transition-colors",
                    active ? "text-zinc-100" : "text-zinc-500"
                  )}
                />
                <span className="relative z-10 truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Minimal Live Autonomous Sync Health Footer */}
        <div className="border-t border-white/[0.05] px-3 py-3">
          <Link
            href="/settings?tab=integrations"
            data-testid="vault-status-card"
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] text-zinc-500 transition-colors hover:bg-white/[0.04] hover:text-zinc-200"
          >
            <span className="flex items-center gap-2 truncate">
              <span
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  syncLabel === "Needs Auth"
                    ? "bg-rose-400"
                    : syncLabel === "Expiring"
                    ? "bg-amber-400"
                    : "bg-emerald-400"
                )}
              />
              <span className="truncate font-medium text-zinc-400">
                {isDemo ? "Demo · Synthetic Data" : `${syncLabel} · ${shortStorage}`}
              </span>
            </span>
            <ArrowUpRight className="h-3 w-3 shrink-0 text-zinc-600" />
          </Link>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col lg:pl-60">
        {/* Mobile Glass Top Bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-white/[0.06] bg-[#07080B]/88 px-4 backdrop-blur-2xl lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-zinc-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <Link href="/" className="flex items-center gap-2">
              <BrandEmblem size="sm" />
              <span className="text-sm font-semibold tracking-[-0.02em] text-zinc-50">
                FinPulse
              </span>
            </Link>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Open command palette"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-zinc-300"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={togglePrivacyMode}
              aria-label="Toggle privacy mode"
              className={cn(
                "flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors",
                privacyMode
                  ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-300"
                  : "border-white/[0.08] bg-white/[0.03] text-zinc-300"
              )}
            >
              {privacyMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {privacyMode && <span>Masked</span>}
            </button>
          </div>
        </header>

        {/* Active Privacy Mode Strip */}
        {privacyMode && (
          <div
            data-testid="privacy-mode-badge"
            className="border-b border-white/[0.07] bg-white/[0.03] px-4 py-1.5 text-center text-[11px] font-medium text-zinc-300 backdrop-blur-md"
          >
            Privacy Mode active — monetary values are masked (press{" "}
            <kbd className="font-mono text-zinc-100">H</kbd> to reveal)
          </div>
        )}

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 pb-24 sm:px-6 lg:px-10 lg:py-8 lg:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile Slide-Over Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-50 flex bg-black/70 backdrop-blur-sm lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile Navigation Drawer"
          >
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
              className="flex h-full w-64 flex-col border-r border-white/[0.08] bg-[#090B0F] p-4 shadow-2xl"
            >
              <div className="mb-5 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <BrandEmblem size="sm" />
                  <span className="text-sm font-semibold text-zinc-50">FinPulse</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-lg p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="flex-1 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const active =
                    item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                        active
                          ? "bg-white/[0.07] text-white"
                          : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
              <div className="border-t border-white/[0.06] pt-3 text-[11px] text-zinc-500">
                <span className="inline-flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {isDemo ? "Demo · Synthetic Data" : `Vault Encrypted · ${shortStorage}`}
                </span>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-white/[0.06] bg-[#090B0F]/92 px-1 py-1.5 backdrop-blur-2xl lg:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const active =
            item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10px] font-medium transition-colors",
                active ? "text-white" : "text-zinc-500 hover:text-zinc-300"
              )}
            >
              <Icon className={cn("h-4 w-4", active && "text-emerald-400")} />
              <span className="truncate">{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>

      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} />
    </div>
  );
}
