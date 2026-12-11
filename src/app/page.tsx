"use client";

import React, { useEffect, useState, useCallback, Suspense, useMemo, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import {
  TrendingUp,
  ArrowUpRight,
  AlertTriangle,
  HeartPulse,
  Target,
  CheckCircle2,
  Split,
  Pencil,
  Trash2,
  Plus,
  RefreshCw,
  ArrowRightLeft,
  Sparkles,
  CalendarClock,
  Lightbulb,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  X,
  Copy,
  Check,
  ArrowDownRight,
} from "lucide-react";
import {
  Card,
  CardHeader,
  Badge,
  Button,
  PageHeader,
  StatusNotice,
  Modal,
  Input,
  Select,
  DropdownMenu,
  Skeleton,
} from "@/components/ui";
import { TransactionInspectorDrawer } from "@/components/TransactionInspectorDrawer";
import {
  CurrencyDisplay,
  SpringProgressBar,
  BentoStagger,
  BentoItem,
  GlassChartTooltip,
  fireCelebrationConfetti,
} from "@/components/motion";
import { PrivacyBlur, usePrivacy } from "@/components/PrivacyContext";
import {
  PayInvoiceModal,
  SplitInvoiceModal,
  EditInvoiceModal,
  type AccountSummary,
  type InvoiceRecord,
} from "@/components/InvoiceModals";
import { TransferModal } from "@/components/TransferModal";
import type {
  FinancialInsight,
  GoalPaceStatus,
  RunwayEvent,
  SafeToSpendDailyResult,
} from "@/lib/finance";
import {
  formatEuro,
  formatSignedEuro,
  formatDateShort,
  formatPct,
  toIsoDateInput,
  parseFlexibleNumber,
  getDaysUntil,
  cn,
} from "@/lib/format";

interface HealthcareProgress {
  year: number;
  limit: number;
  used: number;
  pending: number;
  reserved: number;
  totalCommitted: number;
  remaining: number;
  usedPct: number;
  pendingPct: number;
  totalPct: number;
  monthlyReserveTarget: number;
  dentalLimit: number;
  dentalUsed: number;
  dentalRemaining: number;
  dentalPct: number;
  dentalCoveragePct: number;
}

interface GoalWithMetrics {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string;
  notes?: string | null;
  metrics: {
    progressPct: number;
    remaining: number;
    daysRemaining: number;
    monthsRemaining: number;
    requiredPerMonth: number;
    status: GoalPaceStatus;
  };
}

interface DashboardPayload {
  accounts: AccountSummary[];
  kpis: {
    grossCash: number;
    unpaidBillsTotal: number;
    trueAvailableCash: number;
    ingBalance: number;
    trCashBalance: number;
    trInvestBalance: number;
    totalNetWorth: number;
    delta: number;
    deltaPct: number;
    historicalDelta?: number;
    historicalDeltaPct?: number;
    portfolioPnl?: number;
    portfolioPnlPct?: number;
    monthlyFreeCashFlow: number;
    openBillsTotal: number;
    openBillsCount: number;
    mostUrgentInvoice: InvoiceRecord | null;
  };
  cashFlow: {
    fixedIncome: number;
    variableIncome: number;
    totalIncome: number;
    fixedExpenses: number;
    sinkingFunds: number;
    freeCashFlow: number;
  };
  safeToSpend?: SafeToSpendDailyResult;
  recurringItems: Array<{
    id: string;
    name: string;
    kind: string;
    amount: number;
    isVariable: boolean;
    active: boolean;
    category: string;
  }>;
  invoices: InvoiceRecord[];
  healthcareYears: HealthcareProgress[];
  goals: GoalWithMetrics[];
  snapshots: Array<{
    id: string;
    date: string;
    ingBalance: number;
    trCashBalance: number;
    trInvestBalance: number;
    totalNetWorth: number;
  }>;
  runway: {
    startingIngBalance: number;
    endingIngBalance: number;
    lowestIngBalance: number;
    lowestDate: string | null;
    overdraftRisk: boolean;
    recommendedTransferFromTr: number;
    events: RunwayEvent[];
  };
  insights: FinancialInsight[];
  syncHealth?: {
    lastSyncedAt: string | null;
    latestRun: {
      id: string;
      trigger: string;
      status: string;
      summary: string | null;
      finishedAt: string | null;
    } | null;
    sources: {
      ing: { state: string; daysUntilExpiry: number | null; lastSyncedAt: string | null };
      etfs: { state: string; count: number; lastQuotedAt: string | null };
      gmail: { state: string; mode: string; accounts?: string[]; lastSyncedAt: string | null };
      tradeRepublic: { state: string; daysSinceSync: number | null; lastSyncedAt: string | null };
      applePay: { state: string; lastTapAt: string | null };
    };
  };
}

function getGoalBadge(status: GoalPaceStatus) {
  switch (status) {
    case "FUNDED":
      return <Badge variant="emerald">Funded</Badge>;
    case "ON_TRACK":
      return <Badge variant="emerald">On Track</Badge>;
    case "BEHIND_PACE":
      return <Badge variant="amber">Behind Pace</Badge>;
    case "NOT_STARTED":
      return <Badge variant="neutral">Not Started</Badge>;
  }
}

function getInvoiceUrgencyBadge(inv: InvoiceRecord) {
  if (inv.status === "PAID") return <Badge variant="emerald">Paid</Badge>;
  if (inv.status === "PAYMENT_PLAN") return <Badge variant="sky">Payment Plan</Badge>;
  const daysLeft = getDaysUntil(inv.dueDate);
  if (inv.reminderLevel === "COLLECTION") return <Badge variant="rose">Collection</Badge>;
  if (inv.reminderLevel === "SECOND") return <Badge variant="rose">2nd Reminder</Badge>;
  if (inv.reminderLevel === "FIRST") {
    return (
      <Badge variant="amber">
        1st Reminder · {daysLeft <= 0 ? "Due now" : `${daysLeft}d`}
      </Badge>
    );
  }
  if (daysLeft <= 7) {
    return (
      <Badge variant="amber">
        {daysLeft <= 0 ? "Due now" : `Due in ${daysLeft}d`}
      </Badge>
    );
  }
  return <Badge variant="neutral">Open</Badge>;
}

function getVendorInitials(vendor: string) {
  const words = vendor.trim().split(/\s+/);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return vendor.slice(0, 2).toUpperCase();
}

function DashboardContent() {
  const searchParams = useSearchParams();
  const { privacyMode } = usePrivacy();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [insightsExpanded, setInsightsExpanded] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [runwayListOpen, setRunwayListOpen] = useState(false);
  const [syncPopoverOpen, setSyncPopoverOpen] = useState(false);
  const syncPopoverRef = useRef<HTMLDivElement>(null);
  const [hoveredFlow, setHoveredFlow] = useState<"fixed" | "reserve" | "free" | null>(null);
  const [inspectedRunwayEvent, setInspectedRunwayEvent] = useState<{
    event: RunwayEvent;
    previousBalance: number;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; message: string } | null>(
    null
  );

  const [payTarget, setPayTarget] = useState<InvoiceRecord | null>(null);
  const [splitTarget, setSplitTarget] = useState<InvoiceRecord | null>(null);
  const [editTarget, setEditTarget] = useState<InvoiceRecord | null>(null);

  // Edit Goal Modal
  const [goalModal, setGoalModal] = useState<GoalWithMetrics | null>(null);
  const [goalAllocated, setGoalAllocated] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalDeadline, setGoalDeadline] = useState("");

  // Quick Allocate to Goal Modal
  const [allocateOpen, setAllocateOpen] = useState(false);
  const [allocGoalId, setAllocGoalId] = useState("");
  const [allocAmount, setAllocAmount] = useState("100.00");

  // Quick Account Transfer Modal
  const [transferOpen, setTransferOpen] = useState(searchParams.get("action") === "transfer");
  const [transferPreset, setTransferPreset] = useState<{
    fromId?: string;
    toId?: string;
    amount?: string;
    note?: string;
  }>({});

  const loadDashboard = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch dashboard");
      const json = (await res.json()) as DashboardPayload;
      setData(json);
      if (!allocGoalId && json.goals.length > 0) {
        setAllocGoalId(json.goals[0].id);
      }
    } catch {
      setNotice({ kind: "error", message: "Could not load dashboard metrics." });
    } finally {
      setLoading(false);
    }
  }, [allocGoalId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!syncPopoverOpen) return;
    function onDocClick(e: MouseEvent) {
      if (syncPopoverRef.current && !syncPopoverRef.current.contains(e.target as Node)) {
        setSyncPopoverOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setSyncPopoverOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [syncPopoverOpen]);

  async function handleSyncAll() {
    setSyncingAll(true);
    try {
      const res = await fetch("/api/sync/all", { method: "POST" });
      const result = await res.json();
      if (res.ok) {
        toast.success(result.summary || "Synced all connected sources.");
        window.dispatchEvent(new Event("finpulse:sync-updated"));
        await loadDashboard();
      } else {
        toast.error(result.error || "Sync failed.");
      }
    } catch {
      toast.error("Could not complete autonomous sync.");
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleCopyRef(inv: InvoiceRecord) {
    if (!inv.paymentReference) return;
    try {
      await navigator.clipboard.writeText(inv.paymentReference);
    } catch {
      // clipboard fallback
    }
    setCopiedId(inv.id);
    toast.success(`Copied betalingskenmerk ${inv.paymentReference}`);
    setTimeout(() => setCopiedId((prev) => (prev === inv.id ? null : prev)), 1600);
  }

  async function handleDeleteInvoice(inv: InvoiceRecord) {
    const res = await fetch(`/api/invoices/${inv.id}`, { method: "DELETE" });
    if (res.ok) {
      const msg = `Deleted invoice for ${inv.vendor}.`;
      toast.success(msg);
      setNotice({ kind: "success", message: msg });
      loadDashboard();
    } else {
      toast.error("Failed to delete invoice.");
    }
  }

  function openGoalEdit(g: GoalWithMetrics) {
    setGoalModal(g);
    setGoalAllocated(g.currentAmount.toFixed(2));
    setGoalTarget(g.targetAmount.toFixed(2));
    setGoalDeadline(toIsoDateInput(g.deadline));
  }

  async function handleSaveGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!goalModal) return;
    const allocatedNum = parseFlexibleNumber(goalAllocated);
    const targetNum = parseFlexibleNumber(goalTarget);
    if (Number.isNaN(allocatedNum) || Number.isNaN(targetNum)) {
      toast.error("Enter valid euro amounts.");
      return;
    }
    const res = await fetch(`/api/goals/${goalModal.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        currentAmount: allocatedNum,
        targetAmount: targetNum,
        deadline: goalDeadline,
      }),
    });
    if (res.ok) {
      toast.success(`Updated goal "${goalModal.name}".`);
      if (allocatedNum >= targetNum && goalModal.currentAmount < goalModal.targetAmount) {
        fireCelebrationConfetti();
      }
      setGoalModal(null);
      loadDashboard();
    } else {
      toast.error("Failed to update goal.");
    }
  }

  async function handleQuickAllocate(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseFlexibleNumber(allocAmount);
    if (!allocGoalId || Number.isNaN(amt) || amt <= 0) {
      toast.error("Enter a positive euro amount.");
      return;
    }
    const res = await fetch("/api/goals/allocate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ goalId: allocGoalId, amount: amt }),
    });
    const d = await res.json();
    if (res.ok) {
      toast.success(`Allocated ${formatEuro(amt)} to "${d.goal.name}".`);
      if (d.justReachedTarget) {
        fireCelebrationConfetti();
        toast.success(`Goal "${d.goal.name}" reached 100%!`);
      }
      setAllocateOpen(false);
      loadDashboard();
    } else {
      toast.error(d.error || "Allocation failed.");
    }
  }

  async function handleLogReserve(year: number, amount: number) {
    const res = await fetch("/api/healthcare/reserve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year, amount }),
    });
    const d = await res.json();
    if (res.ok) {
      toast.success(`Logged ${formatEuro(amount)} toward ${year} Eigen Risico buffer.`);
      if (d.justCompleted) {
        fireCelebrationConfetti();
      }
      loadDashboard();
    } else {
      toast.error(d.error || "Failed to log reserve.");
    }
  }

  function openOverdraftTransfer(amount: number) {
    if (!data) return;
    const trCash = data.accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
    const ing = data.accounts.find((a) => a.type === "ING");
    setTransferPreset({
      fromId: trCash?.id,
      toId: ing?.id,
      amount: amount.toFixed(2),
      note: "Buffer transfer from Trade Republic Cash to cover upcoming ING bills",
    });
    setTransferOpen(true);
  }

  const runwayChartData = useMemo(() => {
    if (!data?.runway) return [];
    const pts: Array<{ label: string; balance: number; eventTitle: string }> = [
      {
        label: "Today",
        balance: data.runway.startingIngBalance,
        eventTitle: "Current ING Checking balance",
      },
    ];
    for (const ev of data.runway.events) {
      pts.push({
        label: formatDateShort(ev.date).replace(/\s20\d{2}$/, ""),
        balance: ev.projectedIngBalance,
        eventTitle: `${ev.title} (${formatSignedEuro(ev.amount)})`,
      });
    }
    return pts;
  }, [data?.runway]);

  const peakRunwayBalance = useMemo(() => {
    if (runwayChartData.length === 0) return 0;
    return Math.max(...runwayChartData.map((p) => p.balance));
  }, [runwayChartData]);

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-64" />
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <Skeleton className="h-64 xl:col-span-7" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 xl:col-span-5 xl:grid-cols-1">
            {[1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-28" />
            ))}
          </div>
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  const {
    kpis,
    cashFlow,
    invoices,
    healthcareYears,
    goals,
    accounts,
    recurringItems,
    runway,
    insights,
    syncHealth,
  } = data;

  const openInvoices = invoices.filter((i) => i.status !== "PAID");
  const activeHc =
    healthcareYears.find((h) => h.year === selectedYear) ?? healthcareYears[0];
  const upcomingHc =
    healthcareYears.find((h) => h.year > (activeHc?.year ?? 2026) && h.remaining > 0) ??
    healthcareYears.find((h) => h.year === 2027) ??
    null;

  const variableIncomeItems = recurringItems.filter(
    (r) => r.kind === "INCOME" && r.isVariable
  );

  const liquidCoveragePct =
    kpis.grossCash > 0
      ? Math.max(0, Math.min(100, Math.round((kpis.trueAvailableCash / kpis.grossCash) * 100)))
      : 0;
  const savingsRatePct =
    cashFlow.fixedIncome > 0
      ? Math.round((cashFlow.freeCashFlow / cashFlow.fixedIncome) * 100)
      : 0;

  // Smart Net Worth delta: prefer prior-day snapshot delta; if 0, show ETF P&L or historical growth
  const hasSnapshotDelta = Math.abs(kpis.delta) >= 0.01;
  const hasPortfolioPnl = Math.abs(kpis.portfolioPnl ?? 0) >= 0.01;
  const nwDisplayDelta = hasSnapshotDelta
    ? kpis.delta
    : hasPortfolioPnl
    ? kpis.portfolioPnl ?? 0
    : kpis.historicalDelta ?? 0;
  const nwDisplayPct = hasSnapshotDelta
    ? kpis.deltaPct
    : hasPortfolioPnl
    ? kpis.portfolioPnlPct ?? 0
    : kpis.historicalDeltaPct ?? 0;
  const nwDeltaLabel = hasSnapshotDelta
    ? "vs. prior day"
    : hasPortfolioPnl
    ? "unrealized ETF P&L"
    : "since Sep '26";

  const combinedInsights: FinancialInsight[] = [...insights];
  if (syncHealth?.sources.ing.state === "expired") {
    combinedInsights.unshift({
      id: "ing-consent-expired",
      severity: "warning",
      title: "ING Enable Banking consent expired",
      detail: "Reconnect your ING checking account in Settings to resume automatic syncing.",
      actionLabel: "Reconnect ING",
      actionHref: "/settings?tab=integrations",
    });
  } else if (syncHealth?.sources.ing.state === "expiring") {
    combinedInsights.unshift({
      id: "ing-consent-expiring",
      severity: "warning",
      title: `ING consent expires in ${syncHealth.sources.ing.daysUntilExpiry ?? 0}d`,
      detail: "Renew your 90-day read-only PSD2 authorization in Settings.",
      actionLabel: "Renew",
      actionHref: "/settings?tab=integrations",
    });
  }

  const prioritizedInsights = [...combinedInsights].sort((a, b) => {
    const rank = { warning: 0, info: 1, positive: 2 };
    return rank[a.severity] - rank[b.severity];
  });
  const topInsight = prioritizedInsights[0] ?? null;
  const secondaryInsights = prioritizedInsights.slice(1);

  return (
    <div>
      <PageHeader
        title="Financial Command Center"
        subtitle="Liquidity, bills & wealth overview"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {syncHealth?.lastSyncedAt && (
              <span className="hidden items-center gap-1.5 rounded-full border border-white/[0.06] bg-white/[0.025] px-2.5 py-1 text-[11px] text-zinc-400 sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Updated {formatDateShort(syncHealth.lastSyncedAt)}
              </span>
            )}
            <Button
              variant="secondary"
              size="sm"
              data-testid="dashboard-sync-all-btn"
              disabled={syncingAll}
              onClick={handleSyncAll}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", syncingAll && "animate-spin")} />
              {syncingAll ? "Syncing…" : "Sync All"}
            </Button>
          </div>
        }
      />

      {notice && (
        <StatusNotice
          kind={notice.kind}
          message={notice.message}
          onDismiss={() => setNotice(null)}
        />
      )}

      {/* Asymmetric Command Hero Bento Row (7 cols Command Hero + 5 cols Stacked KPIs) */}
      <BentoStagger className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left 7-Col Command Hero: True Available Cash + Embedded 30-Day Checking Runway */}
        <BentoItem className="xl:col-span-7">
          <Card spotlight interactive className="flex h-full flex-col justify-between p-6 overflow-visible">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-zinc-400">
                    True Available Cash
                  </span>
                  <Badge variant="emerald">{liquidCoveragePct}% liquid</Badge>
                </div>

                {/* Interactive Live Sync Health Popover */}
                <div ref={syncPopoverRef} className="relative">
                  <button
                    type="button"
                    data-testid="sync-health-popover-trigger"
                    aria-expanded={syncPopoverOpen}
                    aria-haspopup="dialog"
                    onClick={() => setSyncPopoverOpen((v) => !v)}
                    className="inline-flex cursor-pointer items-center gap-2.5 rounded-full border border-white/[0.08] bg-white/[0.025] px-2.5 py-1 text-[10px] text-zinc-300 transition-colors hover:border-white/[0.16] hover:text-white"
                  >
                    {[
                      {
                        label: "ING",
                        state: syncHealth?.sources.ing.state ?? "unlinked",
                      },
                      {
                        label: "ETFs",
                        state: syncHealth?.sources.etfs.state ?? "synced",
                      },
                      {
                        label: "Gmail",
                        state: syncHealth?.sources.gmail.state ?? "standby",
                      },
                      {
                        label: "TR",
                        state: syncHealth?.sources.tradeRepublic.state ?? "synced",
                      },
                    ].map((src) => (
                      <span key={src.label} className="inline-flex items-center gap-1">
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            src.state === "synced" || src.state === "active"
                              ? "bg-emerald-400"
                              : src.state === "expiring" || src.state === "stale"
                              ? "bg-amber-400"
                              : src.state === "expired"
                              ? "bg-rose-400"
                              : "bg-zinc-500"
                          )}
                        />
                        {src.label}
                      </span>
                    ))}
                  </button>

                  <AnimatePresence>
                    {syncPopoverOpen && (
                      <motion.div
                        role="dialog"
                        aria-label="Live Sync Health"
                        data-testid="sync-health-popover"
                        initial={{ opacity: 0, scale: 0.96, y: -4 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: -4 }}
                        transition={{ duration: 0.14 }}
                        className="absolute right-0 z-40 mt-2 w-72 rounded-2xl border border-white/10 bg-[#151A24]/95 p-3.5 text-xs shadow-2xl backdrop-blur-xl"
                      >
                        <div className="mb-2.5 flex items-center justify-between border-b border-white/[0.07] pb-2">
                          <span className="font-semibold text-zinc-100">
                            Live Sync Health
                          </span>
                          <span className="text-[10px] text-zinc-400">
                            {syncHealth?.lastSyncedAt
                              ? `Last ${formatDateShort(syncHealth.lastSyncedAt)}`
                              : "Ready"}
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {[
                            {
                              name: "ING Checking (PSD2)",
                              state: syncHealth?.sources.ing.state ?? "unlinked",
                              detail:
                                syncHealth?.sources.ing.daysUntilExpiry !== null &&
                                syncHealth?.sources.ing.daysUntilExpiry !== undefined
                                  ? `${syncHealth.sources.ing.daysUntilExpiry}d consent left`
                                  : "Not linked",
                              href: "/settings?tab=integrations&focus=enable-banking",
                            },
                            {
                              name: "Live EUR ETF Quotes",
                              state: syncHealth?.sources.etfs.state ?? "synced",
                              detail: `${syncHealth?.sources.etfs.count ?? 0} tracked`,
                              href: "/wealth",
                            },
                            {
                              name: "Gmail Invoice Scanner",
                              state: syncHealth?.sources.gmail.state ?? "standby",
                              detail:
                                syncHealth?.sources.gmail.mode === "oauth"
                                  ? "OAuth active"
                                  : syncHealth?.sources.gmail.mode === "apps_script"
                                  ? syncHealth.sources.gmail.accounts &&
                                    syncHealth.sources.gmail.accounts.length > 0
                                    ? `Apps Script · Push (${syncHealth.sources.gmail.accounts.length})`
                                    : "Apps Script · Push"
                                  : "Setup Apps Script →",
                              href: "/settings?tab=integrations&focus=gmail-apps-script",
                            },
                            {
                              name: "Trade Republic Sync",
                              state: syncHealth?.sources.tradeRepublic.state ?? "synced",
                              detail: syncHealth?.sources.tradeRepublic.lastSyncedAt
                                ? formatDateShort(syncHealth.sources.tradeRepublic.lastSyncedAt)
                                : "Standby",
                              href: "/settings?tab=integrations&focus=trade-republic",
                            },
                            {
                              name: "Apple Pay Instant",
                              state: syncHealth?.sources.applePay.state ?? "active",
                              detail: syncHealth?.sources.applePay.lastTapAt
                                ? `Tap ${formatDateShort(syncHealth.sources.applePay.lastTapAt)}`
                                : "Active",
                              href: "/settings?tab=integrations&focus=apple-pay",
                            },
                          ].map((item) => (
                            <Link
                              key={item.name}
                              href={item.href}
                              onClick={() => setSyncPopoverOpen(false)}
                              className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.05] bg-white/[0.02] px-2.5 py-2 transition-colors hover:border-white/[0.14] hover:bg-white/[0.06]"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span
                                  className={cn(
                                    "h-2 w-2 shrink-0 rounded-full",
                                    item.state === "synced" || item.state === "active"
                                      ? "bg-emerald-400"
                                      : item.state === "expiring" || item.state === "stale"
                                      ? "bg-amber-400"
                                      : item.state === "expired"
                                      ? "bg-rose-400"
                                      : "bg-zinc-500"
                                  )}
                                />
                                <span className="truncate font-medium text-zinc-200">
                                  {item.name}
                                </span>
                              </span>
                              <span className="shrink-0 text-[10px] text-zinc-400">
                                {item.detail}
                              </span>
                            </Link>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {/* Editorial Hero Balance + Primary Transfer CTA */}
              <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <CurrencyDisplay
                    value={kpis.trueAvailableCash}
                    data-testid="kpi-true-available-cash"
                    className="text-[42px] leading-none font-semibold tracking-[-0.035em] text-slate-50 sm:text-[50px]"
                    centsClassName="text-2xl text-slate-400 sm:text-[28px]"
                  />
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    <span className="text-zinc-400">
                      Gross{" "}
                      <PrivacyBlur className="tabular-nums font-medium text-zinc-200">
                        {formatEuro(kpis.grossCash)}
                      </PrivacyBlur>
                    </span>
                    <span className="text-zinc-400">
                      Open bills{" "}
                      <PrivacyBlur className="tabular-nums font-medium text-amber-300">
                        -{formatEuro(kpis.unpaidBillsTotal)}
                      </PrivacyBlur>
                    </span>
                    {data.safeToSpend && (
                      <span
                        data-testid="kpi-safe-to-spend"
                        title={`Remaining discretionary budget ${formatEuro(
                          data.safeToSpend.remainingBudget
                        )} across ${data.safeToSpend.daysRemaining} days left this month`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 text-[11px] font-medium text-zinc-200"
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            data.safeToSpend.status === "OVER_PACE"
                              ? "bg-rose-400"
                              : data.safeToSpend.status === "TIGHT"
                              ? "bg-amber-400"
                              : "bg-emerald-400"
                          )}
                        />
                        {data.safeToSpend.status === "OVER_PACE" ? (
                          <span>
                            <PrivacyBlur className="tabular-nums text-rose-300">
                              {formatEuro(Math.abs(data.safeToSpend.remainingBudget))}
                            </PrivacyBlur>{" "}
                            <span className="text-zinc-400">over pace</span>
                          </span>
                        ) : (
                          <span>
                            <PrivacyBlur className="tabular-nums text-emerald-300">
                              {formatEuro(data.safeToSpend.dailyAmount)}/day
                            </PrivacyBlur>{" "}
                            <span className="text-zinc-400">safe spend</span>
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setAllocateOpen(true)}
                  >
                    <Target className="h-3.5 w-3.5 text-zinc-400" />
                    Allocate
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    data-testid="dashboard-transfer-btn"
                    onClick={() => {
                      setTransferPreset({});
                      setTransferOpen(true);
                    }}
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Transfer
                  </Button>
                </div>
              </div>

              {/* Sleek Liquid vs. Open Bills Ratio Bar */}
              <div className="mt-4 flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-white/[0.05]">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${liquidCoveragePct}%` }}
                  transition={{ type: "spring", stiffness: 160, damping: 24 }}
                  className="h-full rounded-full bg-emerald-400"
                />
                {kpis.unpaidBillsTotal > 0 && (
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(4, 100 - liquidCoveragePct)}%` }}
                    transition={{ type: "spring", stiffness: 160, damping: 24 }}
                    className="h-full rounded-full bg-amber-400/80"
                  />
                )}
              </div>
            </div>

            {/* Embedded 30-Day ING Checking Runway Chart */}
            {runway && runway.events.length > 0 && (
              <div
                data-testid="ing-runway-timeline"
                className="mt-5 border-t border-white/[0.06] pt-4"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-300">
                    30-Day ING Checking Runway
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="neutral">
                      Peak{" "}
                      <PrivacyBlur className="tabular-nums text-zinc-100">
                        {formatEuro(peakRunwayBalance)}
                      </PrivacyBlur>
                    </Badge>
                    {runway.overdraftRisk ? (
                      <>
                        <Badge variant="rose">
                          Low{" "}
                          <PrivacyBlur className="tabular-nums">
                            {formatEuro(runway.lowestIngBalance)}
                          </PrivacyBlur>
                        </Badge>
                        {runway.recommendedTransferFromTr > 0 && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              openOverdraftTransfer(runway.recommendedTransferFromTr)
                            }
                          >
                            Cover {formatEuro(runway.recommendedTransferFromTr)}
                          </Button>
                        )}
                      </>
                    ) : (
                      <Badge variant="emerald">
                        <CalendarClock className="h-3 w-3" />
                        Low{" "}
                        <PrivacyBlur className="tabular-nums">
                          {formatEuro(runway.lowestIngBalance)}
                        </PrivacyBlur>
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="h-44 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={runwayChartData}
                      margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
                    >
                      <defs>
                        <linearGradient id="gradRunwayIng" x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="0%"
                            stopColor={runway.overdraftRisk ? "#fb7185" : "#34d399"}
                            stopOpacity={0.24}
                          />
                          <stop
                            offset="100%"
                            stopColor={runway.overdraftRisk ? "#fb7185" : "#34d399"}
                            stopOpacity={0.0}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.035)" vertical={false} />
                      <XAxis
                        dataKey="label"
                        stroke="#94a3b8"
                        fontSize={10}
                        tickLine={false}
                        axisLine={false}
                        interval="preserveStartEnd"
                        padding={{ left: 24, right: 12 }}
                        tickMargin={8}
                        minTickGap={24}
                      />
                      <YAxis
                        stroke="#94a3b8"
                        fontSize={10}
                        width={56}
                        tickLine={false}
                        axisLine={false}
                        tickMargin={8}
                        tickFormatter={(v) => (privacyMode ? "••••" : `€${Math.round(v)}`)}
                      />
                      <Tooltip
                        cursor={{
                          stroke: "rgba(255,255,255,0.14)",
                          strokeDasharray: "3 3",
                        }}
                        content={<GlassChartTooltip />}
                      />
                      {runway.lowestIngBalance < 0 && (
                        <ReferenceLine y={0} stroke="#fb7185" strokeDasharray="3 3" />
                      )}
                      <ReferenceLine
                        y={runway.lowestIngBalance}
                        stroke="rgba(251, 191, 36, 0.3)"
                        strokeDasharray="3 3"
                      />
                      <Area
                        type="monotone"
                        dataKey="balance"
                        name="Projected ING Balance"
                        stroke={runway.overdraftRisk ? "#fb7185" : "#34d399"}
                        fill="url(#gradRunwayIng)"
                        strokeWidth={2}
                        dot={false}
                        activeDot={{
                          r: 4,
                          fill: runway.overdraftRisk ? "#fb7185" : "#34d399",
                          stroke: "#0E1117",
                          strokeWidth: 2,
                        }}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                {/* Collapsible Chronological Event Schedule */}
                <div className="mt-3 border-t border-white/[0.05] pt-2.5">
                  <button
                    type="button"
                    data-testid="toggle-runway-schedule-btn"
                    onClick={() => setRunwayListOpen((v) => !v)}
                    className="flex w-full cursor-pointer items-center justify-between text-[11px] font-medium text-zinc-400 transition-colors hover:text-zinc-200"
                  >
                    <span>{runway.events.length} scheduled events (next 30 days)</span>
                    <span className="inline-flex items-center gap-1 text-zinc-300">
                      {runwayListOpen ? "Hide" : "Show schedule"}
                      {runwayListOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </button>

                  <AnimatePresence initial={false}>
                    {runwayListOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18 }}
                        className="mt-2.5 max-h-56 divide-y divide-white/[0.04] overflow-y-auto rounded-xl border border-white/[0.06] bg-white/[0.015]"
                      >
                        {runway.events.map((ev, idx) => {
                          const prevBal =
                            idx === 0
                              ? runway.startingIngBalance
                              : runway.events[idx - 1].projectedIngBalance;
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              data-testid={`runway-event-${idx}`}
                              onClick={() =>
                                setInspectedRunwayEvent({
                                  event: ev,
                                  previousBalance: prevBal,
                                })
                              }
                              className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-white/[0.04]"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <span className="tabular-nums w-20 shrink-0 text-[11px] text-zinc-400">
                                  {formatDateShort(ev.date)}
                                </span>
                                <span className="truncate font-medium text-zinc-200">
                                  {ev.title}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-4">
                                <PrivacyBlur
                                  className={cn(
                                    "tabular-nums font-medium",
                                    ev.amount >= 0 ? "text-emerald-400" : "text-zinc-300"
                                  )}
                                >
                                  {formatSignedEuro(ev.amount)}
                                </PrivacyBlur>
                                <PrivacyBlur
                                  className={cn(
                                    "tabular-nums w-20 text-right text-[11px]",
                                    ev.projectedIngBalance < 0
                                      ? "font-semibold text-rose-400"
                                      : "text-zinc-400"
                                  )}
                                >
                                  {formatEuro(ev.projectedIngBalance)}
                                </PrivacyBlur>
                              </div>
                            </button>
                          );
                        })}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            )}
          </Card>
        </BentoItem>

        {/* Right 5-Col Bento Stack: Total Net Worth, Monthly Free Cash, Pending Bills */}
        <div className="flex flex-col gap-4 xl:col-span-5">
          <BentoItem className="flex-1">
            <Card interactive className="flex h-full flex-col justify-between p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-400">Total Net Worth</span>
                <Badge variant={nwDisplayDelta >= 0 ? "emerald" : "rose"}>
                  {nwDisplayDelta >= 0 ? (
                    <ArrowUpRight className="h-3 w-3" />
                  ) : (
                    <ArrowDownRight className="h-3 w-3" />
                  )}
                  {nwDisplayDelta >= 0 ? "+" : ""}
                  {formatPct(nwDisplayPct)}
                </Badge>
              </div>
              <div className="my-2.5 flex items-baseline justify-between gap-2">
                <CurrencyDisplay
                  value={kpis.totalNetWorth}
                  data-testid="kpi-net-worth"
                  className="text-3xl font-semibold text-slate-50"
                />
                <Link
                  href="/wealth"
                  className="text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100"
                >
                  Wealth →
                </Link>
              </div>
              <div className="flex items-center justify-between border-t border-white/[0.05] pt-2.5 text-[11px]">
                <PrivacyBlur
                  className={cn(
                    "tabular-nums",
                    nwDisplayDelta >= 0 ? "text-emerald-400" : "text-rose-400"
                  )}
                >
                  {formatSignedEuro(nwDisplayDelta)}{" "}
                  <span className="text-zinc-400">{nwDeltaLabel}</span>
                </PrivacyBlur>
                <span className="text-zinc-400">
                  ETFs{" "}
                  <PrivacyBlur className="tabular-nums text-zinc-200">
                    {formatEuro(kpis.trInvestBalance)}
                  </PrivacyBlur>
                </span>
              </div>
            </Card>
          </BentoItem>

          <BentoItem className="flex-1">
            <Card interactive className="flex h-full flex-col justify-between p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-400">
                  Monthly Free Cash Flow
                </span>
                <Badge variant={savingsRatePct >= 20 ? "emerald" : "amber"}>
                  {savingsRatePct}% savings rate
                </Badge>
              </div>
              <div className="my-2.5 flex items-baseline justify-between gap-2">
                <CurrencyDisplay
                  value={kpis.monthlyFreeCashFlow}
                  signed
                  data-testid="kpi-free-cash-flow"
                  className={cn(
                    "text-3xl font-semibold",
                    kpis.monthlyFreeCashFlow >= 0 ? "text-emerald-400" : "text-rose-400"
                  )}
                  centsClassName={
                    kpis.monthlyFreeCashFlow >= 0
                      ? "text-emerald-400/55"
                      : "text-rose-400/55"
                  }
                />
                <Link
                  href="/forecast"
                  className="text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100"
                >
                  Forecast →
                </Link>
              </div>
              <div className="flex items-center justify-between border-t border-white/[0.05] pt-2.5 text-[11px] text-zinc-400">
                <span>
                  After{" "}
                  <PrivacyBlur className="tabular-nums text-zinc-200">
                    {formatEuro(cashFlow.sinkingFunds)}
                  </PrivacyBlur>{" "}
                  deductible reserve
                </span>
                <TrendingUp className="h-3.5 w-3.5 text-zinc-500" />
              </div>
            </Card>
          </BentoItem>

          <BentoItem className="flex-1">
            <Card interactive className="flex h-full flex-col justify-between p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-400">Pending Bills</span>
                {kpis.openBillsCount > 0 ? (
                  <Badge variant="amber">
                    <AlertTriangle className="h-3 w-3" />
                    Action needed
                  </Badge>
                ) : (
                  <Badge variant="emerald">All clear</Badge>
                )}
              </div>
              <div className="my-2.5 flex items-baseline justify-between gap-2">
                <div
                  data-testid="kpi-pending-bills"
                  className="flex items-baseline gap-1.5 whitespace-nowrap"
                >
                  <CurrencyDisplay
                    value={kpis.openBillsTotal}
                    className="text-3xl font-semibold text-slate-50"
                  />
                  <span className="text-xs font-medium text-zinc-400">
                    ({kpis.openBillsCount} open)
                  </span>
                </div>
                <Link
                  href="/invoices"
                  className="text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100"
                >
                  Bills →
                </Link>
              </div>
              <div className="truncate border-t border-white/[0.05] pt-2.5 text-[11px]">
                {kpis.mostUrgentInvoice ? (
                  <span className="text-amber-300/90">
                    {kpis.mostUrgentInvoice.vendor} ·{" "}
                    {formatDateShort(kpis.mostUrgentInvoice.dueDate)}
                  </span>
                ) : (
                  <span className="text-zinc-400">Zero overdue invoices</span>
                )}
              </div>
            </Card>
          </BentoItem>
        </div>
      </BentoStagger>

      {/* Razor-Thin Translucent Warm-Amber Attention Bar */}
      {topInsight && !bannerDismissed && (
        <section
          data-testid="financial-insights-strip"
          className={cn(
            "mt-4 overflow-hidden rounded-xl border backdrop-blur-md",
            topInsight.severity === "warning"
              ? "border-amber-500/20 bg-amber-500/[0.06]"
              : "border-white/[0.07] bg-white/[0.025]"
          )}
        >
          <div className="flex flex-col gap-2 px-4 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
              {topInsight.severity === "warning" ? (
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400 sm:mt-0" />
              ) : (
                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400 sm:mt-0" />
              )}
              <div className="min-w-0 sm:truncate">
                <span className="font-medium text-zinc-100">{topInsight.title}</span>
                <span className="mx-1.5 hidden text-zinc-600 sm:inline">·</span>
                <span className="block text-zinc-400 sm:inline">{topInsight.detail}</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {topInsight.actionHref && topInsight.actionLabel && (
                <Link
                  href={topInsight.actionHref}
                  className="font-medium text-zinc-100 hover:text-white"
                >
                  {topInsight.actionLabel} →
                </Link>
              )}
              {secondaryInsights.length > 0 && (
                <button
                  type="button"
                  onClick={() => setInsightsExpanded((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/[0.08] bg-black/25 px-2 py-0.5 text-[11px] text-zinc-400 transition-colors hover:text-zinc-200"
                >
                  {insightsExpanded ? "Hide" : `+${secondaryInsights.length} more`}
                  {insightsExpanded ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss attention bar"
                onClick={() => setBannerDismissed(true)}
                className="cursor-pointer rounded p-0.5 text-zinc-500 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {insightsExpanded && secondaryInsights.length > 0 && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="divide-y divide-white/[0.05] border-t border-white/[0.06] bg-black/25"
              >
                {secondaryInsights.map((ins) => (
                  <div
                    key={ins.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Lightbulb
                        className={cn(
                          "h-3.5 w-3.5 shrink-0",
                          ins.severity === "positive" ? "text-emerald-400" : "text-sky-400"
                        )}
                      />
                      <span className="font-medium text-zinc-200">{ins.title}:</span>
                      <span className="truncate text-zinc-400">{ins.detail}</span>
                    </div>
                    {ins.actionHref && ins.actionLabel && (
                      <Link
                        href={ins.actionHref}
                        className="shrink-0 text-[11px] font-medium text-zinc-300 hover:text-white"
                      >
                        {ins.actionLabel} →
                      </Link>
                    )}
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      )}

      {/* Main 12-Col Bento: Pending Invoices (7) + Monthly Cash Flow (5) */}
      <BentoStagger className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-12">
        <BentoItem className="xl:col-span-7">
          <Card className="h-full">
            <CardHeader
              title="Pending Invoices"
              subtitle="Settle, copy reference or split into installments"
              action={
                <Link
                  href="/invoices"
                  className="text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100"
                >
                  View all ({invoices.length}) →
                </Link>
              }
            />
            <div className="divide-y divide-white/[0.05]">
              {openInvoices.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                  <CheckCircle2 className="h-7 w-7 text-emerald-400" />
                  <p className="mt-2.5 text-sm font-medium text-zinc-200">
                    All bills settled
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Sync Gmail or scan a PDF whenever a new invoice arrives.
                  </p>
                </div>
              ) : (
                openInvoices.map((inv) => {
                  const categoryMeta = [
                    inv.isDeductible ? `Eigen Risico ${inv.deductibleYear ?? ""}`.trim() : null,
                    inv.isDental ? "Dental" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");

                  return (
                    <div
                      key={inv.id}
                      data-testid={`dashboard-invoice-${inv.id}`}
                      className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-white/[0.02] sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.03] text-[11px] font-semibold text-zinc-300">
                          {getVendorInitials(inv.vendor)}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-semibold text-zinc-100">
                              {inv.vendor}
                            </span>
                            {getInvoiceUrgencyBadge(inv)}
                            {categoryMeta && (
                              <span className="text-[11px] text-zinc-500">{categoryMeta}</span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
                            <span className="tabular-nums">Due {formatDateShort(inv.dueDate)}</span>
                            {inv.paymentReference && (
                              <button
                                type="button"
                                onClick={() => handleCopyRef(inv)}
                                className="inline-flex cursor-pointer items-center gap-1 font-mono text-[11px] text-zinc-400 transition-colors hover:text-zinc-100"
                                title="Copy betalingskenmerk"
                              >
                                {copiedId === inv.id ? (
                                  <Check className="h-3 w-3 text-emerald-400" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                <span>{inv.paymentReference}</span>
                              </button>
                            )}
                            {inv.status === "PAYMENT_PLAN" && inv.installments.length > 0 && (
                              <span className="text-sky-400">
                                {inv.installments.filter((i) => i.status === "PAID").length}/
                                {inv.installments.length} terms paid
                              </span>
                            )}
                          </div>
                          {inv.notes && (
                            <p className="truncate text-[11px] text-zinc-500">{inv.notes}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end sm:gap-1.5">
                        <PrivacyBlur className="tabular-nums text-[15px] font-semibold text-slate-50">
                          {formatEuro(inv.amount)}
                        </PrivacyBlur>
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="subtle"
                            onClick={() => setPayTarget(inv)}
                          >
                            Mark Paid
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setSplitTarget(inv)}
                          >
                            <Split className="h-3 w-3" />
                            Plan
                          </Button>
                          <DropdownMenu
                            label={`Actions for ${inv.vendor}`}
                            items={[
                              {
                                label: "Edit Invoice",
                                icon: <Pencil className="h-3.5 w-3.5 text-zinc-400" />,
                                onClick: () => setEditTarget(inv),
                              },
                              {
                                label: "Delete Invoice",
                                icon: <Trash2 className="h-3.5 w-3.5 text-rose-400" />,
                                tone: "danger",
                                onClick: () => handleDeleteInvoice(inv),
                              },
                            ]}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        </BentoItem>

        <BentoItem className="xl:col-span-5">
          <Card className="h-full">
            <CardHeader
              title="Monthly Cash Flow"
              subtitle="Fixed baseline & sinking reserve"
              action={
                <Link href="/settings" className="text-xs text-zinc-500 hover:text-zinc-200">
                  Edit
                </Link>
              }
            />
            <div className="space-y-4 p-5 text-xs">
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1.5 py-1">
                  <span className="text-zinc-400">Fixed Income</span>
                  <PrivacyBlur className="tabular-nums font-medium text-emerald-400">
                    +{formatEuro(cashFlow.fixedIncome)}
                  </PrivacyBlur>
                </div>
                <div
                  onMouseEnter={() => setHoveredFlow("fixed")}
                  onMouseLeave={() => setHoveredFlow(null)}
                  className={cn(
                    "flex items-center justify-between rounded-lg px-1.5 py-1 transition-colors",
                    hoveredFlow === "fixed" && "bg-white/[0.05]"
                  )}
                >
                  <span className="text-zinc-300">Fixed Expenses</span>
                  <PrivacyBlur className="tabular-nums font-medium text-zinc-200">
                    -{formatEuro(cashFlow.fixedExpenses)}
                  </PrivacyBlur>
                </div>
                <div
                  onMouseEnter={() => setHoveredFlow("reserve")}
                  onMouseLeave={() => setHoveredFlow(null)}
                  className={cn(
                    "flex items-center justify-between rounded-lg px-1.5 py-1 transition-colors",
                    hoveredFlow === "reserve" && "bg-amber-400/[0.08]"
                  )}
                >
                  <span className="text-zinc-300">2027 Deductible Reserve</span>
                  <PrivacyBlur className="tabular-nums font-medium text-amber-300">
                    -{formatEuro(cashFlow.sinkingFunds)}
                  </PrivacyBlur>
                </div>
                <div className="border-t border-white/[0.06] pt-2">
                  <div
                    onMouseEnter={() => setHoveredFlow("free")}
                    onMouseLeave={() => setHoveredFlow(null)}
                    className={cn(
                      "flex items-center justify-between rounded-lg px-1.5 py-1 text-sm transition-colors",
                      hoveredFlow === "free" && "bg-emerald-400/[0.08]"
                    )}
                  >
                    <span className="font-medium text-zinc-100">Free Budget</span>
                    <PrivacyBlur className="tabular-nums font-semibold text-emerald-400">
                      {formatEuro(cashFlow.freeCashFlow)}
                    </PrivacyBlur>
                  </div>
                </div>
              </div>

              {cashFlow.fixedIncome > 0 && (() => {
                const fixedPct = Math.round(
                  (cashFlow.fixedExpenses / cashFlow.fixedIncome) * 100
                );
                const reservePct = Math.round(
                  (cashFlow.sinkingFunds / cashFlow.fixedIncome) * 100
                );
                const freePct = Math.max(0, 100 - fixedPct - reservePct);
                const activeMeta =
                  hoveredFlow === "fixed"
                    ? { label: "Fixed Expenses", pct: fixedPct, amount: cashFlow.fixedExpenses }
                    : hoveredFlow === "reserve"
                    ? {
                        label: "2027 Deductible Reserve",
                        pct: reservePct,
                        amount: cashFlow.sinkingFunds,
                      }
                    : hoveredFlow === "free"
                    ? { label: "Free Budget", pct: freePct, amount: cashFlow.freeCashFlow }
                    : null;

                return (
                  <div data-testid="cashflow-allocation-bar">
                    <div className="flex h-2.5 gap-1 overflow-hidden rounded-full bg-white/[0.04] p-0.5">
                      <button
                        type="button"
                        aria-label={`Fixed Expenses ${fixedPct}%`}
                        onMouseEnter={() => setHoveredFlow("fixed")}
                        onMouseLeave={() => setHoveredFlow(null)}
                        onFocus={() => setHoveredFlow("fixed")}
                        onBlur={() => setHoveredFlow(null)}
                        className={cn(
                          "cursor-pointer rounded-full bg-zinc-400/80 transition-opacity",
                          hoveredFlow && hoveredFlow !== "fixed" ? "opacity-35" : "opacity-100"
                        )}
                        style={{
                          width: `${Math.min(
                            100,
                            (cashFlow.fixedExpenses / cashFlow.fixedIncome) * 100
                          )}%`,
                        }}
                      />
                      <button
                        type="button"
                        aria-label={`Deductible Reserve ${reservePct}%`}
                        onMouseEnter={() => setHoveredFlow("reserve")}
                        onMouseLeave={() => setHoveredFlow(null)}
                        onFocus={() => setHoveredFlow("reserve")}
                        onBlur={() => setHoveredFlow(null)}
                        className={cn(
                          "cursor-pointer rounded-full bg-amber-400/85 transition-opacity",
                          hoveredFlow && hoveredFlow !== "reserve" ? "opacity-35" : "opacity-100"
                        )}
                        style={{
                          width: `${Math.min(
                            100,
                            (cashFlow.sinkingFunds / cashFlow.fixedIncome) * 100
                          )}%`,
                        }}
                      />
                      <button
                        type="button"
                        aria-label={`Free Budget ${freePct}%`}
                        onMouseEnter={() => setHoveredFlow("free")}
                        onMouseLeave={() => setHoveredFlow(null)}
                        onFocus={() => setHoveredFlow("free")}
                        onBlur={() => setHoveredFlow(null)}
                        className={cn(
                          "cursor-pointer rounded-full bg-emerald-400/90 transition-opacity",
                          hoveredFlow && hoveredFlow !== "free" ? "opacity-35" : "opacity-100"
                        )}
                        style={{
                          width: `${Math.max(
                            0,
                            (cashFlow.freeCashFlow / cashFlow.fixedIncome) * 100
                          )}%`,
                        }}
                      />
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                      <div className="flex flex-wrap gap-3">
                        <span
                          onMouseEnter={() => setHoveredFlow("fixed")}
                          onMouseLeave={() => setHoveredFlow(null)}
                          className={cn(
                            "flex cursor-default items-center gap-1.5 transition-colors",
                            hoveredFlow === "fixed" && "text-zinc-100"
                          )}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" /> Fixed ({fixedPct}%)
                        </span>
                        <span
                          onMouseEnter={() => setHoveredFlow("reserve")}
                          onMouseLeave={() => setHoveredFlow(null)}
                          className={cn(
                            "flex cursor-default items-center gap-1.5 transition-colors",
                            hoveredFlow === "reserve" && "text-amber-300"
                          )}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> Reserve ({reservePct}%)
                        </span>
                        <span
                          onMouseEnter={() => setHoveredFlow("free")}
                          onMouseLeave={() => setHoveredFlow(null)}
                          className={cn(
                            "flex cursor-default items-center gap-1.5 transition-colors",
                            hoveredFlow === "free" && "text-emerald-300"
                          )}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Free ({freePct}%)
                        </span>
                      </div>
                      {activeMeta && (
                        <span className="tabular-nums text-[11px] font-medium text-zinc-200">
                          {activeMeta.pct}% ·{" "}
                          <PrivacyBlur>{formatEuro(activeMeta.amount)}</PrivacyBlur>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="rounded-xl border border-white/[0.05] bg-white/[0.02] p-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-zinc-200">Variable Side Income</span>
                  <Badge variant="neutral">Excluded</Badge>
                </div>
                {variableIncomeItems.map((v) => (
                  <div
                    key={v.id}
                    className="mt-1.5 flex items-center justify-between text-zinc-400"
                  >
                    <span>{v.name}</span>
                    <PrivacyBlur className="tabular-nums">
                      {formatEuro(v.amount)}/mo
                    </PrivacyBlur>
                  </div>
                ))}
                <Link
                  href="/forecast"
                  className="mt-2 inline-block text-[11px] font-medium text-zinc-300 hover:text-white"
                >
                  Simulate hours in Forecast →
                </Link>
              </div>
            </div>
          </Card>
        </BentoItem>
      </BentoStagger>

      {/* Bottom 12-Col Bento: Healthcare (6) + Savings Goals (6) */}
      <BentoStagger className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-12">
        <BentoItem className="xl:col-span-6">
          <Card className="h-full">
            <CardHeader
              title="FBTO Healthcare & Eigen Risico"
              subtitle="Annual deductible & dental coverage"
              action={
                <div className="inline-flex rounded-lg border border-white/[0.07] bg-[#080A0F] p-0.5">
                  {healthcareYears.map((hc) => (
                    <button
                      key={hc.year}
                      type="button"
                      onClick={() => setSelectedYear(hc.year)}
                      className={cn(
                        "tabular-nums cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        selectedYear === hc.year
                          ? "bg-white/[0.1] text-white"
                          : "text-zinc-500 hover:text-zinc-200"
                      )}
                    >
                      {hc.year}
                    </button>
                  ))}
                </div>
              }
            />
            {activeHc && (
              <div className="space-y-5 p-5">
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-medium text-zinc-200">
                      <HeartPulse className="h-3.5 w-3.5 text-rose-400" />
                      {activeHc.year} Mandatory Deductible
                    </span>
                    <PrivacyBlur className="tabular-nums font-semibold text-zinc-100">
                      {formatEuro(activeHc.totalCommitted)} / {formatEuro(activeHc.limit)}
                    </PrivacyBlur>
                  </div>

                  <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="bg-emerald-400 transition-all duration-500"
                      style={{ width: `${activeHc.usedPct}%` }}
                      title={`Used: ${formatEuro(activeHc.used)}`}
                    />
                    <div
                      className="bg-amber-400 transition-all duration-500"
                      style={{ width: `${activeHc.pendingPct}%` }}
                      title={`Pending: ${formatEuro(activeHc.pending)}`}
                    />
                  </div>

                  <div className="mt-3.5 grid grid-cols-3 gap-3 border-t border-white/[0.05] pt-3 text-xs">
                    <div>
                      <div className="text-[11px] text-zinc-500">Paid / Used</div>
                      <PrivacyBlur className="tabular-nums mt-0.5 font-semibold text-emerald-400">
                        {formatEuro(activeHc.used)}
                      </PrivacyBlur>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Pending Bills</div>
                      <PrivacyBlur className="tabular-nums mt-0.5 font-semibold text-amber-300">
                        {formatEuro(activeHc.pending)}
                      </PrivacyBlur>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Remaining</div>
                      <PrivacyBlur className="tabular-nums mt-0.5 font-semibold text-zinc-200">
                        {formatEuro(activeHc.remaining)}
                      </PrivacyBlur>
                    </div>
                  </div>
                </div>

                {/* Smart Sinking Fund Prompt */}
                {activeHc.remaining <= 0 ? (
                  <div
                    data-testid={`hc-maxed-notice-${activeHc.year}`}
                    className="rounded-xl border border-emerald-500/15 bg-emerald-500/[0.05] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 font-medium text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {activeHc.year} Eigen Risico 100% Committed
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-400">
                          {upcomingHc
                            ? `Focus on your ${upcomingHc.year} buffer (${formatEuro(
                                upcomingHc.reserved
                              )} / ${formatEuro(upcomingHc.limit)}).`
                            : `No additional deductible applies for ${activeHc.year}.`}
                        </p>
                      </div>
                      {upcomingHc && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setSelectedYear(upcomingHc.year)}
                        >
                          Switch to {upcomingHc.year} →
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-zinc-200">
                          {activeHc.year} Monthly Sinking Fund
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-400">
                          Reserved{" "}
                          <PrivacyBlur
                            data-testid={`hc-reserved-${activeHc.year}`}
                            className="tabular-nums font-semibold text-amber-300"
                          >
                            {formatEuro(activeHc.reserved)}
                          </PrivacyBlur>{" "}
                          /{" "}
                          <PrivacyBlur className="tabular-nums text-zinc-500">
                            {formatEuro(activeHc.limit)}
                          </PrivacyBlur>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        data-testid={`log-reserve-${activeHc.year}`}
                        onClick={() =>
                          handleLogReserve(activeHc.year, activeHc.monthlyReserveTarget)
                        }
                      >
                        <Plus className="h-3 w-3 text-emerald-400" />
                        Log {formatEuro(activeHc.monthlyReserveTarget)}
                      </Button>
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-300">
                      {activeHc.year} Dental Module ({activeHc.dentalCoveragePct}%)
                    </span>
                    <PrivacyBlur className="tabular-nums font-medium text-zinc-300">
                      {activeHc.dentalLimit > 0
                        ? `${formatEuro(activeHc.dentalUsed)} / ${formatEuro(
                            activeHc.dentalLimit
                          )}`
                        : "Not active in 2026"}
                    </PrivacyBlur>
                  </div>
                  <SpringProgressBar
                    percent={activeHc.dentalPct}
                    colorClass="from-sky-400 to-sky-300"
                    heightClass="h-1.5"
                  />
                </div>
              </div>
            )}
          </Card>
        </BentoItem>

        <BentoItem className="xl:col-span-6">
          <Card className="h-full">
            <CardHeader
              title="Savings Goals"
              subtitle="Deadlines & required monthly pace"
              action={
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setAllocateOpen(true)}
                  >
                    <Sparkles className="h-3 w-3 text-zinc-400" />
                    Top Up
                  </Button>
                  <Link
                    href="/forecast"
                    className="text-xs font-medium text-zinc-400 hover:text-zinc-100"
                  >
                    Simulate →
                  </Link>
                </div>
              }
            />
            <div className="divide-y divide-white/[0.05]">
              {goals.map((goal) => (
                <div
                  key={goal.id}
                  data-testid={`goal-card-${goal.id}`}
                  className="space-y-2.5 px-5 py-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-medium text-zinc-100">
                          {goal.name}
                        </span>
                      </div>
                      <p className="tabular-nums mt-0.5 text-[11px] text-zinc-400">
                        Target {formatDateShort(goal.deadline)} · {goal.metrics.daysRemaining}d
                        left
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {getGoalBadge(goal.metrics.status)}
                      <button
                        type="button"
                        onClick={() => openGoalEdit(goal)}
                        className="cursor-pointer rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
                        aria-label={`Edit goal ${goal.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <SpringProgressBar
                    percent={goal.metrics.progressPct}
                    colorClass={
                      goal.metrics.status === "FUNDED"
                        ? "from-emerald-400 to-emerald-300"
                        : goal.metrics.status === "NOT_STARTED"
                        ? "from-zinc-600 to-zinc-500"
                        : goal.metrics.status === "BEHIND_PACE"
                        ? "from-amber-400 to-amber-300"
                        : "from-emerald-400 to-sky-400"
                    }
                    heightClass="h-1.5"
                  />

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300">
                      <PrivacyBlur className="tabular-nums font-semibold text-zinc-100">
                        {formatEuro(goal.currentAmount)}
                      </PrivacyBlur>{" "}
                      <span className="text-zinc-400">
                        of{" "}
                        <PrivacyBlur className="tabular-nums">
                          {formatEuro(goal.targetAmount)}
                        </PrivacyBlur>
                      </span>
                    </span>
                    <span className="text-zinc-400">
                      Need{" "}
                      <PrivacyBlur className="tabular-nums font-medium text-zinc-200">
                        {formatEuro(goal.metrics.requiredPerMonth)}/mo
                      </PrivacyBlur>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </BentoItem>
      </BentoStagger>

      {/* Modals */}
      <PayInvoiceModal
        invoice={payTarget}
        accounts={accounts}
        onClose={() => setPayTarget(null)}
        onSuccess={(msg) => {
          setNotice({ kind: "success", message: msg });
          loadDashboard();
        }}
      />
      <SplitInvoiceModal
        invoice={splitTarget}
        onClose={() => setSplitTarget(null)}
        onSuccess={(msg) => {
          setNotice({ kind: "success", message: msg });
          loadDashboard();
        }}
      />
      <EditInvoiceModal
        invoice={editTarget}
        onClose={() => setEditTarget(null)}
        onSuccess={(msg) => {
          setNotice({ kind: "success", message: msg });
          loadDashboard();
        }}
      />
      <TransferModal
        open={transferOpen}
        accounts={accounts}
        defaultFromId={transferPreset.fromId}
        defaultToId={transferPreset.toId}
        defaultAmount={transferPreset.amount}
        defaultNote={transferPreset.note}
        onClose={() => setTransferOpen(false)}
        onSuccess={loadDashboard}
      />

      <TransactionInspectorDrawer
        mode="runway-event"
        open={Boolean(inspectedRunwayEvent)}
        event={inspectedRunwayEvent?.event ?? null}
        previousBalance={inspectedRunwayEvent?.previousBalance ?? 0}
        onClose={() => setInspectedRunwayEvent(null)}
        onCoverShortfall={() =>
          openOverdraftTransfer(runway.recommendedTransferFromTr || 50)
        }
      />

      {/* Quick Allocate to Goal Modal */}
      <Modal
        open={allocateOpen}
        onClose={() => setAllocateOpen(false)}
        title="Allocate to Savings Goal"
        subtitle="Earmark liquid cash toward your upcoming milestones."
      >
        <form onSubmit={handleQuickAllocate} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">Destination Goal</label>
            <Select
              value={allocGoalId}
              onChange={(e) => setAllocGoalId(e.target.value)}
              required
            >
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({formatEuro(g.currentAmount)} / {formatEuro(g.targetAmount)})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">Amount (€)</label>
            <Input
              type="text"
              inputMode="decimal"
              value={allocAmount}
              onChange={(e) => setAllocAmount(e.target.value)}
              placeholder="100.00"
              required
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[33.33, 50, 100, 250].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAllocAmount(preset.toFixed(2))}
                  className="tabular-nums cursor-pointer rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-300 transition-colors hover:border-white/20 hover:text-white"
                >
                  +{formatEuro(preset)}
                </button>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setAllocateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Allocate Funds
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Goal Modal */}
      <Modal
        open={Boolean(goalModal)}
        onClose={() => setGoalModal(null)}
        title={goalModal ? `Update Goal: ${goalModal.name}` : "Update Goal"}
      >
        <form onSubmit={handleSaveGoal} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Allocated (€)</label>
              <Input
                type="text"
                inputMode="decimal"
                value={goalAllocated}
                onChange={(e) => setGoalAllocated(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Target (€)</label>
              <Input
                type="text"
                inputMode="decimal"
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                required
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Deadline</label>
            <Input
              type="date"
              value={goalDeadline}
              onChange={(e) => setGoalDeadline(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setGoalModal(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Goal
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-white/[0.03]" />}>
      <DashboardContent />
    </Suspense>
  );
}
