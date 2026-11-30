import fs from "node:fs";

loadEnvFile();

export const DEFAULT_PORT = 8787;

export const config = {
  port: Number(process.env.PORT || DEFAULT_PORT),
  claudeModelId: process.env.CLAUDE_MODEL_ID || "claude-sonnet-5",
  geminiModelId: process.env.GEMINI_MODEL_ID || "gemini-2.5-flash",
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || "",
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  naverSearchAdApiKey: process.env.NAVER_SEARCHAD_API_KEY || "",
  naverSearchAdSecret: process.env.NAVER_SEARCHAD_SECRET || "",
  naverSearchAdCustomerId: process.env.NAVER_SEARCHAD_CUSTOMER_ID || "",
  naverClientId: process.env.NAVER_CLIENT_ID || "",
  naverClientSecret: process.env.NAVER_CLIENT_SECRET || ""
};

function loadEnvFile() {
  const envPath = new URL("../.env", import.meta.url);
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/u);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^['"]|['"]$/gu, "");
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}
