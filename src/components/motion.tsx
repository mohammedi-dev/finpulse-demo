"use client";

import React, { useState, useEffect, useRef } from "react";
import { motion, useReducedMotion, useSpring, useTransform } from "framer-motion";
import confetti from "canvas-confetti";
import { cn, formatEuro } from "@/lib/format";
import { usePrivacy } from "@/components/PrivacyContext";

/**
 * Obsidian Spotlight Card with subtle top-edge specular highlight & cursor-tracking sheen.
 */
export function SpotlightCard({
  className,
  children,
  interactive = false,
  spotlight = false,
  spotlightColor = "rgba(129, 140, 248, 0.08)",
  "data-testid": testId,
}: {
  className?: string;
  children: React.ReactNode;
  interactive?: boolean;
  spotlight?: boolean;
  spotlightColor?: string;
  "data-testid"?: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [hovered, setHovered] = useState(false);
  const spotlightActive = spotlight && !prefersReduced;

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!spotlightActive || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    setPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  }

  return (
    <div
      ref={cardRef}
      data-testid={testId}
      onMouseMove={spotlightActive ? handleMouseMove : undefined}
      onMouseEnter={spotlightActive ? () => setHovered(true) : undefined}
      onMouseLeave={spotlightActive ? () => setHovered(false) : undefined}
      className={cn(
        "obsidian-card relative overflow-hidden rounded-2xl border border-white/[0.06] transition-colors duration-200",
        interactive && "hover:border-white/[0.12]",
        className
      )}
    >
      {spotlightActive && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: hovered ? 1 : 0,
            background: `radial-gradient(420px circle at ${pos.x}px ${pos.y}px, ${spotlightColor}, transparent 68%)`,
          }}
        />
      )}
      <div className="relative z-10">{children}</div>
    </div>
  );
}

function splitEuroParts(value: number, signed = false) {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  const [whole, cents] = formatted.split(".");
  const sign = safe < 0 ? "-" : signed && safe > 0 ? "+" : "";
  return { sign, whole, cents: cents ?? "00" };
}

/**
 * Framer Motion spring-driven animated currency display with dimmed fractional cents
 * (e.g., €2,087 in crisp white + .00 in muted zinc) & full PrivacyMode integration.
 */
export function CurrencyDisplay({
  value,
  signed = false,
  dimCents = true,
  animate = true,
  className,
  centsClassName,
  "data-testid": testId,
}: {
  value: number;
  signed?: boolean;
  dimCents?: boolean;
  animate?: boolean;
  className?: string;
  centsClassName?: string;
  "data-testid"?: string;
}) {
  const { privacyMode } = usePrivacy();
  const prefersReduced = useReducedMotion();
  const effectiveAnimate = animate && !prefersReduced;
  const spring = useSpring(value, {
    stiffness: 380,
    damping: 34,
    mass: 0.45,
    restDelta: 0.01,
  });
  const initializedRef = useRef(value !== 0);
  const wholeText = useTransform(spring, (v) => {
    const p = splitEuroParts(v, signed);
    return `${p.sign}€${p.whole}`;
  });
  const centsText = useTransform(spring, (v) => {
    const p = splitEuroParts(v, signed);
    return `.${p.cents}`;
  });

  useEffect(() => {
    if (!effectiveAnimate) {
      spring.jump(value);
      return;
    }
    if (!initializedRef.current && value !== 0) {
      // Snap cleanly on initial async hydration from 0 -> real balance; glide smoothly on interactive changes
      initializedRef.current = true;
      spring.jump(value);
      return;
    }
    spring.set(value);
  }, [value, effectiveAnimate, spring]);

  const staticParts = splitEuroParts(value, signed);

  return (
    <span
      data-testid={testId}
      data-privacy-blurred={privacyMode ? "true" : "false"}
      className={cn(
        "tabular-nums inline-flex items-baseline tracking-[-0.025em] transition-all duration-200",
        privacyMode && "blur-md select-none",
        className
      )}
    >
      {effectiveAnimate ? (
        <>
          <motion.span>{wholeText}</motion.span>
          <motion.span
            className={cn(
              dimCents && "text-[0.68em] font-medium text-slate-500",
              centsClassName
            )}
          >
            {centsText}
          </motion.span>
        </>
      ) : (
        <>
          <span>
            {staticParts.sign}€{staticParts.whole}
          </span>
          <span
            className={cn(
              dimCents && "text-[0.68em] font-medium text-slate-500",
              centsClassName
            )}
          >
            .{staticParts.cents}
          </span>
        </>
      )}
    </span>
  );
}

/**
 * Animated numeric counter powered by Framer Motion springs (CurrencyDisplay wrapper).
 */
export function AnimatedNumber(props: React.ComponentProps<typeof CurrencyDisplay>) {
  return <CurrencyDisplay {...props} />;
}

/**
 * Backwards-compatible alias for AnimatedNumber / CurrencyDisplay.
 */
export function NumberTicker({
  value,
  signed = false,
  className,
  "data-testid": testId,
}: {
  value: number;
  signed?: boolean;
  className?: string;
  "data-testid"?: string;
}) {
  return (
    <CurrencyDisplay
      value={value}
      signed={signed}
      dimCents
      className={className}
      data-testid={testId}
    />
  );
}

/**
 * Spring-animated minimalist progress bar.
 */
export function SpringProgressBar({
  percent,
  colorClass = "from-emerald-500 to-emerald-400",
  heightClass = "h-1.5",
  shimmer = false,
  className,
}: {
  percent: number;
  colorClass?: string;
  heightClass?: string;
  shimmer?: boolean;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-full bg-white/[0.06]",
        heightClass,
        className
      )}
    >
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={{ type: "spring", stiffness: 160, damping: 24 }}
        className={cn(
          "relative h-full rounded-full bg-gradient-to-r",
          colorClass,
          shimmer && clamped > 5 && "progress-shimmer"
        )}
      />
    </div>
  );
}

export function BentoStagger({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: 0.04 } },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function BentoItem({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 8 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.26, ease: [0.16, 1, 0.3, 1] },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Institutional frosted-glass Recharts tooltip respecting Privacy Mode & tabular-nums.
 */
export function GlassChartTooltip({
  active,
  payload,
  label,
  showTotal = false,
}: {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    payload?: { eventTitle?: string };
  }>;
  label?: string;
  showTotal?: boolean;
}) {
  const { privacyMode } = usePrivacy();
  if (!active || !payload || payload.length === 0) return null;

  const total = payload.reduce((sum, p) => sum + (Number(p.value) || 0), 0);
  const eventTitle = payload[0]?.payload?.eventTitle;

  return (
    <div
      data-testid="glass-chart-tooltip"
      data-privacy-blurred={privacyMode ? "true" : "false"}
      className="min-w-[204px] rounded-xl border border-white/10 bg-[#151A24]/95 p-3 text-xs shadow-2xl backdrop-blur-xl"
    >
      {(label || eventTitle) && (
        <div className="mb-2 border-b border-white/[0.08] pb-1.5">
          {label && (
            <div className="text-[11px] font-medium text-zinc-300">{label}</div>
          )}
          {eventTitle && (
            <div className="mt-0.5 max-w-[220px] truncate text-[10px] text-zinc-400">
              {privacyMode ? "Event masked" : eventTitle}
            </div>
          )}
        </div>
      )}
      <div className="space-y-1.5">
        {payload.map((entry, idx) => {
          const val = Number(entry.value) || 0;
          const pct = showTotal && total > 0 ? Math.round((val / total) * 100) : null;
          return (
            <div key={idx} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2 text-zinc-300">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: entry.color || "#10b981" }}
                />
                {entry.name}
              </span>
              <span
                className={cn(
                  "tabular-nums font-semibold text-zinc-50",
                  privacyMode && "blur-sm select-none"
                )}
              >
                {privacyMode ? "€••••" : formatEuro(val)}
                {pct !== null && !privacyMode && (
                  <span className="ml-1 text-[10px] font-normal text-zinc-400">
                    ({pct}%)
                  </span>
                )}
              </span>
            </div>
          );
        })}
        {showTotal && (
          <div className="mt-1.5 flex items-center justify-between border-t border-white/[0.08] pt-1.5 font-semibold text-zinc-100">
            <span className="text-zinc-400">Total</span>
            <span
              className={cn(
                "tabular-nums text-zinc-50",
                privacyMode && "blur-sm select-none"
              )}
            >
              {privacyMode ? "€••••" : formatEuro(total)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Subtle celebration burst on bill payoff or 100% goal completion.
 */
export function fireCelebrationConfetti() {
  if (typeof window === "undefined") return;
  try {
    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;
    confetti({
      particleCount: 40,
      spread: 56,
      startVelocity: 24,
      origin: { y: 0.74 },
      colors: ["#f8fafc", "#10b981", "#38bdf8", "#fbbf24"],
      disableForReducedMotion: true,
    });
  } catch {
    // ignore canvas errors in headless browsers
  }
}
