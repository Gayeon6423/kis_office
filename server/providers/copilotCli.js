import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);

// GitHub Copilot 기반(Hermes provider: copilot)으로 KIS 오피스 8개 에이전트의 업무 산출물을 만들고,
// 디지털(총괄 매니저)이 그 산출물을 자료로 하나의 통합 업무 보고서를 작성한다.
// 8인분 구조화 JSON 생성은 Copilot 응답 지연이 커서(실측 5~60초+) 넉넉한 타임아웃을 둔다.
export const COPILOT_TIMEOUT_MS = 120_000;

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const staffPromptsPath = path.join(rootDir, "profiles", "staff_prompts.json");

// office/core/events.js의 CANONICAL_STAFF_ORDER와 동일한 8개 에이전트 (id = 소속 코드 = Hermes 프로필명)
export const STAFF_ROSTER = [
  { id: "digital", name: "디지털", role: "총괄 매니저" },
  { id: "ibpf", name: "IB·PF", role: "딜 소싱 매니저" },
  { id: "comprehensive", name: "종합금융본부", role: "투자운용 리드 · 허브" },
  { id: "wholesale", name: "홀세일", role: "기관 조달·세일즈 매니저" },
  { id: "retail", name: "리테일(PB)", role: "리테일 조달 매니저" },
  { id: "risk", name: "심사·리스크관리부", role: "심사·한도 매니저" },
  { id: "legal", name: "법무지원부", role: "법무·컴플라이언스 매니저" },
  { id: "postmgmt", name: "투자·재무관리부", role: "사후관리·재무 매니저" }
];
export const STAFF_ORDER = STAFF_ROSTER.map((s) => s.id);

export const agentLabel = (staff) => `${staff.name} (${staff.role})`;

// 대시보드에서 수정한 시스템 프롬프트(profiles/staff_prompts.json)를 우선 사용하고,
// 없으면 profiles/<id>/SOUL.md 기본 정의서를 사용한다.
export async function loadRoster() {
  let saved = {};
  try {
    saved = JSON.parse(await fs.readFile(staffPromptsPath, "utf8"));
  } catch (_) {}
  return Promise.all(
    STAFF_ROSTER.map(async (base) => {
      const entry = saved[base.id] || {};
      let systemPrompt = typeof entry.systemPrompt === "string" ? entry.systemPrompt.trim() : "";
      if (!systemPrompt) {
        try {
          systemPrompt = (await fs.readFile(path.join(rootDir, "profiles", base.id, "SOUL.md"), "utf8")).trim();
        } catch (_) {}
      }
      return {
        ...base,
        name: entry.name || base.name,
        role: entry.role || base.role,
        systemPrompt
      };
    })
  );
}

export function buildStaffReportsPrompt(eventText, roster) {
  const definitions = roster
    .map((s) => `### ${s.id} — ${agentLabel(s)}\n${s.systemPrompt}`)
    .join("\n\n");
  const skeleton = `{${roster
    .map((s) => `"${s.id}":{"headline":"...","bullets":["...","...","..."]}`)
    .join(",")}}`;
  return [
    `너는 한국투자증권(KIS) AI 가상오피스의 ${roster.length}개 에이전트 팀이다. 아래는 각 에이전트의 역할 정의서(소속·핵심 책임·판단 기준)다.`,
    definitions,
    `대표가 지시한 업무: "${eventText}"`,
    "각 에이전트가 자신의 핵심 책임과 판단 기준에 따라 이 업무에서 실제로 수행한 작업 산출물을 작성하라.",
    "다른 에이전트에게 넘기는 내용(수신자)과 판단 기준에 따라 확인한 사항을 반영하고, 가능하면 구체적인 항목·일정(D-22 등)·수치 가정을 담되 확인되지 않은 수치는 가정임을 밝혀라.",
    `아래 ${roster.length}개 키를 가진 순수 JSON 객체만 출력하라(코드펜스·머리말 금지). 각 값은 {"headline":"한 줄 핵심 요약(한국어)","bullets":["세부 항목 3개, 각 1~2문장"]} 형태다.`,
    "금소법 금지 표현(무조건·원금보장·100%확실)은 쓰지 않는다. AI 산출물은 초안이며 대표 승인 전 외부 발송이나 사내 시스템 등록은 하지 않는다.",
    skeleton
  ].join("\n");
}

export function buildFinalReportPrompt(eventText, staffReports, roster) {
  const manager = roster.find((s) => s.id === "digital") || roster[0];
  const materials = roster
    .filter((s) => staffReports && staffReports[s.id])
    .map((s) => {
      const r = staffReports[s.id];
      return [`[${agentLabel(s)}]`, `- 핵심: ${r.headline}`, ...r.bullets.map((b) => `- ${b}`)].join("\n");
    })
    .join("\n\n");
  const schema =
    '{"title":"보고서 제목","executiveSummary":"경영진 요약 2~3문장","sections":[{"heading":"소제목","paragraphs":["문단"],"bullets":["항목"]}],"actionItems":[{"owner":"담당 에이전트명","task":"해야 할 일","due":"기한 또는 D-day 일정"}]}';
  return [
    `너는 ${agentLabel(manager)}이다. 아래는 너의 역할 정의서다.`,
    manager.systemPrompt,
    `대표가 지시한 업무: "${eventText}"`,
    "아래는 각 에이전트가 이 업무에서 작업한 산출물(근거 자료)이다.",
    materials,
    "이 자료를 종합해 대표에게 올릴 '하나의 통합 업무 보고서'를 작성하라.",
    "에이전트별로 나열하지 말고 주제별(예: 업무 개요·시장 환경, 딜·자산 현황, 조달-운용 전략, 심사·리스크·한도, 법무·컴플라이언스, 사후관리·재무, 일정)로 재구성하고, 서로 이어지는 에이전트들의 내용은 하나의 흐름으로 엮어라. 에이전트 간 상충하거나 확인이 필요한 부분은 명시하라.",
    "sections는 4~6개, 각 section은 paragraphs 1~2개(각 2~3문장)와 bullets 2~4개로 구성하라. actionItems는 3~6개로 담당 에이전트명과 기한(D-day 일정 포함)을 적어라.",
    "금소법 금지 표현(무조건·원금보장·100%확실)은 쓰지 않고, 보고서는 대표 승인 전 초안임을 전제로 작성하라.",
    `아래 형식의 순수 JSON 객체만 출력하라(코드펜스·머리말 금지).\n${schema}`
  ].join("\n");
}

const isText = (v) => typeof v === "string" && v.trim().length > 0;
const textList = (v) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : []);

export function normalizeStaffReports(parsed, ids = STAFF_ORDER) {
  if (!parsed || typeof parsed !== "object") return null;
  const out = {};
  for (const id of ids) {
    const r = parsed[id];
    if (!r || !isText(r.headline)) return null;
    const bullets = textList(r.bullets);
    if (!bullets.length) return null;
    out[id] = { headline: r.headline.trim(), bullets };
  }
  return out;
}

export function normalizeFinalReport(parsed) {
  if (!parsed || typeof parsed !== "object" || !isText(parsed.title) || !isText(parsed.executiveSummary)) return null;
  if (!Array.isArray(parsed.sections)) return null;
  const sections = parsed.sections
    .filter((s) => s && isText(s.heading))
    .map((s) => ({ heading: s.heading.trim(), paragraphs: textList(s.paragraphs), bullets: textList(s.bullets) }))
    .filter((s) => s.paragraphs.length || s.bullets.length);
  if (sections.length < 2) return null;
  const actionItems = (Array.isArray(parsed.actionItems) ? parsed.actionItems : [])
    .filter((a) => a && isText(a.task))
    .map((a) => ({ owner: String(a.owner ?? "").trim(), task: a.task.trim(), due: String(a.due ?? "").trim() }));
  return { title: parsed.title.trim(), executiveSummary: parsed.executiveSummary.trim(), sections, actionItems };
}

// Copilot 라이선스가 있는 GitHub 계정이 git용 활성 계정과 다를 때를 위한 설정.
// KIS_COPILOT_GH_USER=<계정명> 이면 해당 계정의 gh 토큰을 hermes 프로세스에만 GH_TOKEN으로 전달한다(활성 계정은 바꾸지 않음).
async function buildHermesEnv() {
  const env = { ...process.env, HERMES_QUIET: "1" };
  const user = process.env.KIS_COPILOT_GH_USER;
  if (user && !env.GH_TOKEN) {
    try {
      const { stdout } = await execFileAsync("gh", ["auth", "token", "--user", user], { timeout: 10_000 });
      if (stdout.trim()) env.GH_TOKEN = stdout.trim();
    } catch (error) {
      console.error(`[hermes-copilot] gh 토큰 조회 실패(KIS_COPILOT_GH_USER=${user}):`, error.message);
    }
  }
  return env;
}

// hermes를 실행해 JSON 응답을 파싱한다. 실패/타임아웃/형식 오류면 null (호출부가 템플릿으로 대체)
async function runHermes(prompt, { normalize, label, spawnImpl = spawn, timeoutMs = COPILOT_TIMEOUT_MS }) {
  const env = await buildHermesEnv();
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer = null;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    let child;
    try {
      child = spawnImpl("hermes", ["-p", "engineer", "-z", prompt], {
        stdio: ["ignore", "pipe", "pipe"],
        env
      });
    } catch (error) {
      console.error(`[hermes-copilot:${label}] spawn 실패, fallback 사용:`, error.message);
      finish(null);
      return;
    }
    timer = setTimeout(() => {
      console.error(`[hermes-copilot:${label}] 응답 지연(${timeoutMs}ms 초과), fallback 사용`);
      try { child.kill("SIGTERM"); } catch (_) {}
      finish(null);
    }, timeoutMs);

    child.stdout?.setEncoding?.("utf8");
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk ?? "");
    });
    child.stderr?.setEncoding?.("utf8");
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk ?? "");
    });
    child.once("error", (error) => {
      console.error(`[hermes-copilot:${label}] 프로세스 오류, fallback 사용:`, error.message);
      finish(null);
    });
    child.once("close", (code) => {
      const match = stdout.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          const normalized = normalize(JSON.parse(match[0]));
          if (normalized) {
            finish(normalized);
            return;
          }
          console.error(`[hermes-copilot:${label}] 응답 형식 오류(필수 항목 누락), fallback 사용`);
        } catch (error) {
          console.error(`[hermes-copilot:${label}] JSON 파싱 실패, fallback 사용:`, error.message);
        }
      } else {
        const detail = stderr.trim() || stdout.trim();
        console.error(
          `[hermes-copilot:${label}] 유효한 JSON 응답을 받지 못해 fallback 사용 (종료코드=${code})${detail ? `: ${detail.slice(0, 300)}` : ""}`
        );
      }
      finish(null);
    });
  });
}

// 1단계: 선택된 에이전트(기본 8명 전원)가 각자의 역할 정의서에 따라 작성한 업무 산출물
export async function generateStaffReports({ eventText, staffIds, useHermes = false, spawnImpl = spawn, timeoutMs = COPILOT_TIMEOUT_MS }) {
  if (!useHermes) return { source: "template-fallback", staffReports: null };
  const requested = Array.isArray(staffIds) ? STAFF_ORDER.filter((id) => staffIds.includes(id)) : [];
  const ids = requested.length ? requested : STAFF_ORDER;
  const roster = (await loadRoster()).filter((s) => ids.includes(s.id));
  const staffReports = await runHermes(buildStaffReportsPrompt(eventText, roster), {
    normalize: (p) => normalizeStaffReports(p, ids),
    label: "staff-reports",
    spawnImpl,
    timeoutMs
  });
  return staffReports
    ? { source: "hermes-copilot-live", staffReports }
    : { source: "template-fallback", staffReports: null };
}

// 2단계: 디지털(총괄 매니저)이 에이전트 산출물을 자료로 하나의 통합 보고서를 작성
export async function generateFinalReport({ eventText, staffReports, useHermes = false, spawnImpl = spawn, timeoutMs = COPILOT_TIMEOUT_MS }) {
  const ids = STAFF_ORDER.filter((id) => staffReports && staffReports[id]);
  const normalizedInput = ids.length ? normalizeStaffReports(staffReports, ids) : null;
  if (!useHermes || !normalizedInput) return { source: "template-fallback", report: null };
  const roster = await loadRoster();
  const report = await runHermes(buildFinalReportPrompt(eventText, normalizedInput, roster), {
    normalize: normalizeFinalReport,
    label: "final-report",
    spawnImpl,
    timeoutMs
  });
  return report
    ? { source: "hermes-copilot-live", report }
    : { source: "template-fallback", report: null };
}
