"use client";

import React, { useEffect, useRef, useState } from "react";
import { X, MoreHorizontal } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { cn } from "@/lib/format";
import { SpotlightCard } from "@/components/motion";

export function Card({
  className,
  children,
  interactive = false,
  spotlight = false,
  "data-testid": testId,
}: {
  className?: string;
  children: React.ReactNode;
  interactive?: boolean;
  spotlight?: boolean;
  "data-testid"?: string;
}) {
  return (
    <SpotlightCard
      className={className}
      interactive={interactive}
      spotlight={spotlight}
      data-testid={testId}
    >
      {children}
    </SpotlightCard>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.05] px-5 py-4",
        className
      )}
    >
      <div className="min-w-0">
        <h2 className="text-[13px] font-semibold tracking-[-0.015em] text-zinc-100">
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

type BadgeVariant = "neutral" | "emerald" | "amber" | "rose" | "sky" | "indigo" | "cyan";

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  neutral: "border-white/[0.08] bg-white/[0.04] text-zinc-300",
  emerald: "border-emerald-500/20 bg-emerald-500/10 text-emerald-400",
  amber: "border-amber-500/20 bg-amber-500/10 text-amber-300",
  rose: "border-rose-500/20 bg-rose-500/10 text-rose-300",
  sky: "border-sky-500/20 bg-sky-500/10 text-sky-300",
  indigo: "border-indigo-500/20 bg-indigo-500/10 text-indigo-300",
  cyan: "border-sky-500/20 bg-sky-500/10 text-sky-300",
};

export function Badge({
  variant = "neutral",
  className,
  children,
}: {
  variant?: BadgeVariant;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        BADGE_CLASSES[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

type ButtonVariant = "primary" | "secondary" | "subtle" | "ghost" | "danger";

const BUTTON_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[#F5F7FA] text-[#090B0F] hover:bg-white font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_1px_2px_rgba(0,0,0,0.5)] active:scale-[0.98]",
  secondary:
    "border border-white/[0.08] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08] hover:border-white/[0.14] hover:text-white active:scale-[0.98]",
  subtle:
    "border border-emerald-500/20 bg-emerald-500/[0.09] text-emerald-300 hover:bg-emerald-500/[0.16] hover:border-emerald-500/35 active:scale-[0.98]",
  ghost:
    "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 active:scale-[0.98]",
  danger:
    "border border-rose-500/20 bg-rose-500/[0.08] text-rose-300 hover:bg-rose-500/[0.15] active:scale-[0.98]",
};

export function Button({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md";
}) {
  return (
    <button
      {...props}
      className={cn(
        "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg transition-all duration-150 focus:outline-none focus-visible:ring-1 focus-visible:ring-white/40 disabled:cursor-not-allowed disabled:opacity-45",
        size === "sm" ? "px-2.5 py-1.5 text-xs font-medium" : "px-3.5 py-2 text-xs font-medium",
        BUTTON_CLASSES[variant],
        className
      )}
    />
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cn(
        "w-full rounded-lg border border-white/[0.08] bg-[#080A0F] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-white/25 focus:outline-none focus:ring-1 focus:ring-white/15",
        className
      )}
    />
  );
}

export function Select({
  className,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cn(
        "finpulse-select w-full cursor-pointer rounded-lg border border-white/[0.08] bg-[#080A0F] px-3 py-2 text-sm text-zinc-100 transition-colors focus:border-white/25 focus:outline-none focus:ring-1 focus:ring-white/15 [&>option]:bg-[#0C0F14] [&>option]:text-zinc-100",
        className
      )}
    />
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "obsidian-card max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-white/[0.1] shadow-[0_24px_64px_rgba(0,0,0,0.8)] backdrop-blur-2xl",
              maxWidth
            )}
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold tracking-[-0.015em] text-zinc-50">
                  {title}
                </h3>
                {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="cursor-pointer rounded-md p-1 text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function SlideDrawer({
  open,
  onClose,
  title,
  subtitle,
  testId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  testId?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            data-testid={testId}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col border-l border-white/[0.1] bg-[#0B0E14]/95 shadow-2xl backdrop-blur-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold tracking-[-0.015em] text-zinc-50">
                  {title}
                </h3>
                {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="cursor-pointer rounded-md p-1 text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("finpulse-skeleton rounded-2xl border border-white/[0.04]", className)}
    />
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-[-0.03em] text-zinc-50 sm:text-2xl">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-xs text-zinc-400 sm:text-[13px]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatusNotice({
  kind = "info",
  message,
  onDismiss,
}: {
  kind?: "info" | "success" | "error" | "warning";
  message: string;
  onDismiss?: () => void;
}) {
  const styles = {
    info: "border-white/[0.09] bg-white/[0.04] text-zinc-200",
    success: "border-emerald-500/20 bg-emerald-500/[0.08] text-emerald-200",
    error: "border-rose-500/25 bg-rose-500/[0.08] text-rose-200",
    warning: "border-amber-500/25 bg-amber-500/[0.08] text-amber-200",
  };
  return (
    <div
      className={cn(
        "mb-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs backdrop-blur-md",
        styles[kind]
      )}
    >
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="cursor-pointer opacity-70 hover:opacity-100"
          aria-label="Dismiss notice"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * Accessible single-row segmented tab bar with Framer Motion spring active pill & arrow-key navigation.
 */
export function SegmentedTabs<T extends string>({
  tabs,
  value,
  onChange,
  layoutId,
  ariaLabel,
  className,
}: {
  tabs: Array<{
    key: T;
    label: string;
    icon?: React.ReactNode;
    badge?: string | number;
    testId?: string;
  }>;
  value: T;
  onChange: (next: T) => void;
  layoutId: string;
  ariaLabel: string;
  className?: string;
}) {
  function handleKeyDown(e: React.KeyboardEvent, idx: number) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      onChange(tabs[(idx + 1) % tabs.length].key);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      onChange(tabs[(idx - 1 + tabs.length) % tabs.length].key);
    } else if (e.key === "Home") {
      e.preventDefault();
      onChange(tabs[0].key);
    } else if (e.key === "End") {
      e.preventDefault();
      onChange(tabs[tabs.length - 1].key);
    }
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-white/[0.06] bg-[#0A0C11] p-1",
        className
      )}
    >
      {tabs.map((tab, idx) => {
        const active = value === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            data-testid={tab.testId}
            onClick={() => onChange(tab.key)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "relative flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30",
              active ? "text-white" : "text-zinc-400 hover:text-zinc-200"
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
                className="absolute inset-0 rounded-lg border border-white/[0.09] bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className="tabular-nums rounded-full bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-zinc-400">
                  {tab.badge}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Accessible spring-animated toggle switch replacing raw HTML checkboxes.
 */
export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  testId,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: React.ReactNode;
  description?: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30",
        checked
          ? "border-white/[0.12] bg-white/[0.04]"
          : "border-white/[0.06] bg-[#080A0F] hover:border-white/[0.1]"
      )}
    >
      <div className="min-w-0">
        <div className="text-xs font-medium text-zinc-100">{label}</div>
        {description && <div className="mt-0.5 text-[11px] text-zinc-400">{description}</div>}
      </div>
      <span
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors",
          checked ? "bg-emerald-500" : "bg-white/[0.1] ring-1 ring-white/[0.06]"
        )}
      >
        <motion.span
          layout
          transition={{ type: "spring", stiffness: 520, damping: 32 }}
          className={cn(
            "h-4 w-4 rounded-full bg-[#F8FAFC] shadow-sm",
            checked ? "translate-x-4" : "translate-x-0"
          )}
        />
      </span>
    </button>
  );
}

/**
 * Clean overflow action menu for secondary / diagnostic actions.
 */
export function DropdownMenu({
  items,
  label = "More actions",
  testId,
}: {
  items: Array<{
    label: string;
    icon?: React.ReactNode;
    onClick: () => void;
    tone?: "default" | "danger";
    testId?: string;
  }>;
  label?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={testId}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-zinc-400 transition-colors hover:border-white/[0.14] hover:bg-white/[0.08] hover:text-zinc-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -4 }}
            transition={{ duration: 0.14 }}
            className="obsidian-card absolute right-0 z-40 mt-1.5 min-w-[200px] overflow-hidden rounded-xl border border-white/[0.1] p-1 shadow-[0_18px_40px_rgba(0,0,0,0.75)] backdrop-blur-2xl"
          >
            {items.map((item, idx) => (
              <button
                key={idx}
                type="button"
                role="menuitem"
                data-testid={item.testId}
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors",
                  item.tone === "danger"
                    ? "text-rose-300 hover:bg-rose-500/12"
                    : "text-zinc-200 hover:bg-white/[0.06]"
                )}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
