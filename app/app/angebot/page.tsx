import WizardShell from "./WizardShell";
import CustomerForm from "./CustomerForm";
import ProductSelection from "./ProductSelection";
import CalculationStep from "./CalculationStep";
import TextGenerationStep from "./TextGenerationStep";
import PdfExportStep from "./PdfExportStep";

interface AngebotPageProps {
  searchParams: Promise<{ quoteId?: string }>;
}

export default async function AngebotPage({ searchParams }: AngebotPageProps) {
  const params = await searchParams;
  const initialQuoteId = params.quoteId ? Number(params.quoteId) : undefined;

  return (
    <WizardShell
      initialQuoteId={initialQuoteId}
      steps={[
        { component: <CustomerForm />, hideGlobalNext: true },
        { component: <ProductSelection />, hideGlobalNext: true },
        { component: <CalculationStep />, hideGlobalNext: true },
        { component: <TextGenerationStep />, hideGlobalNext: true },
        { component: <PdfExportStep />, hideGlobalNext: true },
      ]}
    />
  );
}
