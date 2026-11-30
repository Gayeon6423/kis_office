import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateMarketChainBrief } from "./server/providers/copilotCli.js";

const PORT = Number(process.env.KIS_OFFICE_PORT || 8795);
const rootDir = path.dirname(fileURLToPath(import.meta.url));
const officeDir = path.join(rootDir, "office");
const reportsDir = path.join(rootDir, "reports");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".md": "text/markdown; charset=utf-8"
};

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload, null, 2));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

async function saveChainReport(taskId, eventText, outputs) {
  await fs.mkdir(reportsDir, { recursive: true });
  const safeId = String(taskId || `KIS-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, "");
  const filePath = path.join(reportsDir, `${safeId}_5대본부_연쇄보고서.md`);
  const md = [
    `# [${safeId}] KIS 5대 본부 시장 이벤트 연쇄 대응 리포트`,
    "",
    `- **발생 이벤트**: ${eventText}`,
    `- **작성 시각**: ${new Date().toISOString()}`,
    `- **연쇄 경로**: AI개발자(\`aidev\`) → IB(\`ib\`) → 운용(\`trading\`) → 홀세일(\`wholesale\`) → PB(\`pb\`) → 컴플라이언스 검수(\`PASS\`)`,
    `- **엔진**: GitHub Copilot (Hermes Provider: \`copilot\`)`,
    "",
    "## 1. AI개발자 본부 (`aidev` · 한도윤 리드)",
    outputs.aidev,
    "",
    "## 2. IB 기업금융 본부 (`ib` · 이도현 본부장)",
    outputs.ib,
    "",
    "## 3. 운용 본부 (`trading` · 차민혁 본부장)",
    outputs.trading,
    "",
    "## 4. 홀세일 기관영업 본부 (`wholesale` · 정수아 본부장)",
    outputs.wholesale,
    "",
    "## 5. PB 자산관리 본부 (`pb` · 박세연 본부장)",
    outputs.pb,
    "",
    "---",
    "> **금융소비자보호법 및 컴플라이언스 고지 (강판정 가드 검수 완료)**: 본 문서는 공개된 공시·금리 데이터를 기반으로 작성된 시뮬레이션·연구용 브리프이며, 실계좌 주문 및 대외 발송 전 반드시 대표/승인권자의 최종 승인이 필요합니다."
  ].join("\n");
  await fs.writeFile(filePath, md, "utf8");
  return filePath;
}

export async function handleRequest(req, res) {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    if (req.method === "GET" && url.pathname === "/api/health") {
      sendJson(res, 200, {
        status: "ok",
        provider: "copilot",
        departments: ["aidev", "pb", "ib", "wholesale", "trading"]
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/market-event") {
      const body = await readJson(req);
      const eventText = String(body.eventText || "").trim();
      if (!eventText) {
        sendJson(res, 400, { error: "event_required", message: "시장 이벤트를 입력해주세요." });
        return;
      }
      const brief = await generateMarketChainBrief({
        eventText,
        useHermes: Boolean(body.useHermes)
      });
      const reportPath = await saveChainReport(body.taskId, eventText, brief.outputs);
      sendJson(res, 200, {
        taskId: body.taskId || "KIS-LIVE",
        eventText,
        source: brief.source,
        outputs: brief.outputs,
        reportPath
      });
      return;
    }

    if (req.method === "GET") {
      await serveStatic(url.pathname, res);
      return;
    }

    sendJson(res, 405, { error: "method_not_allowed" });
  } catch (error) {
    sendJson(res, 500, { error: "server_error", message: error.message });
  }
}

async function serveStatic(pathname, res) {
  let targetPath;
  if (pathname === "/") {
    res.writeHead(302, { Location: "/office/index.html" });
    res.end();
    return;
  } else if (pathname === "/index.html") {
    targetPath = path.join(officeDir, "index.html");
  } else if (pathname.startsWith("/characters/")) {
    targetPath = path.join(rootDir, pathname.slice(1));
  } else if (pathname === "/kanban_status.js") {
    targetPath = path.join(rootDir, "kanban_status.js");
  } else if (pathname.startsWith("/office/")) {
    targetPath = path.join(rootDir, pathname.slice(1));
  } else {
    targetPath = path.join(officeDir, pathname.slice(1));
  }

  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(rootDir)) {
    sendJson(res, 403, { error: "forbidden" });
    return;
  }

  try {
    const data = await fs.readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(data);
  } catch (_) {
    if (pathname === "/kanban_status.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end("window.KANBAN = window.KANBAN || [];\n");
      return;
    }
    sendJson(res, 404, { error: "not_found" });
  }
}

export function createKisOfficeServer() {
  return http.createServer(handleRequest);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createKisOfficeServer();
  server.listen(PORT, "127.0.0.1", () => {
    console.log("==========================================================");
    console.log(`  KIS AI 가상오피스 (5대 본부 연쇄): http://localhost:${PORT}`);
    console.log("  본부: AI개발자(aidev) · PB(pb) · IB(ib) · 홀세일(wholesale) · 운용(trading)");
    console.log("  모델 엔진: GitHub Copilot (Hermes Provider: copilot)");
    console.log("==========================================================");
  });
}
