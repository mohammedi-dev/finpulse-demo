"use client";

import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { Modal, Button, Input, Select } from "@/components/ui";
import {
  formatEuro,
  formatDateShort,
  toIsoDateInput,
  parseFlexibleNumber,
} from "@/lib/format";
import { splitIntoInstallments } from "@/lib/finance";
import { fireCelebrationConfetti } from "@/components/motion";

export interface AccountSummary {
  id: string;
  name: string;
  type: string;
  balance: number;
  apy?: number;
}

export interface InstallmentRecord {
  id: string;
  installmentNumber: number;
  amount: number;
  dueDate: string;
  status: string;
  paidAt?: string | null;
}

export interface InvoiceRecord {
  id: string;
  vendor: string;
  invoiceNumber?: string | null;
  paymentReference?: string | null;
  amount: number;
  issueDate?: string | null;
  dueDate: string;
  status: string;
  reminderLevel: string;
  isDeductible: boolean;
  deductibleYear?: number | null;
  isDental: boolean;
  notes?: string | null;
  paidAt?: string | null;
  paidFromAccount?: { id: string; name: string; type: string } | null;
  installments: InstallmentRecord[];
}

export function PayInvoiceModal({
  invoice,
  accounts,
  onClose,
  onSuccess,
}: {
  invoice: InvoiceRecord | null;
  accounts: AccountSummary[];
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const payableAccounts = accounts.filter(
    (a) => a.type === "ING" || a.type === "TRADE_REPUBLIC_CASH"
  );
  const [accountId, setAccountId] = useState(payableAccounts[0]?.id || "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (invoice && payableAccounts.length > 0) {
      setAccountId(payableAccounts[0].id);
      setError("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice?.id]);

  if (!invoice) return null;

  const remainingAmount =
    invoice.status === "PAYMENT_PLAN" && invoice.installments.length > 0
      ? invoice.installments
          .filter((i) => i.status !== "PAID")
          .reduce((sum, i) => sum + i.amount, 0)
      : invoice.amount;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoice || !accountId) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/invoices/${invoice.id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Payment failed");
      const msg = `Marked ${invoice.vendor} (${formatEuro(remainingAmount)}) as paid.`;
      toast.success(msg);
      if (invoice.reminderLevel !== "NONE") {
        fireCelebrationConfetti();
      }
      onSuccess(msg);
      onClose();
    } catch (err) {
      const m = err instanceof Error ? err.message : "Payment failed";
      setError(m);
      toast.error(m);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={Boolean(invoice)}
      onClose={onClose}
      title="Mark Invoice Paid"
      subtitle="Deducts balance, records a transaction, and updates healthcare progress."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl border border-white/[0.07] bg-[#06070A] p-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Vendor</span>
            <span className="font-medium text-zinc-100">{invoice.vendor}</span>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-zinc-400">Amount to settle</span>
            <span className="font-money font-semibold text-emerald-400">
              {formatEuro(remainingAmount)}
            </span>
          </div>
          {invoice.paymentReference && (
            <div className="mt-1.5 flex items-center justify-between">
              <span className="text-zinc-400">Reference</span>
              <span className="font-money text-zinc-300">{invoice.paymentReference}</span>
            </div>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            Pay from account
          </label>
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
            {payableAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name} ({formatEuro(acc.balance)})
              </option>
            ))}
          </Select>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? "Processing..." : "Confirm Payment"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function SplitInvoiceModal({
  invoice,
  onClose,
  onSuccess,
}: {
  invoice: InvoiceRecord | null;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const [count, setCount] = useState<3 | 5>(3);
  const [firstDate, setFirstDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (invoice) {
      setCount(3);
      setFirstDate(toIsoDateInput(invoice.dueDate));
      setError("");
    }
  }, [invoice]);

  if (!invoice) return null;

  const previewSchedule =
    firstDate && invoice.amount > 0
      ? splitIntoInstallments(invoice.amount, count, firstDate)
      : [];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoice) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/invoices/${invoice.id}/split`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installmentsCount: count,
          firstDueDate: firstDate || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to split invoice");
      const msg = `Created ${count}-month payment plan for ${invoice.vendor}.`;
      toast.success(msg);
      onSuccess(msg);
      onClose();
    } catch (err) {
      const m = err instanceof Error ? err.message : "Failed to split invoice";
      setError(m);
      toast.error(m);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={Boolean(invoice)}
      onClose={onClose}
      title="Create Payment Plan"
      subtitle={`Split ${invoice.vendor} (${formatEuro(invoice.amount)}) into equal monthly installments.`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {([3, 5] as const).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setCount(n)}
              className={`cursor-pointer rounded-xl border p-3 text-left transition-all ${
                count === n
                  ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-200"
                  : "border-white/10 bg-[#06070A] text-zinc-300 hover:border-white/20"
              }`}
            >
              <div className="text-sm font-semibold">{n} Monthly Terms</div>
              <div className="font-money mt-0.5 text-xs text-zinc-400">
                ~{formatEuro(invoice.amount / n)} / mo
              </div>
            </button>
          ))}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            First installment due date
          </label>
          <Input
            type="date"
            value={firstDate}
            onChange={(e) => setFirstDate(e.target.value)}
            required
          />
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#06070A] p-3">
          <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Installment Schedule Preview
          </div>
          <div className="space-y-1.5">
            {previewSchedule.map((item) => (
              <div
                key={item.installmentNumber}
                className="flex items-center justify-between text-xs"
              >
                <span className="font-money text-zinc-400">
                  Term #{item.installmentNumber} · {formatDateShort(item.dueDate)}
                </span>
                <span className="font-money font-semibold text-zinc-100">
                  {formatEuro(item.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? "Saving..." : `Activate ${count}x Payment Plan`}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function EditInvoiceModal({
  invoice,
  onClose,
  onSuccess,
}: {
  invoice: InvoiceRecord | null;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const [vendor, setVendor] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [reminderLevel, setReminderLevel] = useState("NONE");
  const [isDeductible, setIsDeductible] = useState(false);
  const [deductibleYear, setDeductibleYear] = useState("2026");
  const [isDental, setIsDental] = useState(false);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (invoice) {
      setVendor(invoice.vendor);
      setAmount(invoice.amount.toFixed(2));
      setDueDate(toIsoDateInput(invoice.dueDate));
      setPaymentReference(invoice.paymentReference || "");
      setReminderLevel(invoice.reminderLevel);
      setIsDeductible(invoice.isDeductible);
      setDeductibleYear(String(invoice.deductibleYear || 2026));
      setIsDental(invoice.isDental);
      setNotes(invoice.notes || "");
      setError("");
    }
  }, [invoice]);

  if (!invoice) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoice) return;
    const parsedAmount = parseFlexibleNumber(amount);
    if (Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setError("Enter a valid positive euro amount (e.g., 124.00 or 124,00).");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/invoices/${invoice.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendor,
          amount: parsedAmount,
          dueDate,
          paymentReference: paymentReference || null,
          reminderLevel,
          isDeductible,
          deductibleYear: isDeductible ? Number(deductibleYear) : null,
          isDental,
          notes: notes || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      const msg = `Updated invoice for ${vendor}.`;
      toast.success(msg);
      onSuccess(msg);
      onClose();
    } catch (err) {
      const m = err instanceof Error ? err.message : "Update failed";
      setError(m);
      toast.error(m);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={Boolean(invoice)} onClose={onClose} title="Edit Invoice">
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Vendor</label>
            <Input value={vendor} onChange={(e) => setVendor(e.target.value)} required />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Amount (€)</label>
            <Input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="124.00"
              required
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Due Date</label>
            <Input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Reminder Level</label>
            <Select
              value={reminderLevel}
              onChange={(e) => setReminderLevel(e.target.value)}
            >
              <option value="NONE">None (Standard)</option>
              <option value="FIRST">1st Reminder</option>
              <option value="SECOND">2nd Reminder</option>
              <option value="COLLECTION">Collection / Incasso</option>
            </Select>
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs text-zinc-400">
            Payment Reference (Betalingskenmerk)
          </label>
          <Input
            value={paymentReference}
            onChange={(e) => setPaymentReference(e.target.value)}
            placeholder="e.g. 66612345678071"
          />
        </div>
        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
          <label className="flex items-center gap-2 text-zinc-300">
            <input
              type="checkbox"
              checked={isDeductible}
              onChange={(e) => setIsDeductible(e.target.checked)}
              className="rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
            />
            Eigen Risico (Deductible)
          </label>
          {isDeductible && (
            <Select
              value={deductibleYear}
              onChange={(e) => setDeductibleYear(e.target.value)}
              className="w-24 py-1 text-xs"
            >
              <option value="2026">2026</option>
              <option value="2027">2027</option>
            </Select>
          )}
          <label className="flex items-center gap-2 text-zinc-300">
            <input
              type="checkbox"
              checked={isDental}
              onChange={(e) => setIsDental(e.target.checked)}
              className="rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
            />
            Dental Care
          </label>
        </div>
        <div>
          <label className="mb-1 block text-xs text-zinc-400">Notes</label>
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
