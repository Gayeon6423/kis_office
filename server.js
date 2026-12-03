import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { generateStaffReports, generateFinalReport, sanitizeClassification, STAFF_ORDER } from "./server/providers/copilotCli.js";
import { saveWorkRecord, saveFinalReportFiles, REPORT_DOCX_FILE, safeTaskId, workRecordsDir, listWorkRecords, readWorkRecord } from "./server/workRecords.js";

const PORT = Number(process.env.KIS_OFFICE_PORT || 8795);
const rootDir = path.dirname(fileURLToPath(import.meta.url));
const officeDir = path.join(rootDir, "office");
const staffPromptsPath = path.join(rootDir, "profiles", "staff_prompts.json");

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

function progressResponse(res, enabled) {
  if (!enabled) return { onProgress: null, finish: (payload) => sendJson(res, 200, payload) };
  res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
  const write = (value) => { if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(value)}\n`); };
  return {
    onProgress: write,
    finish: (payload) => { write({ type: "result", data: payload }); if (!res.destroyed) res.end(); }
  };
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 9 * 1024 * 1024) throw new Error("요청 크기가 9MB를 초과합니다.");
  }
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

function extractAttachments(files) {
  return new Promise((resolve, reject) => {
    const python = path.join(rootDir, ".venv", "bin", "python");
    const child = spawn(python, [path.join(rootDir, "attachment_text.py")], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill(), 120000);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.stdin.on("error", () => {});
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const result = JSON.parse(stdout);
        if (code !== 0 || result.error) reject(new Error(result.error || stderr || "첨부 파일 처리에 실패했습니다."));
        else resolve(result.attachments);
      } catch (error) {
        reject(new Error(`첨부 파일 처리 실패: ${stderr || error.message}`));
      }
    });
    child.stdin.end(JSON.stringify(files));
  });
}

export async function handleRequest(req, res) {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    if (req.method === "GET" && url.pathname === "/api/health") {
      sendJson(res, 200, {
        status: "ok",
        provider: "copilot",
        departments: STAFF_ORDER
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/staff") {
      try {
        const raw = await fs.readFile(staffPromptsPath, "utf8");
        sendJson(res, 200, { staff: JSON.parse(raw) });
      } catch (_) {
        sendJson(res, 200, { staff: {} });
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/extract-attachments") {
      const body = await readJson(req);
      try {
        sendJson(res, 200, { attachments: await extractAttachments(body.files) });
      } catch (error) {
        sendJson(res, 400, { error: "attachment_error", message: error.message });
      }
      return;
    }

    const promptMatch = url.pathname.match(/^\/api\/staff\/([a-z0-9_]+)\/prompt$/i);
    if (req.method === "PUT" && promptMatch) {
      const staffId = promptMatch[1];
      const body = await readJson(req);
      let all = {};
      try {
        all = JSON.parse(await fs.readFile(staffPromptsPath, "utf8"));
      } catch (_) {}
      all[staffId] = {
        ...(all[staffId] || {}),
        id: staffId,
        name: body.name || all[staffId]?.name || staffId,
        dept: body.dept || all[staffId]?.dept || staffId,
        role: body.role || all[staffId]?.role || "",
        systemPrompt: body.systemPrompt || ""
      };
      await fs.writeFile(staffPromptsPath, JSON.stringify(all, null, 2), "utf8");
      // Hermes Desktop 프로필(~/.hermes/profiles/<staffId>/SOUL.md) 및 로컬 profiles/<staffId>/SOUL.md 실시간 동기화
      if (body.systemPrompt) {
        const hermesSoul = path.join(process.env.HERMES_HOME || path.join(os.homedir(), ".hermes"), "profiles", staffId, "SOUL.md");
        const repoSoul = path.join(rootDir, "profiles", staffId, "SOUL.md");
        await fs.writeFile(hermesSoul, `${body.systemPrompt.trim()}\n`, "utf8").catch(() => {});
        await fs.writeFile(repoSoul, `${body.systemPrompt.trim()}\n`, "utf8").catch(() => {});
      }
      sendJson(res, 200, { status: "saved", staff: all[staffId] });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/market-event") {
      const body = await readJson(req);
      const eventText = String(body.eventText || "").trim();
      if (!eventText) {
        sendJson(res, 400, { error: "event_required", message: "시장 이벤트를 입력해주세요." });
        return;
      }
      const stream = progressResponse(res, body.streamProgress === true);
      const brief = await generateStaffReports({
        eventText,
        staffIds: body.staffIds,
        financialInputs: body.financialInputs,
        useHermes: Boolean(body.useHermes),
        onProgress: stream.onProgress
      });
      const taskId = body.taskId || "KIS-LIVE";
      const errors = [...(brief.errors || [])];
      let recordDir = null;
      if (Object.keys(brief.staffReports || {}).length) {
        try {
          recordDir = await saveWorkRecord(taskId, eventText, brief);
        } catch (error) {
          errors.push({ agent: null, code: "record_error", message: `업무 기록 저장 실패: ${error.message}` });
        }
      }
      stream.finish({
        taskId,
        eventText,
        source: brief.source,
        staffReports: brief.staffReports,
        errors,
        notes: brief.notes || [],
        recordDir,
        discussion: brief.discussion || [],
        synthesis: brief.synthesis || null,
        calculations: brief.calculations || [],
        guardrailFlags: brief.guardrailFlags || [],
        ...(brief.classification ? {
          classification: brief.classification,
          workflowStages: brief.workflowStages,
          plannedStaffIds: brief.plannedStaffIds,
          excludedStaffIds: brief.excludedStaffIds,
          unselectedStaffIds: brief.unselectedStaffIds,
          limitExcludedStaffIds: brief.limitExcludedStaffIds || []
        } : {})
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/final-report") {
      const body = await readJson(req);
      const eventText = String(body.eventText || "").trim();
      if (!eventText || !body.staffReports || typeof body.staffReports !== "object") {
        sendJson(res, 400, { error: "input_required", message: "업무 지시와 에이전트 산출물(staffReports)이 필요합니다." });
        return;
      }
      const staffIds = STAFF_ORDER.filter((id) => body.staffReports[id]);
      const missingIds = Array.isArray(body.missingStaffIds) ? STAFF_ORDER.filter((id) => body.missingStaffIds.includes(id) && !staffIds.includes(id)) : [];
      const unselectedIds = Array.isArray(body.unselectedStaffIds) ? STAFF_ORDER.filter((id) => body.unselectedStaffIds.includes(id) && !staffIds.includes(id) && !missingIds.includes(id)) : [];
      const classification = body.classification == null ? null : sanitizeClassification(body.classification);
      if (body.classification != null && !classification) {
        sendJson(res, 400, { error: "invalid_classification", message: "분류 결과가 올바르지 않습니다." });
        return;
      }
      const stream = progressResponse(res, body.streamProgress === true);
      const result = await generateFinalReport({
        eventText,
        staffReports: body.staffReports,
        missingIds,
        unselectedIds,
        classification,
        discussion: Array.isArray(body.discussion) ? body.discussion : [],
        synthesis: body.synthesis && typeof body.synthesis === "object" ? body.synthesis : null,
        calculations: Array.isArray(body.calculations) ? body.calculations : [],
        guardrailFlags: Array.isArray(body.guardrailFlags) ? body.guardrailFlags : [],
        incompletePhases: Array.isArray(body.incompletePhases) ? body.incompletePhases.filter((item) => item && STAFF_ORDER.includes(item.agent) && ["round2", "synthesis"].includes(item.phase)) : [],
        useHermes: Boolean(body.useHermes),
        onProgress: stream.onProgress
      });
      const taskId = body.taskId || "KIS-LIVE";
      const errors = [...result.errors];
      let saved = null;
      if (result.report) {
        try {
          saved = await saveFinalReportFiles(taskId, result.report);
        } catch (error) {
          errors.push({ agent: null, code: "record_error", message: `보고서 저장 실패: ${error.message}` });
        }
      }
      stream.finish({
        taskId,
        eventText,
        source: result.source,
        report: result.report,
        reportPath: saved?.docxPath || null,
        recordDir: saved?.dir || null,
        errors,
        discussion: []
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/records") {
      sendJson(res, 200, { records: await listWorkRecords() });
      return;
    }
    const recordMatch = url.pathname.match(/^\/api\/records\/([^/]+)$/);
    if (req.method === "GET" && recordMatch) {
      const record = await readWorkRecord(decodeURIComponent(recordMatch[1]));
      if (record) sendJson(res, 200, record);
      else sendJson(res, 404, { error: "not_found", message: "저장된 업무 기록이 없습니다." });
      return;
    }

    const reportMatch = url.pathname.match(/^\/api\/report\/([^/]+)\.docx$/);
    if (req.method === "GET" && reportMatch) {
      try {
        const data = await fs.readFile(path.join(workRecordsDir(), safeTaskId(decodeURIComponent(reportMatch[1])), REPORT_DOCX_FILE));
        res.writeHead(200, { "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Length": data.length });
        res.end(data);
      } catch (_) {
        sendJson(res, 404, { error: "not_found", message: "저장된 Word 보고서가 없습니다. 서버가 재시작되면 기록이 사라질 수 있습니다." });
      }
      return;
    }

    if (req.method === "GET") {
      await serveStatic(url.pathname, res);
      return;
    }

    sendJson(res, 405, { error: "method_not_allowed" });
  } catch (error) {
    if (res.headersSent) {
      if (!res.destroyed && !res.writableEnded) res.end(`${JSON.stringify({ type: "result", data: { source: "error", errors: [{ message: error.message }] } })}\n`);
    } else sendJson(res, 500, { error: "server_error", message: error.message });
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
  } else if (/^\/profiles\/[a-z0-9_]+\/SOUL\.md$/i.test(pathname)) {
    // 대시보드의 '기본값 복원'이 사용하는 에이전트 기본 역할 정의서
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
    console.log(`  KIS AI 가상오피스 (8개 에이전트): http://localhost:${PORT}`);
    console.log("  에이전트: AI 총괄 매니저 · IB·PF · Portfolio Management · 홀세일 · 리테일(PB) · 리스크관리본부 · 법무지원부 · 상품부");
    console.log("  모델 엔진: GitHub Copilot (Hermes Provider: copilot)");
    console.log("  업무 기록 폴더: work_records/");
    console.log("==========================================================");
  });
}
