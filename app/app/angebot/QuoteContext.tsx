"use client";

import React, { createContext, useContext, useState } from "react";

export interface CustomerData {
  companyName: string;
  contactName: string;
  industry: string;
  customerSituation: string;
}

export interface LineItem {
  productId: string;
  quantity: number;
  sellingPrice: number;
}

export interface CalculatedLineItem extends LineItem {
  productName: string;
  lineTotal: number;
  marginPercent: number;
}

export interface CalculationResult {
  lineItems: CalculatedLineItem[];
  totalPrice: number;
  totalMargin: number;
  marginWarning: boolean;
}

export interface QuoteState {
  customerData: CustomerData;
  lineItems: LineItem[];
  calculationResult: CalculationResult | null;
  generatedText: string;
  coverLetterText: string;
  descriptionText: string;
  outroText: string;
}

interface QuoteContextValue {
  quoteState: QuoteState;
  quoteId: number | null;
  setCustomerData: (data: CustomerData) => void;
  setLineItems: (items: LineItem[]) => void;
  setCalculationResult: (result: CalculationResult) => void;
  setGeneratedText: (text: string) => void;
  setGeneratedSections: (
    coverLetter: string,
    description: string,
    outro: string
  ) => void;
  setQuoteId: (id: number) => void;
}

function combineGeneratedText(
  coverLetter: string,
  description: string,
  outro: string
): string {
  const trimmedCoverLetter = coverLetter.trim();
  const trimmedDescription = description.trim();
  const trimmedOutro = outro.trim();
  const parts = [trimmedCoverLetter, trimmedDescription, trimmedOutro].filter(
    Boolean
  );

  return parts.join("\n\n");
}

const initialQuoteState: QuoteState = {
  customerData: {
    companyName: "",
    contactName: "",
    industry: "",
    customerSituation: "",
  },
  lineItems: [],
  calculationResult: null,
  generatedText: "",
  coverLetterText: "",
  descriptionText: "",
  outroText: "",
};

const QuoteContext = createContext<QuoteContextValue | null>(null);

export function QuoteProvider({ children }: { children: React.ReactNode }) {
  const [quoteState, setQuoteState] = useState<QuoteState>(initialQuoteState);
  const [quoteId, setQuoteIdState] = useState<number | null>(null);

  const setCustomerData = (data: CustomerData) =>
    setQuoteState((prev) => ({ ...prev, customerData: data }));

  const setLineItems = (items: LineItem[]) =>
    setQuoteState((prev) => ({ ...prev, lineItems: items }));

  const setCalculationResult = (result: CalculationResult) =>
    setQuoteState((prev) => ({ ...prev, calculationResult: result }));

  // Store the fallback single-text representation and clear the split editor fields.
  const setGeneratedText = (text: string) =>
    setQuoteState((prev) => ({
      ...prev,
      generatedText: text,
      coverLetterText: text,
      descriptionText: "",
      outroText: "",
    }));

  // Keep the split editor state and the combined preview text in sync.
  const setGeneratedSections = (
    coverLetter: string,
    description: string,
    outro: string
  ) =>
    setQuoteState((prev) => ({
      ...prev,
      coverLetterText: coverLetter,
      descriptionText: description,
      outroText: outro,
      generatedText: combineGeneratedText(coverLetter, description, outro),
    }));

  const setQuoteId = (id: number) => setQuoteIdState(id);

  return (
    <QuoteContext.Provider
      value={{
        quoteState,
        quoteId,
        setCustomerData,
        setLineItems,
        setCalculationResult,
        setGeneratedText,
        setGeneratedSections,
        setQuoteId,
      }}
    >
      {children}
    </QuoteContext.Provider>
  );
}

export function useQuote(): QuoteContextValue {
  const ctx = useContext(QuoteContext);
  if (!ctx) throw new Error("useQuote must be used within QuoteProvider");
  return ctx;
}
