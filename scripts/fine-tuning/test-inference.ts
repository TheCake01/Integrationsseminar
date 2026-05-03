/**
 * Test the fine-tuned model.
 *
 * Generates an offer text with the fine-tuned model and prints the output to
 * the console.
 *
 * Run:
 *   cd app && npx tsx ../scripts/fine-tuning/test-inference.ts
 *
 * Prerequisites:
 *   OPENAI_API_KEY and FINE_TUNED_MODEL_ID must be set.
 */

import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const requireFromApp = createRequire(new URL("../../app/package.json", import.meta.url));
const dotenv = requireFromApp("dotenv") as typeof import("dotenv");
const OpenAI = (requireFromApp("openai") as typeof import("openai")).default;

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env") });

const SYSTEM_PROMPT = `Du bist ein erfahrener Vertriebsmitarbeiter eines IT-Systemhauses. Deine Aufgabe ist es, professionelle und überzeugende Angebote für Geschäftskunden zu erstellen. Schreibe in einem freundlichen, professionellen Ton auf Deutsch. Betone den konkreten Mehrwert der Produkte für die spezifische Situation des Kunden.`;

// Example input for the test run; it matches the training data format.
const TEST_USER_PROMPT = `Erstelle einen professionellen Angebotstext für folgenden Kunden und folgende Angebotspositionen.

Kundendaten:
- Firma: Mustermann GmbH
- Ansprechpartner: Herr Thomas Mustermann
- Branche: Einzelhandel
- Mitarbeiter: 45

Angebotspositionen:
1. CRM Professional – Menge: 1 – Einzelpreis: 299,00 € – Gesamtpreis: 299,00 €
2. Cloud-Hosting M – Menge: 1 – Einzelpreis: 149,00 € – Gesamtpreis: 149,00 €
3. IT-Beratung (Tagessatz) – Menge: 2 – Einzelpreis: 1.200,00 € – Gesamtpreis: 2.400,00 €

Gesamtbetrag: 2.848,00 €

Der Angebotstext soll ca. 200–300 Wörter umfassen und folgende Elemente enthalten:
- Persönliche Anrede
- Branchenspezifischer Kontext und Herausforderungen
- Mehrwert der einzelnen Produkte
- Gesamtpreis
- Klarer Call-to-Action`;

// Parse and clamp optional float values from environment variables.
function envFloat(name: string, defaultValue: number, low: number, high: number): number {
  const raw = (process.env[name] ?? "").trim();
  if (!raw) return defaultValue;
  const value = Number(raw);
  if (Number.isNaN(value)) return defaultValue;
  return Math.max(low, Math.min(high, value));
}

// Parse and clamp optional integer values from environment variables.
function envInt(name: string, defaultValue: number, low: number, high: number): number {
  const raw = (process.env[name] ?? "").trim();
  if (!raw) return defaultValue;
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value)) return defaultValue;
  return Math.max(low, Math.min(high, value));
}

async function main() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("Fehler: OPENAI_API_KEY ist nicht gesetzt.");
    process.exit(1);
  }

  const modelId = process.env.FINE_TUNED_MODEL_ID;
  if (!modelId) {
    console.error(
      "Fehler: FINE_TUNED_MODEL_ID ist nicht gesetzt.\n" +
        "Starte zuerst start-fine-tuning.ts und trage die Model-ID in .env ein."
    );
    process.exit(1);
  }

  const client = new OpenAI({ apiKey });
  const temperature = envFloat("EVAL_TEMPERATURE", 0.3, 0.0, 1.2);
  const maxTokens = envInt("EVAL_MAX_TOKENS", 800, 200, 2000);

  console.log(`Generiere Angebotstext mit Fine-Tuned Modell: ${modelId}\n`);
  console.log(`Sampling: temperature=${temperature}, max_tokens=${maxTokens}\n`);
  console.log("Eingabe:");
  console.log("--------");
  console.log(TEST_USER_PROMPT);
  console.log("\nGenerierter Angebotstext:");
  console.log("-------------------------");

  const response = await client.chat.completions.create({
    model: modelId,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: TEST_USER_PROMPT },
    ],
    temperature,
    max_tokens: maxTokens,
  });

  const text = response.choices[0]?.message?.content ?? "(Keine Antwort)";
  console.log(text);
  console.log("\n--- Metadaten ---");
  console.log(`Modell: ${response.model}`);
  console.log(`Tokens verbraucht: ${response.usage?.total_tokens ?? "unbekannt"}`);
}

main().catch((err) => {
  console.error("Unerwarteter Fehler:", err);
  process.exit(1);
});
