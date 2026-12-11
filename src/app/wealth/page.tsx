"use client";

import React, { useEffect, useState, useCallback, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import {
  Landmark,
  PiggyBank,
  LineChart as LineChartIcon,
  Wallet,
  Plus,
  Upload,
  Webhook,
  Percent,
  Terminal,
  TrendingUp,
} from "lucide-react";
import {
  Card,
  CardHeader,
  Badge,
  Button,
  Input,
  Modal,
  SlideDrawer,
  PageHeader,
  StatusNotice,
  DropdownMenu,
  Skeleton,
} from "@/components/ui";
import {
  CurrencyDisplay,
  NumberTicker,
  BentoStagger,
  BentoItem,
  GlassChartTooltip,
} from "@/components/motion";
import { PrivacyBlur, usePrivacy } from "@/components/PrivacyContext";
import { calculateCompoundGrowth, type EtfPositionLike } from "@/lib/finance";
import {
  PortfolioManager,
  type EnrichedPortfolioPosition,
  type PortfolioSummary,
} from "@/components/PortfolioManager";
import {
  formatEuro,
  formatDateShort,
  formatTrackedEtfLabel,
  parseFlexibleNumber,
} from "@/lib/format";

interface AccountRow {
  id: string;
  name: string;
  type: string;
  balance: number;
  apy: number;
  lastSyncedAt?: string | null;
}

interface ChartSnapshotRow {
  id: string;
  date: string;
  chartLabel: string;
  dayKey: string;
  ingBalance: number;
  trCashBalance: number;
  trInvestBalance: number;
  totalNetWorth: number;
  source: string;
}

const ALLOCATION_COLORS = [
  { key: "ing", name: "ING Checking", color: "#fbbf24" },
  { key: "trCash", name: "Trade Republic Cash", color: "#34d399" },
  { key: "trInvest", name: "ETF Investments", color: "#818cf8" },
];

function WealthContent() {
  const searchParams = useSearchParams();
  const { privacyMode } = usePrivacy();

  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [chartSnapshots, setChartSnapshots] = useState<ChartSnapshotRow[]>([]);
  const [positions, setPositions] = useState<EtfPositionLike[]>([]);
  const [portfolioPositions, setPortfolioPositions] = useState<EnrichedPortfolioPosition[]>(
    []
  );
  const [portfolioSummary, setPortfolioSummary] = useState<PortfolioSummary>({
    totalCostBasis: 0,
    totalMarketValue: 0,
    totalPnl: 0,
    totalPnlPct: 0,
  });
  const [positionsDrift, setPositionsDrift] = useState(0);
  const [trLastSync, setTrLastSync] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{
    kind: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // APY estimator (Trade Republic NL variable ECB rate default: 2.50% p.a.)
  const [apyInput, setApyInput] = useState("2.50");
  const [editingApy, setEditingApy] = useState(false);
  const [range, setRange] = useState<"1M" | "3M" | "6M" | "YTD" | "ALL">("ALL");
  const [hoveredSlice, setHoveredSlice] = useState<string | null>(null);

  // Modals & Developer Drawer
  const [updateOpen, setUpdateOpen] = useState(searchParams.get("action") === "update");
  const [csvOpen, setCsvOpen] = useState(false);
  const [devDrawerOpen, setDevDrawerOpen] = useState(false);

  // Quick update fields (formatted consistently with dot decimals, accept comma or dot)
  const [updIng, setUpdIng] = useState("");
  const [updTrCash, setUpdTrCash] = useState("");
  const [updTrInvest, setUpdTrInvest] = useState("");
  const [updApy, setUpdApy] = useState("2.50");

  // TR CSV import
  const [csvText, setCsvText] = useState("");
  const [csvBusy, setCsvBusy] = useState(false);

  // Webhook Tester inside Developer Drawer
  const [testCash, setTestCash] = useState("1025.00");
  const [testInvest, setTestInvest] = useState("865.00");
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [quotesBusy, setQuotesBusy] = useState(false);

  // Interactive ETF Compound Growth Projector sliders
  const [etfMonthly, setEtfMonthly] = useState(150);
  const [etfReturnPct, setEtfReturnPct] = useState(7.5);
  const [etfYears, setEtfYears] = useState(10);

  const loadWealth = useCallback(async () => {
    try {
      const res = await fetch("/api/wealth", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      const data = await res.json();
      setAccounts(data.accounts);
      setChartSnapshots(data.chartSnapshots || []);
      setPositions(data.positions || []);
      setPortfolioPositions(data.portfolioPositions || []);
      if (data.portfolioSummary) setPortfolioSummary(data.portfolioSummary);
      setPositionsDrift(data.positionsDrift || 0);
      setTrLastSync(data.trIntegration?.lastSyncedAt || null);

      const ing = data.accounts.find((a: AccountRow) => a.type === "ING");
      const trCash = data.accounts.find((a: AccountRow) => a.type === "TRADE_REPUBLIC_CASH");
      const trInvest = data.accounts.find(
        (a: AccountRow) => a.type === "TRADE_REPUBLIC_INVEST"
      );

      if (ing) setUpdIng(ing.balance.toFixed(2));
      if (trCash) {
        setUpdTrCash(trCash.balance.toFixed(2));
        const effectiveApy = trCash.apy && trCash.apy > 0 ? trCash.apy : 2.5;
        const apyStr = effectiveApy.toFixed(2);
        setApyInput(apyStr);
        setUpdApy(apyStr);
      }
      if (trInvest) setUpdTrInvest(trInvest.balance.toFixed(2));
    } catch {
      setNotice({ kind: "error", message: "Failed to load wealth metrics." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWealth();
  }, [loadWealth]);

  const ingBalance = accounts.find((a) => a.type === "ING")?.balance ?? 0;
  const trCashBalance = accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH")?.balance ?? 0;
  const trInvestBalance =
    accounts.find((a) => a.type === "TRADE_REPUBLIC_INVEST")?.balance ?? 0;
  const totalNetWorth = ingBalance + trCashBalance + trInvestBalance;

  const parsedApy = Math.max(0, parseFlexibleNumber(apyInput) || 0);
  const estimatedAnnualInterest = (trCashBalance * parsedApy) / 100;
  const estimatedMonthlyInterest = estimatedAnnualInterest / 12;

  const allocationData = useMemo(
    () => [
      { name: "ING Checking", value: ingBalance, color: ALLOCATION_COLORS[0].color },
      { name: "Trade Republic Cash", value: trCashBalance, color: ALLOCATION_COLORS[1].color },
      { name: "ETF Investments", value: trInvestBalance, color: ALLOCATION_COLORS[2].color },
    ],
    [ingBalance, trCashBalance, trInvestBalance]
  );

  const compoundProjection = useMemo(
    () =>
      calculateCompoundGrowth({
        startingBalance: trInvestBalance,
        monthlyContribution: etfMonthly,
        annualReturnPct: etfReturnPct,
        years: etfYears,
      }),
    [trInvestBalance, etfMonthly, etfReturnPct, etfYears]
  );

  async function commitInlineApy() {
    setEditingApy(false);
    const nextApy = parseFlexibleNumber(apyInput);
    if (Number.isNaN(nextApy) || nextApy < 0 || nextApy > 20) {
      return;
    }
    const trCash = accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
    const prevEffective = trCash && trCash.apy > 0 ? trCash.apy : 2.5;
    if (Math.abs(nextApy - prevEffective) < 0.005) return;
    try {
      const res = await fetch("/api/wealth", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trCashApy: nextApy }),
      });
      if (res.ok) {
        toast.success(`Saved Trade Republic Cash APY (${nextApy.toFixed(2)}%).`);
        setUpdApy(nextApy.toFixed(2));
        loadWealth();
      }
    } catch {
      // ignore network fallback
    }
  }

  async function handleQuickUpdate(e: React.FormEvent) {
    e.preventDefault();
    const ingVal = parseFlexibleNumber(updIng);
    const cashVal = parseFlexibleNumber(updTrCash);
    const invVal = parseFlexibleNumber(updTrInvest);
    const apyVal = parseFlexibleNumber(updApy);

    if (
      Number.isNaN(ingVal) ||
      Number.isNaN(cashVal) ||
      Number.isNaN(invVal) ||
      Number.isNaN(apyVal)
    ) {
      toast.error("Please enter valid numeric amounts.");
      return;
    }

    const res = await fetch("/api/wealth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ingBalance: ingVal,
        trCashBalance: cashVal,
        trInvestBalance: invVal,
        trCashApy: apyVal,
      }),
    });
    if (res.ok) {
      setUpdateOpen(false);
      toast.success("Updated balances and logged a new WealthSnapshot.");
      loadWealth();
    } else {
      const d = await res.json();
      toast.error(d.error || "Update failed.");
    }
  }

  async function handleTrCsvImport(e: React.FormEvent) {
    e.preventDefault();
    if (!csvText.trim()) return;
    setCsvBusy(true);
    try {
      const res = await fetch("/api/wealth/import-tr-csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvText }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Import failed.");
      } else {
        setCsvOpen(false);
        setCsvText("");
        toast.success(
          `Imported ${data.importedCount} Trade Republic rows (${data.duplicateCount} duplicates skipped).`
        );
        loadWealth();
      }
    } finally {
      setCsvBusy(false);
    }
  }

  async function handleTestWebhook() {
    const cashNum = parseFlexibleNumber(testCash);
    const investNum = parseFlexibleNumber(testInvest);
    if (Number.isNaN(cashNum) || Number.isNaN(investNum)) {
      toast.error("Enter valid cash and investment balances.");
      return;
    }
    setWebhookBusy(true);
    try {
      const secRes = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reveal-tr-secret" }),
      });
      const secData = await secRes.json();
      if (!secRes.ok || !secData.secret) {
        throw new Error("Could not read TR_SYNC_SECRET");
      }

      const basePositions = positions.filter((p) => !p.isDrift);

      const hookRes = await fetch("/api/integrations/trade-republic", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secData.secret}`,
        },
        body: JSON.stringify({
          cashBalance: cashNum,
          investmentsBalance: investNum,
          positions: basePositions.length > 0 ? basePositions : undefined,
        }),
      });
      const hookData = await hookRes.json();
      if (!hookRes.ok) {
        throw new Error(hookData.error || "Webhook returned an error");
      }
      const msg = `Webhook POST succeeded! New Net Worth: ${formatEuro(
        hookData.snapshot.totalNetWorth
      )}.`;
      toast.success(msg);
      setNotice({ kind: "success", message: msg });
      setDevDrawerOpen(false);
      loadWealth();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Webhook test failed";
      toast.error(msg);
      setNotice({ kind: "error", message: msg });
    } finally {
      setWebhookBusy(false);
    }
  }

  async function handleRefreshLiveQuotes() {
    setQuotesBusy(true);
    try {
      const res = await fetch("/api/wealth/refresh-quotes", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to refresh ETF quotes.");
        return;
      }
      const msg =
        data.liveQuotesFetched > 0
          ? `Refreshed ${data.liveQuotesFetched} live EUR ETF quotes · Portfolio: ${formatEuro(
              data.newInvestTotal
            )}`
          : `Updated ETF portfolio valuation (${formatEuro(data.newInvestTotal)}) using cached reference prices.`;
      toast.success(msg);
      setNotice({ kind: "success", message: msg });
      loadWealth();
    } finally {
      setQuotesBusy(false);
    }
  }

  const filteredSnapshots = useMemo(() => {
    if (range === "ALL" || chartSnapshots.length === 0) return chartSnapshots;
    const latest = new Date(chartSnapshots[chartSnapshots.length - 1].date);
    const cutoff = new Date(latest.getTime());
    if (range === "1M") cutoff.setUTCDate(cutoff.getUTCDate() - 31);
    else if (range === "3M") cutoff.setUTCMonth(cutoff.getUTCMonth() - 3);
    else if (range === "6M") cutoff.setUTCMonth(cutoff.getUTCMonth() - 6);
    else if (range === "YTD") cutoff.setUTCMonth(0, 1);

    const sliced = chartSnapshots.filter((s) => new Date(s.date) >= cutoff);
    return sliced.length >= 2 ? sliced : chartSnapshots.slice(-Math.min(2, chartSnapshots.length));
  }, [chartSnapshots, range]);

  const areaData = filteredSnapshots.map((s) => ({
    label: s.chartLabel,
    ing: s.ingBalance,
    trCash: s.trCashBalance,
    trInvest: s.trInvestBalance,
  }));

  if (loading && accounts.length === 0) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-64" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} className="h-32" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <Skeleton className="h-80 xl:col-span-8" />
          <Skeleton className="h-80 xl:col-span-4" />
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Wealth & Trade Republic"
        subtitle="Portfolio, ETFs & compounding"
        actions={
          <>
            <DropdownMenu
              label="More wealth tools"
              testId="wealth-more-menu-btn"
              items={[
                {
                  label: "Sync & Webhook Tools",
                  icon: <Terminal className="h-3.5 w-3.5 text-emerald-400" />,
                  testId: "open-sync-drawer-btn",
                  onClick: () => setDevDrawerOpen(true),
                },
              ]}
            />
            <Button variant="secondary" onClick={() => setCsvOpen(true)}>
              <Upload className="h-3.5 w-3.5" />
              Import TR CSV
            </Button>
            <Button variant="primary" onClick={() => setUpdateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Quick Update Balances
            </Button>
          </>
        }
      />

      {notice && (
        <StatusNotice
          kind={notice.kind}
          message={notice.message}
          onDismiss={() => setNotice(null)}
        />
      )}

      {/* 4 Breakdown Cards */}
      <BentoStagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <BentoItem>
          <Card interactive className="h-full p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">ING Checking</span>
              <Landmark className="h-4 w-4 text-amber-400" />
            </div>
            <CurrencyDisplay
              value={ingBalance}
              className="mt-3 text-2xl font-semibold text-slate-50"
            />
            <div className="mt-1.5 text-[11px] text-zinc-400">Operating betaalrekening</div>
          </Card>
        </BentoItem>

        <BentoItem>
          <Card interactive className="h-full p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">Trade Republic Cash</span>
              <PiggyBank className="h-4 w-4 text-emerald-400" />
            </div>
            <CurrencyDisplay
              value={trCashBalance}
              data-testid="wealth-tr-cash"
              className="mt-3 text-2xl font-semibold text-slate-50"
            />
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.05] pt-2 text-[11px]">
              <PrivacyBlur className="font-money text-emerald-400">
                +{formatEuro(estimatedMonthlyInterest)}/mo
              </PrivacyBlur>
              {editingApy ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    inputMode="decimal"
                    autoFocus
                    aria-label="Trade Republic Cash APY"
                    value={apyInput}
                    onChange={(e) => setApyInput(e.target.value)}
                    onBlur={commitInlineApy}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitInlineApy();
                      } else if (e.key === "Escape") {
                        setEditingApy(false);
                      }
                    }}
                    className="font-money w-14 rounded-md border border-emerald-500/50 bg-[#07080B] px-1.5 py-0.5 text-right text-[11px] text-zinc-100 focus:outline-none"
                  />
                  <span className="text-zinc-400">%</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingApy(true)}
                  aria-label="Edit Trade Republic Cash APY"
                  className="font-money inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-zinc-300 transition-colors hover:border-white/[0.16] hover:text-white"
                >
                  <Percent className="h-2.5 w-2.5 text-emerald-400" />
                  {parsedApy.toFixed(2)}% APY
                </button>
              )}
            </div>
          </Card>
        </BentoItem>

        <BentoItem>
          <Card interactive className="h-full p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">
                Trade Republic Investments
              </span>
              <LineChartIcon className="h-4 w-4 text-indigo-400" />
            </div>
            <CurrencyDisplay
              value={trInvestBalance}
              data-testid="wealth-tr-invest"
              className="mt-3 text-2xl font-semibold text-slate-50"
            />
            <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.05] pt-2 text-[11px] text-zinc-400">
              <span data-testid="wealth-tracked-etf-count">
                {formatTrackedEtfLabel(positions.filter((p) => !p.isDrift).length)}
              </span>
              <span className="inline-flex items-center gap-1 text-emerald-400/90">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Live EUR
              </span>
            </div>
          </Card>
        </BentoItem>

        <BentoItem>
          <Card interactive className="h-full p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">Total Net Worth</span>
              <Wallet className="h-4 w-4 text-indigo-400" />
            </div>
            <CurrencyDisplay
              value={totalNetWorth}
              data-testid="wealth-net-worth"
              className="mt-3 block text-2xl font-semibold text-slate-50"
            />
            <PrivacyBlur className="font-money mt-1.5 block text-[11px] text-emerald-400">
              Est. {formatEuro(estimatedAnnualInterest)}/yr cash interest
            </PrivacyBlur>
          </Card>
        </BentoItem>
      </BentoStagger>

      {/* Main Charts Row: Historical Stacked Area (8 cols) + Asset Allocation Donut (4 cols) */}
      <BentoStagger className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12">
        <BentoItem className="xl:col-span-8">
          <Card className="h-full">
            <CardHeader
              title="Historical Wealth Progression"
              subtitle="Daily snapshots across checking, cash & ETFs"
              action={
                <div
                  role="group"
                  aria-label="Chart time range"
                  className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#080A0F] p-0.5"
                >
                  {(["1M", "3M", "6M", "YTD", "ALL"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`tabular-nums relative cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        range === r ? "text-white" : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {range === r && (
                        <motion.span
                          layoutId="wealth-range-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
                          className="absolute inset-0 rounded-md bg-white/[0.1]"
                        />
                      )}
                      <span className="relative z-10">{r}</span>
                    </button>
                  ))}
                </div>
              }
            />
            <div className="p-5">
              {loading || areaData.length === 0 ? (
                <div className="flex h-72 items-center justify-center text-xs text-zinc-500">
                  No wealth snapshots recorded yet.
                </div>
              ) : (
                <div className="h-72 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={areaData}
                      margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="gradIng" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.28} />
                          <stop offset="100%" stopColor="#f59e0b" stopOpacity={0.0} />
                        </linearGradient>
                        <linearGradient id="gradTrCash" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#10b981" stopOpacity={0.3} />
                          <stop offset="100%" stopColor="#10b981" stopOpacity={0.0} />
                        </linearGradient>
                        <linearGradient id="gradTrInvest" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#6366f1" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        stroke="rgba(255,255,255,0.04)"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        stroke="#71717a"
                        fontSize={11}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        stroke="#71717a"
                        fontSize={11}
                        width={56}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => (privacyMode ? "••••" : `€${v}`)}
                      />
                      <Tooltip
                        cursor={{ stroke: "rgba(255,255,255,0.16)", strokeDasharray: "3 3" }}
                        content={<GlassChartTooltip showTotal />}
                      />
                      <Area
                        type="monotone"
                        dataKey="ing"
                        name="ING Checking"
                        stackId="1"
                        stroke="#f59e0b"
                        fill="url(#gradIng)"
                        strokeWidth={1.75}
                        dot={false}
                        activeDot={{ r: 3.5, fill: "#f59e0b", stroke: "#06070A", strokeWidth: 2 }}
                        isAnimationActive={false}
                      />
                      <Area
                        type="monotone"
                        dataKey="trCash"
                        name="TR Cash"
                        stackId="1"
                        stroke="#10b981"
                        fill="url(#gradTrCash)"
                        strokeWidth={1.75}
                        dot={false}
                        activeDot={{ r: 3.5, fill: "#10b981", stroke: "#06070A", strokeWidth: 2 }}
                        isAnimationActive={false}
                      />
                      <Area
                        type="monotone"
                        dataKey="trInvest"
                        name="TR Investments"
                        stackId="1"
                        stroke="#818cf8"
                        fill="url(#gradTrInvest)"
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 4, fill: "#818cf8", stroke: "#0E1117", strokeWidth: 2 }}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </Card>
        </BentoItem>

        {/* Asset Allocation Donut Chart */}
        <BentoItem className="xl:col-span-4">
          <Card className="h-full">
            <CardHeader
              title="Asset Allocation"
              subtitle="Live liquidity vs. invested capital"
            />
            <div className="flex flex-col items-center p-5">
              <div className="relative h-52 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={allocationData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={70}
                      outerRadius={84}
                      paddingAngle={4}
                      cornerRadius={6}
                      stroke="none"
                      isAnimationActive={false}
                      onMouseEnter={(_, idx) =>
                        setHoveredSlice(allocationData[idx]?.name ?? null)
                      }
                      onMouseLeave={() => setHoveredSlice(null)}
                    >
                      {allocationData.map((entry, idx) => (
                        <Cell
                          key={idx}
                          fill={entry.color}
                          fillOpacity={
                            hoveredSlice && hoveredSlice !== entry.name ? 0.35 : 1
                          }
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<GlassChartTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                {/* Center Net Worth Label */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                    Net Worth
                  </span>
                  <PrivacyBlur className="tabular-nums text-base font-semibold text-zinc-50">
                    {formatEuro(totalNetWorth)}
                  </PrivacyBlur>
                </div>
              </div>

              <div className="mt-2 w-full space-y-1.5 text-xs">
                {allocationData.map((item) => {
                  const pct =
                    totalNetWorth > 0
                      ? Math.round((item.value / totalNetWorth) * 100)
                      : 0;
                  const isHighlighted = hoveredSlice === item.name;
                  return (
                    <div
                      key={item.name}
                      onMouseEnter={() => setHoveredSlice(item.name)}
                      onMouseLeave={() => setHoveredSlice(null)}
                      className={`flex cursor-default items-center justify-between rounded-lg border px-3 py-2 transition-colors ${
                        isHighlighted
                          ? "border-white/[0.12] bg-white/[0.05]"
                          : "border-white/[0.04] bg-white/[0.015]"
                      }`}
                    >
                      <span className="flex items-center gap-2 text-zinc-300">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </span>
                      <span className="tabular-nums text-zinc-100">
                        <PrivacyBlur>{formatEuro(item.value)}</PrivacyBlur>{" "}
                        <span className="text-[11px] text-zinc-400">({pct}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </Card>
        </BentoItem>
      </BentoStagger>

      {/* Full Trade Republic Portfolio & Live P&L Manager */}
      <PortfolioManager
        positions={portfolioPositions}
        summary={portfolioSummary}
        drift={positionsDrift}
        quotesBusy={quotesBusy}
        onRefreshQuotes={handleRefreshLiveQuotes}
        onMutated={loadWealth}
      />

      {/* Interactive ETF Compound Growth Projector */}
      <BentoStagger className="mt-6">
        <BentoItem>
          <Card className="h-full">
            <CardHeader
              title="ETF Compound Growth Projector"
              subtitle="Simulate monthly Trade Republic ETF savings plans over 5–20 years"
              action={
                <Badge variant="emerald">
                  <TrendingUp className="h-3 w-3" />
                  +{etfReturnPct.toFixed(1)}% / yr
                </Badge>
              }
            />
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-400">Monthly ETF</span>
                    <span className="font-money font-semibold text-emerald-400">
                      {formatEuro(etfMonthly)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={500}
                    step={25}
                    value={etfMonthly}
                    onChange={(e) => setEtfMonthly(Number(e.target.value))}
                    aria-label="Monthly ETF contribution"
                    className="finpulse-slider w-full"
                    style={{
                      background: `linear-gradient(to right, rgba(248,250,252,0.65) ${
                        ((etfMonthly - 50) / 450) * 100
                      }%, rgba(255,255,255,0.08) 0%)`,
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-400">Annual Return</span>
                    <span className="tabular-nums font-semibold text-zinc-100">
                      {etfReturnPct.toFixed(1)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={10}
                    step={0.5}
                    value={etfReturnPct}
                    onChange={(e) => setEtfReturnPct(Number(e.target.value))}
                    aria-label="Expected annual return"
                    className="finpulse-slider w-full"
                    style={{
                      background: `linear-gradient(to right, rgba(248,250,252,0.65) ${
                        ((etfReturnPct - 5) / 5) * 100
                      }%, rgba(255,255,255,0.08) 0%)`,
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-400">Horizon</span>
                    <span className="tabular-nums font-semibold text-zinc-100">
                      {etfYears} yrs
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={20}
                    step={1}
                    value={etfYears}
                    onChange={(e) => setEtfYears(Number(e.target.value))}
                    aria-label="Investment horizon years"
                    className="finpulse-slider w-full"
                    style={{
                      background: `linear-gradient(to right, rgba(248,250,252,0.65) ${
                        ((etfYears - 5) / 15) * 100
                      }%, rgba(255,255,255,0.08) 0%)`,
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl border border-white/[0.06] bg-[#06070A]/80 p-3">
                  <div className="text-[11px] text-zinc-400">Projected Value</div>
                  <NumberTicker
                    value={compoundProjection.finalValue}
                    className="mt-1 text-base font-bold text-emerald-400"
                  />
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-[#06070A]/80 p-3">
                  <div className="text-[11px] text-zinc-400">Total Contributed</div>
                  <NumberTicker
                    value={compoundProjection.totalContributed}
                    className="mt-1 text-base font-bold text-zinc-200"
                  />
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-[#06070A]/80 p-3">
                  <div className="text-[11px] text-zinc-400">Compound Growth</div>
                  <NumberTicker
                    value={compoundProjection.totalGrowth}
                    signed
                    className="mt-1 text-base font-bold text-cyan-400"
                  />
                </div>
              </div>

              <div className="h-44 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={compoundProjection.points}
                    margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="gradCompoundTotal" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.38} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="gradCompoundContrib" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(255,255,255,0.05)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      stroke="#71717a"
                      fontSize={10}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke="#71717a"
                      fontSize={10}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => (privacyMode ? "•••" : `€${Math.round(v / 1000)}k`)}
                    />
                    <Tooltip
                      cursor={{ stroke: "rgba(255,255,255,0.2)", strokeDasharray: "4 4" }}
                      content={<GlassChartTooltip />}
                    />
                    <Area
                      type="monotone"
                      dataKey="total"
                      name="Projected Value"
                      stroke="#10b981"
                      fill="url(#gradCompoundTotal)"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="contributed"
                      name="Contributed"
                      stroke="#38bdf8"
                      fill="url(#gradCompoundContrib)"
                      strokeWidth={1.75}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </Card>
        </BentoItem>
      </BentoStagger>

      {/* Collapsible Developer / Sync Tools Drawer (declutters main /wealth view) */}
      <SlideDrawer
        open={devDrawerOpen}
        onClose={() => setDevDrawerOpen(false)}
        title="Sync & Developer Tools"
        subtitle="Test the Bearer-authenticated Trade Republic webhook or run scripts/tr_sync.py."
      >
        <div className="space-y-5 text-xs">
          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#06070A] p-3.5">
            <span className="text-zinc-400">Webhook Status</span>
            <Badge variant="emerald">
              <Webhook className="h-3 w-3" />
              {trLastSync ? `Synced ${formatDateShort(trLastSync)}` : "Ready"}
            </Badge>
          </div>

          <div className="space-y-3 rounded-xl border border-white/[0.07] bg-[#06070A] p-4">
            <div className="font-semibold text-zinc-200">Live Webhook Simulator</div>
            <p className="text-[11px] text-zinc-500">
              Sends an authenticated POST request to{" "}
              <code className="text-zinc-300">/api/integrations/trade-republic</code> and
              reconciles positions automatically.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-zinc-400">Cash Balance (€)</label>
                <Input
                  type="text"
                  inputMode="decimal"
                  value={testCash}
                  onChange={(e) => setTestCash(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-zinc-400">Investments (€)</label>
                <Input
                  type="text"
                  inputMode="decimal"
                  value={testInvest}
                  onChange={(e) => setTestInvest(e.target.value)}
                />
              </div>
            </div>
            <Button
              variant="primary"
              className="w-full"
              disabled={webhookBusy}
              onClick={handleTestWebhook}
              data-testid="tr-webhook-test-btn"
            >
              {webhookBusy ? "Sending..." : "Trigger Live Webhook"}
            </Button>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#06070A] p-4">
            <div className="mb-1.5 font-semibold text-zinc-200">Python Companion CLI</div>
            <code className="block rounded-lg bg-zinc-950 p-2.5 font-mono text-[11px] text-emerald-300">
              python scripts/tr_sync.py --test
            </code>
          </div>
        </div>
      </SlideDrawer>

      {/* Quick Update Balances Modal */}
      <Modal
        open={updateOpen}
        onClose={() => setUpdateOpen(false)}
        title="Quick Update Balances"
        subtitle="Updates account balances and appends a timestamped WealthSnapshot."
      >
        <form onSubmit={handleQuickUpdate} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Trade Republic Cash (€)
              </label>
              <Input
                type="text"
                inputMode="decimal"
                value={updTrCash}
                onChange={(e) => setUpdTrCash(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Trade Republic Investments (€)
              </label>
              <Input
                type="text"
                inputMode="decimal"
                value={updTrInvest}
                onChange={(e) => setUpdTrInvest(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">ING Checking (€)</label>
              <Input
                type="text"
                inputMode="decimal"
                value={updIng}
                onChange={(e) => setUpdIng(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">TR Cash APY (%)</label>
              <Input
                type="text"
                inputMode="decimal"
                value={updApy}
                onChange={(e) => setUpdApy(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setUpdateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Snapshot
            </Button>
          </div>
        </form>
      </Modal>

      {/* Trade Republic CSV Import Modal */}
      <Modal
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        title="Import Trade Republic CSV"
        subtitle="Paste or upload a Trade Republic transaction/statement CSV."
      >
        <form onSubmit={handleTrCsvImport} className="space-y-4">
          <Input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setCsvText(await f.text());
            }}
          />
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={`Date,Type,Description,Amount,Balance\n2026-12-09,Interest,Monthly cash interest,2.31,999.31`}
            className="w-full rounded-xl border border-white/10 bg-[#06070A] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-500"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCsvOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!csvText.trim() || csvBusy}>
              {csvBusy ? "Importing..." : "Import CSV"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function WealthPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <WealthContent />
    </Suspense>
  );
}
