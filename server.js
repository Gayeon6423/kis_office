import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateStaffReports, generateFinalReport, normalizeClassification, STAFF_ORDER, STAFF_ROSTER, agentLabel } from "./server/providers/copilotCli.js";

const PORT = Number(process.env.KIS_OFFICE_PORT || 8795);
const rootDir = path.dirname(fileURLToPath(import.meta.url));
const officeDir = path.join(rootDir, "office");
const reportsDir = path.join(rootDir, "reports");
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

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

// 통합 업무 보고서를 HTML 문서로 reports/ 폴더에 저장한다.
async function saveFinalReport(taskId, report, staffIds, missingIds, classification, unselectedIds) {
  await fs.mkdir(reportsDir, { recursive: true });
  const safeId = String(taskId || `KIS-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, "") || `KIS-${Date.now()}`;
  const filePath = path.join(reportsDir, `${safeId}_통합업무보고서.html`);
  const labels = STAFF_ROSTER.filter((s) => staffIds.includes(s.id)).map(agentLabel);
  const missing = STAFF_ROSTER.filter((s) => missingIds.includes(s.id)).map((s) => s.name);
  const unselected = STAFF_ROSTER.filter((s) => unselectedIds.includes(s.id)).map((s) => s.name);
  const sections = report.sections.map((section, index) =>
    `<section><h2>${index + 1}. ${escapeHtml(section.heading)}</h2>${section.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}${section.bullets.length ? `<ul>${section.bullets.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : ""}</section>`
  ).join("");
  const actions = report.actionItems.map((item) => `<tr><td>${escapeHtml(item.owner)}</td><td>${escapeHtml(item.task)}</td><td>${escapeHtml(item.due)}</td></tr>`).join("");
  const calculations = report.calculations?.length
    ? `<h2>검증 계산</h2><table><thead><tr><th>항목</th><th>값</th><th>계산식</th><th>가정</th></tr></thead><tbody>${report.calculations.map((item) => `<tr><td>${escapeHtml(item.label)}</td><td>${escapeHtml(item.value)}</td><td>${escapeHtml(item.formula)}</td><td>${escapeHtml(item.assumptions)}</td></tr>`).join("")}</tbody></table>`
    : "";
  const alternatives = report.alternatives?.length
    ? `<h2>대안 비교 (허브 합성)</h2><p>추천: ${escapeHtml(report.recommended)} — ${escapeHtml(report.recommendationReason)}. 재검토 조건: ${escapeHtml(report.wrongIf)}</p>${report.alternatives.map((item) => `<section><h3>${escapeHtml(item.name)}${item.name === report.recommended ? " · 추천" : ""}</h3><p>${escapeHtml(item.core)}</p><p>부서 입장: ${escapeHtml(item.departmentPositions.map((entry) => `${entry.department}: ${entry.position}`).join(" · "))}</p><ul>${item.numbers.map((number) => `<li>${escapeHtml(`${number.item}: ${number.value} (${number.formula})`)}</li>`).join("")}${item.risks.map((value) => `<li>잔여 위험: ${escapeHtml(value)}</li>`).join("")}${item.mitigations.map((value) => `<li>완화: ${escapeHtml(value)}</li>`).join("")}${item.actions.map((action) => `<li>실행: ${escapeHtml(`${action.owner} · ${action.task} · ${action.due}`)}</li>`).join("")}</ul></section>`).join("")}`
    : "";
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escapeHtml(safeId)} 통합 업무 보고서</title><style>body{font:15px/1.65 system-ui,sans-serif;max-width:980px;margin:40px auto;padding:0 24px;color:#17233b}h1,h2{color:#173b67}section{border-top:1px solid #dce3ec;padding:12px 0}table{border-collapse:collapse;width:100%}td,th{border:1px solid #cbd5e1;padding:8px;text-align:left}.meta{color:#53627a}</style></head><body><h1>[${escapeHtml(safeId)}] ${escapeHtml(report.title)}</h1><p class="meta">작성: ${escapeHtml(new Date().toISOString())} · 참여: ${escapeHtml(labels.join(", "))}</p><p><b>미응답:</b> ${escapeHtml(missing.join(", ") || "없음")}</p><p><b>필요하지만 미선택:</b> ${escapeHtml(unselected.join(", ") || "없음")}</p>${classification ? `<p><b>유형 / 대표 결정 질문:</b> ${escapeHtml(classification.label)} · ${escapeHtml(classification.decisionQuestion)}</p>` : ""}<h2>요약</h2><p>${escapeHtml(report.executiveSummary).replace(/\n/g, "<br>")}</p>${calculations}${alternatives}${sections}<h2>후속 조치</h2><table><thead><tr><th>담당</th><th>내용</th><th>기한</th></tr></thead><tbody>${actions}</tbody></table><p class="meta">AI 초안: 대표 승인과 법무 검수 전 외부 발송·사내 등록 금지.</p></body></html>`;
  await fs.writeFile(filePath, html, "utf8");
  return filePath;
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
      const brief = await generateStaffReports({
        eventText,
        staffIds: body.staffIds,
        financialInputs: body.financialInputs,
        round3: Boolean(body.round3),
        useHermes: Boolean(body.useHermes)
      });
      sendJson(res, 200, {
        taskId: body.taskId || "KIS-LIVE",
        eventText,
        source: brief.source,
        staffReports: brief.staffReports,
        errors: brief.errors,
        discussion: brief.discussion || [],
        round3: brief.round3 || [],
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
      const classification = body.classification == null ? null : normalizeClassification(body.classification);
      if (body.classification != null && !classification) {
        sendJson(res, 400, { error: "invalid_classification", message: "분류 결과가 올바르지 않습니다." });
        return;
      }
      const result = await generateFinalReport({
        eventText,
        staffReports: body.staffReports,
        missingIds,
        unselectedIds,
        classification,
        discussion: Array.isArray(body.discussion) ? body.discussion : [],
        round3: Array.isArray(body.round3) ? body.round3 : [],
        synthesis: body.synthesis || null,
        calculations: Array.isArray(body.calculations) ? body.calculations : [],
        guardrailFlags: Array.isArray(body.guardrailFlags) ? body.guardrailFlags : [],
        useHermes: Boolean(body.useHermes)
      });
      const reportPath = result.report ? await saveFinalReport(body.taskId, result.report, staffIds, missingIds, classification, unselectedIds) : null;
      sendJson(res, 200, {
        taskId: body.taskId || "KIS-LIVE",
        eventText,
        source: result.source,
        report: result.report,
        reportPath,
        errors: result.errors,
        discussion: result.report?.discussion || [],
        synthesis: result.report?.alternatives || []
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
    console.log("  에이전트: 디지털 · IB·PF · 종합금융본부 · 홀세일 · 리테일(PB) · 심사·리스크관리부 · 법무지원부 · 투자·재무관리부");
    console.log("  모델 엔진: GitHub Copilot (Hermes Provider: copilot)");
    console.log("==========================================================");
  });
}
