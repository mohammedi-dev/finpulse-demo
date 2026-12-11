"use client";

import React, { useState, useMemo } from "react";
import { toast } from "sonner";
import {
  Plus,
  RefreshCw,
  ArrowUpDown,
  TrendingUp,
  Pencil,
  Trash2,
  Coins,
  Calculator,
} from "lucide-react";
import {
  Card,
  Badge,
  Button,
  Input,
  Select,
  Modal,
} from "@/components/ui";
import { PrivacyBlur } from "@/components/PrivacyContext";
import {
  formatEuro,
  formatSignedEuro,
  formatPct,
  parseFlexibleNumber,
  cn,
} from "@/lib/format";

export interface EnrichedPortfolioPosition {
  id: string;
  isin: string | null;
  ticker: string | null;
  name: string;
  assetType: string;
  quantity: number;
  avgEntryPrice: number;
  currentPrice: number;
  dailyChangePct: number;
  targetWeightPct: number;
  costBasis: number;
  marketValue: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  actualWeightPct: number;
  notes: string | null;
}

export interface PortfolioSummary {
  totalCostBasis: number;
  totalMarketValue: number;
  totalPnl: number;
  totalPnlPct: number;
}

type SortKey = "marketValue" | "unrealizedPnl" | "unrealizedPnlPct" | "actualWeightPct" | "avgEntryPrice" | "name";

const QUICK_PRESETS = [
  { name: "Vanguard FTSE All-World UCITS ETF", isin: "IE00BK5BQT80", ticker: "VWCE.DE", assetType: "ETF" as const },
  { name: "iShares Core S&P 500 UCITS ETF", isin: "IE00B5BMR087", ticker: "SXR8.DE", assetType: "ETF" as const },
  { name: "iShares Core MSCI World UCITS ETF", isin: "IE00B4L5Y983", ticker: "EUNL.DE", assetType: "ETF" as const },
  { name: "ASML Holding N.V.", isin: "NL0010273215", ticker: "ASML.AS", assetType: "STOCK" as const },
  { name: "Bitcoin (EUR)", isin: "", ticker: "BTC-EUR", assetType: "CRYPTO" as const },
];

export function PortfolioManager({
  positions,
  summary,
  drift,
  quotesBusy,
  onRefreshQuotes,
  onMutated,
}: {
  positions: EnrichedPortfolioPosition[];
  summary: PortfolioSummary;
  drift: number;
  quotesBusy: boolean;
  onRefreshQuotes: () => void;
  onMutated: () => void;
}) {
  const [sortBy, setSortBy] = useState<SortKey>("marketValue");
  const [sortAsc, setSortAsc] = useState(false);

  // Quick Cash Allocator
  const [allocCash, setAllocCash] = useState("200.00");
  const [showAllocator, setShowAllocator] = useState(false);

  // Add / Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EnrichedPortfolioPosition | null>(null);
  const [name, setName] = useState("");
  const [isin, setIsin] = useState("");
  const [ticker, setTicker] = useState("");
  const [assetType, setAssetType] = useState<"ETF" | "STOCK" | "CRYPTO" | "BOND">("ETF");
  const [quantity, setQuantity] = useState("");
  const [avgEntry, setAvgEntry] = useState("");
  const [currentPrice, setCurrentPrice] = useState("");
  const [targetWeight, setTargetWeight] = useState("0");

  // Log Buy (DCA) Modal
  const [buyTarget, setBuyTarget] = useState<EnrichedPortfolioPosition | null>(null);
  const [buyQty, setBuyQty] = useState("");
  const [buyPrice, setBuyPrice] = useState("");
  const [busy, setBusy] = useState(false);

  const sorted = useMemo(() => {
    const copy = [...positions];
    copy.sort((a, b) => {
      if (sortBy === "name") {
        return sortAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
      }
      const diff = a[sortBy] - b[sortBy];
      return sortAsc ? diff : -diff;
    });
    return copy;
  }, [positions, sortBy, sortAsc]);

  function toggleSort(key: SortKey) {
    if (sortBy === key) setSortAsc((v) => !v);
    else {
      setSortBy(key);
      setSortAsc(false);
    }
  }

  function openAdd() {
    setEditing(null);
    setName("");
    setIsin("");
    setTicker("");
    setAssetType("ETF");
    setQuantity("");
    setAvgEntry("");
    setCurrentPrice("");
    setTargetWeight("20");
    setFormOpen(true);
  }

  function openEdit(p: EnrichedPortfolioPosition) {
    setEditing(p);
    setName(p.name);
    setIsin(p.isin || "");
    setTicker(p.ticker || "");
    setAssetType(p.assetType as "ETF" | "STOCK" | "CRYPTO" | "BOND");
    setQuantity(String(p.quantity));
    setAvgEntry(p.avgEntryPrice.toFixed(2));
    setCurrentPrice(p.currentPrice.toFixed(2));
    setTargetWeight(String(p.targetWeightPct));
    setFormOpen(true);
  }

  function openLogBuy(p: EnrichedPortfolioPosition) {
    setBuyTarget(p);
    setBuyQty("1");
    setBuyPrice((p.currentPrice || p.avgEntryPrice).toFixed(2));
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    const qty = parseFlexibleNumber(quantity);
    const entry = parseFlexibleNumber(avgEntry);
    const live = currentPrice ? parseFlexibleNumber(currentPrice) : entry;
    const weight = parseFlexibleNumber(targetWeight) || 0;

    if (Number.isNaN(qty) || Number.isNaN(entry) || qty < 0 || entry < 0) {
      toast.error("Enter valid share volume and entry price.");
      return;
    }

    setBusy(true);
    try {
      const url = editing ? `/api/wealth/positions/${editing.id}` : "/api/wealth/positions";
      const method = editing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit",
          name,
          isin: isin || null,
          ticker: ticker || null,
          assetType,
          quantity: qty,
          avgEntryPrice: entry,
          currentPrice: Number.isNaN(live) ? entry : live,
          targetWeightPct: weight,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        toast.error(d.error || "Save failed.");
        return;
      }
      toast.success(editing ? `Updated ${name}.` : `Added ${name} to portfolio.`);
      setFormOpen(false);
      onMutated();
    } finally {
      setBusy(false);
    }
  }

  async function handleLogBuy(e: React.FormEvent) {
    e.preventDefault();
    if (!buyTarget) return;
    const qty = parseFlexibleNumber(buyQty);
    const price = parseFlexibleNumber(buyPrice);
    if (Number.isNaN(qty) || Number.isNaN(price) || qty <= 0 || price <= 0) {
      toast.error("Enter positive share volume and buy price.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/wealth/positions/${buyTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "log-buy",
          buyQuantity: qty,
          buyPrice: price,
        }),
      });
      if (res.ok) {
        toast.success(
          `Logged +${qty} shares of ${buyTarget.name} @ ${formatEuro(price)} (recalculated avg entry).`
        );
        setBuyTarget(null);
        onMutated();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(p: EnrichedPortfolioPosition) {
    const res = await fetch(`/api/wealth/positions/${p.id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success(`Removed ${p.name} from portfolio.`);
      onMutated();
    }
  }

  // Compute Cash Allocation plan across target weights
  const allocAmountNum = Math.max(0, parseFlexibleNumber(allocCash) || 0);
  const totalTargetWeight = positions.reduce((s, p) => s + (p.targetWeightPct || 0), 0);

  // Live preview for DCA buy modal
  const dcaPreview = useMemo(() => {
    if (!buyTarget) return null;
    const q = parseFlexibleNumber(buyQty) || 0;
    const p = parseFlexibleNumber(buyPrice) || 0;
    if (q <= 0 || p <= 0) return null;
    const nextQty = buyTarget.quantity + q;
    const nextAvg =
      (buyTarget.quantity * buyTarget.avgEntryPrice + q * p) / nextQty;
    return {
      cost: q * p,
      nextQty,
      nextAvg,
    };
  }, [buyTarget, buyQty, buyPrice]);

  return (
    <Card className="mt-6 overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-white/[0.06] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
            Trade Republic Portfolio & Live P&L Manager
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Track shares/volume, average entry price, live EUR quotes & target allocation weights
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setShowAllocator((v) => !v)}
            data-testid="toggle-cash-allocator-btn"
          >
            <Calculator className="h-3.5 w-3.5 text-sky-400" />
            Allocate Cash
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={quotesBusy}
            onClick={onRefreshQuotes}
            data-testid="refresh-etf-quotes-btn"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-emerald-400 ${quotesBusy ? "animate-spin" : ""}`}
            />
            {quotesBusy ? "Quoting..." : "Live Prices"}
          </Button>
          <Button
            size="sm"
            variant="subtle"
            onClick={openAdd}
            data-testid="add-position-btn"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Holding
          </Button>
        </div>
      </div>

      {/* Portfolio P&L Summary Strip */}
      <div className="grid grid-cols-1 gap-3 border-b border-white/[0.06] bg-[#06070A]/60 px-5 py-3.5 text-xs sm:grid-cols-3">
        <div>
          <span className="text-zinc-400">Total Cost Basis</span>
          <PrivacyBlur className="font-money mt-0.5 block text-sm font-semibold text-zinc-200">
            {formatEuro(summary.totalCostBasis)}
          </PrivacyBlur>
        </div>
        <div>
          <span className="text-zinc-400">Current Market Value</span>
          <PrivacyBlur className="font-money mt-0.5 block text-sm font-semibold text-sky-400">
            {formatEuro(summary.totalMarketValue)}
          </PrivacyBlur>
        </div>
        <div>
          <span className="text-zinc-400">Unrealized P&amp;L</span>
          <PrivacyBlur
            data-testid="portfolio-total-pnl"
            className={cn(
              "font-money mt-0.5 block text-sm font-bold",
              summary.totalPnl >= 0 ? "text-emerald-400" : "text-rose-400"
            )}
          >
            {formatSignedEuro(summary.totalPnl)} ({summary.totalPnl >= 0 ? "+" : ""}
            {formatPct(summary.totalPnlPct)})
          </PrivacyBlur>
        </div>
      </div>

      {/* Collapsible Quick Cash Allocator */}
      {showAllocator && positions.length > 0 && (
        <div
          data-testid="cash-allocator-panel"
          className="border-b border-white/[0.06] bg-emerald-500/[0.04] px-5 py-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-emerald-300">
                Quick Cash Allocator (by Target Weight %)
              </div>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                Enter how much cash you want to deploy in Trade Republic today:
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-zinc-400">Deploy €</span>
              <Input
                type="text"
                inputMode="decimal"
                value={allocCash}
                onChange={(e) => setAllocCash(e.target.value)}
                className="font-money w-28 py-1 text-right text-xs"
              />
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {positions.map((p) => {
              const weightFrac =
                totalTargetWeight > 0
                  ? (p.targetWeightPct || 0) / totalTargetWeight
                  : 1 / positions.length;
              const eurToBuy = allocAmountNum * weightFrac;
              const unitP = p.currentPrice || p.avgEntryPrice || 1;
              const estShares = eurToBuy / unitP;
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#06070A]/80 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-zinc-100">{p.name}</div>
                    <div className="font-money text-[10px] text-zinc-500">
                      Target {Math.round(weightFrac * 100)}% · ~{estShares.toFixed(3)} sh
                    </div>
                  </div>
                  <PrivacyBlur className="font-money ml-2 shrink-0 font-bold text-emerald-400">
                    {formatEuro(eurToBuy)}
                  </PrivacyBlur>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Sortable Holdings Table */}
      <div className="overflow-x-auto">
        <table
          data-testid="portfolio-positions-table"
          className="w-full min-w-[840px] border-collapse text-left text-xs"
        >
          <thead>
            <tr className="border-b border-white/[0.07] bg-[#080A0F]/90 text-[11px] uppercase tracking-wider text-zinc-400">
              <th className="px-4 py-3 font-medium">
                <button
                  type="button"
                  onClick={() => toggleSort("name")}
                  className="inline-flex cursor-pointer items-center gap-1 hover:text-zinc-200"
                >
                  Holding <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3 text-right font-medium">Volume</th>
              <th className="px-4 py-3 text-right font-medium">
                <button
                  type="button"
                  onClick={() => toggleSort("avgEntryPrice")}
                  className="inline-flex cursor-pointer items-center gap-1 hover:text-zinc-200"
                >
                  Avg Entry <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3 text-right font-medium">Live Price</th>
              <th className="px-4 py-3 text-right font-medium">
                <button
                  type="button"
                  onClick={() => toggleSort("marketValue")}
                  className="inline-flex cursor-pointer items-center gap-1 hover:text-zinc-200"
                >
                  Value <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3 text-right font-medium">
                <button
                  type="button"
                  onClick={() => toggleSort("unrealizedPnl")}
                  className="inline-flex cursor-pointer items-center gap-1 hover:text-zinc-200"
                >
                  P&amp;L <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3 text-right font-medium">
                <button
                  type="button"
                  onClick={() => toggleSort("actualWeightPct")}
                  className="inline-flex cursor-pointer items-center gap-1 hover:text-zinc-200"
                >
                  Weight <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {sorted.map((pos) => (
              <tr key={pos.id} className="transition-colors hover:bg-white/[0.025]">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-zinc-100">{pos.name}</span>
                    <Badge variant="sky">{pos.assetType}</Badge>
                  </div>
                  <div className="font-money mt-0.5 text-[11px] text-zinc-400">
                    {[pos.ticker, pos.isin].filter(Boolean).join(" · ") || "Manual asset"}
                  </div>
                </td>
                <td className="font-money px-4 py-3 text-right text-zinc-300">
                  {pos.quantity}
                </td>
                <td className="font-money px-4 py-3 text-right text-zinc-400">
                  <PrivacyBlur>{formatEuro(pos.avgEntryPrice)}</PrivacyBlur>
                </td>
                <td className="font-money px-4 py-3 text-right">
                  <PrivacyBlur className="font-medium text-zinc-100">
                    {formatEuro(pos.currentPrice || pos.avgEntryPrice)}
                  </PrivacyBlur>
                  {pos.dailyChangePct !== 0 && (
                    <div
                      className={cn(
                        "text-[10px]",
                        pos.dailyChangePct >= 0 ? "text-emerald-400" : "text-rose-400"
                      )}
                    >
                      {pos.dailyChangePct >= 0 ? "+" : ""}
                      {pos.dailyChangePct.toFixed(2)}% 24h
                    </div>
                  )}
                </td>
                <td className="font-money px-4 py-3 text-right font-semibold text-sky-400">
                  <PrivacyBlur>{formatEuro(pos.marketValue)}</PrivacyBlur>
                </td>
                <td className="font-money px-4 py-3 text-right">
                  <PrivacyBlur
                    className={cn(
                      "font-semibold",
                      pos.unrealizedPnl >= 0 ? "text-emerald-400" : "text-rose-400"
                    )}
                  >
                    {formatSignedEuro(pos.unrealizedPnl)}
                  </PrivacyBlur>
                  <div
                    className={cn(
                      "text-[10px]",
                      pos.unrealizedPnlPct >= 0 ? "text-emerald-400/80" : "text-rose-400/80"
                    )}
                  >
                    {pos.unrealizedPnlPct >= 0 ? "+" : ""}
                    {formatPct(pos.unrealizedPnlPct)}
                  </div>
                </td>
                <td className="font-money px-4 py-3 text-right text-zinc-300">
                  <div>{pos.actualWeightPct.toFixed(1)}%</div>
                  {pos.targetWeightPct > 0 && (() => {
                    const weightDrift = Math.round((pos.actualWeightPct - pos.targetWeightPct) * 10) / 10;
                    const driftColor =
                      Math.abs(weightDrift) <= 1.5
                        ? "text-emerald-400"
                        : weightDrift < 0
                        ? "text-amber-400"
                        : "text-sky-400";
                    return (
                      <div className="text-[10px] text-zinc-500">
                        target {pos.targetWeightPct}%{" "}
                        <span className={driftColor}>
                          ({weightDrift >= 0 ? "+" : ""}
                          {weightDrift.toFixed(1)}%)
                        </span>
                      </div>
                    );
                  })()}
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openLogBuy(pos)}
                      data-testid={`log-buy-${pos.id}`}
                    >
                      <Coins className="h-3 w-3 text-emerald-400" />
                      + Buy
                    </Button>
                    <button
                      type="button"
                      onClick={() => openEdit(pos)}
                      aria-label={`Edit ${pos.name}`}
                      className="cursor-pointer rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(pos)}
                      aria-label={`Delete ${pos.name}`}
                      className="cursor-pointer rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}

            {Math.abs(drift) >= 0.01 && (
              <tr className="bg-amber-500/[0.04]">
                <td colSpan={4} className="px-4 py-2.5 text-amber-300">
                  <span className="font-medium">Unallocated / Market Drift</span>
                  <span className="ml-2 text-[11px] text-zinc-400">
                    Difference vs. Trade Republic Investments total
                  </span>
                </td>
                <td className="font-money px-4 py-2.5 text-right font-semibold text-amber-300">
                  <PrivacyBlur>{formatEuro(drift)}</PrivacyBlur>
                </td>
                <td colSpan={3} />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Position Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.name}` : "Add Trade Republic Holding"}
        subtitle="Enter ISIN or Yahoo ticker for automatic live EUR price updates."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveForm} className="space-y-4">
          {!editing && (
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PRESETS.map((p) => (
                <button
                  key={p.ticker}
                  type="button"
                  onClick={() => {
                    setName(p.name);
                    setIsin(p.isin);
                    setTicker(p.ticker);
                    setAssetType(p.assetType);
                  }}
                  className="cursor-pointer rounded-lg border border-white/10 bg-[#06070A] px-2.5 py-1 text-[11px] text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300"
                >
                  + {p.ticker}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs text-zinc-400">Asset Name</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Vanguard FTSE All-World"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Type</label>
              <Select
                value={assetType}
                onChange={(e) =>
                  setAssetType(e.target.value as "ETF" | "STOCK" | "CRYPTO" | "BOND")
                }
              >
                <option value="ETF">ETF</option>
                <option value="STOCK">Stock</option>
                <option value="CRYPTO">Crypto</option>
                <option value="BOND">Bond</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">ISIN (optional)</label>
              <Input
                value={isin}
                onChange={(e) => setIsin(e.target.value)}
                placeholder="IE00BK5BQT80"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Ticker (for live EUR quotes)
              </label>
              <Input
                value={ticker}
                onChange={(e) => setTicker(e.target.value)}
                placeholder="VWCE.DE"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Shares / Volume</label>
              <Input
                type="text"
                inputMode="decimal"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="2.50"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Avg Entry (€)</label>
              <Input
                type="text"
                inputMode="decimal"
                value={avgEntry}
                onChange={(e) => setAvgEntry(e.target.value)}
                placeholder="120.00"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Current Price (€)</label>
              <Input
                type="text"
                inputMode="decimal"
                value={currentPrice}
                onChange={(e) => setCurrentPrice(e.target.value)}
                placeholder="Auto"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Target Weight %</label>
              <Input
                type="text"
                inputMode="decimal"
                value={targetWeight}
                onChange={(e) => setTargetWeight(e.target.value)}
                placeholder="50"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Saving..." : editing ? "Save Holding" : "Add to Portfolio"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Log Buy / DCA Modal */}
      <Modal
        open={Boolean(buyTarget)}
        onClose={() => setBuyTarget(null)}
        title={buyTarget ? `Log Buy: ${buyTarget.name}` : "Log Buy"}
        subtitle="Adds purchased shares/volume and automatically recalculates your weighted-average entry price."
      >
        <form onSubmit={handleLogBuy} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Bought Volume (Shares)</label>
              <Input
                type="text"
                inputMode="decimal"
                value={buyQty}
                onChange={(e) => setBuyQty(e.target.value)}
                data-testid="dca-buy-qty"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Buy Price per Share (€)</label>
              <Input
                type="text"
                inputMode="decimal"
                value={buyPrice}
                onChange={(e) => setBuyPrice(e.target.value)}
                data-testid="dca-buy-price"
                required
              />
            </div>
          </div>

          {dcaPreview && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Order Total</span>
                <span className="font-money font-semibold text-zinc-100">
                  {formatEuro(dcaPreview.cost)}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-zinc-400">New Total Volume</span>
                <span className="font-money font-semibold text-sky-400">
                  {dcaPreview.nextQty.toFixed(4)} shares
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-zinc-400">New Weighted Avg Entry</span>
                <span className="font-money font-semibold text-emerald-400">
                  {formatEuro(dcaPreview.nextAvg)}
                </span>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setBuyTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={busy}
              data-testid="confirm-dca-buy-btn"
            >
              <TrendingUp className="h-3.5 w-3.5" />
              {busy ? "Logging..." : "Confirm Buy"}
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}
