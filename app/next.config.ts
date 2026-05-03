import type { NextConfig } from "next";
import fs from "fs";
import path from "path";

function loadRootEnv(): void {
  const envPath = path.resolve(process.cwd(), "..", ".env");
  const ignoredKeys = new Set([
    "PORT",
    "BACKEND_PORT",
    "BACKEND_HOST_PORT",
    "FRONTEND_HOST_PORT",
  ]);

  if (!fs.existsSync(envPath)) {
    return;
  }

  const envFile = fs.readFileSync(envPath, "utf8");

  for (const line of envFile.split(/\r?\n/)) {
    const trimmedLine = line.trim();

    if (!trimmedLine || trimmedLine.startsWith("#")) {
      continue;
    }

    const equalsIndex = trimmedLine.indexOf("=");

    if (equalsIndex === -1) {
      continue;
    }

    const key = trimmedLine.slice(0, equalsIndex).trim();
    if (ignoredKeys.has(key)) {
      continue;
    }

    let value = trimmedLine.slice(equalsIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadRootEnv();

const nextConfig: NextConfig = {
  serverExternalPackages: ['better-sqlite3', 'sqlite-vec'],
};

export default nextConfig;
