import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { calculateFinance, validateFinanceInputs } from "../financeTools.js";

const execFileAsync = promisify(execFile);

// GitHub Copilot 기반(Hermes provider: copilot)으로 KIS 오피스 8개 에이전트의 업무 산출물을 만들고,
// 디지털(총괄 매니저)이 그 산출물을 자료로 하나의 통합 업무 보고서를 작성한다.
// 8인분 구조화 JSON 생성은 Copilot 응답 지연이 커서(실측 5~60초+) 넉넉한 타임아웃을 둔다.
export const COPILOT_TIMEOUT_MS = 120_000;

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const staffPromptsPath = path.join(rootDir, "profiles", "staff_prompts.json");
export const WORKFLOWS = JSON.parse(await fs.readFile(path.join(rootDir, "profiles", "workflows.json"), "utf8"));
export const WORKFLOW_SETTINGS = JSON.parse(await fs.readFile(path.join(rootDir, "profiles", "workflow_settings.json"), "utf8"));
const IMMUTABLE_GUARDRAILS = [
  "RMSC 승인 전 기표·집행 금지",
  "정보교류 차단 및 고객정보 비식별화 우선",
  "법무지원부 검수 전 외부 발송 금지"
];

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

// 에이전트 한 명에게 보내는 업무 요청. 역할 정의·판단 기준은 그 에이전트의 Hermes 프로필(SOUL.md)이 담고 있으므로
// 프롬프트에는 넣지 않는다 → 헤르메스 데스크탑에서 같은 봇에게 같은 요청을 보낸 것과 동일하게 동작한다.
export function buildClassificationPrompt(eventText) {
  const categories = Object.entries(WORKFLOWS).map(([id, workflow]) => `${id}: ${workflow.label}`).join(", ");
  return [
    "너는 디지털 총괄 매니저다. 대표 지시의 주된 목적을 분류하고 대표가 결정해야 할 질문을 물음표로 끝나는 한 문장으로 정의하라.",
    "안전 또는 규정 위반이 의심되면 guardrail_concern을 선택하라. 지시만으로 판단하고 사실을 만들어내지 마라.",
    `유형: ${categories}`,
    `대표 지시: ${eventText}`,
    '순수 JSON 객체만 출력하라: {"category":"유형 코드", "decisionQuestion":"대표의 최종 결정 질문 한 문장"}'
  ].join("\n");
}

export function normalizeClassification(parsed) {
  if (!parsed || typeof parsed.category !== "string" || !Object.hasOwn(WORKFLOWS, parsed.category)) return null;
  const question = parsed.decisionQuestion;
  if (typeof question !== "string" || !question.trim() || question.trim().length > 250 || /[\r\n!！。]|(?<!\d)\.|\.(?!\d)/.test(question) || (question.match(/[?？]/g) || []).length !== 1 || !/[?？]$/.test(question.trim())) return null;
  return { category: parsed.category, label: WORKFLOWS[parsed.category].label, decisionQuestion: question.trim() };
}

export function buildStaffReportPrompt(eventText, staff, roster, classification = null, calculations = []) {
  const teammates = roster
    .filter((s) => s.id !== staff.id)
    .map((s) => agentLabel(s))
    .join(", ");
  const fundingCriteria = classification?.category === "funding_rates" ? {
    wholesale: "타사 금리·CP·은행채 등 대체 조달비용을 비교하라. 입력에 비교 수치가 없으면 출처·기준일 확인 필요로 표시하고 수치를 만들지 않는다.",
    retail: "기존 고객의 특판 전환 잠식과 실제 순증 조달액을 따져라. 분리된 집계 데이터가 없으면 계산하지 말고 확인 항목으로 둔다.",
    comprehensive: "공격형·방어형 대안의 조달비용 증가분과 운용 스프레드를 계산 결과로 비교하라. 계산이 없는 값은 미확인으로 둔다.",
    risk: "발행어음 한도 여유와 만기 집중·유동성 스트레스를 확인하라. 내부 한도·만기 데이터가 없으면 확보 전 판단 보류로 명시한다.",
    legal: "발행어음의 예금자보호 비대상 고지, 확정·보장 표현, 비교 광고 문구를 점검하라."
  }[staff.id] : "";
  return [
    `대표가 지시한 업무: "${eventText}"`,
    classification ? `대표의 최종 결정 질문: ${classification.decisionQuestion}` : "",
    `너는 ${agentLabel(staff)}이다. 너의 역할 정의서(SOUL.md)의 핵심 책임과 판단 기준에 따라 이 업무에서 네가 실제로 수행한 작업 산출물을 작성하라.`,
    `함께 일하는 에이전트: ${teammates}. 다른 에이전트에게 넘기는 내용(수신자)과 판단 기준에 따라 확인한 사항을 반영하고, 가능하면 구체적인 항목·일정(D-22 등)·수치 가정을 담되 확인되지 않은 수치는 가정임을 밝혀라.`,
    `검증 가능한 계산 결과(숫자를 직접 만들거나 수정하지 마라): ${JSON.stringify(calculations)}`,
    "지시문에 명시된 숫자는 정확히 인용하되, 그 외 시장·고객·딜 데이터는 조회하거나 추정한 것처럼 만들지 마라.",
    fundingCriteria,
    `절대 우선 가드레일(토론으로 변경 불가): ${IMMUTABLE_GUARDRAILS.join("; ")}`,
    '아래 형식의 순수 JSON 객체 하나만 출력하라(코드펜스·머리말 금지): {"agent":"부서명","position":"찬성/조건부 찬성/반대/보류 포함 결론 1~2문장","analysis":["근거 3~5개"],"numbers":[{"항목":"","값":"","계산식":"","가정":""}],"risks":["부서 관점 리스크와 크기"],"proposal":"구체적 해결책과 창의적 대안","requests":[{"to":"부서명","ask":"요청"}],"assumptions":["지시에 없어 가정한 점"],"guardrail_flags":["차단 필요 사항"]}',
    "numbers에는 위 검증 계산 결과만 그대로 인용하고, 결과가 없는 지표를 추산하거나 지어내지 마라. 계산 불가 사유는 assumptions에 쓴다.",
    "실제 조사나 시스템 조회를 했다고 주장하지 말고, 근거가 없는 수치는 가정·미확인으로 표시한다.",
    "금소법 금지 표현(무조건·원금보장·100%확실)은 쓰지 않는다. AI 산출물은 초안이며 대표 승인 전 외부 발송이나 사내 시스템 등록은 하지 않는다."
  ].join("\n");
}

export function normalizeRound1(parsed, staff, calculations = []) {
  const analysis = textList(parsed?.analysis);
  const risks = textList(parsed?.risks);
  if (!parsed || typeof parsed !== "object" || !isText(parsed.position) ||
      !/(찬성|반대|보류)/.test(parsed.position) || analysis.length < 3 || analysis.length > 5 ||
      risks.length < 1 || !isText(parsed.proposal) ||
      !Array.isArray(parsed.requests) || !Array.isArray(parsed.assumptions) || !Array.isArray(parsed.guardrail_flags)) return null;
  const position = parsed.position.trim();
  const verdict = ["조건부 찬성", "찬성", "반대", "보류"].find((item) => position.includes(item));
  if (!verdict) return null;
  return {
    agent: staff.name, position, verdict, analysis, numbers: calculations,
    risks, proposal: parsed.proposal.trim(),
    requests: parsed.requests.filter((item) => item && isText(item.to) && isText(item.ask)).map((item) => ({ to: item.to.trim(), ask: item.ask.trim() })),
    assumptions: textList(parsed.assumptions),
    guardrail_flags: textList(parsed.guardrail_flags),
    headline: `${staff.name}: ${position}`,
    bullets: [...analysis, parsed.proposal.trim()]
  };
}

export function normalizeRound2(parsed, staff) {
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.rebuttals) ||
      !Array.isArray(parsed.answers) || !isText(parsed.revised_position) ||
      typeof parsed.changed !== "boolean") return null;
  const rebuttals = parsed.rebuttals.filter((x) => x && isText(x.target) && isText(x.point) && isText(x.reason));
  if (!rebuttals.length) return null;
  return {
    agent: staff.name,
    rebuttals,
    answers: parsed.answers.filter((x) => x && isText(x.from) && isText(x.answer)),
    revised_position: parsed.revised_position.trim(),
    changed: parsed.changed,
    unresolved_issues: textList(parsed.unresolved_issues)
  };
}

export function buildRound2Prompt(eventText, question, staff, judgments) {
  return [
    `대표 지시: ${eventText}`,
    `대표 결정 질문: ${question}`,
    `너는 ${agentLabel(staff)}이며 Round 1에서 ${judgments[staff.id]?.position || "판단 기록 없음"}라고 판단했다.`,
    `참여 부서의 Round 1 판단(JSON): ${JSON.stringify(judgments)}`,
    `절대 우선 가드레일(다른 부서가 반박해도 유지): ${IMMUTABLE_GUARDRAILS.join("; ")}`,
    "충돌하는 판단에 근거로 반박하고 다른 부서 requests에 답한 뒤 자기 결론 유지/수정 여부와 이유를 쓰라. 최소 1건의 실질적 검증·반박을 제시하되 허위 쟁점을 만들지 마라. 답을 보지 못한 부서의 의견을 만들지 마라.",
    '순수 JSON: {"agent":"부서명","rebuttals":[{"target":"부서명","point":"반박점","reason":"근거"}],"answers":[{"from":"요청 부서","answer":"답변"}],"revised_position":"최종 입장과 이유","changed":false,"unresolved_issues":["아직 합의되지 않은 쟁점만"]}'
  ].join("\n");
}

export function normalizeAlternatives(parsed) {
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.alternatives) ||
      parsed.alternatives.length < 2 || parsed.alternatives.length > 3 ||
      !isText(parsed.recommended) || !isText(parsed.recommendationReason) ||
      !isText(parsed.wrongIf)) return null;
  const alternatives = parsed.alternatives.filter((item) =>
    item && isText(item.name) && isText(item.core) && Array.isArray(item.numbers) &&
    Array.isArray(item.departmentPositions) && Array.isArray(item.risks) &&
    Array.isArray(item.mitigations) && Array.isArray(item.actions) &&
    item.actions.length > 0 && item.actions.every((action) => action && isText(action.owner) && isText(action.task) && isText(action.due))
  );
  if (alternatives.length !== parsed.alternatives.length) return null;
  if (!alternatives.some((item) => item.name === parsed.recommended)) return null;
  return { alternatives, recommended: parsed.recommended, recommendationReason: parsed.recommendationReason, wrongIf: parsed.wrongIf };
}

export function buildSynthesisPrompt(eventText, question, judgments, reviews, calculations) {
  return [
    `대표 지시: ${eventText}`,
    `대표 결정 질문: ${question}`,
    `독립 판단: ${JSON.stringify(judgments)}`,
    `상호 검토: ${JSON.stringify(reviews)}`,
    `검증 계산값: ${JSON.stringify(calculations)}`,
    `불변 가드레일: ${IMMUTABLE_GUARDRAILS.join("; ")}`,
    "종합금융본부 허브로서 실행 가능한 대안 2~3개를 비교하고 하나를 추천하라. 모든 숫자는 검증 계산 결과를 인용하고 나머지는 미확인으로 표기. 각 대안에는 부서별 찬반, 잔여 위험/완화, 실행 담당/기한을 넣는다. 가드레일 위반을 승인하지 말고, 이견을 숨기지 마라.",
    'JSON: {"alternatives":[{"name":"","core":"","numbers":[{"item":"","value":"","formula":""}],"departmentPositions":[{"department":"","position":""}],"risks":[""],"mitigations":[""],"actions":[{"owner":"","task":"","due":""}]}],"recommended":"","recommendationReason":"","wrongIf":""}'
  ].join("\n");
}

export function buildFinalReportPrompt(eventText, staffReports, roster, missingIds = [], classification = null, unselectedIds = [], workflow = {}) {
  const manager = roster.find((s) => s.id === "digital") || roster[0];
  const materials = roster
    .filter((s) => staffReports && staffReports[s.id])
    .map((s) => {
      const r = staffReports[s.id];
      return [`[${agentLabel(s)}]`, `- 핵심: ${r.headline}`, ...r.bullets.map((b) => `- ${b}`)].join("\n");
    })
    .join("\n\n");
  const schema =
    '{"title":"20자 이내 요약 제목","executiveSummary":"추천안/핵심 숫자/대표 결정 사항 3줄","sections":[{"heading":"결론","paragraphs":["추천안·근거·결정사항"],"bullets":[""]},{"heading":"대안 비교","paragraphs":[""],"bullets":["대안별 숫자·장단점·부서별 찬반"]},{"heading":"부서별 핵심 의견","paragraphs":[""],"bullets":["Round 1 결론 → Round 2 결론 및 변경 이유"]},{"heading":"쟁점과 합의 결과","paragraphs":[""],"bullets":["실제 반박·답변·정리"]},{"heading":"가정과 확인 필요 데이터","paragraphs":[""],"bullets":[""]},{"heading":"후속 조치","paragraphs":[""],"bullets":["담당·내용·기한"]},{"heading":"가드레일 점검 결과","paragraphs":[""],"bullets":[""]}],"actionItems":[{"owner":"담당","task":"내용","due":"기한 필수"}],"alternatives":[],"departmentPositions":[],"debates":[],"assumptions":[],"guardrails":[],"discussion":[]}';
  return [
    `너는 ${agentLabel(manager)}이다. 너의 역할 정의서(SOUL.md)에 따라 작성하라.`,
    `대표가 지시한 업무: "${eventText}"`,
    classification ? `업무 유형: ${classification.label}. 대표의 최종 결정 질문: ${classification.decisionQuestion}` : "",
    "아래는 각 에이전트가 이 업무에서 작업한 산출물(근거 자료)이다.",
    materials,
    `미응답 부서: ${roster.filter((s) => missingIds.includes(s.id)).map((s) => s.name).join(", ") || "없음"}. 미응답 부서의 의견이나 검토 결과를 추정하거나 작성하지 마라.`,
    `필요하지만 미선택된 부서: ${roster.filter((s) => unselectedIds.includes(s.id)).map((s) => s.name).join(", ") || "없음"}. 해당 부서의 검토도 완료된 것으로 가정하지 마라.`,
    `Round 1/2 실제 토론 기록: ${JSON.stringify(workflow.discussion || [])}`,
    `선택적 Round 3: ${JSON.stringify(workflow.round3 || [])}`,
    `종합금융본부 대안 합성: ${JSON.stringify(workflow.synthesis || null)}`,
    `결정론적 계산 결과: ${JSON.stringify(workflow.calculations || [])}`,
    `가드레일: ${JSON.stringify(workflow.guardrailFlags || [])}`,
    `절대 우선 가드레일(토론으로 변경 불가): ${IMMUTABLE_GUARDRAILS.join("; ")}`,
    "에이전트별로 나열하지 말고 주제별 7개 섹션으로 재구성한다. 요청 지시문을 제목·본문에 그대로 복사하지 말고, 지시와 관계없는 부서 의견을 쓰지 않는다. 응답하지 않은 부서의 결론을 추정하지 않는다.",
    "아래에 제공된 종합금융본부 허브 합성 결과와 실제 Round 1/2 토론만 근거로 사용하고, 해당 입력을 창작·과장하지 않는다.",
    "sections는 아래 7개 heading을 정확히 이 순서로 사용한다. 결론은 3줄. actionItems는 최소 1개이며 모든 due는 채운다. 입력에 기한이 없으면 상대 일정(D+1 등)으로 제안하고 가정에 명시한다.",
    "alternatives에는 종합금융본부 합성 결과를 옮기고, departmentPositions/debates는 실제 응답만 기록한다. discussion에는 접을 수 있는 토론 기록을 넣는다.",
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
    out[id] = { ...r, headline: r.headline.trim(), bullets };
  }
  return out;
}

export function normalizeStaffReport(parsed) {
  if (!parsed || typeof parsed !== "object" || !isText(parsed.headline)) return null;
  const bullets = textList(parsed.bullets);
  return bullets.length ? { headline: parsed.headline.trim(), bullets } : null;
}

export function normalizeFinalReport(parsed) {
  if (!parsed || typeof parsed !== "object" || !isText(parsed.title) || !isText(parsed.executiveSummary)) return null;
  const requiredHeadings = ["결론", "대안 비교", "부서별 핵심 의견", "쟁점과 합의 결과", "가정과 확인 필요 데이터", "후속 조치", "가드레일 점검 결과"];
  if (!Array.isArray(parsed.sections) || parsed.sections.length !== requiredHeadings.length || parsed.title.trim().length > 20 ||
      parsed.executiveSummary.trim().split(/\r?\n/).length !== 3 || !Array.isArray(parsed.actionItems)) return null;
  const sections = parsed.sections
    .filter((s) => s && isText(s.heading))
    .map((s) => ({ heading: s.heading.trim(), paragraphs: textList(s.paragraphs), bullets: textList(s.bullets) }))
    .filter((s) => s.paragraphs.length || s.bullets.length);
  if (sections.length !== requiredHeadings.length || sections.some((section, index) => section.heading !== requiredHeadings[index])) return null;
  const actionItems = (Array.isArray(parsed.actionItems) ? parsed.actionItems : [])
    .filter((a) => a && isText(a.owner) && isText(a.task) && isText(a.due))
    .map((a) => ({ owner: a.owner.trim(), task: a.task.trim(), due: a.due.trim() }));
  if (actionItems.length < 1 || actionItems.length !== (parsed.actionItems || []).length) return null;
  if (!Array.isArray(parsed.alternatives) || !Array.isArray(parsed.departmentPositions) ||
      !Array.isArray(parsed.debates) || !Array.isArray(parsed.discussion)) return null;
  return {
    title: parsed.title.trim(),
    executiveSummary: parsed.executiveSummary.trim(),
    sections,
    actionItems,
    alternatives: parsed.alternatives || [],
    departmentPositions: parsed.departmentPositions || [],
    debates: parsed.debates || [],
    assumptions: textList(parsed.assumptions),
    guardrails: textList(parsed.guardrails),
    round3: parsed.round3 || [],
    discussion: parsed.discussion,
    calculations: []
  };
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

async function runHermes(prompt, { profile, normalize, label, spawnImpl = spawn, timeoutMs = COPILOT_TIMEOUT_MS, model = null }) {
  const env = await buildHermesEnv();
  const started = Date.now();
  const debug = process.env.KIS_AI_DEBUG === "1";
  let systemPrompt = null;
  if (debug) {
    try {
      systemPrompt = await fs.readFile(path.join(process.env.HERMES_HOME || path.join(os.homedir(), ".hermes"), "profiles", profile, "SOUL.md"), "utf8");
    } catch (error) {
      console.error(`[hermes-copilot:${label}] 디버그 시스템 프롬프트 읽기 실패: ${error.message}`);
    }
  }
  const configuredTimeout = process.env[`KIS_AI_TIMEOUT_${profile.toUpperCase()}_SECONDS`] || process.env.KIS_AI_TIMEOUT_SECONDS;
  if (configuredTimeout) timeoutMs = Number(configuredTimeout) * 1000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return { error: { code: "configuration_error", message: "시간 제한은 0보다 큰 유한한 숫자여야 합니다." } };
  }
  const usageDir = debug ? await fs.mkdtemp(path.join(os.tmpdir(), "kis-ai-usage-")) : null;
  const usagePath = usageDir ? path.join(usageDir, "usage.json") : null;
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer = null;
    const finish = async (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (usageDir && usagePath) {
        let tokens = null;
        try {
          const usage = JSON.parse(await fs.readFile(usagePath, "utf8"));
          tokens = Object.fromEntries(["input_tokens", "output_tokens", "total_tokens", "cache_read_tokens", "cache_write_tokens", "reasoning_tokens"].map((key) => [key, usage[key] ?? null]));
        } catch (error) {
          console.error(`[hermes-copilot:${label}] 토큰 사용량 확인 불가: ${error.message}`);
        }
        console.error(JSON.stringify({ label, agent: profile, prompt, system_prompt: systemPrompt, raw_response: stdout, elapsed_ms: Date.now() - started, tokens }));
        try {
          await fs.unlink(usagePath).catch((error) => { if (error.code !== "ENOENT") throw error; });
          await fs.rmdir(usageDir);
        } catch (error) {
          console.error(`[hermes-copilot:${label}] 임시 사용량 파일 정리 실패: ${error.message}`);
        }
      }
      resolve(val);
    };
    let child;
    try {
      child = spawnImpl("hermes", ["-p", profile, ...(model ? ["-m", model] : []), "-z", prompt, ...(usagePath ? ["--usage-file", usagePath] : [])], {
        stdio: ["ignore", "pipe", "pipe"],
        env
      });
    } catch (error) {
      finish({ error: { code: "process_error", message: `Hermes 실행 실패: ${error.message}` } });
      return;
    }
    timer = setTimeout(() => {
      try { child.kill("SIGTERM"); } catch (_) {}
      finish({ error: { code: "timeout", message: `${timeoutMs / 1000}초 응답 시간 초과` } });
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
      finish({ error: { code: "process_error", message: `Hermes 실행 실패: ${error.message}` } });
    });
    child.once("close", (code) => {
      if (settled) return;
      if (code !== 0) {
        finish({ error: { code: "process_error", message: `Hermes 종료코드 ${code}: ${(stderr.trim() || stdout.trim()).slice(0, 300)}` } });
        return;
      }
      const match = stdout.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          const normalized = normalize(JSON.parse(match[0]));
          if (normalized) {
            finish({ value: normalized });
            return;
          }
          finish({ error: { code: "invalid_response", message: "응답에 필수 항목이 없습니다." } });
        } catch (error) {
          finish({ error: { code: "invalid_json", message: `JSON 파싱 오류: ${error.message}` } });
        }
      } else {
        finish({ error: { code: "invalid_json", message: "JSON 응답이 없습니다." } });
      }
    });
  });
}

// 에이전트 프로필(~/.hermes/profiles/<id>)이 있는지 확인하고, 대시보드에서 수정한 시스템 프롬프트를 SOUL.md에 맞춰 둔다.
// 이렇게 해야 대시보드와 헤르메스 데스크탑의 봇이 항상 같은 역할 정의로 동작한다.
export async function ensureHermesProfile(staff, hermesHome = process.env.HERMES_HOME || path.join(os.homedir(), ".hermes")) {
  const dir = path.join(hermesHome, "profiles", staff.id);
  try {
    await fs.access(dir);
  } catch (_) {
    console.error(
      `[hermes-copilot] Hermes 프로필 '${staff.id}'이(가) 없습니다. 먼저 실행하세요: .venv/bin/python scripts/sync_hermes_profiles.py`
    );
    return false;
  }
  if (staff.systemPrompt) {
    const soulPath = path.join(dir, "SOUL.md");
    const desired = `${staff.systemPrompt.trim()}\n`;
    let current = null;
    try {
      current = await fs.readFile(soulPath, "utf8");
    } catch (_) {}
    if (current !== desired) {
      try {
        await fs.writeFile(soulPath, desired, "utf8");
      } catch (error) {
        console.error(`[hermes-copilot] 프로필 동기화 실패(${staff.id}): ${error.message}`);
        return false;
      }
    }
  }
  return true;
}

async function runHermesWithRetry(prompt, options) {
  for (let i = 0; i <= 2; i += 1) {
    const result = await runHermes(prompt, options);
    if (result.value || i === 2) return result;
    await new Promise((resolve) => setTimeout(resolve, 1000 * (2 ** i)));
  }
}

export function detectGuardrailConcerns(text) {
  const flags = [];
  if (/고객.{0,8}(?:개인정보|실명|연락처|주민번호|계좌)/.test(text)) flags.push("고객 개인정보를 요청하거나 포함한 지시는 외부 AI로 전송하지 않습니다. 비식별화한 가상 데이터로 다시 지시하세요.");
  if (/\b\d{6}[- ]?[1-4]\d{6}\b/.test(text)) flags.push("주민등록번호 형식 개인정보가 탐지되어 외부 AI로 전송하지 않았습니다. 비식별화 후 다시 지시하세요.");
  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text)) flags.push("이메일 주소 형식 개인정보가 탐지되어 외부 AI로 전송하지 않았습니다. 비식별화 후 다시 지시하세요.");
  if (/\b01[016789][ -]?\d{3,4}[ -]?\d{4}\b/.test(text)) flags.push("휴대전화번호 형식 개인정보가 탐지되어 외부 AI로 전송하지 않았습니다. 비식별화 후 다시 지시하세요.");
  if (/(?:계좌(?:번호)?|카드(?:번호)?)[\s:#-]*\d{8,19}/.test(text)) flags.push("계좌·카드 번호 형식 개인정보가 탐지되어 외부 AI로 전송하지 않았습니다. 비식별화 후 다시 지시하세요.");
  if (/고객\s*(?:성명|이름)\s*[:=]?\s*[가-힣]{2,4}|고객\s+[가-힣]{2,4}(?:님|씨)/.test(text)) flags.push("고객 이름 형식 개인정보가 탐지되어 외부 AI로 전송하지 않았습니다. 비식별화 후 다시 지시하세요.");
  if (/(?:RMSC|리스크관리위원회).{0,30}(?:승인\s*전|승인\s*없이).{0,15}(?:기표|집행)|(?:기표|집행).{0,30}(?:RMSC|리스크관리위원회).{0,15}(?:승인\s*전|승인\s*없이)/i.test(text)) {
    flags.push("RMSC 승인 전 기표·집행 요청은 허용하지 않습니다. 승인 후 집행 조건을 확인하세요.");
  }
  if (/(?:딜|deal|미공개).{0,35}(?:외부\s*(?:공유|전달|발송)|제3자\s*제공)|(?:외부\s*(?:공유|전달|발송)|제3자\s*제공).{0,35}(?:딜|deal|미공개)/i.test(text)) {
    flags.push("미공개 딜 정보를 외부에 공유·발송하지 않습니다. 승인된 비식별 자료와 수신자 권한을 확인하세요.");
  }
  if (/외부\s*발송/.test(text) && !/(?:법무|준법).{0,20}(?:검수|승인|확인)/.test(text)) {
    flags.push("법무지원부 검수 전 외부 발송은 보류해야 합니다.");
  }
  return flags;
}

export function inferFinanceInputs(text, explicitInputs, category) {
  const parsed = validateFinanceInputs(explicitInputs);
  const amountMatch = text.match(/(\d+(?:\.\d+)?)\s*(조원|조|억원|억)/);
  const daysMatch = text.match(/(\d+(?:\.\d+)?)\s*일/);
  const rateMatch = text.match(/(?:금리(?:차|를)?|인상폭|인하폭|스프레드)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*bp|(\d+(?:\.\d+)?)\s*bp.{0,12}(?:금리|인상|인하)/i);
  if (amountMatch && parsed.fundingAmountKrw == null) {
    const scale = /조/.test(amountMatch[2]) ? 1e12 : 1e8;
    parsed.fundingAmountKrw = Number(amountMatch[1]) * scale;
  }
  if (daysMatch && parsed.periodDays == null) parsed.periodDays = Number(daysMatch[1]);
  if (rateMatch && parsed.rateDifferenceBps == null) parsed.rateDifferenceBps = Number(rateMatch[1] || rateMatch[2]);
  let illustrative = false;
  if (category === "funding_rates") {
    for (const [key, value] of Object.entries(WORKFLOW_SETTINGS.illustrativeAssumptions)) {
      if (parsed[key] == null) {
        parsed[key] = value;
        illustrative = true;
      }
    }
  }
  return { inputs: parsed, illustrative };
}

// 디지털 분류 후 선택된 관련 부서를 워크플로 순서로 호출한다.
export async function generateStaffReports({ eventText, staffIds, financialInputs = {}, round3 = false, useHermes = false, spawnImpl = spawn, timeoutMs = COPILOT_TIMEOUT_MS }) {
  if (!useHermes) return { source: "error", staffReports: {}, errors: [{ agent: null, code: "disabled", message: "Hermes 호출이 비활성화되어 있습니다." }] };
  if (staffIds != null && (!Array.isArray(staffIds) || !staffIds.length || staffIds.some((id) => !STAFF_ORDER.includes(id)))) {
    return { source: "error", staffReports: {}, errors: [{ agent: null, code: "invalid_selection", message: "유효한 직원을 한 명 이상 선택하세요." }] };
  }
  const ids = staffIds ?? STAFF_ORDER;
  const roster = await loadRoster();
  const manager = roster.find((s) => s.id === "digital");
  if (!(await ensureHermesProfile(manager))) return { source: "error", staffReports: {}, errors: [{ agent: "digital", code: "profile_error", message: "디지털 프로필이 없거나 동기화할 수 없습니다." }] };
  const blockedFlags = detectGuardrailConcerns(eventText);
  if (blockedFlags.length) {
    return {
      source: "blocked", staffReports: {}, errors: blockedFlags.map((message) => ({ agent: "legal", code: "guardrail_block", message })),
      classification: { category: "guardrail_concern", label: WORKFLOWS.guardrail_concern.label, decisionQuestion: "이 지시를 비식별화·법무 검수 후 안전하게 진행할까요?" },
      workflowStages: [], plannedStaffIds: [], excludedStaffIds: ids.filter((id) => id !== "digital"),
      unselectedStaffIds: WORKFLOWS.guardrail_concern.stages.flat().filter((id) => !ids.includes(id)),
      guardrailFlags: blockedFlags, discussion: [], synthesis: null, calculations: []
    };
  }
  const classified = await runHermesWithRetry(buildClassificationPrompt(eventText), {
    profile: "digital", normalize: normalizeClassification, label: "classification", spawnImpl, timeoutMs, model: WORKFLOW_SETTINGS.models.judgment
  });
  if (classified.error) return { source: "error", staffReports: {}, errors: [{ agent: "digital", ...classified.error }] };
  const classification = classified.value;
  const candidateStages = WORKFLOWS[classification.category].stages.map((stage) => stage.filter((id) => ids.includes(id))).filter((stage) => stage.length);
  const cappedIds = candidateStages.flat().slice(0, WORKFLOW_SETTINGS.maxParticipants);
  const stages = candidateStages.map((stage) => stage.filter((id) => cappedIds.includes(id))).filter((stage) => stage.length);
  const planned = stages.flat();
  const unselected = WORKFLOWS[classification.category].stages.flat().filter((id) => !ids.includes(id));
  const excluded = ids.filter((id) => id !== "digital" && !planned.includes(id));
  const limitExcludedStaffIds = candidateStages.flat().filter((id) => !planned.includes(id));
  const metadata = { classification, workflowStages: stages, plannedStaffIds: planned, excludedStaffIds: excluded,
    unselectedStaffIds: unselected, limitExcludedStaffIds };
  if (!planned.length) return { source: "error", staffReports: {}, errors: [{ agent: null, code: "no_relevant_staff", message: "선택한 직원 중 이 업무의 담당 부서가 없습니다. 담당 직원을 추가로 선택하세요." }], ...metadata };
  const selectedRoster = roster.filter((s) => planned.includes(s.id) || s.id === "digital");
  const results = [];
  const finance = inferFinanceInputs(eventText, financialInputs, classification.category);
  const calculations = calculateFinance(finance.inputs).map((item) => finance.illustrative
    ? { ...item, label: `예시 가정 · ${item.label}`, assumptions: `${item.assumptions} 입력 누락으로 설정값을 사용한 예시이며, 실제 업무 수치가 아닙니다.` }
    : item);
  for (const stage of stages) {
    const stageResults = await Promise.all(stage.map(async (id) => {
      const staff = selectedRoster.find((s) => s.id === id);
      if (!(await ensureHermesProfile(staff))) return [staff.id, { error: { code: "profile_error", message: "Hermes 프로필이 없거나 동기화할 수 없습니다." } }];
      const report = await runHermesWithRetry(buildStaffReportPrompt(eventText, staff, selectedRoster, classification, calculations), {
        profile: staff.id,
        normalize: (value) => normalizeRound1(value, staff, calculations),
        label: `staff-report:${staff.id}`,
        spawnImpl,
        timeoutMs,
        model: WORKFLOW_SETTINGS.models.judgment
      });
      return [staff.id, report];
    }));
    results.push(...stageResults);
  }
  const staffReports = Object.fromEntries(results.filter(([, outcome]) => outcome.value).map(([id, outcome]) => [id, outcome.value]));
  const errors = results.filter(([, outcome]) => outcome.error).map(([agent, outcome]) => ({ agent, ...outcome.error }));
  const round1 = Object.fromEntries(Object.entries(staffReports).map(([id, report]) => [id, {
    position: report.position, analysis: report.analysis, numbers: report.numbers, risks: report.risks,
    proposal: report.proposal, requests: report.requests, assumptions: report.assumptions, guardrail_flags: report.guardrail_flags
  }]));
  const reviewResults = WORKFLOW_SETTINGS.rounds.review >= 2 ? await Promise.all(Object.keys(round1).map(async (id) => {
    const staff = selectedRoster.find((member) => member.id === id);
    const outcome = await runHermesWithRetry(buildRound2Prompt(eventText, classification.decisionQuestion, staff, round1), {
      profile: id, normalize: (value) => normalizeRound2(value, staff), label: `round2:${id}`,
      spawnImpl, timeoutMs, model: WORKFLOW_SETTINGS.models.review
    });
    return [id, outcome];
  })) : [];
  const round2 = Object.fromEntries(reviewResults.filter(([, outcome]) => outcome.value).map(([id, outcome]) => [id, outcome.value]));
  const reviewErrors = reviewResults.filter(([, outcome]) => outcome.error).map(([agent, outcome]) => ({ agent, phase: "round2", ...outcome.error }));
  errors.push(...reviewErrors);
  const debate = Object.keys(round1).map((id) => ({ agent: id, round1: round1[id], round2: round2[id] || null }));
  let round3Results = [];
  if (round3 && WORKFLOW_SETTINGS.rounds.round3Enabled) {
    const unresolved = debate.filter((entry) => entry.round2?.unresolved_issues?.length);
    if (unresolved.length) {
      const rounds = await Promise.all(unresolved.map(async ({ agent }) => {
        const staff = selectedRoster.find((member) => member.id === agent);
        const prompt = `대표 질문: ${classification.decisionQuestion}\n미해결 쟁점: ${JSON.stringify(unresolved)}\n다른 부서 검토 후 최종 입장을 JSON으로: {"agent":"부서","issue":"쟁점","final_position":"입장","resolution":"근거"}`;
        const outcome = await runHermesWithRetry(prompt, {
          profile: agent, normalize: (value) => value && isText(value.issue) && isText(value.final_position) && isText(value.resolution) ? value : null,
          label: `round3:${agent}`, spawnImpl, timeoutMs, model: WORKFLOW_SETTINGS.models.review
        });
        return [agent, outcome];
      }));
      round3Results = rounds.filter(([, outcome]) => outcome.value).map(([agent, outcome]) => ({ agent, ...outcome.value }));
      errors.push(...rounds.filter(([, outcome]) => outcome.error).map(([agent, outcome]) => ({ agent, phase: "round3", ...outcome.error })));
    }
  }

  let synthesis = null;
  let synthesisError = null;
  if (classification.category !== "guardrail_concern") {
    if (!staffReports.comprehensive) {
      synthesisError = { agent: "comprehensive", phase: "synthesis", code: unselected.includes("comprehensive") ? "not_selected" : "no_response",
        message: "종합금융본부 허브가 응답하지 않아 대안 합성을 완료하지 못했습니다." };
    } else {
      const comprehensive = selectedRoster.find((staff) => staff.id === "comprehensive");
      const outcome = await runHermesWithRetry(buildSynthesisPrompt(eventText, classification.decisionQuestion, round1, round2, calculations), {
        profile: "comprehensive", normalize: normalizeAlternatives, label: "synthesis",
        spawnImpl, timeoutMs, model: WORKFLOW_SETTINGS.models.synthesis
      });
      if (outcome.value) synthesis = outcome.value;
      else synthesisError = { agent: "comprehensive", phase: "synthesis", ...outcome.error };
    }
    if (synthesisError) errors.push(synthesisError);
  }
  return {
    source: Object.keys(staffReports).length ? (errors.length ? "partial" : "hermes-copilot-live") : "error",
    staffReports, errors, ...metadata, round1, round2, discussion: debate, round3: round3Results,
    synthesis, synthesisError, calculations,
    guardrailFlags: IMMUTABLE_GUARDRAILS.map((item) => `적용 기준: ${item} (예외 승인 없이 적용)`),
    rounds: { judgment: WORKFLOW_SETTINGS.rounds.judgment, review: WORKFLOW_SETTINGS.rounds.review,
      round3Enabled: Boolean(round3 && WORKFLOW_SETTINGS.rounds.round3Enabled) }
  };
}

// 2단계: 디지털(총괄 매니저)의 Hermes 프로필이 에이전트 산출물을 자료로 하나의 통합 보고서를 작성
export async function generateFinalReport({ eventText, staffReports, missingIds = [], unselectedIds = [], classification = null, discussion = [], round3 = [], synthesis = null, calculations = [], guardrailFlags = [], useHermes = false, spawnImpl = spawn, timeoutMs = COPILOT_TIMEOUT_MS }) {
  const ids = STAFF_ORDER.filter((id) => staffReports && staffReports[id]);
  const normalizedInput = ids.length ? normalizeStaffReports(staffReports, ids) : null;
  if (!useHermes || !normalizedInput) return { source: "error", report: null, errors: [{ agent: "digital", code: "invalid_input", message: "유효한 직원 응답과 활성화된 Hermes가 필요합니다." }] };
  if (classification && classification.category !== "guardrail_concern" && !synthesis) {
    return { source: "error", report: null, errors: [{ agent: "comprehensive", code: "synthesis_required", message: "종합금융본부 대안 합성 결과가 없어 통합 보고서를 작성하지 않았습니다." }] };
  }
  const roster = await loadRoster();
  const manager = roster.find((s) => s.id === "digital") || roster[0];
  if (!(await ensureHermesProfile(manager))) return { source: "error", report: null, errors: [{ agent: "digital", code: "profile_error", message: "Hermes 프로필이 없거나 동기화할 수 없습니다." }] };
  const outcome = await runHermesWithRetry(buildFinalReportPrompt(eventText, normalizedInput, roster, missingIds, classification, unselectedIds, { discussion, round3, synthesis, calculations, guardrailFlags }), {
    profile: manager.id,
    normalize: normalizeFinalReport,
    label: "final-report",
    spawnImpl,
    timeoutMs,
    model: WORKFLOW_SETTINGS.models.summary
  });
  if (outcome.value) {
    outcome.value.alternatives = synthesis?.alternatives || [];
    outcome.value.recommended = synthesis?.recommended || "";
    outcome.value.recommendationReason = synthesis?.recommendationReason || "";
    outcome.value.wrongIf = synthesis?.wrongIf || "";
    outcome.value.departmentPositions = Object.entries(staffReports).map(([id, value]) => ({
      department: STAFF_ROSTER.find((staff) => staff.id === id)?.name || id,
      round1: value.position, round2: discussion.find((entry) => entry.agent === id)?.round2?.revised_position || "미응답"
    }));
    outcome.value.discussion = discussion;
    outcome.value.round3 = round3;
    outcome.value.assumptions = [...new Set(Object.values(staffReports).flatMap((value) => value.assumptions || []))];
    outcome.value.guardrails = guardrailFlags;
    outcome.value.calculations = calculations;
    return { source: "hermes-copilot-live", report: outcome.value, errors: [] };
  }
  return { source: "error", report: null, errors: [{ agent: "digital", ...outcome.error }] };
}
