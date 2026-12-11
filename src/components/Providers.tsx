"use client";

import React from "react";
import { MotionConfig } from "framer-motion";
import { Toaster } from "sonner";
import { PrivacyProvider } from "@/components/PrivacyContext";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <PrivacyProvider>
        {children}
        <Toaster
          theme="dark"
          richColors
          position="bottom-right"
          toastOptions={{
            className:
              "!bg-[#0E1117]/95 !backdrop-blur-xl !border !border-white/10 !text-zinc-100 !shadow-2xl",
          }}
        />
      </PrivacyProvider>
    </MotionConfig>
  );
}
