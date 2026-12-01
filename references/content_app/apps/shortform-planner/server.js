import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildHooksPrompt, buildStoryboardPrompt } from "./lib/prompts.js";
import { normalizeDuration, normalizePlatform } from "./lib/sceneSchema.js";
import { reviewStoryboard } from "./lib/reviewCore.js";
import { config } from "./server/config.js";
import { streamClaude } from "./server/providers/claude.js";
import { streamCodexCli } from "./server/providers/codexCli.js";
import { streamGemini } from "./server/providers/gemini.js";
import { sceneImageGenerator } from "./server/sceneImages.js";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(rootDir, "public");

export async function handleRequest(req, res, dependencies = {}) {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (req.method === "POST" && url.pathname === "/api/hooks") {
      await handleHooks(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/storyboard") {
      await handleStoryboard(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/review") {
      await handleReview(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/scene-images") {
      await handleSceneImages(req, res, dependencies.sceneImageGenerator || sceneImageGenerator);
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

export function createAppServer(dependencies = {}) {
  return http.createServer((req, res) => handleRequest(req, res, dependencies));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createAppServer();
  server.listen(config.port, "127.0.0.1", () => {
    console.log(`shortform-planner listening on http://localhost:${config.port}`);
  });
}

async function handleHooks(req, res) {
  const body = await readJson(req);
  const request = normalizeGenerationRequest(body);
  console.log(`hooks request: topicLength=${request.topic.length}, platform=${request.platform}, durationSec=${request.durationSec}, model=${request.model}`);
  startSse(res);
  if (!request.topic) {
    writeSse(res, { type: "error", message: "주제를 입력해주세요." });
    res.end();
    return;
  }
  await streamGeneration({
    res,
    request,
    prompt: buildHooksPrompt(request)
  });
}

async function handleStoryboard(req, res) {
  const body = await readJson(req);
  const request = normalizeGenerationRequest(body);
  console.log(`storyboard request: topicLength=${request.topic.length}, platform=${request.platform}, durationSec=${request.durationSec}, model=${request.model}`);
  startSse(res);
  if (!request.topic) {
    writeSse(res, { type: "error", message: "주제를 입력해주세요." });
    res.end();
    return;
  }
  if (!body.hook || typeof body.hook !== "object") {
    writeSse(res, { type: "error", message: "스토리보드에 사용할 훅을 선택해주세요." });
    res.end();
    return;
  }
  await streamGeneration({
    res,
    request,
    prompt: buildStoryboardPrompt({ ...request, hook: body.hook })
  });
}

async function streamGeneration({ res, request, prompt }) {
  try {
    let tokenCount = 0;
    const onToken = (text) => {
      if (!text) return;
      tokenCount += 1;
      writeSse(res, { type: "token", text });
    };
    const usage = request.model === "codex"
      ? await streamCodexCli({ prompt, onToken })
      : request.model === "gemini"
        ? await streamGemini({ prompt, apiKey: request.apiKey, modelId: config.geminiModelId, onToken })
        : await streamClaude({ prompt, apiKey: request.apiKey, modelId: config.claudeModelId, onToken });
    if (tokenCount === 0) {
      writeSse(res, { type: "error", message: "생성 결과가 비어 있습니다. 주제를 바꾸거나 다시 시도해주세요." });
    } else {
      writeSse(res, { type: "done", usage });
    }
  } catch (error) {
    console.error(`generation error: ${error.message}`);
    writeSse(res, { type: "error", message: error.message?.includes("API 키") ? error.message : "생성 중 오류가 발생했습니다." });
  } finally {
    res.end();
  }
}

async function handleReview(req, res) {
  const body = await readJson(req);
  const durationSec = normalizeDuration(body.durationSec);
  const scenes = Array.isArray(body.scenes) ? body.scenes : [];
  sendJson(res, 200, {
    checks: reviewStoryboard({ hook: body.hook || {}, scenes, durationSec }),
    durationSec
  });
}

async function handleSceneImages(req, res, generator) {
  const body = await readJson(req);
  const scenes = Array.isArray(body.scenes) ? body.scenes : [];
  startSse(res);
  try {
    const summary = await generator.generateScenes(scenes, {
      onEvent(payload) {
        writeSse(res, payload);
      }
    });
    writeSse(res, { type: "done", ok: summary.ok, failed: summary.failed });
  } catch (error) {
    const message = error?.code === "CODEX_CLI_NOT_FOUND"
      ? "codex CLI를 찾을 수 없습니다. Codex 설치와 로그인 상태를 확인해주세요."
      : "장면 이미지 생성 요청을 처리하지 못했습니다.";
    writeSse(res, { type: "error", message });
  } finally {
    res.end();
  }
}

function normalizeGenerationRequest(body) {
  return {
    topic: String(body.topic || "").trim(),
    platform: normalizePlatform(body.platform),
    durationSec: normalizeDuration(body.durationSec),
    model: ["claude", "gemini", "codex"].includes(body.model) ? body.model : "claude",
    apiKey: body.apiKey || ""
  };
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
  if (filePath.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}
