/**
 * Start a Fine-Tuning job.
 *
 * Uploads training-data.jsonl, starts an OpenAI Fine-Tuning job, polls every
 * 30 seconds until completion, and prints the resulting fine-tuned model ID.
 *
 * Run:
 *   cd app && npx tsx ../scripts/fine-tuning/start-fine-tuning.ts
 *
 * Prerequisites:
 *   OPENAI_API_KEY must be set as an environment variable.
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const requireFromApp = createRequire(new URL("../../app/package.json", import.meta.url));
const dotenv = requireFromApp("dotenv") as typeof import("dotenv");
const OpenAI = (requireFromApp("openai") as typeof import("openai")).default;

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDir, "../../.env") });

const TRAINING_FILE = path.join(__dirname, "training-data.jsonl");
const BASE_MODEL = "gpt-4o-mini-2024-07-18";
const POLL_INTERVAL_MS = 30_000;

async function main() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("Fehler: OPENAI_API_KEY ist nicht gesetzt.");
    process.exit(1);
  }

  const client = new OpenAI({ apiKey });

  // Step 1: Upload the JSONL training file.
  console.log(`Lade Trainingsdaten hoch: ${TRAINING_FILE}`);
  const fileStream = fs.createReadStream(TRAINING_FILE);
  const uploadedFile = await client.files.create({
    file: fileStream,
    purpose: "fine-tune",
  });
  console.log(`Datei hochgeladen. File-ID: ${uploadedFile.id}`);

  // Step 2: Start the Fine-Tuning job.
  console.log(`Starte Fine-Tuning Job (Basis-Modell: ${BASE_MODEL})...`);
  const job = await client.fineTuning.jobs.create({
    training_file: uploadedFile.id,
    model: BASE_MODEL,
  });
  console.log(`Fine-Tuning Job gestartet. Job-ID: ${job.id}`);
  console.log(`Status: ${job.status}`);

  // Step 3: Wait for completion by polling every 30 seconds.
  let currentJob = job;
  while (
    currentJob.status !== "succeeded" &&
    currentJob.status !== "failed" &&
    currentJob.status !== "cancelled"
  ) {
    console.log(
      `Warte ${POLL_INTERVAL_MS / 1000}s... (aktueller Status: ${currentJob.status})`
    );
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

    currentJob = await client.fineTuning.jobs.retrieve(job.id);
    console.log(`Status: ${currentJob.status}`);
  }

  // Step 4: Print the result.
  if (currentJob.status === "succeeded") {
    const modelId = currentJob.fine_tuned_model;
    console.log("\n✅ Fine-Tuning erfolgreich abgeschlossen!");
    console.log(`Fine-Tuned Model-ID: ${modelId}`);
    console.log("\nFüge folgende Zeile zu .env hinzu:\nFINE_TUNED_MODEL_ID=" + modelId);
  } else {
    console.error(`\n❌ Fine-Tuning fehlgeschlagen. Status: ${currentJob.status}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Unerwarteter Fehler:", err);
  process.exit(1);
});
