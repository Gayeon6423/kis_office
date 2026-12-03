import { spawn } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STAFF_ROSTER, agentLabel } from "./providers/copilotCli.js";
import { markdownToHtml, titleFromMarkdown } from "./markdown.js";

// 업무 1건마다 work_records/<업무ID>/ 폴더를 만들어 서버를 껐다 켜도 기록이 남게 한다.
//   업무요청_및_직원답변.md · 최종보고서.md · 최종보고서.docx
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const workRecordsDir = () => process.env.KIS_WORK_DIR || path.join(rootDir, "work_records");
export const REQUEST_FILE = "업무요청_및_직원답변.md";
export const REPORT_MD_FILE = "최종보고서.md";
export const REPORT_DOCX_FILE = "최종보고서.docx";

export const safeTaskId = (taskId) => String(taskId || "").replace(/[^0-9A-Za-z가-힣_-]/g, "").slice(0, 60) || `KIS-${Date.now()}`;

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
  if (result.synthesis?.markdown) lines.push("## Portfolio Management 대안 합성", demote(result.synthesis.markdown), "");
  if ((result.calculations || []).length) lines.push("## 참고 계산", ...result.calculations.map((c) => `- ${c.label}: ${c.value} (계산식: ${c.formula}; 가정: ${c.assumptions})`), "");
  if ((result.guardrailFlags || []).length) lines.push("## 참고 주의사항", ...result.guardrailFlags.map((flag) => `- ${flag}`), "");
  return `${lines.filter((line) => line !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

export async function saveWorkRecord(taskId, eventText, result) {
  const dir = await recordFolder(taskId);
  await fs.writeFile(path.join(dir, REQUEST_FILE), buildRequestMarkdown(taskId, eventText, result), "utf8");
  return dir;
}

export function reportNotice(report) {
  return [
    report.compiled ? "AI 총괄 매니저 응답 실패 · 직원 답변 취합본입니다. 정식 보고서가 아닙니다." : "",
    report.incompleteReasons?.length ? `미완성 항목: ${report.incompleteReasons.join(" · ")}` : ""
  ].filter(Boolean).join("\n");
}

// Word(.docx)는 python-docx로 만든다(첨부 파일 추출과 같은 .venv Python을 쓴다).
function buildDocx(markdown, docxPath, notice) {
  return new Promise((resolve, reject) => {
    const python = fsSync.existsSync(path.join(rootDir, ".venv", "bin", "python")) ? path.join(rootDir, ".venv", "bin", "python") : "python3";
    const child = spawn(python, [path.join(rootDir, "report_docx.py")], { stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.stdin.on("error", () => {});
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`Word 변환 실패: ${stderr.trim().slice(-300)}`))));
    child.stdin.end(JSON.stringify({ markdown, path: docxPath, notice }));
  });
}

export async function saveFinalReportFiles(taskId, report) {
  const dir = await recordFolder(taskId);
  await fs.writeFile(path.join(dir, REPORT_MD_FILE), `${report.markdown.trim()}\n`, "utf8");
  const docxPath = path.join(dir, REPORT_DOCX_FILE);
  await buildDocx(report.markdown, docxPath, reportNotice(report));
  return { dir, docxPath };
}

export const RECORD_ID = /^[0-9A-Za-z가-힣_-]{1,60}$/;
const readIfExists = async (file) => fs.readFile(file, "utf8").catch(() => "");

async function recordSummary(id) {
  const dir = path.join(workRecordsDir(), id);
  const requestMd = await readIfExists(path.join(dir, REQUEST_FILE));
  const reportMd = await readIfExists(path.join(dir, REPORT_MD_FILE));
  if (!requestMd && !reportMd) return null;
  const quoted = requestMd.match(/^## 업무 요청\n((?:>.*\n?)+)/m);
  const participants = requestMd.match(/^- 답변한 직원: (.+)$/m);
  const stats = await Promise.all([REQUEST_FILE, REPORT_MD_FILE].map((name) => fs.stat(path.join(dir, name)).then((stat) => stat.mtimeMs, () => 0)));
  const hasDocx = await fs.access(path.join(dir, REPORT_DOCX_FILE)).then(() => true, () => false);
  return {
    summary: {
      id,
      title: reportMd ? titleFromMarkdown(reportMd, "") : "",
      instruction: quoted ? quoted[1].trim().split("\n").map((line) => line.replace(/^>\s?/, "")).join("\n").trim() : "",
      participants: participants && participants[1] !== "없음" ? participants[1].split(",").map((name) => name.trim()) : [],
      createdAt: new Date(Math.max(...stats)).toISOString().replace(/\.\d+Z$/, "Z"),
      hasReport: Boolean(reportMd),
      hasDocx
    },
    reportMd,
    requestMd
  };
}

export async function listWorkRecords() {
  let names = [];
  try {
    names = (await fs.readdir(workRecordsDir(), { withFileTypes: true })).filter((entry) => entry.isDirectory() && RECORD_ID.test(entry.name)).map((entry) => entry.name);
  } catch (_) {}
  const records = (await Promise.all(names.map(recordSummary))).filter(Boolean).map((record) => record.summary);
  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function readWorkRecord(id) {
  if (!RECORD_ID.test(String(id))) return null;
  const record = await recordSummary(id);
  if (!record) return null;
  return {
    ...record.summary,
    markdown: record.reportMd,
    html: record.reportMd ? markdownToHtml(record.reportMd) : "",
    requestMarkdown: record.requestMd,
    requestHtml: record.requestMd ? markdownToHtml(record.requestMd) : ""
  };
}
