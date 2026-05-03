"use client";

import { createContext, useContext } from "react";

interface WizardNavContextValue {
  goNext: () => void;
  goPrev: () => void;
  currentStep: number;
}

export const WizardNavContext = createContext<WizardNavContextValue | null>(null);

export function useWizardNav(): WizardNavContextValue {
  const ctx = useContext(WizardNavContext);
  if (!ctx) throw new Error("useWizardNav must be used within WizardShell");
  return ctx;
}
