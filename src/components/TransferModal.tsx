"use client";

import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { ArrowRight } from "lucide-react";
import { Modal, Button, Input, Select } from "@/components/ui";
import { formatEuro, parseFlexibleNumber } from "@/lib/format";
import type { AccountSummary } from "@/components/InvoiceModals";

export function TransferModal({
  open,
  accounts,
  defaultFromId,
  defaultToId,
  defaultAmount,
  defaultNote,
  onClose,
  onSuccess,
}: {
  open: boolean;
  accounts: AccountSummary[];
  defaultFromId?: string;
  defaultToId?: string;
  defaultAmount?: string;
  defaultNote?: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [amount, setAmount] = useState("150.00");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || accounts.length < 2) return;
    const ing = accounts.find((a) => a.type === "ING");
    const trCash = accounts.find((a) => a.type === "TRADE_REPUBLIC_CASH");
    setFromId(defaultFromId || trCash?.id || accounts[0].id);
    setToId(defaultToId || ing?.id || accounts[1].id);
    setAmount(defaultAmount || "150.00");
    setNote(defaultNote || "");
  }, [open, accounts, defaultFromId, defaultToId, defaultAmount, defaultNote]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseFlexibleNumber(amount);
    if (Number.isNaN(amt) || amt <= 0) {
      toast.error("Enter a valid positive euro amount.");
      return;
    }
    if (fromId === toId) {
      toast.error("Choose two different accounts.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromAccountId: fromId,
          toAccountId: toId,
          amount: amt,
          note: note || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Transfer failed.");
        return;
      }
      toast.success(
        `Transferred ${formatEuro(amt)} from ${data.from.name} to ${data.to.name}.`
      );
      onSuccess();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Transfer Between Accounts"
      subtitle="Atomically moves balance between ING & Trade Republic, logs linked transactions, and updates your WealthSnapshot."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-11">
          <div className="sm:col-span-5">
            <label className="mb-1 block text-xs text-zinc-400">From Account</label>
            <Select value={fromId} onChange={(e) => setFromId(e.target.value)} required>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatEuro(a.balance)})
                </option>
              ))}
            </Select>
          </div>
          <div className="hidden justify-center pb-2.5 text-zinc-500 sm:col-span-1 sm:flex">
            <ArrowRight className="h-4 w-4" />
          </div>
          <div className="sm:col-span-5">
            <label className="mb-1 block text-xs text-zinc-400">To Account</label>
            <Select value={toId} onChange={(e) => setToId(e.target.value)} required>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatEuro(a.balance)})
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-zinc-400">Amount (€)</label>
          <Input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="150.00"
            data-testid="transfer-amount-input"
            required
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[50, 150, 250, 400].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setAmount(v.toFixed(2))}
                className="font-money cursor-pointer rounded-md border border-white/10 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300"
              >
                {formatEuro(v)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-zinc-400">Note (optional)</label>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Cover Infomedics + FBTO bills on ING"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy}
            data-testid="confirm-transfer-btn"
          >
            {busy ? "Transferring..." : "Confirm Transfer"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
