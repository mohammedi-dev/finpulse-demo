"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/format";

interface PrivacyContextValue {
  privacyMode: boolean;
  togglePrivacyMode: () => void;
  setPrivacyMode: (val: boolean) => void;
}

const PrivacyContext = createContext<PrivacyContextValue>({
  privacyMode: false,
  togglePrivacyMode: () => {},
  setPrivacyMode: () => {},
});

const STORAGE_KEY = "finpulse:privacy-mode";

export function PrivacyProvider({ children }: { children: React.ReactNode }) {
  const [privacyMode, setPrivacyModeState] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "true") {
        setPrivacyModeState(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const setPrivacyMode = useCallback((val: boolean) => {
    setPrivacyModeState(val);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(val));
    } catch {
      // ignore storage errors
    }
  }, []);

  const togglePrivacyMode = useCallback(() => {
    setPrivacyModeState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      toast.info(next ? "Privacy Mode enabled — balances hidden" : "Privacy Mode disabled", {
        duration: 1800,
      });
      return next;
    });
  }, []);

  // Global H (Hide Balances) & Shift + P shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      const key = e.key.toLowerCase();
      const isHShortcut = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && key === "h";
      const isShiftPShortcut = e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && key === "p";
      if (isHShortcut || isShiftPShortcut) {
        e.preventDefault();
        togglePrivacyMode();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePrivacyMode]);

  return (
    <PrivacyContext.Provider value={{ privacyMode, togglePrivacyMode, setPrivacyMode }}>
      {children}
    </PrivacyContext.Provider>
  );
}

export function usePrivacy() {
  return useContext(PrivacyContext);
}

export function PrivacyBlur({
  children,
  className,
  "data-testid": testId,
}: {
  children: React.ReactNode;
  className?: string;
  "data-testid"?: string;
}) {
  const { privacyMode } = usePrivacy();
  return (
    <span
      data-testid={testId}
      data-privacy-blurred={privacyMode ? "true" : "false"}
      className={cn(
        "inline-block transition-all duration-200",
        privacyMode && "blur-md select-none",
        className
      )}
    >
      {children}
    </span>
  );
}
