"use client";

import React, { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import {
  LayoutDashboard,
  ArrowLeftRight,
  FileText,
  TrendingUp,
  Sliders,
  Settings,
  Eye,
  EyeOff,
  Plus,
  Mail,
  Download,
  Search,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import { usePrivacy } from "@/components/PrivacyContext";
import { formatEuro, formatDateShort, cn } from "@/lib/format";

interface SearchTx {
  id: string;
  counterparty: string;
  category: string;
  amount: number;
  date: string;
}

interface SearchInv {
  id: string;
  vendor: string;
  amount: number;
  dueDate: string;
  status: string;
  paymentReference?: string | null;
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { privacyMode, togglePrivacyMode } = usePrivacy();
  const [query, setQuery] = useState("");
  const [txs, setTxs] = useState<SearchTx[]>([]);
  const [invs, setInvs] = useState<SearchInv[]>([]);

  // Global Ctrl+K / Cmd+K listener
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === "Escape" && open) {
        onOpenChange(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const fetchResults = useCallback(async (searchText: string) => {
    try {
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(searchText.trim())}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        setTxs(data.transactions || []);
        setInvs(data.invoices || []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => {
      fetchResults(query);
    }, 120);
    return () => clearTimeout(handle);
  }, [open, query, fetchResults]);

  function run(action: () => void) {
    onOpenChange(false);
    setQuery("");
    action();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={() => onOpenChange(false)}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 px-4 pt-[12vh] backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Command Palette"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ type: "spring", stiffness: 440, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            className="obsidian-elevated w-full max-w-xl overflow-hidden rounded-2xl border border-white/[0.1] backdrop-blur-2xl"
          >
            <Command
              shouldFilter={true}
              className="flex flex-col text-zinc-100"
              data-testid="command-palette"
            >
              <div className="flex items-center gap-2.5 border-b border-white/[0.06] px-4 py-3.5">
                <Search className="h-4 w-4 shrink-0 text-zinc-400" />
                <Command.Input
                  autoFocus
                  value={query}
                  onValueChange={setQuery}
                  placeholder="Jump to page, run quick action, or search bills & transactions..."
                  data-testid="command-palette-input"
                  className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                />
                <kbd className="hidden rounded border border-white/[0.09] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 sm:inline-block">
                  ESC
                </kbd>
              </div>

              <Command.List className="max-h-[380px] overflow-y-auto p-2">
                <Command.Empty className="py-8 text-center text-xs text-zinc-500">
                  No matching pages, actions, or records.
                </Command.Empty>

                <Command.Group
                  heading="Navigate"
                  className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-zinc-500"
                >
                  {[
                    { label: "Dashboard — Financial Command Center", href: "/", icon: LayoutDashboard },
                    { label: "Transactions Ledger", href: "/transactions", icon: ArrowLeftRight },
                    { label: "Invoices & Gmail Scanner", href: "/invoices", icon: FileText },
                    { label: "Wealth & Trade Republic", href: "/wealth", icon: TrendingUp },
                    { label: "2027 Forecast & Goal Simulator", href: "/forecast", icon: Sliders },
                    { label: "Settings & Integrations", href: "/settings", icon: Settings },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <Command.Item
                        key={item.href}
                        value={`navigate ${item.label}`}
                        onSelect={() => run(() => router.push(item.href))}
                        className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-zinc-300 transition-colors"
                      >
                        <Icon className="h-3.5 w-3.5 text-emerald-400" />
                        <span>{item.label}</span>
                      </Command.Item>
                    );
                  })}
                </Command.Group>

                <Command.Group
                  heading="Quick Actions"
                  className="mt-1 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-zinc-500"
                >
                  <Command.Item
                    value="sync all now refresh ing etf prices gmail"
                    onSelect={() =>
                      run(async () => {
                        const t = toast.loading("Running autonomous sync...");
                        try {
                          const res = await fetch("/api/sync/all", { method: "POST" });
                          const d = await res.json();
                          toast.dismiss(t);
                          if (res.ok && d.summary) {
                            toast.success(d.summary);
                            window.dispatchEvent(new Event("finpulse:sync-updated"));
                            router.refresh();
                          } else {
                            toast.error(d.error || "Sync failed.");
                          }
                        } catch {
                          toast.dismiss(t);
                          toast.error("Sync failed.");
                        }
                      })
                    }
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-zinc-300"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Sync All Now (ING, ETFs &amp; Gmail)</span>
                  </Command.Item>
                  <Command.Item
                    value="toggle privacy mode hide balances"
                    onSelect={() => run(togglePrivacyMode)}
                    className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-xs text-zinc-300"
                  >
                    <span className="flex items-center gap-2.5">
                      {privacyMode ? (
                        <Eye className="h-3.5 w-3.5 text-cyan-400" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-cyan-400" />
                      )}
                      {privacyMode ? "Disable Privacy Mode" : "Enable Privacy Mode (Hide Balances)"}
                    </span>
                    <kbd className="rounded border border-white/10 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                      H
                    </kbd>
                  </Command.Item>

                  <Command.Item
                    value="transfer between accounts ing trade republic cash"
                    onSelect={() => run(() => router.push("/?action=transfer"))}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-zinc-300"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Transfer Between Accounts (ING ↔ Trade Republic)</span>
                  </Command.Item>

                  <Command.Item
                    value="add manual transaction expense income"
                    onSelect={() => run(() => router.push("/transactions?action=add"))}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-zinc-300"
                  >
                    <Plus className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Add Manual Transaction</span>
                  </Command.Item>

                  <Command.Item
                    value="add invoice bill healthcare"
                    onSelect={() => run(() => router.push("/invoices?action=add"))}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-zinc-300"
                  >
                    <FileText className="h-3.5 w-3.5 text-amber-400" />
                    <span>Add New Invoice</span>
                  </Command.Item>

                  <Command.Item
                    value="quick update trade republic balances snapshot"
                    onSelect={() => run(() => router.push("/wealth?action=update"))}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-zinc-300"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                    <span>Quick Update Trade Republic Balances</span>
                  </Command.Item>

                  <Command.Item
                    value="sync gmail run email parser infomedics fbto"
                    onSelect={() => run(() => router.push("/invoices?action=parser"))}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-zinc-300"
                  >
                    <Mail className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Sync Gmail / Open Email Parser</span>
                  </Command.Item>

                  <Command.Item
                    value="export full json backup download"
                    onSelect={() =>
                      run(() => {
                        window.location.href = "/api/export?format=json";
                      })
                    }
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-zinc-300"
                  >
                    <Download className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Export Full JSON Backup</span>
                  </Command.Item>
                </Command.Group>

                {invs.length > 0 && (
                  <Command.Group
                    heading="Invoices"
                    className="mt-1 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-zinc-500"
                  >
                    {invs.map((inv) => (
                      <Command.Item
                        key={inv.id}
                        value={`invoice ${inv.vendor} ${inv.paymentReference || ""} ${inv.amount}`}
                        onSelect={() => run(() => router.push("/invoices"))}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs text-zinc-300"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-medium text-zinc-100">{inv.vendor}</span>
                          <span className="ml-2 text-[11px] text-zinc-500">
                            Due {formatDateShort(inv.dueDate)}
                          </span>
                        </div>
                        <span
                          className={cn(
                            "font-money shrink-0 font-semibold text-amber-300",
                            privacyMode && "blur-sm"
                          )}
                        >
                          {formatEuro(inv.amount)}
                        </span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                {txs.length > 0 && (
                  <Command.Group
                    heading="Recent Transactions"
                    className="mt-1 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-zinc-500"
                  >
                    {txs.map((tx) => (
                      <Command.Item
                        key={tx.id}
                        value={`tx ${tx.counterparty} ${tx.category} ${tx.amount}`}
                        onSelect={() =>
                          run(() =>
                            router.push(
                              `/transactions?q=${encodeURIComponent(tx.counterparty)}`
                            )
                          )
                        }
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs text-zinc-300"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-medium text-zinc-100">{tx.counterparty}</span>
                          <span className="ml-2 text-[11px] text-zinc-500">{tx.category}</span>
                        </div>
                        <span
                          className={cn(
                            "font-money shrink-0 font-semibold",
                            tx.amount >= 0 ? "text-emerald-400" : "text-zinc-200",
                            privacyMode && "blur-sm"
                          )}
                        >
                          {tx.amount >= 0 ? `+${formatEuro(tx.amount)}` : formatEuro(tx.amount)}
                        </span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}
              </Command.List>
            </Command>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
