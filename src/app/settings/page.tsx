"use client";

import React, { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Landmark,
  Mail,
  Webhook,
  Copy,
  RefreshCw,
  Eye,
  Plus,
  Trash2,
  Save,
  HeartPulse,
  Check,
  ExternalLink,
  Download,
  Upload,
  Database,
  Bell,
  Send,
  Repeat,
  FlaskConical,
  Terminal,
  ShieldCheck,
  Smartphone,
  ChevronDown,
  Unplug,
  KeyRound,
  Zap,
} from "lucide-react";
import {
  Card,
  CardHeader,
  Badge,
  Button,
  Input,
  Select,
  Modal,
  PageHeader,
  StatusNotice,
  SegmentedTabs,
  ToggleSwitch,
  Skeleton,
} from "@/components/ui";
import { PrivacyBlur } from "@/components/PrivacyContext";
import { formatEuro, formatDateShort, parseFlexibleNumber } from "@/lib/format";
import { formatAppsScriptSearchQuery } from "@/lib/gmail-query";

interface RecurringRow {
  id: string;
  name: string;
  kind: "INCOME" | "EXPENSE";
  amount: number;
  frequency: string;
  category: string;
  isVariable: boolean;
  activeMonths: string;
  active: boolean;
  notes?: string | null;
}

interface HealthcareRow {
  year: number;
  limit: number;
  used: number;
  pending: number;
  reserved: number;
  monthlyReserveTarget: number;
  dentalLimit: number;
  dentalUsed: number;
  dentalCoveragePct: number;
}

interface SettingsPayload {
  demoMode?: boolean;
  localSingleUserMode: boolean;
  allowedUserEmail: string;
  runtime?: {
    storageEngine: "demo" | "neon" | "postgres" | "sqlite";
    storageLabel: string;
    storageBadge: string;
    encryptionLabel: string;
    isProduction: boolean;
    demoMode?: boolean;
  };
  enableBanking: {
    configured: boolean;
    hasPrivateKey: boolean;
    applicationIdPreview: string | null;
    connected: boolean;
    status: "CONNECTED" | "CONSENT_EXPIRING" | "EXPIRED" | "NOT_LINKED";
    aspspName: string;
    aspspCountry: string;
    maskedIban: string | null;
    accountUid: string | null;
    consentValidUntil: string | null;
    daysUntilExpiry: number | null;
    callbackUrl: string;
    lastSyncedAt: string | null;
    lastError: string | null;
  };
  applePay: {
    enabled: boolean;
    status: "ACTIVE" | "PAUSED";
    webhookUrl: string;
    maskedSecret: string;
    lastTapAt: string | null;
    totalTaps: number;
  };
  gmail: {
    mode?: "oauth" | "apps_script" | "unlinked";
    oauthConfigured: boolean;
    connected: boolean;
    webhookConfigured?: boolean;
    status: string;
    query: string;
    authUrl: string | null;
    lastSyncedAt: string | null;
    lastError: string | null;
    webhookUrl: string;
    maskedWebhookSecret: string;
    webhookLastSyncedAt: string | null;
    webhookTotalReceived: number;
  };
  tradeRepublic: {
    webhookUrl: string;
    maskedSecret: string;
    status: string;
    lastSyncedAt: string | null;
  };
  recurringItems: RecurringRow[];
  healthcareYears: HealthcareRow[];
}

type SettingsTab = "integrations" | "recurring" | "healthcare" | "alerts" | "vault";

function SettingsPageContent() {
  const searchParams = useSearchParams();
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    const param = searchParams.get("tab");
    if (
      param === "integrations" ||
      param === "recurring" ||
      param === "healthcare" ||
      param === "alerts" ||
      param === "vault"
    ) {
      return param;
    }
    return "integrations";
  });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{
    kind: "success" | "error" | "warning" | "info";
    message: string;
  } | null>(null);

  // Enable Banking (ING NL) form state
  const [ebAppId, setEbAppId] = useState("");
  const [ebPrivateKey, setEbPrivateKey] = useState("");
  const [ebPemFileName, setEbPemFileName] = useState("");
  const [ebBusy, setEbBusy] = useState(false);
  const [ebGuideOpen, setEbGuideOpen] = useState(false);

  // Apple Pay Instant Sync state
  const [revealedApSecret, setRevealedApSecret] = useState<string | null>(null);
  const [apBusy, setApBusy] = useState(false);
  const [apGuideOpen, setApGuideOpen] = useState(false);

  // Gmail query & zero-expiry Apps Script webhook
  const [gmailQuery, setGmailQuery] = useState("");
  const [revealedGmailSecret, setRevealedGmailSecret] = useState<string | null>(null);
  const [gmailPushPanelOpen, setGmailPushPanelOpen] = useState(false);
  const [gmailPingBusy, setGmailPingBusy] = useState(false);
  const [appsScriptOpen, setAppsScriptOpen] = useState(
    () => searchParams.get("focus") === "gmail-apps-script"
  );

  // Trade Republic secret reveal / copy
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Recurring Add Modal
  const [addRecOpen, setAddRecOpen] = useState(false);
  const [recName, setRecName] = useState("");
  const [recKind, setRecKind] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [recAmount, setRecAmount] = useState("");
  const [recCategory, setRecCategory] = useState("Subscriptions");
  const [recFrequency, setRecFrequency] = useState<"MONTHLY" | "ANNUAL" | "VARIABLE">(
    "MONTHLY"
  );
  const [recActiveMonths, setRecActiveMonths] = useState("1,2,3,4,5,6,7,8,9,10,11,12");

  // Healthcare edits
  const [hcEdits, setHcEdits] = useState<Record<number, HealthcareRow>>({});

  // Daily Digest & Notifications state
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [notifChannel, setNotifChannel] = useState<"DISCORD" | "TELEGRAM">("DISCORD");
  const [notifDays, setNotifDays] = useState(3);
  const [discordUrl, setDiscordUrl] = useState("");
  const [tgToken, setTgToken] = useState("");
  const [tgChatId, setTgChatId] = useState("");
  const [digestPreview, setDigestPreview] = useState<string | null>(null);
  const [notifConfigured, setNotifConfigured] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const [res, notifRes] = await Promise.all([
        fetch("/api/settings", { cache: "no-store" }),
        fetch("/api/notifications", { cache: "no-store" }),
      ]);
      if (!res.ok) throw new Error("Failed");
      const data = (await res.json()) as SettingsPayload;
      setSettings(data);
      setGmailQuery(data.gmail.query);
      const map: Record<number, HealthcareRow> = {};
      for (const y of data.healthcareYears) {
        map[y.year] = y;
      }
      setHcEdits(map);
      if (notifRes.ok) {
        const nd = await notifRes.json();
        setNotifEnabled(Boolean(nd.enabled));
        setNotifChannel(nd.channel === "TELEGRAM" ? "TELEGRAM" : "DISCORD");
        setNotifDays(nd.remindDaysBefore || 3);
        setNotifConfigured(Boolean(nd.hasDiscordWebhook || nd.hasTelegramConfig));
      }
    } catch {
      setNotice({ kind: "error", message: "Failed to load settings." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (loading || !settings) return;
    const focus = searchParams.get("focus");
    if (!focus) return;
    const cardMap: Record<string, string> = {
      "enable-banking": "card-enable-banking",
      "apple-pay": "card-apple-pay",
      "gmail-apps-script": "card-gmail-scanner",
      "trade-republic": "card-trade-republic",
    };
    if (focus === "gmail-apps-script") {
      setAppsScriptOpen(true);
    }
    const testId = cardMap[focus];
    if (testId) {
      requestAnimationFrame(() => {
        const el = document.querySelector(`[data-testid="${testId}"]`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }, [loading, settings, searchParams]);

  useEffect(() => {
    const ingStatus = searchParams.get("ing");
    const reason = searchParams.get("reason");
    if (ingStatus === "connected") {
      const msg = "ING Checking linked via Enable Banking and synced successfully.";
      setNotice({ kind: "success", message: msg });
      toast.success(msg);
    } else if (ingStatus === "error") {
      const msg = reason
        ? `ING Enable Banking error: ${reason}`
        : "ING Enable Banking authorization did not complete.";
      setNotice({ kind: "error", message: msg });
      toast.error(msg);
    }
  }, [searchParams]);

  async function copyText(key: string, text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard fallback
    }
    setCopiedKey(key);
    toast.success(`Copied ${label}`);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  async function handlePemFileUpload(file: File | null) {
    if (!file) return;
    try {
      const text = await file.text();
      setEbPrivateKey(text);
      setEbPemFileName(file.name);
      toast.success(`Loaded key file "${file.name}"`);
    } catch {
      toast.error("Could not read .pem key file.");
    }
  }

  async function saveEnableBankingCredentials(): Promise<boolean> {
    if (!ebAppId.trim()) {
      toast.error("Enter your Enable Banking Application ID.");
      return false;
    }
    const res = await fetch("/api/integrations/enable-banking/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        applicationId: ebAppId.trim(),
        privateKeyPem: ebPrivateKey.trim() || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Failed to save Enable Banking credentials.");
      setNotice({
        kind: "error",
        message: data.error || "Failed to save Enable Banking credentials.",
      });
      return false;
    }
    setEbPrivateKey("");
    setEbPemFileName("");
    toast.success(data.message);
    await loadSettings();
    return true;
  }

  async function handleSaveEbOnly(e: React.FormEvent) {
    e.preventDefault();
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode — external bank credentials cannot be modified.");
      return;
    }
    setEbBusy(true);
    try {
      const ok = await saveEnableBankingCredentials();
      if (ok) {
        setNotice({
          kind: "success",
          message: "Enable Banking credentials encrypted & saved. Click Connect ING when ready.",
        });
      }
    } finally {
      setEbBusy(false);
    }
  }

  async function handleSaveAndConnectIng() {
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode — ING PSD2 OAuth is simulated.");
      return;
    }
    setEbBusy(true);
    try {
      if (ebAppId.trim() || ebPrivateKey.trim()) {
        const saved = await saveEnableBankingCredentials();
        if (!saved) return;
      }
      const res = await fetch("/api/integrations/enable-banking/connect", {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok && data.authUrl) {
        window.location.href = data.authUrl;
      } else {
        const msg = data.error || "Could not start Enable Banking ING link.";
        toast.warning(msg);
        setNotice({ kind: "warning", message: msg });
      }
    } finally {
      setEbBusy(false);
    }
  }

  async function handleSyncIng() {
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode — use Sync All on Overview for simulated sync.");
      return;
    }
    setEbBusy(true);
    try {
      const res = await fetch("/api/integrations/enable-banking/sync", {
        method: "POST",
      });
      const data = await res.json();
      if (data.ok) toast.success(data.message);
      else toast.warning(data.message || "Enable Banking sync requires an active ING link.");
      setNotice({
        kind: data.ok ? "success" : "warning",
        message: data.message || "ING sync completed.",
      });
      await loadSettings();
    } finally {
      setEbBusy(false);
    }
  }

  async function handleDisconnectIng() {
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode.");
      return;
    }
    setEbBusy(true);
    try {
      const res = await fetch("/api/integrations/enable-banking/disconnect", {
        method: "DELETE",
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || "Disconnected ING session.");
        setNotice({ kind: "info", message: data.message || "Disconnected ING session." });
        await loadSettings();
      } else {
        toast.error(data.error || "Could not disconnect ING.");
      }
    } finally {
      setEbBusy(false);
    }
  }

  async function handleToggleApplePay(nextEnabled: boolean) {
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode.");
      return;
    }
    setApBusy(true);
    try {
      const res = await fetch("/api/integrations/apple-pay/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (res.ok) {
        toast.success(
          nextEnabled
            ? "Apple Pay Instant Sync enabled."
            : "Apple Pay Instant Sync paused."
        );
        await loadSettings();
      } else {
        toast.error("Failed to update Apple Pay state.");
      }
    } finally {
      setApBusy(false);
    }
  }

  async function handleApplePaySecret(action: "reveal" | "regenerate"): Promise<string | null> {
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode — secrets are masked.");
      return null;
    }
    const res = await fetch("/api/integrations/apple-pay/secret", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json();
    if (res.ok && data.secret) {
      setRevealedApSecret(data.secret);
      if (action === "regenerate") {
        toast.success("Generated a new encrypted Apple Pay Bearer secret.");
        await loadSettings();
      }
      return data.secret as string;
    }
    toast.error(data.error || "Could not access Apple Pay secret.");
    return null;
  }

  async function handleSendTestApplePayTap() {
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode.");
      return;
    }
    setApBusy(true);
    try {
      const res = await fetch("/api/integrations/apple-pay/test", {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || "Test Apple Pay tap recorded.");
        setNotice({
          kind: "success",
          message:
            data.message ||
            "Recorded test tap in /transactions as Apple Pay · Pending.",
        });
        await loadSettings();
      } else {
        toast.error(data.error || "Test tap failed.");
      }
    } finally {
      setApBusy(false);
    }
  }

  async function handleSaveGmailQuery(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/sync/gmail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update-query", query: gmailQuery }),
    });
    if (res.ok) {
      toast.success("Gmail scanner query updated.");
      setNotice({ kind: "success", message: "Gmail scanner query updated." });
      loadSettings();
    }
  }

  async function handleGmailSecret(action: "reveal" | "regenerate"): Promise<string | null> {
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode — secrets are masked.");
      return null;
    }
    const res = await fetch("/api/integrations/gmail/secret", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json();
    if (res.ok && data.secret) {
      setRevealedGmailSecret(data.secret);
      if (action === "regenerate") {
        toast.success("Generated a new encrypted Gmail Apps Script Bearer secret.");
        await loadSettings();
      }
      return data.secret as string;
    }
    toast.error(data.error || "Could not access Gmail webhook secret.");
    return null;
  }

  async function handleScanGmail() {
    if (settings?.gmail.mode === "apps_script" && !settings.gmail.connected) {
      setGmailPushPanelOpen(true);
      toast.info("Gmail is active in Google Apps Script (Zero-Expiry Push) mode.");
      return;
    }

    const res = await fetch("/api/sync/gmail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sync" }),
    });
    const data = await res.json();
    if (data.pushMode || data.mode === "apps_script") {
      setGmailPushPanelOpen(true);
      toast.info("Gmail is active in Google Apps Script (Zero-Expiry Push) mode.");
      return;
    }
    if (data.ok) toast.success(data.message);
    else toast.warning(data.message || "Gmail OAuth not connected yet.");
    setNotice({
      kind: data.ok ? "success" : "warning",
      message: data.message || "Gmail scan attempted.",
    });
    loadSettings();
  }

  async function handleGmailTestPing() {
    setGmailPingBusy(true);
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
      window.dispatchEvent(new Event("finpulse:sync-updated"));
      await loadSettings();
    } finally {
      setGmailPingBusy(false);
    }
  }

  async function handleTrSecretAction(action: "reveal-tr-secret" | "regenerate-tr-secret") {
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode — secrets are masked.");
      return;
    }
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json();
    if (res.ok) {
      setRevealedSecret(data.secret);
      if (action === "regenerate-tr-secret") {
        toast.success("Generated a new encrypted Trade Republic webhook secret.");
        setNotice({
          kind: "success",
          message: "Generated a new encrypted Trade Republic webhook secret.",
        });
        loadSettings();
      }
    }
  }

  async function handleUpdateRecurring(item: RecurringRow, patch: Partial<RecurringRow>) {
    const res = await fetch(`/api/recurring/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      toast.success(`Saved recurring item "${item.name}".`);
      loadSettings();
    }
  }

  async function handleDeleteRecurring(id: string) {
    const res = await fetch(`/api/recurring/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Deleted recurring item.");
      loadSettings();
    }
  }

  async function handleCreateRecurring(e: React.FormEvent) {
    e.preventDefault();
    const parsedAmt = parseFlexibleNumber(recAmount);
    if (Number.isNaN(parsedAmt) || parsedAmt < 0) {
      toast.error("Enter a valid euro amount.");
      return;
    }
    const res = await fetch("/api/recurring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: recName,
        kind: recKind,
        amount: parsedAmt,
        category: recCategory,
        frequency: recFrequency,
        isVariable: recFrequency === "VARIABLE",
        activeMonths: recActiveMonths,
      }),
    });
    if (res.ok) {
      setAddRecOpen(false);
      setRecName("");
      setRecAmount("");
      toast.success("Added new recurring item.");
      loadSettings();
    }
  }

  async function handleSaveHealthcare(year: number) {
    const row = hcEdits[year];
    if (!row) return;
    const res = await fetch("/api/healthcare", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        year,
        deductibleLimit: Number(row.limit),
        deductibleUsed: Number(row.used),
        deductibleReserved: Number(row.reserved),
        monthlyReserveTarget: Number(row.monthlyReserveTarget),
        dentalLimit: Number(row.dentalLimit),
        dentalUsed: Number(row.dentalUsed),
        dentalCoveragePct: Number(row.dentalCoveragePct),
      }),
    });
    if (res.ok) {
      toast.success(`Updated ${year} FBTO healthcare config.`);
      loadSettings();
    }
  }

  async function handleRestoreBackup(file: File | null) {
    if (!file) return;
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode.");
      return;
    }
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const res = await fetch("/api/export/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(json),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Invalid backup file.");
        return;
      }
      toast.success(
        `Restored backup (${data.restored.accounts} accounts, ${data.restored.recurringItems} recurring items, ${data.restored.savingsGoals} goals).`
      );
      loadSettings();
    } catch {
      toast.error("Could not parse JSON backup file.");
    }
  }

  async function handleSaveNotifications(e: React.FormEvent) {
    e.preventDefault();
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode.");
      return;
    }
    const res = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save",
        enabled: notifEnabled,
        channel: notifChannel,
        remindDaysBefore: notifDays,
        discordWebhookUrl: discordUrl || undefined,
        telegramBotToken: tgToken || undefined,
        telegramChatId: tgChatId || undefined,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setDiscordUrl("");
      setTgToken("");
      toast.success(data.message);
      loadSettings();
    } else {
      toast.error(data.error || "Failed to save notification settings.");
    }
  }

  async function handlePreviewDigest() {
    const res = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview" }),
    });
    const data = await res.json();
    if (res.ok && data.digest?.text) {
      setDigestPreview(data.digest.text);
      toast.info("Generated live daily digest preview.");
    }
  }

  async function handleSendTestAlert() {
    if (settings?.demoMode) {
      toast.info("Disabled in Demo Mode.");
      return;
    }
    const res = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "test" }),
    });
    const data = await res.json();
    if (data.ok) {
      toast.success(`Sent test digest via ${data.dispatch?.channel}!`);
    } else {
      toast.warning(data.dispatch?.error || "Configure Discord or Telegram credentials first.");
    }
  }

  if (loading || !settings) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-12 w-full max-w-xl" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Integration Setup"
        subtitle="Connectors, recurring cashflow, healthcare & vault"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {settings.runtime && (
              <Badge variant="neutral">
                <Database className="h-3 w-3 text-emerald-400" />
                {settings.runtime.storageBadge}
              </Badge>
            )}
            <Badge variant={settings.demoMode ? "emerald" : settings.localSingleUserMode ? "amber" : "emerald"}>
              <ShieldCheck className="h-3 w-3" />
              {settings.demoMode
                ? "Demo · Synthetic Data"
                : settings.localSingleUserMode
                ? "Local Single-User Mode"
                : `Vault Locked: ${settings.allowedUserEmail}`}
            </Badge>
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

      {settings.demoMode && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-2.5 text-xs text-emerald-200">
          <span className="font-semibold">Demo Mode active:</span> External connectors,
          real secrets, and webhook endpoints are masked and disabled. Interactive edits
          to recurring items, healthcare targets, and Gmail query are simulated in memory.
        </div>
      )}

      {/* Tabbed Settings Navigation */}
      <SegmentedTabs
        ariaLabel="Settings sections"
        layoutId="settings-section-tab"
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          {
            key: "integrations",
            label: "Integrations",
            icon: <Webhook className="h-3.5 w-3.5 text-emerald-400" />,
            testId: "settings-tab-integrations",
          },
          {
            key: "recurring",
            label: "Recurring Cashflow",
            icon: <Repeat className="h-3.5 w-3.5 text-sky-400" />,
            badge: settings.recurringItems.length,
            testId: "settings-tab-recurring",
          },
          {
            key: "healthcare",
            label: "Healthcare & Tax",
            icon: <HeartPulse className="h-3.5 w-3.5 text-rose-400" />,
            testId: "settings-tab-healthcare",
          },
          {
            key: "alerts",
            label: "Alerts & Digests",
            icon: <Bell className="h-3.5 w-3.5 text-amber-400" />,
            testId: "settings-tab-alerts",
          },
          {
            key: "vault",
            label: "Data & Vault",
            icon: <Database className="h-3.5 w-3.5 text-emerald-400" />,
            testId: "settings-tab-vault",
          },
        ]}
      />

      {/* TAB 1: Integrations (2x2 Responsive Obsidian Grid) */}
      {activeTab === "integrations" && (
      <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        {/* 1. ING Checking (Enable Banking PSD2) */}
        <Card data-testid="card-enable-banking">
          <CardHeader
            title="ING Checking (Enable Banking)"
            subtitle="PSD2 Open Banking for ING NL via RS256 JWT"
            action={
              <Badge
                variant={
                  settings.enableBanking.status === "CONNECTED"
                    ? "emerald"
                    : settings.enableBanking.status === "CONSENT_EXPIRING"
                    ? "amber"
                    : settings.enableBanking.status === "EXPIRED"
                    ? "rose"
                    : "neutral"
                }
              >
                <Landmark className="h-3 w-3" />
                {settings.enableBanking.status.replace("_", " ")}
              </Badge>
            }
          />
          <div className="space-y-4 p-5 text-xs">
            {/* Connection & Consent Summary */}
            <div className="space-y-1.5 rounded-xl border border-white/[0.07] bg-[#06070A] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Linked Account</span>
                <span className="font-mono text-[11px] font-medium text-zinc-100">
                  {settings.enableBanking.maskedIban ?? "Not linked yet"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">90-Day PSD2 Consent</span>
                <span
                  className={`font-money font-medium ${
                    settings.enableBanking.status === "EXPIRED"
                      ? "text-rose-400"
                      : settings.enableBanking.status === "CONSENT_EXPIRING"
                      ? "text-amber-300"
                      : "text-zinc-100"
                  }`}
                >
                  {settings.enableBanking.status === "EXPIRED"
                    ? "Expired — renew now"
                    : settings.enableBanking.daysUntilExpiry !== null
                    ? `${settings.enableBanking.daysUntilExpiry} days left`
                    : "Not active"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span>Last synced</span>
                <span className="font-money">
                  {formatDateShort(settings.enableBanking.lastSyncedAt)}
                </span>
              </div>
              {settings.enableBanking.lastError && (
                <p className="pt-1 text-[11px] text-rose-400">
                  {settings.enableBanking.lastError}
                </p>
              )}
            </div>

            {/* Copyable Callback / Redirect URL */}
            <div>
              <label className="mb-1 block text-zinc-400">
                Redirect / Callback URL (register in Enable Banking)
              </label>
              <div className="flex gap-1.5">
                <Input
                  readOnly
                  data-testid="eb-callback-url"
                  value={settings.enableBanking.callbackUrl}
                  className="font-mono text-[11px]"
                />
                <Button
                  variant="secondary"
                  aria-label="Copy Enable Banking callback URL"
                  onClick={() =>
                    copyText(
                      "eb-callback",
                      settings.enableBanking.callbackUrl,
                      "Enable Banking Callback URL"
                    )
                  }
                >
                  {copiedKey === "eb-callback" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>

            {/* Credentials Form */}
            <form
              onSubmit={handleSaveEbOnly}
              autoComplete="off"
              className="space-y-2.5"
            >
              <div>
                <label className="mb-1 block text-zinc-400">Application ID</label>
                <Input
                  name="eb_application_id_field"
                  data-testid="eb-app-id-input"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  spellCheck={false}
                  value={ebAppId}
                  onChange={(e) => setEbAppId(e.target.value)}
                  placeholder={
                    settings.enableBanking.applicationIdPreview
                      ? `Stored: ${settings.enableBanking.applicationIdPreview}`
                      : "e.g. 9f2c8d1a-4b7e-4c2f-a1e0-..."
                  }
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-zinc-400">RSA Private Key (.pem)</label>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/15 hover:text-white">
                    <Upload className="h-3 w-3" />
                    {ebPemFileName ? ebPemFileName : "Upload .pem"}
                    <input
                      type="file"
                      accept=".pem,.key,.txt"
                      data-testid="eb-pem-file-input"
                      onChange={(e) => {
                        handlePemFileUpload(e.target.files?.[0] ?? null);
                        e.currentTarget.value = "";
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>

                {settings.enableBanking.hasPrivateKey && !ebPrivateKey && (
                  <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-1.5 text-[11px] text-emerald-300">
                    <KeyRound className="h-3 w-3 shrink-0" />
                    Private key stored &amp; encrypted (AES-256-GCM) — paste or upload only to replace.
                  </div>
                )}

                <textarea
                  name="eb_private_key_field"
                  data-testid="eb-pem-input"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  spellCheck={false}
                  rows={3}
                  value={ebPrivateKey}
                  onChange={(e) => setEbPrivateKey(e.target.value)}
                  placeholder="Paste your PKCS#8 RSA private key PEM contents here..."
                  className="w-full rounded-xl border border-white/[0.08] bg-[#06070A] px-3 py-2 font-mono text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:border-white/25 focus:outline-none"
                />
              </div>

              {/* Smart Primary / Secondary CTA Row */}
              {settings.enableBanking.connected ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="primary"
                    data-testid="eb-sync-btn"
                    disabled={ebBusy}
                    onClick={handleSyncIng}
                    className="flex-1"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${ebBusy ? "animate-spin" : ""}`} />
                    Sync ING Now
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={ebBusy}
                    onClick={handleSaveAndConnectIng}
                  >
                    Reconnect
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={ebBusy}
                    onClick={handleDisconnectIng}
                    aria-label="Disconnect ING Enable Banking"
                  >
                    <Unplug className="h-3.5 w-3.5 text-zinc-400" />
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <Button
                    type="button"
                    variant="primary"
                    data-testid="eb-connect-btn"
                    disabled={ebBusy}
                    onClick={handleSaveAndConnectIng}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Save &amp; Connect ING
                  </Button>
                  <Button
                    type="submit"
                    variant="secondary"
                    data-testid="eb-save-only-btn"
                    disabled={ebBusy || (!ebAppId.trim() && !ebPrivateKey.trim())}
                  >
                    <Save className="h-3.5 w-3.5" />
                    Encrypt Key Only
                  </Button>
                </div>
              )}
            </form>

            {/* Collapsible Enable Banking Setup Guide */}
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.015]">
              <button
                type="button"
                onClick={() => setEbGuideOpen((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between px-3.5 py-2.5 text-left text-[11px] font-medium text-zinc-300 transition-colors hover:text-white"
              >
                <span>Setup Guide (Enable Banking Free Restricted Mode)</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-zinc-500 transition-transform ${
                    ebGuideOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {ebGuideOpen && (
                <ol className="space-y-1.5 border-t border-white/[0.05] px-3.5 py-3 text-[11px] leading-relaxed text-zinc-400">
                  <li>
                    <span className="font-semibold text-zinc-200">1.</span> Sign in to{" "}
                    <span className="font-mono text-zinc-200">enablebanking.com/cp</span> and
                    create a <span className="text-zinc-200">Restricted</span> application
                    (free for personal accounts).
                  </li>
                  <li>
                    <span className="font-semibold text-zinc-200">2.</span> Add the Callback
                    URL above to <span className="text-zinc-200">Allowed Redirect URLs</span>{" "}
                    and download the generated RSA <code className="text-zinc-200">.pem</code>{" "}
                    private key.
                  </li>
                  <li>
                    <span className="font-semibold text-zinc-200">3.</span> Paste your
                    Application ID, upload or paste the <code className="text-zinc-200">.pem</code>{" "}
                    key above, and click <span className="text-zinc-200">Save &amp; Connect ING</span>{" "}
                    to approve 90-day read-only access in the ING app.
                  </li>
                </ol>
              )}
            </div>
          </div>
        </Card>

        {/* 2. Apple Pay Instant Sync (iOS Shortcuts) */}
        <Card data-testid="card-apple-pay">
          <CardHeader
            title="Apple Pay Instant Sync"
            subtitle="Real-time iOS Shortcuts card taps"
            action={
              <div className="flex items-center gap-2.5">
                <ToggleSwitch
                  checked={settings.applePay.enabled}
                  onChange={handleToggleApplePay}
                  label=""
                  testId="apple-pay-toggle"
                />
                <Badge variant={settings.applePay.enabled ? "emerald" : "neutral"}>
                  <Smartphone className="h-3 w-3" />
                  {settings.applePay.status}
                </Badge>
              </div>
            }
          />
          <div className="space-y-4 p-5 text-xs">
            <div className="space-y-1.5 rounded-xl border border-white/[0.07] bg-[#06070A] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Last Card Tap Received</span>
                <span className="font-money text-zinc-100">
                  {settings.applePay.lastTapAt
                    ? formatDateShort(settings.applePay.lastTapAt)
                    : "No taps yet"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span>Settlement Matching</span>
                <span className="text-zinc-300">
                  Auto-merges with ING sync &amp; CSV (±4 days)
                </span>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-zinc-400">Webhook Endpoint (POST)</label>
              <div className="flex gap-1.5">
                <Input
                  readOnly
                  data-testid="apple-pay-webhook-url"
                  value={settings.applePay.webhookUrl}
                  className="font-mono text-[11px]"
                />
                <Button
                  variant="secondary"
                  aria-label="Copy Apple Pay webhook URL"
                  onClick={() =>
                    copyText(
                      "ap-url",
                      settings.applePay.webhookUrl,
                      "Apple Pay Webhook URL"
                    )
                  }
                >
                  {copiedKey === "ap-url" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-zinc-400">Bearer Secret</label>
              <div className="flex gap-1.5">
                <Input
                  readOnly
                  data-testid="apple-pay-secret-input"
                  value={revealedApSecret ?? settings.applePay.maskedSecret}
                  className="font-mono text-[11px]"
                />
                <Button
                  variant="secondary"
                  aria-label="Reveal Apple Pay secret"
                  onClick={() => handleApplePaySecret("reveal")}
                >
                  <Eye className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="secondary"
                  aria-label="Copy Apple Pay secret"
                  onClick={async () => {
                    const val =
                      revealedApSecret || (await handleApplePaySecret("reveal"));
                    if (val) copyText("ap-secret", val, "Apple Pay Bearer Secret");
                  }}
                >
                  {copiedKey === "ap-secret" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                data-testid="apple-pay-test-btn"
                disabled={apBusy || !settings.applePay.enabled}
                onClick={handleSendTestApplePayTap}
              >
                <Zap className="h-3.5 w-3.5 text-amber-400" />
                Send Test Tap
              </Button>
              <Button
                variant="secondary"
                disabled={apBusy}
                onClick={() => handleApplePaySecret("regenerate")}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Regenerate
              </Button>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-[#06070A] p-3 text-[11px] leading-relaxed text-zinc-400">
              <span className="font-medium text-zinc-200">Zero-Duplicate Reconciliation:</span>{" "}
              Card taps appear instantly on{" "}
              <code className="text-zinc-200">/transactions</code> as{" "}
              <span className="text-amber-300">Apple Pay · Pending</span> and merge
              automatically once ING settles via Enable Banking or CSV import (±4 days).
            </div>

            {/* Collapsible 2-Minute iPhone Setup Accordion */}
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.015]">
              <button
                type="button"
                data-testid="apple-pay-guide-toggle"
                onClick={() => setApGuideOpen((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between px-3.5 py-2.5 text-left text-[11px] font-medium text-zinc-300 transition-colors hover:text-white"
              >
                <span>2-Minute iPhone Setup (iOS Shortcuts Automation)</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-zinc-500 transition-transform ${
                    apGuideOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {apGuideOpen && (
                <div className="space-y-2.5 border-t border-white/[0.05] px-3.5 py-3 text-[11px] leading-relaxed text-zinc-400">
                  <ol className="space-y-1.5">
                    <li>
                      <span className="font-semibold text-zinc-200">1.</span> Open iPhone{" "}
                      <span className="text-zinc-200">Shortcuts → Automation → + → Transaction</span>,
                      pick your ING card, and select{" "}
                      <span className="text-zinc-200">Run Immediately</span>.
                    </li>
                    <li>
                      <span className="font-semibold text-zinc-200">2.</span> Add action{" "}
                      <span className="text-zinc-200">Get Contents of URL</span> with Method{" "}
                      <code className="text-zinc-200">POST</code> and the Webhook URL above.
                    </li>
                    <li>
                      <span className="font-semibold text-zinc-200">3.</span> Add Header{" "}
                      <code className="text-zinc-200">Authorization</code> ={" "}
                      <code className="text-zinc-200">Bearer &lt;secret&gt;</code>{" "}
                      <button
                        type="button"
                        onClick={async () => {
                          const val =
                            revealedApSecret || (await handleApplePaySecret("reveal"));
                          if (val) {
                            copyText("ap-bearer", `Bearer ${val}`, "Authorization header");
                          }
                        }}
                        className="ml-1 inline-flex cursor-pointer items-center gap-1 rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-white/[0.08]"
                      >
                        {copiedKey === "ap-bearer" ? "Copied" : "Copy Header"}
                      </button>
                    </li>
                    <li>
                      <span className="font-semibold text-zinc-200">4.</span> Set Request Body
                      to <span className="text-zinc-200">JSON</span> with keys:
                    </li>
                  </ol>
                  <pre className="overflow-x-auto rounded-lg border border-white/[0.06] bg-[#06070A] p-2.5 font-mono text-[10px] text-zinc-300">{`{
  "merchant": [Shortcut Input → Merchant],
  "amount":   [Shortcut Input → Amount],
  "card":     [Shortcut Input → Card or Pass]
}`}</pre>
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* 3. Gmail Invoice Auto-Scanner (OAuth + Zero-Expiry Google Apps Script) */}
        <Card data-testid="card-gmail-scanner">
          <CardHeader
            title="Gmail Invoice Auto-Scanner"
            subtitle="OAuth or zero-expiry Apps Script forwarder"
            action={
              <Badge
                variant={
                  settings.gmail.connected ||
                  settings.gmail.mode === "apps_script" ||
                  settings.gmail.webhookLastSyncedAt
                    ? "emerald"
                    : "neutral"
                }
              >
                <Mail className="h-3 w-3" />
                {settings.gmail.connected
                  ? "OAUTH LINKED"
                  : settings.gmail.mode === "apps_script" ||
                    settings.gmail.webhookLastSyncedAt
                  ? "APPS SCRIPT"
                  : "STANDBY"}
              </Badge>
            }
          />
          <div className="space-y-4 p-5 text-xs">
            <form onSubmit={handleSaveGmailQuery} autoComplete="off" className="space-y-2.5">
              <label className="block text-zinc-400">Gmail Search Query / Label</label>
              <Input
                name="gmail_query_field"
                autoComplete="off"
                data-testid="settings-gmail-query"
                value={gmailQuery}
                onChange={(e) => setGmailQuery(e.target.value)}
              />
              <Button type="submit" variant="secondary" className="w-full">
                <Save className="h-3.5 w-3.5" />
                Save Search Query
              </Button>
            </form>

            <div className="grid grid-cols-2 gap-2">
              {settings.gmail.authUrl ? (
                <a
                  href={settings.gmail.authUrl}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Connect OAuth
                </a>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => setAppsScriptOpen(true)}
                >
                  Apps Script Setup
                </Button>
              )}
              <Button
                variant={settings.gmail.connected ? "primary" : "secondary"}
                data-testid="settings-gmail-scan-btn"
                onClick={handleScanGmail}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Scan Now
              </Button>
            </div>

            {gmailPushPanelOpen && (
              <div
                data-testid="settings-gmail-push-status"
                className="space-y-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3 text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-emerald-300">
                    Google Apps Script (Zero-Expiry Push)
                  </span>
                  <span className="font-money text-zinc-300">
                    {settings.gmail.webhookLastSyncedAt
                      ? `Last: ${formatDateShort(settings.gmail.webhookLastSyncedAt)}`
                      : "Ready — waiting for next Apps Script trigger"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={gmailPingBusy}
                    onClick={handleGmailTestPing}
                  >
                    {gmailPingBusy ? "Pinging…" : "Send Test Webhook Ping"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setAppsScriptOpen(true)}
                  >
                    Apps Script Setup
                  </Button>
                </div>
              </div>
            )}

            {/* Zero-Expiry Google Apps Script Drawer */}
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.015]">
              <button
                type="button"
                data-testid="gmail-apps-script-toggle"
                onClick={() => setAppsScriptOpen((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between px-3.5 py-2.5 text-left text-[11px] font-medium text-zinc-300 transition-colors hover:text-white"
              >
                <span>Zero-Expiry Google Apps Script Setup (Never Expires)</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-zinc-500 transition-transform ${
                    appsScriptOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {appsScriptOpen && (
                <div className="space-y-3 border-t border-white/[0.05] px-3.5 py-3 text-[11px]">
                  <div>
                    <label className="mb-1 block text-zinc-400">Gmail Webhook URL</label>
                    <div className="flex gap-1.5">
                      <Input
                        readOnly
                        data-testid="gmail-webhook-url"
                        value={settings.gmail.webhookUrl}
                        className="font-mono text-[10px]"
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          copyText("gm-url", settings.gmail.webhookUrl, "Gmail Webhook URL")
                        }
                      >
                        {copiedKey === "gm-url" ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-zinc-400">Bearer Secret</label>
                    <div className="flex gap-1.5">
                      <Input
                        readOnly
                        value={revealedGmailSecret ?? settings.gmail.maskedWebhookSecret}
                        className="font-mono text-[10px]"
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label="Reveal Gmail webhook secret"
                        onClick={() => handleGmailSecret("reveal")}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label="Regenerate Gmail webhook secret"
                        onClick={() => handleGmailSecret("regenerate")}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-zinc-400">Apps Script SEARCH_QUERY Preview</label>
                    <Input
                      readOnly
                      data-testid="apps-script-query-preview"
                      value={formatAppsScriptSearchQuery(gmailQuery)}
                      className="font-mono text-[10px] text-emerald-300"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">
                      Paste into <code className="text-zinc-200">script.google.com</code> + add daily trigger
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      data-testid="copy-apps-script-btn"
                      onClick={async () => {
                        if (settings.demoMode) {
                          toast.info("Disabled in Demo Mode — secret export hidden.");
                          return;
                        }
                        const secretVal =
                          revealedGmailSecret || (await handleGmailSecret("reveal"));
                        if (!secretVal) return;
                        const safeQ = formatAppsScriptSearchQuery(gmailQuery).replace(
                          /"/g,
                          '\\"'
                        );
                        const code = `const FINPULSE_WEBHOOK_URL = "${settings.gmail.webhookUrl}";\nconst FINPULSE_GMAIL_SECRET = "${secretVal}";\nconst SEARCH_QUERY = "${safeQ}";\n\nfunction syncFinPulseInvoices() {\n  const threads = GmailApp.search(SEARCH_QUERY, 0, 20);\n  const props = PropertiesService.getScriptProperties();\n  for (const thread of threads) {\n    for (const msg of thread.getMessages()) {\n      const id = msg.getId();\n      if (props.getProperty("sent_" + id)) continue;\n      const res = UrlFetchApp.fetch(FINPULSE_WEBHOOK_URL, {\n        method: "post",\n        contentType: "application/json",\n        headers: { Authorization: "Bearer " + FINPULSE_GMAIL_SECRET },\n        payload: JSON.stringify({\n          messageId: "gas_" + id,\n          from: msg.getFrom(),\n          subject: msg.getSubject(),\n          date: msg.getDate().toISOString(),\n          snippet: msg.getPlainBody().slice(0, 4000)\n        }),\n        muteHttpExceptions: true\n      });\n      if (res.getResponseCode() >= 200 && res.getResponseCode() < 300) props.setProperty("sent_" + id, "1");\n    }\n  }\n}`;
                        copyText("gm-code", code, "Google Apps Script (Code.gs)");
                      }}
                    >
                      {copiedKey === "gm-code" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Copy Code.gs
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* 4. Trade Republic Live & PC Sync */}
        <Card data-testid="card-trade-republic">
          <CardHeader
            title="Trade Republic Live & PC Sync"
            subtitle="Daily live ETF prices + pytr --v2 holdings sync"
            action={
              <Badge variant="emerald">
                <Webhook className="h-3 w-3" />
                ACTIVE
              </Badge>
            }
          />
          <div className="space-y-3.5 p-5 text-xs">
            <div>
              <label className="mb-1 block text-zinc-400">Webhook Endpoint (POST)</label>
              <div className="flex gap-1.5">
                <Input
                  readOnly
                  value={settings.tradeRepublic.webhookUrl}
                  className="font-mono text-[11px]"
                />
                <Button
                  variant="secondary"
                  aria-label="Copy webhook URL"
                  onClick={() =>
                    copyText("url", settings.tradeRepublic.webhookUrl, "Webhook URL")
                  }
                >
                  {copiedKey === "url" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-zinc-400">TR_SYNC_SECRET</label>
              <div className="flex gap-1.5">
                <Input
                  readOnly
                  value={revealedSecret ?? settings.tradeRepublic.maskedSecret}
                  className="font-mono text-[11px]"
                />
                <Button
                  variant="secondary"
                  aria-label="Reveal Trade Republic secret"
                  onClick={() => handleTrSecretAction("reveal-tr-secret")}
                >
                  <Eye className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="secondary"
                  aria-label="Copy Trade Republic secret"
                  onClick={async () => {
                    if (revealedSecret) {
                      copyText("secret", revealedSecret, "TR_SYNC_SECRET");
                    } else {
                      const res = await fetch("/api/settings", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "reveal-tr-secret" }),
                      });
                      const d = await res.json();
                      if (d.secret) {
                        setRevealedSecret(d.secret);
                        copyText("secret", d.secret, "TR_SYNC_SECRET");
                      }
                    }
                  }}
                >
                  {copiedKey === "secret" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>

            <div className="space-y-1 rounded-xl border border-white/[0.07] bg-[#06070A] p-3 font-mono text-[11px] text-zinc-300">
              <div>python scripts/tr_sync.py --v2</div>
              <div className="text-[10px] text-zinc-500">
                # Schedule weekly: .\scripts\install-tr-task.ps1
              </div>
            </div>

            <Button
              variant="secondary"
              className="w-full"
              onClick={() => handleTrSecretAction("regenerate-tr-secret")}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerate Webhook Secret
            </Button>
          </div>
        </Card>
      </section>
      )}

      {/* TAB 4: Alerts & Digests */}
      {activeTab === "alerts" && (
      <Card>
        <CardHeader
          title="Automated Daily Digest & Bill Alerts"
          subtitle="Vercel Cron (/api/cron/daily-digest @ 07:00 UTC) sends urgent bill reminders, 90-day ING consent alerts & budget warnings"
          action={
            <Badge variant={notifEnabled && notifConfigured ? "emerald" : "neutral"}>
              <Bell className="h-3 w-3" />
              {notifEnabled && notifConfigured ? `${notifChannel} ACTIVE` : "STANDBY"}
            </Badge>
          }
        />
        <div className="space-y-4 p-5 text-xs">
          <form
            onSubmit={handleSaveNotifications}
            autoComplete="off"
            className="grid grid-cols-1 gap-3 md:grid-cols-12"
          >
            <div className="md:col-span-3">
              <label className="mb-1 block text-zinc-400">Alert Channel</label>
              <Select
                value={notifChannel}
                onChange={(e) =>
                  setNotifChannel(e.target.value as "DISCORD" | "TELEGRAM")
                }
              >
                <option value="DISCORD">Discord Webhook</option>
                <option value="TELEGRAM">Telegram Bot</option>
              </Select>
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-zinc-400">Remind Before</label>
              <Select
                value={notifDays}
                onChange={(e) => setNotifDays(Number(e.target.value))}
              >
                <option value={3}>3 days</option>
                <option value={5}>5 days</option>
                <option value={7}>7 days</option>
              </Select>
            </div>
            {notifChannel === "DISCORD" ? (
              <div className="md:col-span-5">
                <label className="mb-1 block text-zinc-400">
                  Discord Webhook URL (AES-256-GCM encrypted)
                </label>
                <Input
                  type="password"
                  name="discord_webhook_field"
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  value={discordUrl}
                  onChange={(e) => setDiscordUrl(e.target.value)}
                  placeholder="https://discord.com/api/webhooks/..."
                />
              </div>
            ) : (
              <>
                <div className="md:col-span-3">
                  <label className="mb-1 block text-zinc-400">Telegram Bot Token</label>
                  <Input
                    type="password"
                    name="telegram_bot_token_field"
                    autoComplete="new-password"
                    data-lpignore="true"
                    value={tgToken}
                    onChange={(e) => setTgToken(e.target.value)}
                    placeholder="123456:ABC-DEF..."
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1 block text-zinc-400">Chat ID</label>
                  <Input
                    name="telegram_chat_id_field"
                    autoComplete="off"
                    value={tgChatId}
                    onChange={(e) => setTgChatId(e.target.value)}
                    placeholder="987654321"
                  />
                </div>
              </>
            )}
            <div className="flex flex-col justify-end gap-2 md:col-span-2">
              <ToggleSwitch
                checked={notifEnabled}
                onChange={setNotifEnabled}
                label="Enabled"
              />
              <Button type="submit" variant="primary" className="w-full">
                Save
              </Button>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              data-testid="preview-digest-btn"
              onClick={handlePreviewDigest}
            >
              <Bell className="h-3.5 w-3.5 text-emerald-400" />
              Preview Daily Digest
            </Button>
            <Button variant="secondary" onClick={handleSendTestAlert}>
              <Send className="h-3.5 w-3.5 text-sky-400" />
              Send Test Alert
            </Button>
          </div>

          {digestPreview && (
            <pre
              data-testid="digest-preview-box"
              className="whitespace-pre-wrap rounded-xl border border-white/[0.07] bg-[#06070A] p-3.5 font-mono text-[11px] leading-relaxed text-zinc-300"
            >
              {digestPreview}
            </pre>
          )}
        </div>
      </Card>
      )}

      {/* TAB 5: Data & Vault (+ Developer Diagnostics) */}
      {activeTab === "vault" && (
      <div className="space-y-6">
      <Card>
        <CardHeader
          title="Data Export & Portable Backups"
          subtitle={`Download your complete ${
            settings.runtime?.storageLabel ?? "FinPulse"
          } vault as structured JSON or export transactions as CSV`}
          action={
            <Badge variant="emerald">
              <Database className="h-3 w-3" />
              {settings.runtime?.storageBadge ?? "Encrypted Vault"}
            </Badge>
          }
        />
        <div className="flex flex-wrap items-center justify-between gap-4 p-5 text-xs">
          <p className="max-w-xl text-zinc-400">
            Your financial data stays 100% private and portable. Export a full JSON snapshot
            (accounts, transactions, invoices, goals, healthcare years, wealth snapshots & rules)
            or a spreadsheet-ready transactions CSV anytime.
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href="/api/export?format=json"
              download
              data-testid="export-json-btn"
              onClick={() => toast.success("Downloading full FinPulse JSON backup...")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#09090B] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(0,0,0,0.45)] transition-colors hover:bg-white"
            >
              <Download className="h-3.5 w-3.5" />
              Export All Data (JSON)
            </a>
            <a
              href="/api/export?format=csv"
              download
              data-testid="export-csv-btn"
              onClick={() => toast.success("Downloading transactions CSV...")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5 text-sky-400" />
              Export Transactions (CSV)
            </a>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800">
              <Upload className="h-3.5 w-3.5 text-emerald-400" />
              Restore JSON Backup
              <input
                type="file"
                accept=".json,application/json"
                data-testid="restore-backup-input"
                onChange={(e) => {
                  handleRestoreBackup(e.target.files?.[0] ?? null);
                  e.currentTarget.value = "";
                }}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </Card>

      {/* Developer & Diagnostics Tools (relocated cleanly out of primary toolbars) */}
      <Card>
        <CardHeader
          title="Developer & Parser Diagnostics"
          subtitle="Test the Dutch invoice regex parser or simulate Trade Republic webhook payloads without cluttering primary views"
          action={<Badge variant="neutral">Diagnostics</Badge>}
        />
        <div className="grid grid-cols-1 gap-4 p-5 text-xs md:grid-cols-2">
          <div className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#080A0F] p-4">
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <FlaskConical className="h-3.5 w-3.5 text-emerald-400" />
                Dutch Email Invoice Parser Simulator
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">
                Paste Infomedics or FBTO email text to test offline regex extraction with zero
                raw email storage.
              </p>
            </div>
            <Link href="/invoices?action=parser">
              <Button size="sm" variant="secondary">
                Launch →
              </Button>
            </Link>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#080A0F] p-4">
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <Terminal className="h-3.5 w-3.5 text-sky-400" />
                Trade Republic Webhook &amp; Sync Tools
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">
                Inspect last webhook delivery, trigger a dry-run sync payload, or view Python
                companion script usage.
              </p>
            </div>
            <Link href="/wealth">
              <Button size="sm" variant="secondary">
                Open Wealth →
              </Button>
            </Link>
          </div>
        </div>
      </Card>
      </div>
      )}

      {/* TAB 3: Healthcare & Tax */}
      {activeTab === "healthcare" && (
      <Card>
        <CardHeader
          title="FBTO Healthcare & Deductible Configuration"
          subtitle="Configure Dutch annual eigen risico limits (2026: €385.00, 2027: €400.00) and dental module cap (€250.00 @ 75%)"
        />
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
          {settings.healthcareYears.map((hc) => {
            const edit = hcEdits[hc.year] ?? hc;
            return (
              <div
                key={hc.year}
                className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#06070A]/80 p-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
                    <HeartPulse className="h-4 w-4 text-rose-400" />
                    Policy Year {hc.year}
                  </span>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => handleSaveHealthcare(hc.year)}
                  >
                    Save {hc.year}
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-zinc-400">Deductible Limit (€)</label>
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={edit.limit}
                      onChange={(e) => {
                        const v = parseFlexibleNumber(e.target.value);
                        setHcEdits((prev) => ({
                          ...prev,
                          [hc.year]: { ...edit, limit: Number.isNaN(v) ? 0 : v },
                        }));
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-zinc-400">Monthly Reserve (€/mo)</label>
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={edit.monthlyReserveTarget}
                      onChange={(e) => {
                        const v = parseFlexibleNumber(e.target.value);
                        setHcEdits((prev) => ({
                          ...prev,
                          [hc.year]: {
                            ...edit,
                            monthlyReserveTarget: Number.isNaN(v) ? 0 : v,
                          },
                        }));
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-zinc-400">Reserved So Far (€)</label>
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={edit.reserved}
                      onChange={(e) => {
                        const v = parseFlexibleNumber(e.target.value);
                        setHcEdits((prev) => ({
                          ...prev,
                          [hc.year]: { ...edit, reserved: Number.isNaN(v) ? 0 : v },
                        }));
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-zinc-400">Dental Cap (€)</label>
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={edit.dentalLimit}
                      onChange={(e) => {
                        const v = parseFlexibleNumber(e.target.value);
                        setHcEdits((prev) => ({
                          ...prev,
                          [hc.year]: { ...edit, dentalLimit: Number.isNaN(v) ? 0 : v },
                        }));
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
      )}

      {/* TAB 2: Recurring Cashflow */}
      {activeTab === "recurring" && (
      <Card className="overflow-hidden">
        <CardHeader
          title="Recurring Income & Fixed Expenses Manager"
          subtitle="Edit amounts (accepts dot or comma decimals, e.g. 168.75), toggle active status, or add items"
          action={
            <Button variant="primary" size="sm" onClick={() => setAddRecOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add Item
            </Button>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#080A0F]/90 text-[11px] uppercase tracking-wider text-zinc-400">
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Monthly Amount (€)</th>
                <th className="px-4 py-3 font-medium">Active</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {settings.recurringItems.map((item) => (
                <tr key={item.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3 font-medium text-zinc-100">
                    <div>{item.name}</div>
                    {item.notes && (
                      <div className="text-[11px] text-zinc-400">{item.notes}</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={item.kind === "INCOME" ? "emerald" : "rose"}>
                      {item.isVariable ? "VARIABLE" : item.kind}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.category}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        defaultValue={item.amount.toFixed(2)}
                        aria-label={`Amount for ${item.name}`}
                        onBlur={(e) => {
                          const nextVal = parseFlexibleNumber(e.target.value);
                          if (!Number.isNaN(nextVal) && nextVal !== item.amount) {
                            handleUpdateRecurring(item, { amount: nextVal });
                          }
                        }}
                        className="font-money w-24 rounded-lg border border-white/10 bg-[#06070A] px-2 py-1 text-right text-zinc-100"
                      />
                      <PrivacyBlur className="font-money text-[11px] text-zinc-500">
                        ({formatEuro(item.amount)})
                      </PrivacyBlur>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={item.active}
                      aria-label={`Toggle ${item.name} active`}
                      onChange={(e) =>
                        handleUpdateRecurring(item, { active: e.target.checked })
                      }
                      className="h-4 w-4 cursor-pointer accent-emerald-500"
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleDeleteRecurring(item.id)}
                      aria-label={`Delete ${item.name}`}
                      className="cursor-pointer rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      )}

      {/* Add Recurring Item Modal */}
      <Modal
        open={addRecOpen}
        onClose={() => setAddRecOpen(false)}
        title="Add Recurring Item"
      >
        <form onSubmit={handleCreateRecurring} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Name</label>
            <Input
              value={recName}
              onChange={(e) => setRecName(e.target.value)}
              placeholder="e.g. NS Flex Dal Voordeel"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Kind</label>
              <Select
                value={recKind}
                onChange={(e) => setRecKind(e.target.value as "INCOME" | "EXPENSE")}
              >
                <option value="EXPENSE">Expense</option>
                <option value="INCOME">Income</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Monthly Amount (€)</label>
              <Input
                type="text"
                inputMode="decimal"
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                placeholder="15.00"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Category</label>
              <Input
                value={recCategory}
                onChange={(e) => setRecCategory(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Frequency</label>
              <Select
                value={recFrequency}
                onChange={(e) =>
                  setRecFrequency(e.target.value as "MONTHLY" | "ANNUAL" | "VARIABLE")
                }
              >
                <option value="MONTHLY">Monthly</option>
                <option value="ANNUAL">Annualized</option>
                <option value="VARIABLE">Variable</option>
              </Select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">
              Active Months (comma-separated 1–12)
            </label>
            <Input
              value={recActiveMonths}
              onChange={(e) => setRecActiveMonths(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setAddRecOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Add Item
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-8 w-52 animate-pulse rounded-xl bg-zinc-900/70" />
          <div className="h-64 animate-pulse rounded-2xl bg-zinc-900/60" />
        </div>
      }
    >
      <SettingsPageContent />
    </Suspense>
  );
}
