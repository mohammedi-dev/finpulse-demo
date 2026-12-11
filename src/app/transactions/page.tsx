"use client";

import React, { useEffect, useState, useCallback, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import {
  Search,
  Upload,
  Plus,
  Sparkles,
  Download,
  Trash2,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  ShoppingCart,
  GraduationCap,
  HeartPulse,
  Dumbbell,
  Tv,
  Utensils,
  Briefcase,
  ArrowLeftRight,
  Train,
  Smartphone,
  Tag,
  SlidersHorizontal,
  Play,
  Gauge,
  ShoppingBag,
  Sparkle,
  Wand2,
} from "lucide-react";
import {
  Card,
  Badge,
  Button,
  Input,
  Select,
  Modal,
  SlideDrawer,
  PageHeader,
  StatusNotice,
  SegmentedTabs,
  Skeleton,
} from "@/components/ui";
import {
  TransactionInspectorDrawer,
  type InspectorTxRecord,
} from "@/components/TransactionInspectorDrawer";
import { PrivacyBlur, usePrivacy } from "@/components/PrivacyContext";
import { SpringProgressBar, GlassChartTooltip, AnimatedNumber } from "@/components/motion";
import {
  computeLedgerCashflowSummary,
  computePeriodSpendComparison,
  isInternalTransfer,
  type MonthlyInOutPoint,
  type BudgetEnvelopeStatus,
} from "@/lib/finance";
import {
  formatEuro,
  formatDateShort,
  parseFlexibleNumber,
  cn,
} from "@/lib/format";

type TxRecord = InspectorTxRecord;

interface AccountRecord {
  id: string;
  name: string;
  type: string;
  balance: number;
}

interface RuleRecord {
  id: string;
  pattern: string;
  category: string;
  type?: string | null;
}

interface MonthSlot {
  key: string;
  label: string;
}

interface CsvPreviewResult {
  format?: string;
  totalRows: number;
  newCount: number;
  duplicateCount: number;
  errors: string[];
  sampleRows: Array<{
    date: string;
    counterparty: string;
    amount: number;
    category: string;
  }>;
}

function getCategoryStyle(category: string) {
  const c = category.toLowerCase();
  if (c.includes("grocer"))
    return {
      icon: ShoppingCart,
      badge: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      bar: "from-emerald-500 to-teal-400",
    };
  if (c.includes("education"))
    return {
      icon: GraduationCap,
      badge: "border-blue-500/30 bg-blue-500/10 text-blue-300",
      bar: "from-blue-500 to-sky-400",
    };
  if (c.includes("health"))
    return {
      icon: HeartPulse,
      badge: "border-rose-500/30 bg-rose-500/10 text-rose-300",
      bar: "from-rose-500 to-pink-400",
    };
  if (c.includes("fitness"))
    return {
      icon: Dumbbell,
      badge: "border-amber-500/30 bg-amber-500/10 text-amber-300",
      bar: "from-amber-500 to-orange-400",
    };
  if (c.includes("subscr"))
    return {
      icon: Tv,
      badge: "border-zinc-500/35 bg-zinc-500/15 text-zinc-200",
      bar: "from-zinc-400 to-zinc-300",
    };
  if (c.includes("dining"))
    return {
      icon: Utensils,
      badge: "border-orange-500/30 bg-orange-500/10 text-orange-300",
      bar: "from-orange-500 to-amber-400",
    };
  if (c.includes("transport"))
    return {
      icon: Train,
      badge: "border-sky-500/30 bg-sky-500/10 text-sky-300",
      bar: "from-sky-500 to-sky-400",
    };
  if (c.includes("telecom"))
    return {
      icon: Smartphone,
      badge: "border-teal-500/30 bg-teal-500/10 text-teal-300",
      bar: "from-teal-500 to-emerald-400",
    };
  if (
    c.includes("salary") ||
    c.includes("grant") ||
    c.includes("allowance") ||
    c.includes("income") ||
    c.includes("interest")
  )
    return {
      icon: Briefcase,
      badge: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      bar: "from-emerald-500 to-emerald-400",
    };
  if (c.includes("shopping"))
    return {
      icon: ShoppingBag,
      badge: "border-blue-500/30 bg-blue-500/10 text-blue-300",
      bar: "from-blue-500 to-sky-400",
    };
  if (c.includes("personal care"))
    return {
      icon: Sparkle,
      badge: "border-pink-500/30 bg-pink-500/10 text-pink-300",
      bar: "from-pink-500 to-rose-400",
    };
  if (c.includes("tikkie"))
    return {
      icon: ArrowLeftRight,
      badge: "border-amber-500/30 bg-amber-500/10 text-amber-300",
      bar: "from-amber-500 to-yellow-400",
    };
  if (c.includes("transfer") || c.includes("invest"))
    return {
      icon: ArrowLeftRight,
      badge: "border-sky-500/30 bg-sky-500/10 text-sky-300",
      bar: "from-sky-500 to-blue-400",
    };
  return {
    icon: Tag,
    badge: "border-white/10 bg-zinc-800/70 text-zinc-300",
    bar: "from-zinc-500 to-zinc-400",
  };
}

function TransactionsContent() {
  const searchParams = useSearchParams();
  const { privacyMode } = usePrivacy();

  const [transactions, setTransactions] = useState<TxRecord[]>([]);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [rules, setRules] = useState<RuleRecord[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [availableMonths, setAvailableMonths] = useState<MonthSlot[]>([]);
  const [monthlySeries, setMonthlySeries] = useState<MonthlyInOutPoint[]>([]);
  const [budgetSummary, setBudgetSummary] = useState<{
    dayOfMonth: number;
    daysInMonth: number;
    monthElapsedPct: number;
    envelopes: BudgetEnvelopeStatus[];
  } | null>(null);
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [envCategory, setEnvCategory] = useState("Groceries");
  const [envLimit, setEnvLimit] = useState("150.00");
  const [loading, setLoading] = useState(true);

  // Filters
  const [q, setQ] = useState(searchParams.get("q") || "");
  const [accountId, setAccountId] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [type, setType] = useState("ALL");
  const [month, setMonth] = useState("");
  const [activeView, setActiveView] = useState<"ledger" | "insights">("ledger");

  // Notices & modals/drawers
  const [notice, setNotice] = useState<{
    kind: "success" | "error" | "info";
    message: string;
  } | null>(null);
  const [addOpen, setAddOpen] = useState(searchParams.get("action") === "add");
  const [csvOpen, setCsvOpen] = useState(false);
  const [rulesDrawerOpen, setRulesDrawerOpen] = useState(false);
  const [inspectedTx, setInspectedTx] = useState<TxRecord | null>(null);
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set());
  const [autoCatBusy, setAutoCatBusy] = useState(false);
  const [similarPrompt, setSimilarPrompt] = useState<{
    txId: string;
    pattern: string;
    category: string;
    similarCount: number;
  } | null>(null);

  // New Rule form inside Rules Manager Drawer
  const [newRulePattern, setNewRulePattern] = useState("");
  const [newRuleCategory, setNewRuleCategory] = useState("Groceries");

  // Manual transaction form
  const [txAccountId, setTxAccountId] = useState("");
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [txCounterparty, setTxCounterparty] = useState("");
  const [txDesc, setTxDesc] = useState("");
  const [txAmount, setTxAmount] = useState("");
  const [txType, setTxType] = useState<"INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT">(
    "EXPENSE"
  );
  const [txCategory, setTxCategory] = useState("Groceries");

  // Universal bank statement import state (CSV, Excel, PDF, or Quick Paste)
  const [importMode, setImportMode] = useState<"file" | "paste">("file");
  const [statementFile, setStatementFile] = useState<File | null>(null);
  const [csvFileName, setCsvFileName] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [csvPreview, setCsvPreview] = useState<CsvPreviewResult | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);

  const loadTransactions = useCallback(async () => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (accountId !== "ALL") params.set("accountId", accountId);
    if (category !== "ALL") params.set("category", category);
    if (type !== "ALL") params.set("type", type);
    if (month) params.set("month", month);

    try {
      const [res, budgetRes] = await Promise.all([
        fetch(`/api/transactions?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/budgets", { cache: "no-store" }),
      ]);
      if (!res.ok) throw new Error("Load failed");
      const data = await res.json();
      setTransactions(data.transactions);
      setAccounts(data.accounts);
      setRules(data.rules || []);
      setCategories(data.categories);
      setAvailableMonths(data.availableMonths || []);
      setMonthlySeries(data.monthlySeries || []);
      if (budgetRes.ok) {
        setBudgetSummary(await budgetRes.json());
      }
      if (!txAccountId && data.accounts.length > 0) {
        setTxAccountId(data.accounts[0].id);
      }
    } catch {
      setNotice({ kind: "error", message: "Failed to load transactions." });
    } finally {
      setLoading(false);
    }
  }, [q, accountId, category, type, month, txAccountId]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  const monthSlots = useMemo(
    () => [{ key: "", label: "All Time" }, ...availableMonths],
    [availableMonths]
  );

  const monthIdx = Math.max(
    0,
    monthSlots.findIndex((m) => m.key === month)
  );

  function stepMonth(delta: number) {
    if (monthSlots.length === 0) return;
    const nextIdx = (monthIdx + delta + monthSlots.length) % monthSlots.length;
    setMonth(monthSlots[nextIdx].key);
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    const parsedAmount = parseFlexibleNumber(txAmount);
    if (Number.isNaN(parsedAmount) || parsedAmount === 0) {
      toast.error("Enter a valid euro amount (e.g., 24.50 or 24,50).");
      return;
    }
    const res = await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId: txAccountId || accounts[0]?.id,
        date: txDate,
        counterparty: txCounterparty,
        description: txDesc,
        amount: parsedAmount,
        type: txType,
        category: txCategory,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Failed to add transaction.");
      return;
    }
    setAddOpen(false);
    setTxCounterparty("");
    setTxDesc("");
    setTxAmount("");
    toast.success("Manual transaction added.");
    setNotice({ kind: "success", message: "Manual transaction added." });
    loadTransactions();
  }

  const flashUpdatedRows = useCallback((ids?: string[]) => {
    if (!ids || ids.length === 0) return;
    setHighlightedIds(new Set(ids));
    setTimeout(() => {
      setHighlightedIds(new Set());
    }, 1800);
  }, []);

  async function handleCategoryChange(
    tx: TxRecord,
    newCategory: string,
    saveAsRule = false,
    customPattern?: string
  ) {
    const prevTransactions = transactions;
    setTransactions((curr) =>
      curr.map((row) => (row.id === tx.id ? { ...row, category: newCategory } : row))
    );
    try {
      const res = await fetch(`/api/transactions/${tx.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: newCategory,
          saveAsRule,
          rulePattern: customPattern || tx.counterparty,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTransactions(prevTransactions);
        toast.error(data.error || "Failed to update category.");
        return;
      }
      if (saveAsRule) {
        const patternLabel = (customPattern || tx.counterparty).toUpperCase();
        const msg = `Saved rule "${patternLabel} → ${newCategory}" (${data.recategorizedCount} updated).`;
        toast.success(msg);
        setNotice({ kind: "success", message: msg });
        setSimilarPrompt(null);
        flashUpdatedRows(data.updatedIds);
      } else {
        toast.success(`Category updated to ${newCategory}`);
        flashUpdatedRows([tx.id]);
        if (data.similarCount > 0 && data.suggestedPattern) {
          setSimilarPrompt({
            txId: tx.id,
            pattern: data.suggestedPattern,
            category: newCategory,
            similarCount: data.similarCount,
          });
        } else {
          setSimilarPrompt(null);
        }
      }
      loadTransactions();
    } catch {
      setTransactions(prevTransactions);
      toast.error("Network error while updating category.");
    }
  }

  async function handleApplySimilarRule() {
    if (!similarPrompt) return;
    const targetTx = transactions.find((t) => t.id === similarPrompt.txId);
    if (!targetTx) {
      setSimilarPrompt(null);
      return;
    }
    await handleCategoryChange(
      targetTx,
      similarPrompt.category,
      true,
      similarPrompt.pattern
    );
  }

  async function handleAutoCategorizeUncategorized() {
    setAutoCatBusy(true);
    try {
      const res = await fetch("/api/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "auto-categorize-uncategorized" }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Auto-categorization failed.");
        return;
      }
      if (data.updatedCount > 0) {
        flashUpdatedRows(data.updatedIds);
        const previousStates = data.previousStates || [];
        toast.success(data.summary, {
          action: {
            label: "Undo",
            onClick: async () => {
              const undoRes = await fetch("/api/rules", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "undo-batch", updates: previousStates }),
              });
              if (undoRes.ok) {
                toast.info("Reverted batch categorization.");
                loadTransactions();
              }
            },
          },
        });
        await loadTransactions();
      } else {
        toast.info(data.summary || "No uncategorized rows matched known rules.");
      }
    } finally {
      setAutoCatBusy(false);
    }
  }

  async function handleDeleteTx(id: string) {
    const res = await fetch(`/api/transactions/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Transaction deleted.");
      loadTransactions();
    }
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    if (newRulePattern.trim().length < 2) return;
    const res = await fetch("/api/rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pattern: newRulePattern.trim(),
        category: newRuleCategory,
      }),
    });
    if (res.ok) {
      toast.success(`Added rule "${newRulePattern.trim().toUpperCase()} → ${newRuleCategory}".`);
      setNewRulePattern("");
      loadTransactions();
    }
  }

  async function handleDeleteRule(id: string) {
    const res = await fetch(`/api/rules/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Deleted auto-categorization rule.");
      loadTransactions();
    }
  }

  async function handleApplyAllRules() {
    const res = await fetch("/api/rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "apply-all" }),
    });
    const data = await res.json();
    if (res.ok) {
      toast.success(`Re-categorized ${data.updatedCount} matching transaction(s).`);
      loadTransactions();
    }
  }

  async function handleSaveEnvelope(e: React.FormEvent) {
    e.preventDefault();
    const limitNum = parseFlexibleNumber(envLimit);
    if (Number.isNaN(limitNum) || limitNum <= 0) {
      toast.error("Enter a positive monthly cap.");
      return;
    }
    const res = await fetch("/api/budgets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: envCategory, monthlyLimit: limitNum }),
    });
    if (res.ok) {
      toast.success(`Saved ${envCategory} budget cap (${formatEuro(limitNum)}/mo).`);
      setBudgetModalOpen(false);
      loadTransactions();
    }
  }

  async function handleDeleteEnvelope(id: string) {
    const res = await fetch(`/api/budgets/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Removed budget envelope.");
      loadTransactions();
    }
  }

  async function previewStatementFile(file: File) {
    setCsvBusy(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("previewOnly", "true");
      const res = await fetch("/api/transactions/import-statement", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not parse bank statement.");
        setCsvPreview(null);
      } else {
        setCsvPreview(data);
      }
    } finally {
      setCsvBusy(false);
    }
  }

  async function previewPastedRows() {
    if (!pasteText.trim()) {
      toast.error("Paste at least one transaction row first.");
      return;
    }
    setCsvBusy(true);
    try {
      const res = await fetch("/api/transactions/import-statement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: pasteText, previewOnly: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "No valid transaction rows detected.");
        setCsvPreview(null);
      } else {
        setCsvPreview(data);
      }
    } finally {
      setCsvBusy(false);
    }
  }

  async function handleFileSelect(file: File | null) {
    if (!file) return;
    setStatementFile(file);
    setCsvFileName(file.name);
    await previewStatementFile(file);
  }

  async function handleConfirmImport() {
    if (importMode === "file" && !statementFile) return;
    if (importMode === "paste" && !pasteText.trim()) return;
    setCsvBusy(true);
    try {
      let res: Response;
      if (importMode === "file" && statementFile) {
        const formData = new FormData();
        formData.append("file", statementFile);
        formData.append("previewOnly", "false");
        res = await fetch("/api/transactions/import-statement", {
          method: "POST",
          body: formData,
        });
      } else {
        res = await fetch("/api/transactions/import-statement", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: pasteText, previewOnly: false }),
        });
      }
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Import failed.");
      } else {
        const fmt = data.format || "STATEMENT";
        const extras = [
          `${data.duplicateCount} duplicates skipped`,
          data.reconciledApplePay
            ? `${data.reconciledApplePay} Apple Pay reconciled`
            : "",
          data.reconciledInvoices
            ? `${data.reconciledInvoices} invoices auto-reconciled`
            : "",
        ]
          .filter(Boolean)
          .join(", ");
        const msg = `Imported ${data.importedCount} transactions from ${fmt} (${extras}).`;
        toast.success(msg);
        setNotice({ kind: "success", message: msg });
        setCsvOpen(false);
        setStatementFile(null);
        setCsvFileName("");
        setPasteText("");
        setCsvPreview(null);
        loadTransactions();
      }
    } finally {
      setCsvBusy(false);
    }
  }

  const ledgerSummary = useMemo(
    () => computeLedgerCashflowSummary(transactions),
    [transactions]
  );

  const uncategorizedCount = useMemo(
    () => transactions.filter((t) => t.category === "Uncategorized").length,
    [transactions]
  );

  const spendComparison = useMemo(
    () => computePeriodSpendComparison(monthlySeries, month),
    [monthlySeries, month]
  );

  const spendingBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    let totalSpent = 0;
    for (const t of transactions) {
      if (t.amount < 0 && !isInternalTransfer(t)) {
        const abs = Math.abs(t.amount);
        map.set(t.category, (map.get(t.category) ?? 0) + abs);
        totalSpent += abs;
      }
    }
    const items = Array.from(map.entries())
      .map(([cat, amount]) => ({
        category: cat,
        amount,
        pct: totalSpent > 0 ? Math.round((amount / totalSpent) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);
    return { items, totalSpent };
  }, [transactions]);

  return (
    <div>
      <PageHeader
        title="Transactions Ledger"
        subtitle="Cash flow, accounts & auto-rules"
        actions={
          <>
            {uncategorizedCount > 0 && (
              <Button
                variant="subtle"
                data-testid="auto-categorize-btn"
                disabled={autoCatBusy}
                onClick={handleAutoCategorizeUncategorized}
              >
                <Wand2 className="h-3.5 w-3.5" />
                {autoCatBusy
                  ? "Categorizing…"
                  : `Auto-Categorize (${uncategorizedCount})`}
              </Button>
            )}
            <Button
              variant="ghost"
              data-testid="manage-rules-btn"
              onClick={() => setRulesDrawerOpen(true)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
              Rules ({rules.length})
            </Button>
            <Button
              variant="secondary"
              data-testid="import-statement-btn"
              onClick={() => {
                setCsvPreview(null);
                setCsvOpen(true);
              }}
            >
              <Upload className="h-3.5 w-3.5 text-zinc-300" />
              Import Statement
            </Button>
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add Manual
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

      {/* Unified View Switcher + Compact Filter Toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="Transactions view"
          layoutId="tx-view-tab"
          value={activeView}
          onChange={setActiveView}
          tabs={[
            {
              key: "ledger",
              label: "Ledger",
              badge: transactions.length,
              testId: "tx-tab-ledger",
            },
            {
              key: "insights",
              label: "Insights & Budgets",
              badge: budgetSummary?.envelopes.length ?? 0,
              testId: "tx-tab-insights",
            },
          ]}
        />

        <div className="flex flex-wrap items-center gap-3.5 text-xs">
          <span className="flex items-baseline gap-1.5 text-zinc-400">
            <span>In</span>
            <AnimatedNumber
              value={ledgerSummary.inflow}
              signed
              dimCents={false}
              className="font-semibold text-emerald-400"
            />
          </span>
          <span className="flex items-baseline gap-1.5 text-zinc-400">
            <span>Spend</span>
            <AnimatedNumber
              value={-ledgerSummary.spend}
              dimCents={false}
              data-testid="tx-summary-spend"
              className="font-semibold text-zinc-200"
            />
          </span>
          {ledgerSummary.savedTransferred > 0 && (
            <span className="flex items-baseline gap-1.5 text-zinc-400">
              <span>Saved / Transferred</span>
              <AnimatedNumber
                value={ledgerSummary.savedTransferred}
                dimCents={false}
                data-testid="tx-summary-transferred"
                className="font-semibold text-sky-400"
              />
            </span>
          )}
          <span className="flex items-baseline gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-zinc-300">
            <span>Net Cashflow</span>
            <AnimatedNumber
              value={ledgerSummary.netCashflow}
              signed
              dimCents={false}
              data-testid="tx-summary-net"
              className={cn(
                "font-semibold",
                ledgerSummary.netCashflow >= 0 ? "text-emerald-400" : "text-rose-400"
              )}
            />
          </span>
        </div>
      </div>

      {/* Sleek Unified Filter Bar */}
      <div className="mb-5 space-y-3 rounded-2xl border border-white/[0.06] bg-white/[0.015] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              aria-label="Previous month"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.02] text-zinc-400 transition-colors hover:border-white/15 hover:text-zinc-100"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <div
              data-testid="month-switcher"
              className="flex flex-wrap items-center gap-0.5 rounded-lg border border-white/[0.06] bg-[#080A0F] p-0.5"
            >
              {monthSlots.map((slot) => (
                <button
                  key={slot.key || "all"}
                  type="button"
                  onClick={() => setMonth(slot.key)}
                  className={cn(
                    "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    month === slot.key
                      ? "bg-white/[0.1] text-white"
                      : "text-zinc-500 hover:text-zinc-200"
                  )}
                >
                  {slot.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              aria-label="Next month"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.02] text-zinc-400 transition-colors hover:border-white/15 hover:text-zinc-100"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {category !== "ALL" && (
            <button
              type="button"
              onClick={() => setCategory("ALL")}
              className="cursor-pointer rounded-lg border border-white/[0.1] bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.09]"
            >
              Category: {category} ×
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-500" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search merchant or note..."
              className="pl-9"
            />
          </div>
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="ALL">All Accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="ALL">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="ALL">All Types</option>
            <option value="INCOME">Income</option>
            <option value="EXPENSE">Expense</option>
            <option value="TRANSFER">Transfer</option>
            <option value="INVESTMENT">Investment</option>
          </Select>
        </div>
      </div>

      {/* Insights & Budgets View Tab */}
      {activeView === "insights" && (
        <div className="space-y-5">
          {(spendingBreakdown.items.length > 0 || monthlySeries.length > 0) && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3.5">
                <span className="text-xs font-semibold text-zinc-100">
                  Spending Breakdown & Monthly Cash Flow Trend
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {spendComparison && (
                    <Badge
                      variant={spendComparison.deltaPct <= 0 ? "emerald" : "amber"}
                      className="tabular-nums"
                    >
                      <span data-testid="period-comparison-delta">
                        {spendComparison.deltaPct > 0 ? "+" : ""}
                        {spendComparison.deltaPct}% vs. {spendComparison.previousShortLabel}
                      </span>
                    </Badge>
                  )}
                  <Badge variant="neutral">
                    <PrivacyBlur className="font-money">
                      {formatEuro(spendingBreakdown.totalSpent)}
                    </PrivacyBlur>{" "}
                    true spend
                  </Badge>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 px-5 py-4 xl:grid-cols-12">
                {/* Top Spending Categories (7 cols) */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:col-span-7">
                  {spendingBreakdown.items.map((item) => {
                    const style = getCategoryStyle(item.category);
                    const Icon = style.icon;
                    return (
                      <button
                        key={item.category}
                        type="button"
                        onClick={() => {
                          setCategory((prev) =>
                            prev === item.category ? "ALL" : item.category
                          );
                          setActiveView("ledger");
                        }}
                        className={cn(
                          "cursor-pointer rounded-xl border p-3 text-left transition-all",
                          category === item.category
                            ? "border-emerald-500/50 bg-emerald-500/10"
                            : "border-white/[0.06] bg-[#06070A]/75 hover:border-white/15"
                        )}
                      >
                        <div className="mb-2 flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5 font-medium text-zinc-200">
                            <Icon className="h-3.5 w-3.5 text-zinc-400" />
                            {item.category}
                          </span>
                          <span className="font-money text-zinc-300">
                            <PrivacyBlur>{formatEuro(item.amount)}</PrivacyBlur>{" "}
                            <span className="text-[10px] text-zinc-500">({item.pct}%)</span>
                          </span>
                        </div>
                        <SpringProgressBar
                          percent={item.pct}
                          colorClass={style.bar}
                          heightClass="h-1.5"
                          shimmer={false}
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Monthly Income vs Expenses Bar Chart (5 cols) — Fixed Y-Axis Spacing */}
                {monthlySeries.length > 0 && (
                  <div className="rounded-xl border border-white/[0.06] bg-[#06070A]/75 p-4 xl:col-span-5">
                    <div className="mb-3 flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-200">
                        Monthly Income vs. Expenses
                      </span>
                      <div className="flex items-center gap-3 text-[10px] text-zinc-400">
                        <span className="flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-emerald-500" /> Income
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-rose-500" /> Expenses
                        </span>
                      </div>
                    </div>
                    <div className="h-52 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={monthlySeries}
                          margin={{ top: 6, right: 8, left: 4, bottom: 0 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="rgba(255,255,255,0.05)"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="label"
                            stroke="#a1a1aa"
                            fontSize={11}
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis
                            stroke="#a1a1aa"
                            fontSize={11}
                            width={54}
                            tickLine={false}
                            axisLine={false}
                            tickFormatter={(v) => (privacyMode ? "•••" : `€${v}`)}
                          />
                          <Tooltip
                            cursor={{ fill: "rgba(255,255,255,0.03)" }}
                            content={<GlassChartTooltip />}
                          />
                          <Bar
                            dataKey="income"
                            name="Income"
                            fill="#34d399"
                            radius={[6, 6, 0, 0]}
                            maxBarSize={28}
                            isAnimationActive={false}
                          />
                          <Bar
                            dataKey="expenses"
                            name="Expenses"
                            fill="#fb7185"
                            fillOpacity={0.78}
                            radius={[6, 6, 0, 0]}
                            maxBarSize={28}
                            isAnimationActive={false}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* Monthly Budget Envelopes & Spending Pace */}
          {budgetSummary && budgetSummary.envelopes.length > 0 && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Gauge className="h-4 w-4 text-emerald-400" />
                  <span className="text-xs font-semibold text-zinc-100">
                    Monthly Budget Envelopes & Pace
                  </span>
                  <Badge variant="neutral">
                    Day {budgetSummary.dayOfMonth} of {budgetSummary.daysInMonth} (
                    {Math.round(budgetSummary.monthElapsedPct)}% elapsed)
                  </Badge>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  data-testid="add-envelope-btn"
                  onClick={() => setBudgetModalOpen(true)}
                >
                  <Plus className="h-3 w-3 text-emerald-400" />
                  Set Cap
                </Button>
              </div>
              <div
                data-testid="budget-envelopes-grid"
                className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4"
              >
                {budgetSummary.envelopes.map((env) => (
                  <div
                    key={env.id}
                    className="rounded-xl border border-white/[0.06] bg-[#06070A]/80 p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-100">{env.category}</span>
                      <div className="flex items-center gap-1.5">
                        {env.paceStatus === "OVER_BUDGET" && (
                          <Badge variant="rose">Over Cap</Badge>
                        )}
                        {env.paceStatus === "WATCH" && (
                          <Badge variant="amber">Watch Pace</Badge>
                        )}
                        {env.paceStatus === "ON_PACE" && (
                          <Badge variant="emerald">On Pace</Badge>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteEnvelope(env.id)}
                          aria-label={`Delete ${env.category} cap`}
                          className="cursor-pointer rounded p-0.5 text-zinc-600 hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-2.5">
                      <SpringProgressBar
                        percent={env.pctUsed}
                        colorClass={
                          env.paceStatus === "OVER_BUDGET"
                            ? "from-rose-500 to-rose-400"
                            : env.paceStatus === "WATCH"
                            ? "from-amber-500 to-amber-400"
                            : "from-emerald-500 to-teal-400"
                        }
                        heightClass="h-1.5"
                        shimmer={false}
                      />
                    </div>
                    <div className="font-money mt-2 flex items-center justify-between text-[11px]">
                      <PrivacyBlur className="text-zinc-200">
                        {formatEuro(env.spent)} / {formatEuro(env.monthlyLimit)}
                      </PrivacyBlur>
                      <PrivacyBlur
                        className={
                          env.remaining >= 0 ? "text-emerald-400" : "text-rose-400"
                        }
                      >
                        {env.remaining >= 0
                          ? `${formatEuro(env.remaining)} left`
                          : `${formatEuro(Math.abs(env.remaining))} over`}
                      </PrivacyBlur>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Transactions Table (Immediate Above-the-Fold Ledger) */}
      {activeView === "ledger" && (
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#080A0F]/90 text-[11px] uppercase tracking-wider text-zinc-400">
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Counterparty & Note</th>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">Category & Rule</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {loading ? (
                [1, 2, 3, 4, 5].map((n) => (
                  <tr key={n}>
                    <td colSpan={6} className="px-4 py-3">
                      <Skeleton className="h-9 w-full rounded-xl" />
                    </td>
                  </tr>
                ))
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-zinc-400">
                    No transactions match your filters.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const catStyle = getCategoryStyle(tx.category);
                  const CatIcon = catStyle.icon;
                  const isFlashed = highlightedIds.has(tx.id);
                  return (
                    <tr
                      key={tx.id}
                      data-testid={`tx-row-${tx.id}`}
                      onClick={() => setInspectedTx(tx)}
                      className={cn(
                        "group cursor-pointer transition-colors duration-300 hover:bg-white/[0.03]",
                        isFlashed && "bg-emerald-500/[0.12]"
                      )}
                    >
                      <td className="tabular-nums px-4 py-3.5 whitespace-nowrap text-zinc-400">
                        {formatDateShort(tx.date)}
                      </td>
                      <td className="max-w-xs px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.06] bg-white/[0.03] text-zinc-400">
                            <CatIcon className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-medium text-zinc-100">
                                {tx.counterparty}
                              </span>
                              {isInternalTransfer(tx) && (
                                <span className="inline-flex shrink-0 items-center rounded-full border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                                  Internal
                                </span>
                              )}
                              {tx.reconciliationStatus === "pending_settlement" && (
                                <span
                                  data-testid="apple-pay-pending-badge"
                                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300"
                                >
                                  <Smartphone className="h-2.5 w-2.5" />
                                  Apple Pay · Pending
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[11px] text-zinc-400">
                              {tx.description}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-zinc-400">
                        {tx.account.name}
                      </td>
                      <td
                        className="px-4 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/15">
                            <select
                              aria-label={`Category for ${tx.counterparty}`}
                              value={tx.category}
                              onChange={(e) =>
                                handleCategoryChange(tx, e.target.value, false)
                              }
                              className="cursor-pointer bg-transparent text-[11px] focus:outline-none [&>option]:bg-[#0C0F14] [&>option]:text-zinc-100"
                            >
                              {categories.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </span>
                          <button
                            type="button"
                            title="Save as Auto-Categorization Rule"
                            onClick={() => handleCategoryChange(tx, tx.category, true)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] text-zinc-400 opacity-100 transition-all hover:border-white/20 hover:text-zinc-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                          >
                            <Sparkles className="h-2.5 w-2.5" />
                            Rule
                          </button>
                        </div>
                      </td>
                      <td
                        className={`tabular-nums px-4 py-3.5 text-right text-[13px] font-semibold whitespace-nowrap ${
                          tx.amount >= 0 ? "text-emerald-400" : "text-zinc-100"
                        }`}
                      >
                        <PrivacyBlur>
                          {tx.amount >= 0
                            ? `+${formatEuro(tx.amount)}`
                            : formatEuro(tx.amount)}
                        </PrivacyBlur>
                      </td>
                      <td
                        className="px-4 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => handleDeleteTx(tx.id)}
                          aria-label={`Delete transaction ${tx.counterparty}`}
                          className="cursor-pointer rounded-md p-1 text-zinc-500 opacity-100 transition-all hover:bg-white/[0.06] hover:text-rose-400 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
      )}

      {/* Auto-Categorization Rules Manager Drawer */}
      <SlideDrawer
        open={rulesDrawerOpen}
        onClose={() => setRulesDrawerOpen(false)}
        title="Auto-Categorization Rules"
        subtitle="Patterns automatically applied on every ING Enable Banking sync, Apple Pay tap, or bank statement import."
      >
        <div className="space-y-5 text-xs">
          <form onSubmit={handleCreateRule} className="space-y-2.5 rounded-xl border border-white/[0.07] bg-[#06070A] p-4">
            <div className="font-semibold text-zinc-200">Add Pattern Rule</div>
            <Input
              value={newRulePattern}
              onChange={(e) => setNewRulePattern(e.target.value)}
              placeholder="Merchant keyword (e.g. LIDL, BOL.COM)"
              required
            />
            <div className="flex gap-2">
              <Select
                value={newRuleCategory}
                onChange={(e) => setNewRuleCategory(e.target.value)}
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
              <Button type="submit" variant="primary" className="shrink-0">
                Add
              </Button>
            </div>
          </form>

          <Button
            variant="secondary"
            className="w-full"
            onClick={handleApplyAllRules}
          >
            <Play className="h-3.5 w-3.5 text-emerald-400" />
            Re-run All Rules on Existing Transactions
          </Button>

          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-[#06070A]">
            {rules.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[11px] font-semibold text-zinc-100">
                    {r.pattern}
                  </div>
                  <div className="text-[11px] text-emerald-400">→ {r.category}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteRule(r.id)}
                  aria-label={`Delete rule ${r.pattern}`}
                  className="cursor-pointer rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </SlideDrawer>

      {/* Set Budget Envelope Modal */}
      <Modal
        open={budgetModalOpen}
        onClose={() => setBudgetModalOpen(false)}
        title="Set Monthly Budget Envelope"
        subtitle="Track current-month spending pace against a soft monthly category cap."
      >
        <form onSubmit={handleSaveEnvelope} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Category</label>
            <Select
              value={envCategory}
              onChange={(e) => setEnvCategory(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Monthly Limit (€)</label>
            <Input
              type="text"
              inputMode="decimal"
              value={envLimit}
              onChange={(e) => setEnvLimit(e.target.value)}
              placeholder="150.00"
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setBudgetModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Cap
            </Button>
          </div>
        </form>
      </Modal>

      {/* Manual Transaction Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Manual Transaction"
        subtitle="Persists securely to your FinPulse vault and updates the account balance."
      >
        <form onSubmit={handleCreateManual} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Account</label>
              <Select
                value={txAccountId}
                onChange={(e) => setTxAccountId(e.target.value)}
                required
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Date</label>
              <Input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                required
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">
              Counterparty / Merchant
            </label>
            <Input
              value={txCounterparty}
              onChange={(e) => setTxCounterparty(e.target.value)}
              placeholder="e.g. Albert Heijn"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Description</label>
            <Input
              value={txDesc}
              onChange={(e) => setTxDesc(e.target.value)}
              placeholder="Optional note"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Amount (€)</label>
              <Input
                type="text"
                inputMode="decimal"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                placeholder="24.50"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Type</label>
              <Select
                value={txType}
                onChange={(e) =>
                  setTxType(
                    e.target.value as "INCOME" | "EXPENSE" | "TRANSFER" | "INVESTMENT"
                  )
                }
              >
                <option value="EXPENSE">Expense</option>
                <option value="INCOME">Income</option>
                <option value="TRANSFER">Transfer</option>
                <option value="INVESTMENT">Investment</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Category</label>
              <Select
                value={txCategory}
                onChange={(e) => setTxCategory(e.target.value)}
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Transaction
            </Button>
          </div>
        </form>
      </Modal>

      {/* Universal Bank Statement Upload Modal (CSV, Excel, PDF, Quick Paste) */}
      <Modal
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        title="Import Bank Statement"
        subtitle="Upload CSV, Excel (.xlsx/.xls), Dutch Bank PDF, or paste rows directly — with deterministic SHA-256 deduplication & auto-reconciliation."
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#06070A] p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setImportMode("file");
                setCsvPreview(null);
              }}
              className={cn(
                "flex-1 cursor-pointer rounded-lg px-3 py-1.5 font-medium transition-all",
                importMode === "file"
                  ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/35"
                  : "text-zinc-400 hover:text-zinc-200"
              )}
            >
              Upload File (CSV / Excel / PDF)
            </button>
            <button
              type="button"
              data-testid="paste-statement-tab"
              onClick={() => {
                setImportMode("paste");
                setCsvPreview(null);
              }}
              className={cn(
                "flex-1 cursor-pointer rounded-lg px-3 py-1.5 font-medium transition-all",
                importMode === "paste"
                  ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/35"
                  : "text-zinc-400 hover:text-zinc-200"
              )}
            >
              Quick Clipboard Paste
            </button>
          </div>

          {importMode === "file" ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#06070A] px-3.5 py-2.5 text-xs">
                <span className="text-zinc-400">Sample ING NL statement files:</span>
                <div className="flex items-center gap-3">
                  <a
                    href="/api/samples/ing"
                    download="ing_sample.csv"
                    className="inline-flex items-center gap-1 font-medium text-emerald-400 hover:text-emerald-300"
                  >
                    <Download className="h-3.5 w-3.5" />
                    ing_sample.csv
                  </a>
                  <a
                    href="/api/samples/excel"
                    download="ing_sample.xlsx"
                    className="inline-flex items-center gap-1 font-medium text-sky-400 hover:text-sky-300"
                  >
                    <Download className="h-3.5 w-3.5" />
                    ing_sample.xlsx
                  </a>
                </div>
              </div>

              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFileSelect(e.dataTransfer.files?.[0] ?? null);
                }}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#06070A] px-6 py-8 text-center transition-colors hover:border-emerald-500/60"
              >
                <FileSpreadsheet className="h-8 w-8 text-emerald-400" />
                <span className="mt-2 text-sm font-medium text-zinc-200">
                  {csvFileName || "Drop CSV, Excel (.xlsx) or Bank PDF here"}
                </span>
                <span className="mt-1 text-xs text-zinc-500">
                  Supports ING NL CSV/Excel, generic bank Excel sheets, & text PDF statements
                </span>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls,.pdf,text/csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  data-testid="ing-csv-input"
                  onChange={(e) => {
                    handleFileSelect(e.target.files?.[0] ?? null);
                    e.currentTarget.value = "";
                  }}
                  className="sr-only"
                />
              </label>
            </>
          ) : (
            <div className="space-y-2.5">
              <textarea
                data-testid="paste-statement-textarea"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                rows={5}
                placeholder={"Paste rows copied from Excel, ING Mijn Overzicht, or CSV:\n2026-12-12\tSupermarkt Centrum\t-24,80\tBoodschappen\n2026-12-13\tFreelance Tech Tutoring\t+95,00\tBijbaan"}
                className="w-full rounded-xl border border-white/10 bg-[#06070A] p-3 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-emerald-500/50 focus:outline-none"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="preview-paste-btn"
                disabled={csvBusy}
                onClick={previewPastedRows}
              >
                {csvBusy ? "Parsing..." : "Preview Pasted Rows"}
              </Button>
            </div>
          )}

          {csvPreview && (
            <div
              data-testid="ing-csv-preview"
              className="rounded-xl border border-white/[0.08] bg-[#06070A] p-4 text-xs"
            >
              {csvPreview.format && (
                <div className="mb-2.5 flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Detected Format</span>
                  <Badge variant="emerald">{csvPreview.format}</Badge>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-zinc-900/90 p-2">
                  <div className="text-zinc-500">Total Rows</div>
                  <div className="font-money mt-0.5 text-base font-semibold text-zinc-100">
                    {csvPreview.totalRows}
                  </div>
                </div>
                <div className="rounded-lg bg-emerald-500/10 p-2">
                  <div className="text-emerald-400">New to Import</div>
                  <div className="font-money mt-0.5 text-base font-semibold text-emerald-300">
                    {csvPreview.newCount}
                  </div>
                </div>
                <div className="rounded-lg bg-amber-500/10 p-2">
                  <div className="text-amber-400">Duplicates Skipped</div>
                  <div className="font-money mt-0.5 text-base font-semibold text-amber-300">
                    {csvPreview.duplicateCount}
                  </div>
                </div>
              </div>

              {csvPreview.sampleRows.length > 0 && (
                <div className="mt-3 max-h-40 space-y-1.5 overflow-y-auto border-t border-white/[0.07] pt-2.5">
                  {csvPreview.sampleRows.map((row, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="truncate text-zinc-300">
                        {formatDateShort(row.date)} · {row.counterparty}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant="neutral">{row.category}</Badge>
                        <span
                          className={
                            row.amount >= 0
                              ? "font-money text-emerald-400"
                              : "font-money text-zinc-200"
                          }
                        >
                          {formatEuro(row.amount)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCsvOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!csvPreview || csvBusy}
              onClick={handleConfirmImport}
            >
              {csvBusy
                ? "Importing..."
                : csvPreview
                ? `Import ${csvPreview.newCount} Transactions`
                : "Select File or Paste First"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Inline "Apply to Similar + Save Rule" Magic Floating Pill */}
      <AnimatePresence>
        {similarPrompt && (
          <motion.div
            data-testid="similar-rule-toast"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="fixed bottom-18 left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/25 bg-[#151A24]/95 px-4 py-3 text-xs shadow-2xl backdrop-blur-xl lg:bottom-6 lg:left-[calc(50%+7.5rem)]"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
              <span className="text-zinc-200">
                Found{" "}
                <strong className="font-semibold text-white">
                  {similarPrompt.similarCount}
                </strong>{" "}
                other{" "}
                <span className="font-mono text-emerald-300">
                  &lsquo;{similarPrompt.pattern}&rsquo;
                </span>{" "}
                transaction{similarPrompt.similarCount === 1 ? "" : "s"} — apply{" "}
                <strong className="text-white">&lsquo;{similarPrompt.category}&rsquo;</strong> &amp;
                save auto-rule?
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                size="sm"
                variant="subtle"
                data-testid="apply-similar-rule-btn"
                onClick={handleApplySimilarRule}
              >
                Apply to All &amp; Save Rule
              </Button>
              <Button
                size="sm"
                variant="ghost"
                data-testid="dismiss-similar-rule-btn"
                onClick={() => setSimilarPrompt(null)}
              >
                Just Once
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Slide-Over Transaction Inspector Drawer */}
      <TransactionInspectorDrawer
        mode="transaction"
        open={Boolean(inspectedTx)}
        tx={inspectedTx}
        categories={categories}
        onClose={() => setInspectedTx(null)}
        onUpdated={(opts) => {
          if (opts?.tx) {
            setInspectedTx(opts.tx);
          }
          if (opts?.updatedIds) {
            flashUpdatedRows(opts.updatedIds);
          }
          if (
            opts?.similarCount &&
            opts.similarCount > 0 &&
            opts.suggestedPattern &&
            opts.nextCategory &&
            opts.tx
          ) {
            setSimilarPrompt({
              txId: opts.tx.id,
              pattern: opts.suggestedPattern,
              category: opts.nextCategory,
              similarCount: opts.similarCount,
            });
          }
          loadTransactions();
        }}
        onDeleted={() => {
          setInspectedTx(null);
          loadTransactions();
        }}
      />
    </div>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-zinc-900/50" />}>
      <TransactionsContent />
    </Suspense>
  );
}
