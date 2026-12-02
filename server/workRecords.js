import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STAFF_ROSTER, agentLabel } from "./providers/copilotCli.js";
import { escapeHtml } from "./markdown.js";

// 업무 1건마다 work_records/<업무ID>/ 폴더를 만들어 서버를 껐다 켜도 기록이 남게 한다.
//   업무요청_및_직원답변.md · 최종보고서.md · 최종보고서.html
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const workRecordsDir = () => process.env.KIS_WORK_DIR || path.join(rootDir, "work_records");
export const REQUEST_FILE = "업무요청_및_직원답변.md";
export const REPORT_MD_FILE = "최종보고서.md";
export const REPORT_HTML_FILE = "최종보고서.html";

export const safeTaskId = (taskId) => String(taskId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 60) || `KIS-${Date.now()}`;

const staffName = (id) => STAFF_ROSTER.find((s) => s.id === id)?.name || id;
const label = (id) => { const staff = STAFF_ROSTER.find((s) => s.id === id); return staff ? agentLabel(staff) : id; };
// 직원 답변 안의 제목이 문서 구조를 깨지 않도록 두 단계 아래로 내린다.
const demote = (markdown) => String(markdown).replace(/^(#{1,4})(\s)/gm, "$1##$2");
const quote = (text) => String(text).split("\n").map((line) => `> ${line}`).join("\n");

async function recordFolder(taskId) {
  const dir = path.join(workRecordsDir(), safeTaskId(taskId));
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export function buildRequestMarkdown(taskId, eventText, result) {
  const reports = result.staffReports || {};
  const errors = result.errors || [];
  const lines = [
    `# [${safeTaskId(taskId)}] 업무 요청 및 직원 답변`,
    "",
    `- 기록 시각: ${new Date().toISOString()}`,
    result.classification ? `- 업무 유형: ${result.classification.label}` : "",
    result.classification ? `- 대표 결정 질문: ${result.classification.decisionQuestion}` : "",
    `- 답변한 직원: ${Object.keys(reports).map(staffName).join(", ") || "없음"}`,
    errors.length ? `- 미응답·오류: ${errors.map((e) => `${e.agent ? staffName(e.agent) : "서버"}${e.phase ? `(${e.phase})` : ""} — ${e.message}`).join(" / ")}` : "",
    "",
    "## 업무 요청",
    quote(eventText),
    "",
    "## 직원 답변",
    ...Object.keys(reports).flatMap((id) => [`### ${label(id)}`, demote(reports[id].markdown), ""])
  ];
  if (!Object.keys(reports).length) lines.push("(응답한 직원이 없습니다)", "");
  const reviews = (result.discussion || []).filter((entry) => entry.round2?.markdown);
  if (reviews.length) lines.push("## 상호 검토", ...reviews.flatMap((entry) => [`### ${label(entry.agent)}`, demote(entry.round2.markdown), ""]));
  if (result.synthesis?.markdown) lines.push("## 종합금융본부 대안 합성", demote(result.synthesis.markdown), "");
  if ((result.calculations || []).length) lines.push("## 참고 계산", ...result.calculations.map((c) => `- ${c.label}: ${c.value} (계산식: ${c.formula}; 가정: ${c.assumptions})`), "");
  if ((result.guardrailFlags || []).length) lines.push("## 참고 주의사항", ...result.guardrailFlags.map((flag) => `- ${flag}`), "");
  return `${lines.filter((line) => line !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

export async function saveWorkRecord(taskId, eventText, result) {
  const dir = await recordFolder(taskId);
  await fs.writeFile(path.join(dir, REQUEST_FILE), buildRequestMarkdown(taskId, eventText, result), "utf8");
  return dir;
}

export function buildReportHtml(taskId, report, meta = {}) {
  const banner = report.compiled
    ? `<p class="warn"><strong>AI 총괄 매니저 응답 실패 · 직원 답변 취합본</strong> — 정식 보고서가 아닙니다.</p>`
    : "";
  const incomplete = report.incompleteReasons?.length ? `<p class="warn"><strong>미완성 항목:</strong> ${escapeHtml(report.incompleteReasons.join(" · "))}</p>` : "";
  const classification = meta.classification ? `<p class="meta">${escapeHtml(meta.classification.label)} · 대표 결정 질문: ${escapeHtml(meta.classification.decisionQuestion)}</p>` : "";
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escapeHtml(safeTaskId(taskId))} 업무 보고서</title><style>body{font:15px/1.7 system-ui,sans-serif;max-width:920px;margin:40px auto;padding:0 24px;color:#17233b}h1,h2,h3{color:#173b67}h2{border-top:1px solid #dce3ec;padding-top:14px}table{border-collapse:collapse;width:100%;margin:10px 0}td,th{border:1px solid #cbd5e1;padding:8px;text-align:left}th{background:#f1f5f9}blockquote{margin:8px 0;padding:4px 14px;border-left:4px solid #cbd5e1;color:#475569}.meta{color:#53627a}.warn{background:#fff4e5;border:1px solid #f0b36b;padding:10px 14px;border-radius:6px}code{background:#f1f5f9;padding:1px 4px;border-radius:3px}</style></head><body><p class="meta">${escapeHtml(safeTaskId(taskId))} · 작성: ${escapeHtml(new Date().toISOString())}</p>${classification}${banner}${incomplete}${report.html}<p class="meta">AI 초안입니다. 대표 승인 전 외부 발송·사내 시스템 등록 전에 검토하세요.</p></body></html>`;
}

export async function saveFinalReportFiles(taskId, report, meta = {}) {
  const dir = await recordFolder(taskId);
  await fs.writeFile(path.join(dir, REPORT_MD_FILE), `${report.markdown.trim()}\n`, "utf8");
  const htmlPath = path.join(dir, REPORT_HTML_FILE);
  await fs.writeFile(htmlPath, buildReportHtml(taskId, report, meta), "utf8");
  return { dir, htmlPath };
}
