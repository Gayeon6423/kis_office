import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./server/config.js";
import { buildGenerationPrompt, STYLES } from "./lib/prompts.js";
import { buildKeywordReport, reviewMarkdown } from "./lib/seoCore.js";
import { streamClaude } from "./server/providers/claude.js";
import { streamGemini } from "./server/providers/gemini.js";
import { streamCodexCli } from "./server/providers/codexCli.js";
import { fetchSearchAdKeyword } from "./server/providers/naverSearchAd.js";
import { fetchBlogDocCount } from "./server/providers/naverOpenApi.js";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(rootDir, "public");

export async function handleRequest(req, res) {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (req.method === "POST" && url.pathname === "/api/generate") {
      await handleGenerate(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/seo/keyword") {
      await handleKeyword(req, res);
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
  } catch (error) {
    sendJson(res, 500, { error: "server_error", message: "요청 처리 중 오류가 발생했습니다." });
  }
}

export function createAppServer() {
  return http.createServer(handleRequest);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createAppServer();
  server.listen(config.port, "127.0.0.1", () => {
    console.log(`blog-writer listening on http://localhost:${config.port}`);
  });
}

async function handleGenerate(req, res) {
  const body = await readJson(req);
  const keyword = String(body.keyword || "").trim();
  const styleId = STYLES[body.styleId] ? body.styleId : "info";
  const model = ["gemini", "codex"].includes(body.model) ? body.model : "claude";
  const wordCount = Number(body.wordCount || 1500);
  console.log(`generate request: keyword="${keyword}", style=${styleId}, model=${model}`);

  startSse(res);
  if (!keyword) {
    writeSse(res, { type: "error", message: "키워드를 입력해주세요." });
    res.end();
    return;
  }

  const prompt = buildGenerationPrompt({
    keyword,
    styleId,
    wordCount: [800, 1500, 3000].includes(wordCount) ? wordCount : 1500,
    ctaLink: body.ctaLink,
    ctaText: body.ctaText,
    relatedKeywords: Array.isArray(body.relatedKeywords) ? body.relatedKeywords : []
  });

  try {
    let tokenCount = 0;
    const onToken = (text) => {
      tokenCount += 1;
      writeSse(res, { type: "token", text });
    };
    const usage =
      model === "codex"
        ? await streamCodexCli({ prompt, onToken })
        : model === "gemini"
        ? await streamGemini({
            prompt,
            apiKey: body.apiKey || body.geminiApiKey,
            modelId: config.geminiModelId,
            onToken
          })
        : await streamClaude({
            prompt,
            apiKey: body.apiKey || body.claudeApiKey,
            modelId: config.claudeModelId,
            onToken
          });
    // 응답 200이어도 본문 토큰이 0이면(안전 차단·빈 완성) done 대신 오류로 알린다
    if (tokenCount === 0) {
      writeSse(res, { type: "error", message: "생성 결과가 비어 있습니다. 키워드를 바꾸거나 다시 시도해주세요." });
    } else {
      writeSse(res, { type: "done", usage });
    }
  } catch (error) {
    console.error(`generate error: ${error.message}`); // 키·서명은 error.message에 포함되지 않음
    const known = /API 키|codex|Codex/u.test(error.message || "");
    writeSse(res, { type: "error", message: known ? error.message : "생성 중 오류가 발생했습니다." });
  } finally {
    res.end();
  }
}

async function handleKeyword(req, res) {
  const body = await readJson(req);
  const keyword = String(body.keyword || "").trim();
  if (!keyword) {
    sendJson(res, 400, { error: "keyword_required", message: "키워드를 입력해주세요." });
    return;
  }

  const [searchAd, openApi] = await Promise.all([
    fetchSearchAdKeyword(keyword, {
      apiKey: body.naverSearchAdApiKey,
      secret: body.naverSearchAdSecret,
      customerId: body.naverSearchAdCustomerId
    }),
    fetchBlogDocCount(keyword, {
      clientId: body.naverClientId,
      clientSecret: body.naverClientSecret
    })
  ]);

  sendJson(res, 200, buildKeywordReport({
    keyword,
    searchAdData: searchAd.data,
    blogDocCount: openApi.total,
    sources: { searchAd: searchAd.status, openApi: openApi.status }
  }));
}

async function handleReview(req, res) {
  const body = await readJson(req);
  sendJson(res, 200, {
    checks: reviewMarkdown({ markdown: body.markdown || "", keyword: body.keyword || "" })
  });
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
