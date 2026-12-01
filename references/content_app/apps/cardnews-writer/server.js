import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCardnewsPrompt, TONES } from "./lib/prompts.js";
import { CARD_COUNTS } from "./lib/cardSchema.js";
import { reviewCards } from "./lib/reviewCore.js";
import { config } from "./server/config.js";
import { streamClaude } from "./server/providers/claude.js";
import { streamGemini } from "./server/providers/gemini.js";
import { streamCodexCli } from "./server/providers/codexCli.js";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(rootDir, "public");

export async function handleRequest(req, res) {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (req.method === "POST" && url.pathname === "/api/generate") {
      await handleGenerate(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/review") {
      await handleReview(req, res);
      return;
    }
    if (req.method === "GET") {
      await serveStatic(url.pathname, res);
      return;
    }
    sendJson(res, 405, { error: "method_not_allowed" });
  } catch {
    sendJson(res, 500, { error: "server_error", message: "요청 처리 중 오류가 발생했습니다." });
  }
}

export function createAppServer() {
  return http.createServer(handleRequest);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createAppServer();
  server.listen(config.port, "127.0.0.1", () => {
    console.log(`cardnews-writer listening on http://localhost:${config.port}`);
  });
}

async function handleGenerate(req, res) {
  const body = await readJson(req);
  const topic = String(body.topic || "").trim();
  const cardCount = CARD_COUNTS.includes(Number(body.cardCount)) ? Number(body.cardCount) : 7;
  const tone = TONES.includes(body.tone) ? body.tone : "정보형";
  const model = ["gemini", "codex"].includes(body.model) ? body.model : "claude";
  console.log(`generate request: topic="${topic}", cards=${cardCount}, tone=${tone}, model=${model}`);

  startSse(res);
  if (!topic) {
    writeSse(res, { type: "error", message: "주제를 입력해주세요." });
    res.end();
    return;
  }

  const prompt = buildCardnewsPrompt({ topic, cardCount, tone, brandName: body.brandName, ctaText: body.ctaText });
  try {
    let tokenCount = 0;
    const onToken = (text) => {
      tokenCount += 1;
      writeSse(res, { type: "token", text });
    };
    const usage = model === "codex"
      ? await generateCodexJsonl({ prompt, expectedLines: cardCount + 1, onToken })
      : model === "gemini"
      ? await streamGemini({ prompt, apiKey: body.apiKey, modelId: config.geminiModelId, onToken })
      : await streamClaude({ prompt, apiKey: body.apiKey, modelId: config.claudeModelId, onToken });
    if (tokenCount === 0) {
      writeSse(res, { type: "error", message: "생성 결과가 비어 있습니다. 주제를 바꾸거나 다시 시도해주세요." });
    } else {
      writeSse(res, { type: "done", usage });
    }
  } catch (error) {
    console.error(`generate error: ${error.message}`);
    const known = /API 키|codex|Codex/u.test(error.message || "");
    writeSse(res, { type: "error", message: known ? error.message : "생성 중 오류가 발생했습니다." });
  } finally {
    res.end();
  }
}

// codex exec는 결과를 한 번에 돌려주므로 줄 수를 검증한 뒤 내보낸다. 부족하면 한 번 더 시도(실측: 첫 시도에 plan 1줄만 온 경우 있음).
async function generateCodexJsonl({ prompt, expectedLines, onToken }) {
  const attempts = [
    `${prompt}\n\n반드시 plan 1줄과 card ${expectedLines - 1}줄, 총 ${expectedLines}줄을 빠짐없이 출력한다. 첫 줄만 쓰고 멈추지 않는다.`,
    `${prompt}\n\n중요: 출력은 정확히 ${expectedLines}줄의 JSONL이다. 1번째 줄 type=plan, 2~${expectedLines}번째 줄 type=card(index 1~${expectedLines - 1}). 전부 출력한 뒤 종료한다.`
  ];
  let lastUsage = {};
  let best = "";
  for (const attempt of attempts) {
    let buffer = "";
    lastUsage = await streamCodexCli({ prompt: attempt, onToken: (text) => { buffer += text; } });
    const lines = buffer.split("\n").filter((line) => line.trim().startsWith("{")).length;
    if (lines > best.split("\n").filter((line) => line.trim().startsWith("{")).length) best = buffer;
    if (lines >= expectedLines) break;
    console.warn(`codex jsonl short: ${lines}/${expectedLines} lines, retrying`);
  }
  onToken(best);
  return lastUsage;
}

async function handleReview(req, res) {
  const body = await readJson(req);
  sendJson(res, 200, { checks: reviewCards(body.cards) });
}

async function serveStatic(urlPathname, res) {
  const requestPath = urlPathname === "/" ? "/index.html" : decodeURIComponent(urlPathname);
  const baseDir = requestPath.startsWith("/lib/") ? rootDir : publicDir;
  const fullPath = path.normalize(path.join(baseDir, requestPath));
  if (!fullPath.startsWith(baseDir)) {
    sendJson(res, 403, { error: "forbidden" });
    return;
  }
  try {
    const data = await fs.readFile(fullPath);
    res.writeHead(200, { "content-type": mimeType(fullPath) });
    res.end(data);
  } catch {
    sendJson(res, 404, { error: "not_found" });
  }
}

async function readJson(req) {
  let data = "";
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 1024 * 1024) throw new Error("request_too_large");
  }
  if (!data.trim()) return {};
  return JSON.parse(data);
}

function startSse(res) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive"
  });
}

function writeSse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function mimeType(filePath) {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (filePath.endsWith(".json")) return "application/json; charset=utf-8";
  return "application/octet-stream";
}
