"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Copy,
  Check,
  Sparkles,
  Trash2,
  ArrowLeftRight,
  Landmark,
  Smartphone,
  FileSpreadsheet,
  Pencil,
  CalendarClock,
  Receipt,
  Repeat,
  ArrowUpRight,
} from "lucide-react";
import {
  SlideDrawer,
  Badge,
  Button,
  Select,
  ToggleSwitch,
} from "@/components/ui";
import { CurrencyDisplay } from "@/components/motion";
import { PrivacyBlur } from "@/components/PrivacyContext";
import { extractMerchantPrefix } from "@/lib/categorization";
import { isInternalTransfer, type RunwayEvent } from "@/lib/finance";
import {
  formatDateShort,
  formatEuro,
  formatSignedEuro,
  cn,
} from "@/lib/format";

export interface InspectorTxRecord {
  id: string;
  accountId: string;
  account: { id: string; name: string; type: string };
  date: string;
  counterparty: string;
  description: string;
  counterpartyIban?: string | null;
  mutationCode?: string | null;
  externalId?: string | null;
  externalHash?: string | null;
  amount: number;
  type: string;
  category: string;
  source: string;
  reconciliationStatus?: string;
}

function getSourceMeta(source: string, reconciliationStatus?: string) {
  const s = source.toLowerCase();
  if (reconciliationStatus === "pending_settlement" || s === "apple_pay_shortcut") {
    return {
      label:
        reconciliationStatus === "pending_settlement"
          ? "Apple Pay · Pending"
          : "Apple Pay · Settled",
      variant:
        reconciliationStatus === "pending_settlement"
          ? ("amber" as const)
          : ("emerald" as const),
      icon: Smartphone,
    };
  }
  if (s === "enable_banking") {
    return {
      label: "Enable Banking · Settled",
      variant: "emerald" as const,
      icon: Landmark,
    };
  }
  if (s === "ing_csv" || s === "csv_import" || s === "tr_csv") {
    return {
      label: "Statement Import · Settled",
      variant: "sky" as const,
      icon: FileSpreadsheet,
    };
  }
  return {
    label: "Manual · Settled",
    variant: "neutral" as const,
    icon: Pencil,
  };
}

type TransactionInspectorProps =
  | {
      mode: "transaction";
      open: boolean;
      onClose: () => void;
      tx: InspectorTxRecord | null;
      categories: string[];
      onUpdated: (opts?: {
        updatedIds?: string[];
        similarCount?: number;
        suggestedPattern?: string | null;
        nextCategory?: string;
        tx?: InspectorTxRecord;
      }) => void;
      onDeleted: (id: string) => void;
    }
  | {
      mode: "runway-event";
      open: boolean;
      onClose: () => void;
      event: RunwayEvent | null;
      previousBalance: number;
      onCoverShortfall?: () => void;
      onOpenInvoices?: () => void;
    };

export function TransactionInspectorDrawer(props: TransactionInspectorProps) {
  const [note, setNote] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Uncategorized");
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeTx = props.mode === "transaction" ? props.tx : null;

  useEffect(() => {
    if (activeTx) {
      setNote(activeTx.description || "");
      setSelectedCategory(activeTx.category || "Uncategorized");
    }
  }, [activeTx]);

  async function copyMetadata(key: string, value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // clipboard fallback
    }
    setCopiedKey(key);
    toast.success(`Copied ${label}`);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  }

  if (props.mode === "runway-event") {
    const ev = props.event;
    const isOutflow = (ev?.amount ?? 0) < 0;
    return (
      <SlideDrawer
        open={props.open && Boolean(ev)}
        onClose={props.onClose}
        testId="inspector-drawer"
        title={ev?.title ?? "Cashflow Event"}
        subtitle={
          ev
            ? `${formatDateShort(ev.date)} · ${ev.kind.replace("_", " ")}`
            : undefined
        }
      >
        {ev && (
          <div className="space-y-5 text-xs">
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
              <div className="flex items-center justify-between gap-2">
                <Badge
                  variant={
                    ev.kind === "INCOME"
                      ? "emerald"
                      : ev.urgent
                      ? "amber"
                      : "neutral"
                  }
                >
                  {ev.kind === "INCOME" ? (
                    <CalendarClock className="h-3 w-3" />
                  ) : ev.kind === "INVOICE" || ev.kind === "INSTALLMENT" ? (
                    <Receipt className="h-3 w-3" />
                  ) : (
                    <Repeat className="h-3 w-3" />
                  )}
                  {ev.kind.replace("_", " ")}
                </Badge>
                <span className="tabular-nums text-zinc-400">
                  {formatDateShort(ev.date)}
                </span>
              </div>
              <div className="mt-3">
                <CurrencyDisplay
                  value={ev.amount}
                  signed
                  className={cn(
                    "text-3xl font-semibold",
                    ev.amount >= 0 ? "text-emerald-400" : "text-zinc-100"
                  )}
                />
              </div>
            </div>

            <div className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-[#06070A] p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                ING Checking Impact
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Balance before event</span>
                <PrivacyBlur className="tabular-nums font-medium text-zinc-200">
                  {formatEuro(props.previousBalance)}
                </PrivacyBlur>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Scheduled delta</span>
                <PrivacyBlur
                  className={cn(
                    "tabular-nums font-medium",
                    ev.amount >= 0 ? "text-emerald-400" : "text-zinc-200"
                  )}
                >
                  {formatSignedEuro(ev.amount)}
                </PrivacyBlur>
              </div>
              <div className="flex items-center justify-between border-t border-white/[0.06] pt-2">
                <span className="font-medium text-zinc-200">Projected ING balance</span>
                <PrivacyBlur
                  className={cn(
                    "tabular-nums text-sm font-semibold",
                    ev.projectedIngBalance < 0 ? "text-rose-400" : "text-emerald-400"
                  )}
                >
                  {formatEuro(ev.projectedIngBalance)}
                </PrivacyBlur>
              </div>
            </div>

            <div className="space-y-2">
              {ev.projectedIngBalance < 0 && props.onCoverShortfall && (
                <Button
                  variant="primary"
                  className="w-full"
                  onClick={() => {
                    props.onClose();
                    props.onCoverShortfall?.();
                  }}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  Transfer Buffer from Trade Republic Cash
                </Button>
              )}

              {(ev.kind === "INVOICE" || ev.kind === "INSTALLMENT") && (
                <Link href="/invoices" onClick={props.onClose} className="block">
                  <Button variant="secondary" className="w-full">
                    <Receipt className="h-3.5 w-3.5" />
                    Open in Invoices Queue
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              )}

              {(ev.kind === "INCOME" || ev.kind === "RECURRING_EXPENSE") && (
                <Link
                  href="/settings?tab=recurring"
                  onClick={props.onClose}
                  className="block"
                >
                  <Button variant="secondary" className="w-full">
                    <Repeat className="h-3.5 w-3.5" />
                    Edit Recurring Schedule
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              )}

              {isOutflow && ev.projectedIngBalance >= 0 && (
                <p className="text-[11px] text-zinc-400">
                  Covered by current ING Checking buffer — no shortfall projected.
                </p>
              )}
            </div>
          </div>
        )}
      </SlideDrawer>
    );
  }

  const { tx, categories, onUpdated, onDeleted, onClose, open } = props;
  const sourceMeta = tx ? getSourceMeta(tx.source, tx.reconciliationStatus) : null;
  const SourceIcon = sourceMeta?.icon ?? Landmark;
  const isInternal = tx ? isInternalTransfer(tx) : false;
  const suggestedPrefix = tx ? extractMerchantPrefix(tx.counterparty) : "";

  async function patchTx(
    payload: Record<string, unknown>,
    successMsg: string,
    opts?: { closeAfter?: boolean }
  ) {
    if (!tx) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${tx.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Update failed.");
        return;
      }
      toast.success(successMsg);
      onUpdated({
        updatedIds: data.updatedIds,
        similarCount: data.similarCount,
        suggestedPattern: data.suggestedPattern,
        nextCategory: data.transaction?.category,
        tx: data.transaction,
      });
      if (opts?.closeAfter) onClose();
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleInternal(nextInternal: boolean) {
    if (!tx) return;
    const nextType = nextInternal
      ? "TRANSFER"
      : tx.amount >= 0
      ? "INCOME"
      : "EXPENSE";
    const nextCat = nextInternal
      ? "Savings Transfer"
      : tx.category === "Savings Transfer"
      ? "Uncategorized"
      : tx.category;
    setSelectedCategory(nextCat);
    await patchTx(
      { type: nextType, category: nextCat },
      nextInternal
        ? "Marked as internal transfer (excluded from spending)."
        : "Marked as regular cashflow."
    );
  }

  async function handleDelete() {
    if (!tx) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${tx.id}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Transaction deleted.");
        onDeleted(tx.id);
        onClose();
      } else {
        toast.error("Failed to delete transaction.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <SlideDrawer
      open={open && Boolean(tx)}
      onClose={onClose}
      testId="inspector-drawer"
      title={tx?.counterparty ?? "Transaction Inspector"}
      subtitle={tx ? `${formatDateShort(tx.date)} · ${tx.account.name}` : undefined}
    >
      {tx && sourceMeta && (
        <div className="space-y-5 text-xs">
          {/* Hero Amount & Source Pill */}
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant={sourceMeta.variant}>
                <SourceIcon className="h-3 w-3" />
                {sourceMeta.label}
              </Badge>
              {isInternal && <Badge variant="sky">Internal Transfer</Badge>}
            </div>
            <div className="mt-3">
              <CurrencyDisplay
                value={tx.amount}
                signed
                className={cn(
                  "text-3xl font-semibold",
                  tx.amount >= 0 ? "text-emerald-400" : "text-slate-50"
                )}
              />
            </div>
          </div>

          {/* Core Metadata Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-white/[0.06] bg-[#06070A] p-3">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                Booking Date
              </div>
              <div className="tabular-nums mt-1 font-medium text-zinc-100">
                {formatDateShort(tx.date)}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-[#06070A] p-3">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                Account
              </div>
              <div className="mt-1 truncate font-medium text-zinc-100">
                {tx.account.name}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-[#06070A] p-3">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                Type
              </div>
              <div className="mt-1 font-medium text-zinc-100">{tx.type}</div>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-[#06070A] p-3">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                Mutation Code
              </div>
              <div className="mt-1 font-mono font-medium text-zinc-200">
                {tx.mutationCode || "—"}
              </div>
            </div>
          </div>

          {/* Category Selector + Quick Rule Creator */}
          <div className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-[#06070A] p-4">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Category
            </label>
            <Select
              aria-label="Inspector category"
              value={selectedCategory}
              disabled={busy}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedCategory(next);
                patchTx(
                  { category: next },
                  `Category updated to ${next}`
                );
              }}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>

            {suggestedPrefix && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="w-full"
                disabled={busy}
                data-testid="inspector-create-rule-btn"
                onClick={() =>
                  patchTx(
                    {
                      category: selectedCategory,
                      saveAsRule: true,
                      rulePattern: suggestedPrefix,
                    },
                    `Saved auto-rule "${suggestedPrefix.toUpperCase()} → ${selectedCategory}"`
                  )
                }
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                Create Rule from &ldquo;{suggestedPrefix}&rdquo;
              </Button>
            )}
          </div>

          {/* Internal Transfer Toggle */}
          <ToggleSwitch
            checked={isInternal}
            onChange={handleToggleInternal}
            testId="inspector-internal-transfer-toggle"
            label="Mark as Internal Transfer"
            description="Exclude from spending breakdown & net cashflow"
          />

          {/* Editable Note */}
          <div className="space-y-2 rounded-2xl border border-white/[0.07] bg-[#06070A] p-4">
            <label
              htmlFor="inspector-note-input"
              className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
            >
              Note / Description
            </label>
            <textarea
              id="inspector-note-input"
              data-testid="inspector-note-input"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-xl border border-white/[0.08] bg-[#080A0F] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-white/25 focus:outline-none"
            />
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || note === tx.description}
                data-testid="inspector-save-note-btn"
                onClick={() =>
                  patchTx({ description: note }, "Saved transaction note.")
                }
              >
                Save Note
              </Button>
            </div>
          </div>

          {/* Raw Bank Metadata with 1-click copy */}
          <div className="space-y-2 rounded-2xl border border-white/[0.07] bg-[#06070A] p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Bank Reference &amp; Metadata
              </span>
              <button
                type="button"
                onClick={() =>
                  copyMetadata(
                    "raw-meta",
                    [
                      tx.counterparty,
                      tx.counterpartyIban ? `IBAN: ${tx.counterpartyIban}` : null,
                      tx.externalId ? `Ref: ${tx.externalId}` : null,
                      tx.description,
                    ]
                      .filter(Boolean)
                      .join(" | "),
                    "bank reference"
                  )
                }
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-medium text-zinc-300 hover:border-white/20 hover:text-white"
              >
                {copiedKey === "raw-meta" ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copiedKey === "raw-meta" ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="space-y-1.5 font-mono text-[11px] text-zinc-300">
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">Counterparty</span>
                <span className="truncate text-right text-zinc-200">{tx.counterparty}</span>
              </div>
              {tx.counterpartyIban && (
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-400">IBAN</span>
                  <span className="truncate text-right text-zinc-200">
                    {tx.counterpartyIban}
                  </span>
                </div>
              )}
              {(tx.externalId || tx.externalHash) && (
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-400">External ID</span>
                  <span className="max-w-[200px] truncate text-right text-zinc-300">
                    {tx.externalId || `${tx.externalHash?.slice(0, 16)}…`}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Delete Action */}
          <div className="pt-1">
            <Button
              type="button"
              variant="danger"
              size="sm"
              className="w-full"
              disabled={busy}
              onClick={handleDelete}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Transaction
            </Button>
          </div>
        </div>
      )}
    </SlideDrawer>
  );
}
