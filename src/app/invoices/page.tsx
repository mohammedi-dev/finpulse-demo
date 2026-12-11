"use client";

import React, { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Mail,
  Sparkles,
  CheckCheck,
  Plus,
  Split,
  Pencil,
  Trash2,
  FlaskConical,
  Copy,
  Check,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Receipt,
  FileUp,
  Download,
} from "lucide-react";
import {
  Card,
  Badge,
  Button,
  Input,
  Select,
  Modal,
  PageHeader,
  StatusNotice,
  DropdownMenu,
  SegmentedTabs,
  Skeleton,
} from "@/components/ui";
import {
  NumberTicker,
  BentoStagger,
  BentoItem,
  fireCelebrationConfetti,
} from "@/components/motion";
import { PrivacyBlur } from "@/components/PrivacyContext";
import {
  PayInvoiceModal,
  SplitInvoiceModal,
  EditInvoiceModal,
  type AccountSummary,
  type InvoiceRecord,
} from "@/components/InvoiceModals";
import {
  SAMPLE_INVOICE_EMAILS,
  type ParsedInvoiceEmail,
} from "@/lib/parsers/gmail-invoice";
import {
  formatEuro,
  formatDateShort,
  parseFlexibleNumber,
  getDaysUntil,
  cn,
} from "@/lib/format";

interface GmailStatusSummary {
  mode: "oauth" | "apps_script" | "unlinked";
  oauthConfigured: boolean;
  connected: boolean;
  webhookConfigured: boolean;
  webhookLastSyncedAt: string | null;
  webhookTotalReceived: number;
}

const FILTERS = [
  { key: "ALL", label: "All" },
  { key: "OPEN", label: "Open" },
  { key: "PAYMENT_PLAN", label: "Payment Plan" },
  { key: "PAID", label: "Paid" },
];

function InvoicesContent() {
  const searchParams = useSearchParams();
  const [allInvoices, setAllInvoices] = useState<InvoiceRecord[]>([]);
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [gmailStatus, setGmailStatus] = useState<GmailStatusSummary | null>(null);
  const [appsScriptModalOpen, setAppsScriptModalOpen] = useState(false);
  const [pingBusy, setPingBusy] = useState(false);
  const [filter, setFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "success" | "error" | "warning" | "info";
    message: string;
    settingsLink?: boolean;
  } | null>(null);

  // Action modals
  const [payTarget, setPayTarget] = useState<InvoiceRecord | null>(null);
  const [splitTarget, setSplitTarget] = useState<InvoiceRecord | null>(null);
  const [editTarget, setEditTarget] = useState<InvoiceRecord | null>(null);
  const [addOpen, setAddOpen] = useState(searchParams.get("action") === "add");
  const [parserOpen, setParserOpen] = useState(searchParams.get("action") === "parser");
  const [pdfOpen, setPdfOpen] = useState(false);

  // PDF Dropzone state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfParsed, setPdfParsed] = useState<ParsedInvoiceEmail | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  // Manual Add form
  const [vendor, setVendor] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("2026-12-30");
  const [paymentReference, setPaymentReference] = useState("");
  const [reminderLevel, setReminderLevel] = useState("NONE");
  const [isDeductible, setIsDeductible] = useState(false);
  const [deductibleYear, setDeductibleYear] = useState("2026");
  const [isDental, setIsDental] = useState(false);
  const [notes, setNotes] = useState("");

  // Email Parser Simulator state
  const [emailFrom, setEmailFrom] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [parsedResult, setParsedResult] = useState<ParsedInvoiceEmail | null>(null);
  const [parserBusy, setParserBusy] = useState(false);

  const loadInvoices = useCallback(async () => {
    try {
      const res = await fetch("/api/invoices", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      const data = await res.json();
      setAllInvoices(data.invoices);
      setAccounts(data.accounts);
      if (data.gmailStatus) {
        setGmailStatus(data.gmailStatus);
      }
    } catch {
      setNotice({ kind: "error", message: "Failed to load invoices." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInvoices();
  }, [loadInvoices]);

  const invoices =
    filter === "ALL" ? allInvoices : allInvoices.filter((i) => i.status === filter);

  // Top 4-card mini KPI metrics
  const openList = allInvoices.filter((i) => i.status !== "PAID");
  const totalOpenAmount = openList.reduce((sum, inv) => {
    if (inv.status === "PAYMENT_PLAN" && inv.installments.length > 0) {
      return (
        sum +
        inv.installments
          .filter((inst) => inst.status !== "PAID")
          .reduce((s, inst) => s + inst.amount, 0)
      );
    }
    return sum + inv.amount;
  }, 0);
  const urgentList = openList.filter((i) => getDaysUntil(i.dueDate) <= 7);
  const urgentAmount = urgentList.reduce((s, i) => s + i.amount, 0);
  const planList = allInvoices.filter((i) => i.status === "PAYMENT_PLAN");
  const planAmount = planList.reduce((s, i) => s + i.amount, 0);
  const paidList = allInvoices.filter((i) => i.status === "PAID");
  const paidYtdAmount = paidList.reduce((s, i) => s + i.amount, 0);

  async function handleCopyReference(inv: InvoiceRecord) {
    if (!inv.paymentReference) return;
    try {
      await navigator.clipboard.writeText(inv.paymentReference);
    } catch {
      // clipboard fallback still shows confirmation
    }
    setCopiedId(inv.id);
    toast.success(`Copied betalingskenmerk ${inv.paymentReference}`);
    setTimeout(() => setCopiedId((prev) => (prev === inv.id ? null : prev)), 1800);
  }

  async function handleSyncGmail() {
    if (gmailStatus?.mode === "apps_script" && !gmailStatus.connected) {
      toast.info("Gmail is active in Google Apps Script (Zero-Expiry Push) mode.");
      setAppsScriptModalOpen(true);
      return;
    }

    const res = await fetch("/api/sync/gmail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sync" }),
    });
    const data = await res.json();
    if (data.pushMode || data.mode === "apps_script") {
      setGmailStatus((prev) =>
        prev
          ? {
              ...prev,
              mode: "apps_script",
              webhookLastSyncedAt: data.lastWebhookAt ?? prev.webhookLastSyncedAt,
              webhookTotalReceived: data.totalReceived ?? prev.webhookTotalReceived,
            }
          : prev
      );
      toast.info("Gmail is active in Google Apps Script (Zero-Expiry Push) mode.");
      setAppsScriptModalOpen(true);
      return;
    }
    if (data.ok) {
      toast.success(data.message);
      setNotice({ kind: "success", message: data.message });
      loadInvoices();
    } else if (data.needsSetup) {
      toast.warning("Gmail OAuth not connected yet.");
      setNotice({ kind: "warning", message: data.message, settingsLink: true });
    } else {
      toast.error(data.message || "Gmail sync failed.");
      setNotice({ kind: "error", message: data.message || "Gmail sync failed." });
    }
  }

  async function handleTestGmailPing() {
    setPingBusy(true);
    try {
      const res = await fetch("/api/sync/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test-webhook-ping" }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.info(data.error || "Disabled in Demo Mode.");
        return;
      }
      toast.success(data.message || "Test webhook ping verified.");
      setGmailStatus((prev) =>
        prev
          ? {
              ...prev,
              webhookLastSyncedAt: data.lastWebhookAt ?? prev.webhookLastSyncedAt,
              webhookTotalReceived: data.totalReceived ?? prev.webhookTotalReceived,
            }
          : prev
      );
      window.dispatchEvent(new Event("finpulse:sync-updated"));
      loadInvoices();
    } finally {
      setPingBusy(false);
    }
  }

  async function handleReconcile() {
    const res = await fetch("/api/invoices/reconcile", { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      const msg =
        data.matchedCount > 0
          ? `Auto-matched and settled ${data.matchedCount} invoice(s) against ING transactions.`
          : "No unlinked ING transactions matched current open invoices.";
      if (data.matchedCount > 0) {
        toast.success(msg);
        fireCelebrationConfetti();
      } else {
        toast.info(msg);
      }
      setNotice({ kind: data.matchedCount > 0 ? "success" : "info", message: msg });
      loadInvoices();
    }
  }

  async function handleAddInvoice(e: React.FormEvent) {
    e.preventDefault();
    const parsedAmt = parseFlexibleNumber(amount);
    if (Number.isNaN(parsedAmt) || parsedAmt <= 0) {
      toast.error("Enter a valid positive euro amount.");
      return;
    }
    const res = await fetch("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vendor,
        amount: parsedAmt,
        dueDate,
        paymentReference: paymentReference || null,
        reminderLevel,
        isDeductible,
        deductibleYear: isDeductible ? Number(deductibleYear) : null,
        isDental,
        notes: notes || null,
      }),
    });
    if (res.ok) {
      setAddOpen(false);
      setVendor("");
      setAmount("");
      setPaymentReference("");
      setNotes("");
      toast.success("Invoice created.");
      loadInvoices();
    }
  }

  async function handleDelete(inv: InvoiceRecord) {
    const res = await fetch(`/api/invoices/${inv.id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success(`Deleted ${inv.vendor} invoice.`);
      loadInvoices();
    }
  }

  async function handlePayInstallment(inv: InvoiceRecord, installmentId: string) {
    const ing = accounts.find((a) => a.type === "ING") ?? accounts[0];
    if (!ing) return;
    const res = await fetch(`/api/invoices/${inv.id}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId: ing.id, installmentId }),
    });
    const data = await res.json();
    if (res.ok) {
      toast.success(`Installment paid from ${ing.name}.`);
      if (data.invoice?.status === "PAID") {
        fireCelebrationConfetti();
        toast.success(`All installments for ${inv.vendor} completed!`);
      }
      loadInvoices();
    }
  }

  async function runEmailParser(createInvoice: boolean) {
    if (!emailBody.trim()) return;
    setParserBusy(true);
    try {
      const res = await fetch("/api/invoices/parse-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from: emailFrom,
          subject: emailSubject,
          body: emailBody,
          createInvoice,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Parser failed.");
        return;
      }
      setParsedResult(data.parsed);
      if (createInvoice && data.invoice) {
        setParserOpen(false);
        setParsedResult(null);
        setEmailBody("");
        const msg = `Parsed & created invoice for ${data.invoice.vendor} (${formatEuro(
          data.invoice.amount
        )}). Raw email text was not saved.`;
        toast.success(msg);
        setNotice({ kind: "success", message: msg });
        loadInvoices();
      }
    } finally {
      setParserBusy(false);
    }
  }

  function loadSampleEmail(sampleId: string) {
    const sample = SAMPLE_INVOICE_EMAILS.find((s) => s.id === sampleId);
    if (!sample) return;
    setEmailFrom(sample.from);
    setEmailSubject(sample.subject);
    setEmailBody(sample.body);
    setParsedResult(null);
  }

  async function handlePdfSelect(file: File | null, createInvoice = false) {
    const targetFile = file ?? pdfFile;
    if (!targetFile) return;
    if (file) setPdfFile(file);
    setPdfBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", targetFile);
      fd.append("createInvoice", createInvoice ? "true" : "false");
      const res = await fetch("/api/invoices/parse-pdf", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not extract invoice metadata from PDF.");
        return;
      }
      setPdfParsed(data.parsed);
      if (createInvoice && data.invoice) {
        const msg = `Imported PDF invoice for ${data.invoice.vendor} (${formatEuro(
          data.invoice.amount
        )}).`;
        toast.success(msg);
        setNotice({ kind: "success", message: msg });
        setPdfOpen(false);
        setPdfFile(null);
        setPdfParsed(null);
        loadInvoices();
      }
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Invoices & Gmail Scanner"
        subtitle="Healthcare bills, Gmail sync & payment plans"
        actions={
          <>
            <DropdownMenu
              label="More invoice tools"
              testId="invoices-more-menu-btn"
              items={[
                {
                  label: "Scan PDF Invoice",
                  icon: <FileUp className="h-3.5 w-3.5 text-emerald-400" />,
                  testId: "open-pdf-dropzone-btn",
                  onClick: () => setPdfOpen(true),
                },
                {
                  label: "Auto-Match ING Transactions",
                  icon: <CheckCheck className="h-3.5 w-3.5 text-sky-400" />,
                  onClick: handleReconcile,
                },
                {
                  label: "Email Parser Simulator",
                  icon: <FlaskConical className="h-3.5 w-3.5 text-zinc-400" />,
                  testId: "open-email-parser-btn",
                  onClick: () => setParserOpen(true),
                },
              ]}
            />
            <Button variant="secondary" onClick={handleSyncGmail}>
              <Mail className="h-3.5 w-3.5" />
              Sync Gmail
            </Button>
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add Invoice
            </Button>
          </>
        }
      />

      {notice && (
        <div className="mb-4">
          <StatusNotice
            kind={notice.kind}
            message={notice.message}
            onDismiss={() => setNotice(null)}
          />
          {notice.settingsLink && (
            <div className="-mt-2 mb-3 pl-1 text-xs">
              <Link href="/settings" className="font-medium text-emerald-400 underline">
                Open Settings to configure Gmail OAuth →
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Top 4-Card Mini KPI Strip */}
      <BentoStagger className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <BentoItem>
          <Card interactive className="p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Total Open</span>
              <Receipt className="h-4 w-4 text-zinc-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <NumberTicker
                value={totalOpenAmount}
                className="text-xl font-bold text-zinc-50"
              />
              <span className="text-[11px] text-zinc-400">({openList.length} bills)</span>
            </div>
          </Card>
        </BentoItem>

        <BentoItem>
          <Card interactive className="p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Urgent (≤7 days)</span>
              <AlertTriangle className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <NumberTicker
                value={urgentAmount}
                className="text-xl font-bold text-amber-300"
              />
              <span className="text-[11px] text-amber-400/80">
                ({urgentList.length} due soon)
              </span>
            </div>
          </Card>
        </BentoItem>

        <BentoItem>
          <Card interactive className="p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>On Payment Plan</span>
              <Layers className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <NumberTicker
                value={planAmount}
                className="text-xl font-bold text-sky-300"
              />
              <span className="text-[11px] text-zinc-400">({planList.length} plans)</span>
            </div>
          </Card>
        </BentoItem>

        <BentoItem>
          <Card interactive className="p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Paid YTD</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <NumberTicker
                value={paidYtdAmount}
                className="text-xl font-bold text-emerald-400"
              />
              <span className="text-[11px] text-zinc-400">({paidList.length} settled)</span>
            </div>
          </Card>
        </BentoItem>
      </BentoStagger>

      {/* Filter Segmented Tabs */}
      <div className="mb-5">
        <SegmentedTabs
          ariaLabel="Filter invoices"
          layoutId="invoice-filter-tab"
          value={filter}
          onChange={setFilter}
          tabs={FILTERS.map((f) => ({
            key: f.key,
            label: f.label,
            badge:
              f.key === "ALL"
                ? allInvoices.length
                : allInvoices.filter((i) => i.status === f.key).length,
          }))}
        />
      </div>

      {/* Balanced 8/4 Split Layout: Invoice Queue (8) + Cash Impact & Auto-Scan Panel (4) */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
        {loading ? (
          <div className="space-y-3">
            {[1, 2].map((n) => (
              <Skeleton key={n} className="h-28 w-full" />
            ))}
          </div>
        ) : invoices.length === 0 ? (
          <Card className="p-10 text-center text-xs text-zinc-400">
            No invoices in this filter.
          </Card>
        ) : (
          invoices.map((inv) => {
            const daysLeft = getDaysUntil(inv.dueDate);
            const nextPendingInstallment = inv.installments?.find(
              (i) => i.status !== "PAID"
            );

            return (
              <Card key={inv.id} className="p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-zinc-100">{inv.vendor}</h3>
                      {inv.status === "PAID" ? (
                        <Badge variant="emerald">Paid</Badge>
                      ) : inv.status === "PAYMENT_PLAN" ? (
                        <Badge variant="sky">Payment Plan</Badge>
                      ) : inv.reminderLevel === "COLLECTION" ? (
                        <Badge variant="rose">Collection</Badge>
                      ) : inv.reminderLevel === "SECOND" ? (
                        <Badge variant="rose">2nd Reminder</Badge>
                      ) : inv.reminderLevel === "FIRST" ? (
                        <Badge variant="amber">
                          1st Reminder · {daysLeft <= 0 ? "Due now" : `${daysLeft}d`}
                        </Badge>
                      ) : daysLeft <= 7 ? (
                        <Badge variant="amber">
                          <Clock className="h-2.5 w-2.5" />
                          {daysLeft <= 0 ? "Due now" : `Due in ${daysLeft}d`}
                        </Badge>
                      ) : (
                        <Badge variant="neutral">Open</Badge>
                      )}
                      {inv.isDeductible && (
                        <span className="text-[11px] font-medium text-zinc-400">
                          Eigen Risico {inv.deductibleYear ?? ""}
                        </span>
                      )}
                      {inv.isDental && (
                        <span className="text-[11px] font-medium text-sky-400">Dental</span>
                      )}
                    </div>

                    <div className="font-money flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-400">
                      <span>Due {formatDateShort(inv.dueDate)}</span>
                      {inv.issueDate && <span>Issued {formatDateShort(inv.issueDate)}</span>}
                      {inv.paymentReference && (
                        <button
                          type="button"
                          onClick={() => handleCopyReference(inv)}
                          data-testid={`copy-ref-${inv.id}`}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] transition-all",
                            copiedId === inv.id
                              ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300"
                              : "border-white/10 bg-[#06070A] text-zinc-200 hover:border-emerald-500/40 hover:text-emerald-300"
                          )}
                          title="Copy Betalingskenmerk for ING app"
                        >
                          <span>
                            {copiedId === inv.id ? "Copied!" : `Ref: ${inv.paymentReference}`}
                          </span>
                          {copiedId === inv.id ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3 text-zinc-500" />
                          )}
                        </button>
                      )}
                      {inv.invoiceNumber && <span>No: {inv.invoiceNumber}</span>}
                      {inv.paidAt && (
                        <span className="text-emerald-400">
                          Paid {formatDateShort(inv.paidAt)}
                          {inv.paidFromAccount ? ` via ${inv.paidFromAccount.name}` : ""}
                        </span>
                      )}
                    </div>
                    {inv.notes && <p className="text-xs text-zinc-400">{inv.notes}</p>}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-end">
                    <PrivacyBlur className="font-money text-lg font-bold text-zinc-50">
                      {formatEuro(inv.amount)}
                    </PrivacyBlur>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {inv.status !== "PAID" && (
                        <>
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
                            Split Plan
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditTarget(inv)}
                        aria-label={`Edit ${inv.vendor}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(inv)}
                        aria-label={`Delete ${inv.vendor}`}
                        className="text-zinc-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Visual Installment Schedule Timeline */}
                {inv.installments && inv.installments.length > 0 && (
                  <div className="mt-4 rounded-xl border border-white/[0.07] bg-[#06070A]/90 p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Installment Schedule Timeline ({inv.installments.length} terms)
                      </span>
                      {nextPendingInstallment && (
                        <Button
                          size="sm"
                          variant="subtle"
                          onClick={() =>
                            handlePayInstallment(inv, nextPendingInstallment.id)
                          }
                        >
                          Mark Next Installment Paid (#
                          {nextPendingInstallment.installmentNumber} ·{" "}
                          {formatEuro(nextPendingInstallment.amount)})
                        </Button>
                      )}
                    </div>

                    <div className="relative grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                      {inv.installments.map((inst) => {
                        const isPaid = inst.status === "PAID";
                        const isNext = nextPendingInstallment?.id === inst.id;
                        return (
                          <div
                            key={inst.id}
                            className={cn(
                              "relative rounded-xl border p-3 text-xs transition-all",
                              isPaid
                                ? "border-emerald-500/30 bg-emerald-500/8"
                                : isNext
                                ? "border-sky-500/40 bg-sky-500/10"
                                : "border-white/[0.07] bg-zinc-900/60"
                            )}
                          >
                            <div className="flex items-center justify-between">
                              <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                                <span
                                  className={cn(
                                    "h-2 w-2 rounded-full",
                                    isPaid
                                      ? "bg-emerald-400"
                                      : isNext
                                      ? "animate-pulse bg-sky-400"
                                      : "bg-zinc-600"
                                  )}
                                />
                                Term #{inst.installmentNumber}
                              </span>
                              {isPaid ? (
                                <Badge variant="emerald">Paid</Badge>
                              ) : isNext ? (
                                <Badge variant="sky">Next</Badge>
                              ) : (
                                <Badge variant="neutral">Upcoming</Badge>
                              )}
                            </div>
                            <PrivacyBlur className="font-money mt-2 block text-sm font-bold text-zinc-100">
                              {formatEuro(inst.amount)}
                            </PrivacyBlur>
                            <div className="font-money mt-0.5 text-[11px] text-zinc-500">
                              Due {formatDateShort(inst.dueDate)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </Card>
            );
          })
        )}
        </div>

        {/* Right 4-Col Cash Impact & Gmail Auto-Scan Panel */}
        <div className="space-y-4 xl:col-span-4">
          <Card className="p-5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-100">Cash Impact</span>
              <Badge variant={totalOpenAmount > 0 ? "amber" : "emerald"}>
                {openList.length} open
              </Badge>
            </div>
            {(() => {
              const liquidCash = accounts
                .filter((a) => a.type === "ING" || a.type === "TRADE_REPUBLIC_CASH")
                .reduce((s, a) => s + a.balance, 0);
              const afterBills = liquidCash - totalOpenAmount;
              const pctRemaining =
                liquidCash > 0
                  ? Math.max(0, Math.min(100, Math.round((afterBills / liquidCash) * 100)))
                  : 0;
              return (
                <div className="mt-3 space-y-2.5">
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Liquid Cash (ING + TR)</span>
                    <PrivacyBlur className="font-money font-medium text-zinc-200">
                      {formatEuro(liquidCash)}
                    </PrivacyBlur>
                  </div>
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Open Obligations</span>
                    <PrivacyBlur className="font-money font-medium text-amber-300">
                      -{formatEuro(totalOpenAmount)}
                    </PrivacyBlur>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.05]">
                    <div
                      className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                      style={{ width: `${pctRemaining}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-sm">
                    <span className="font-medium text-zinc-200">Remaining Buffer</span>
                    <PrivacyBlur
                      className={cn(
                        "font-money font-semibold",
                        afterBills >= 0 ? "text-emerald-400" : "text-rose-400"
                      )}
                    >
                      {formatEuro(afterBills)}
                    </PrivacyBlur>
                  </div>
                </div>
              );
            })()}
          </Card>

          <Card className="p-5 text-xs">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-semibold text-zinc-100">Upcoming Due Queue</span>
              <Clock className="h-3.5 w-3.5 text-zinc-500" />
            </div>
            {openList.length === 0 ? (
              <p className="text-zinc-500">All invoices settled.</p>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {openList.slice(0, 4).map((inv) => {
                  const d = getDaysUntil(inv.dueDate);
                  return (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-zinc-200">{inv.vendor}</div>
                        <div className="text-[11px] text-zinc-500">
                          {formatDateShort(inv.dueDate)} ·{" "}
                          {d <= 0 ? "Due now" : `${d}d left`}
                        </div>
                      </div>
                      <PrivacyBlur className="font-money shrink-0 font-semibold text-zinc-100">
                        {formatEuro(inv.amount)}
                      </PrivacyBlur>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="divide-y divide-white/[0.05] text-xs">
            <div className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-medium text-zinc-100">
                  <Mail className="h-3.5 w-3.5 text-indigo-400" />
                  Gmail Auto-Scan
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  {gmailStatus?.mode === "apps_script"
                    ? "Google Apps Script (Zero-Expiry Push)"
                    : "OAuth or zero-expiry Apps Script"}
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={handleSyncGmail}>
                Scan
              </Button>
            </div>
            <div className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-medium text-zinc-100">
                  <CheckCheck className="h-3.5 w-3.5 text-emerald-400" />
                  ING Auto-Match
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  Reconcile paid references
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={handleReconcile}>
                Match
              </Button>
            </div>
            <div className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-medium text-zinc-100">
                  <FileUp className="h-3.5 w-3.5 text-zinc-300" />
                  PDF Dropzone
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  Extract Infomedics / FBTO PDFs
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setPdfOpen(true)}>
                Upload
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Add Invoice Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Invoice">
        <form onSubmit={handleAddInvoice} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Vendor</label>
              <Input
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="e.g. Infomedics"
                required
              />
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
                <option value="NONE">None</option>
                <option value="FIRST">1st Reminder</option>
                <option value="SECOND">2nd Reminder</option>
                <option value="COLLECTION">Collection</option>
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
            />
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2 text-zinc-300">
              <input
                type="checkbox"
                checked={isDeductible}
                onChange={(e) => setIsDeductible(e.target.checked)}
                className="accent-emerald-500"
              />
              Eigen Risico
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
                className="accent-emerald-500"
              />
              Dental Care
            </label>
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Notes</label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create Invoice
            </Button>
          </div>
        </form>
      </Modal>

      {/* Test Email Parser Modal */}
      <Modal
        open={parserOpen}
        onClose={() => setParserOpen(false)}
        title="Test Email Parser (Privacy-First)"
        subtitle="Paste a Dutch Infomedics or FBTO email — raw email bodies are never stored in the database."
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-400">Load sample:</span>
            {SAMPLE_INVOICE_EMAILS.map((s) => (
              <Button
                key={s.id}
                size="sm"
                variant="secondary"
                onClick={() => loadSampleEmail(s.id)}
              >
                <Sparkles className="h-3 w-3 text-emerald-400" />
                {s.label}
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">From</label>
              <Input
                value={emailFrom}
                onChange={(e) => setEmailFrom(e.target.value)}
                placeholder="Infomedics <noreply@infomedics.nl>"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Subject</label>
              <Input
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="1e herinnering tandartsrekening"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-400">Raw Email Text</label>
            <textarea
              rows={6}
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              placeholder="Paste raw Infomedics or FBTO email text here..."
              className="w-full rounded-xl border border-white/10 bg-[#06070A] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
            />
          </div>

          {parsedResult && (
            <div
              data-testid="parsed-email-preview"
              className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 text-xs"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-emerald-300">
                  Extracted Metadata ({parsedResult.parserSource})
                </span>
                <Badge variant="emerald">
                  Confidence {Math.round(parsedResult.confidence * 100)}%
                </Badge>
              </div>
              <div className="font-money grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
                <div>
                  <span className="font-sans text-zinc-500">Vendor:</span>{" "}
                  <span className="font-sans text-zinc-100">{parsedResult.vendor}</span>
                </div>
                <div>
                  <span className="font-sans text-zinc-500">Amount:</span>{" "}
                  <span className="font-semibold text-emerald-300">
                    {parsedResult.amount !== null ? formatEuro(parsedResult.amount) : "—"}
                  </span>
                </div>
                <div>
                  <span className="font-sans text-zinc-500">Due Date:</span>{" "}
                  <span className="text-zinc-100">{parsedResult.dueDate || "—"}</span>
                </div>
                <div>
                  <span className="font-sans text-zinc-500">Reference:</span>{" "}
                  <span className="text-zinc-200">{parsedResult.paymentReference || "—"}</span>
                </div>
                <div>
                  <span className="font-sans text-zinc-500">Reminder:</span>{" "}
                  <span className="font-sans text-amber-300">
                    {parsedResult.reminderLevel}
                  </span>
                </div>
                <div>
                  <span className="font-sans text-zinc-500">Tags:</span>{" "}
                  <span className="font-sans text-sky-300">
                    {[
                      parsedResult.isDeductible
                        ? `Deductible ${parsedResult.deductibleYear ?? ""}`
                        : null,
                      parsedResult.isDental ? "Dental" : null,
                    ]
                      .filter(Boolean)
                      .join(", ") || "General"}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setParserOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!emailBody.trim() || parserBusy}
              onClick={() => runEmailParser(false)}
            >
              Preview Extraction
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!emailBody.trim() || parserBusy}
              onClick={() => runEmailParser(true)}
            >
              Parse & Create Invoice
            </Button>
          </div>
        </div>
      </Modal>

      {/* PDF Invoice Scanner Modal */}
      <Modal
        open={pdfOpen}
        onClose={() => setPdfOpen(false)}
        title="Scan Dutch PDF Invoice"
        subtitle="Drop an Infomedics or FBTO PDF statement — extracted strictly in memory without saving the PDF."
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#06070A] px-3.5 py-2.5 text-xs">
            <span className="text-zinc-400">Try a sample Dutch Infomedics PDF:</span>
            <a
              href="/api/samples/pdf"
              download="infomedics_sample.pdf"
              className="inline-flex items-center gap-1 font-medium text-emerald-400 hover:text-emerald-300"
            >
              <Download className="h-3.5 w-3.5" />
              infomedics_sample.pdf
            </a>
          </div>

          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handlePdfSelect(e.dataTransfer.files?.[0] ?? null, false);
            }}
            className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#06070A] px-6 py-8 text-center transition-colors hover:border-emerald-500/60"
          >
            <FileUp className="h-8 w-8 text-emerald-400" />
            <span className="mt-2 text-sm font-medium text-zinc-200">
              {pdfFile ? pdfFile.name : "Drop PDF statement here or click to browse"}
            </span>
            <span className="mt-1 text-xs text-zinc-500">
              Auto-extracts vendor, amount, due date, betalingskenmerk & deductible tags
            </span>
            <input
              type="file"
              accept=".pdf,application/pdf"
              data-testid="pdf-invoice-input"
              onChange={(e) => {
                handlePdfSelect(e.target.files?.[0] ?? null, false);
                e.currentTarget.value = "";
              }}
              className="sr-only"
            />
          </label>

          {pdfParsed && (
            <div
              data-testid="pdf-parsed-preview"
              className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 text-xs"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-emerald-300">PDF Metadata Extracted</span>
                <Badge variant="emerald">
                  Confidence {Math.round(pdfParsed.confidence * 100)}%
                </Badge>
              </div>
              <div className="font-money grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div>
                  <span className="font-sans text-zinc-500">Vendor:</span>{" "}
                  <span className="font-sans text-zinc-100">{pdfParsed.vendor}</span>
                </div>
                <div>
                  <span className="font-sans text-zinc-500">Amount:</span>{" "}
                  <span className="font-semibold text-emerald-300">
                    {pdfParsed.amount !== null ? formatEuro(pdfParsed.amount) : "—"}
                  </span>
                </div>
                <div>
                  <span className="font-sans text-zinc-500">Due:</span>{" "}
                  <span className="text-zinc-100">{pdfParsed.dueDate || "—"}</span>
                </div>
                <div className="col-span-2">
                  <span className="font-sans text-zinc-500">Reference:</span>{" "}
                  <span className="text-zinc-200">{pdfParsed.paymentReference || "—"}</span>
                </div>
                <div>
                  <span className="font-sans text-zinc-500">Reminder:</span>{" "}
                  <span className="font-sans text-amber-300">{pdfParsed.reminderLevel}</span>
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setPdfOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!pdfFile || !pdfParsed || pdfBusy}
              onClick={() => handlePdfSelect(null, true)}
            >
              {pdfBusy ? "Scanning..." : "Create Invoice from PDF"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Apps Script Push Mode Status Modal */}
      <Modal
        open={appsScriptModalOpen}
        onClose={() => setAppsScriptModalOpen(false)}
        title="Gmail Push Sync Status"
        subtitle="Zero-expiry Google Apps Script forwarder (no OAuth tokens required)"
      >
        <div data-testid="gmail-apps-script-status-modal" className="space-y-4 text-xs">
          <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#06070A] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">Mode</span>
              <Badge variant="emerald">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Google Apps Script (Zero-Expiry Push)
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">Last webhook received</span>
              <span className="font-money text-zinc-100">
                {gmailStatus?.webhookLastSyncedAt
                  ? formatDateShort(gmailStatus.webhookLastSyncedAt)
                  : "Ready — waiting for next Apps Script trigger"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">Total forwarded emails</span>
              <span className="font-money text-zinc-200">
                {gmailStatus?.webhookTotalReceived ?? 0}
              </span>
            </div>
          </div>

          <p className="leading-relaxed text-zinc-400">
            Invoices matching your Gmail search filter are pushed directly to FinPulse by your
            scheduled Google Apps Script trigger—no OAuth pull or token refresh is needed.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Link
              href="/settings?tab=integrations&focus=gmail-apps-script"
              onClick={() => setAppsScriptModalOpen(false)}
            >
              <Button type="button" variant="secondary" size="sm">
                Apps Script Setup
              </Button>
            </Link>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                data-testid="gmail-test-ping-btn"
                disabled={pingBusy}
                onClick={handleTestGmailPing}
              >
                {pingBusy ? "Pinging…" : "Send Test Webhook Ping"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setAppsScriptModalOpen(false)}
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <PayInvoiceModal
        invoice={payTarget}
        accounts={accounts}
        onClose={() => setPayTarget(null)}
        onSuccess={(msg) => {
          setNotice({ kind: "success", message: msg });
          loadInvoices();
        }}
      />
      <SplitInvoiceModal
        invoice={splitTarget}
        onClose={() => setSplitTarget(null)}
        onSuccess={(msg) => {
          setNotice({ kind: "success", message: msg });
          loadInvoices();
        }}
      />
      <EditInvoiceModal
        invoice={editTarget}
        onClose={() => setEditTarget(null)}
        onSuccess={(msg) => {
          setNotice({ kind: "success", message: msg });
          loadInvoices();
        }}
      />
    </div>
  );
}

export default function InvoicesPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-zinc-900/50" />}>
      <InvoicesContent />
    </Suspense>
  );
}
