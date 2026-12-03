import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { calculateFinance, validateFinanceInputs } from "../financeTools.js";
import { markdownToHtml, stripOuterFence, summarizeMarkdown, titleFromMarkdown, withRequest } from "../markdown.js";

const execFileAsync = promisify(execFile);

// GitHub Copilot 기반(Hermes provider: copilot)으로 KIS 오피스 에이전트들이 업무 답변을 마크다운으로 작성하고,
// AI 총괄 매니저가 그 답변을 모아 하나의 최종 보고서(마크다운 → HTML)를 만든다.
// 모델 응답은 형식을 검증하지 않는다. 내용이 비어 있거나 프로세스가 실패한 경우에만 재시도한다.
export const COPILOT_TIMEOUT_MS = 120_000;

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const staffPromptsPath = path.join(rootDir, "profiles", "staff_prompts.json");
export const WORKFLOWS = JSON.parse(await fs.readFile(path.join(rootDir, "profiles", "workflows.json"), "utf8"));
export const WORKFLOW_SETTINGS = JSON.parse(await fs.readFile(path.join(rootDir, "profiles", "workflow_settings.json"), "utf8"));
const GENERAL_WORKFLOW = { label: "일반 업무", stages: [] };
const DEFAULT_QUESTION = "이 업무를 어떻게 진행할까요?";
const workflowFor = (category) => WORKFLOWS[category] || GENERAL_WORKFLOW;

// office/core/events.js의 CANONICAL_STAFF_ORDER와 동일한 8개 에이전트 (id = 소속 코드 = Hermes 프로필명)
export const STAFF_ROSTER = [
  { id: "project_manager", name: "AI 총괄 매니저", role: "업무 총괄·보고서 작성" },
  { id: "ibpf", name: "IB·PF", role: "딜 소싱 매니저" },
  { id: "comprehensive", name: "Portfolio Management", role: "투자운용 리드 · 허브" },
  { id: "wholesale", name: "홀세일", role: "기관 세일즈 매니저" },
  { id: "retail", name: "리테일(PB)", role: "개인자산관리 전문가" },
  { id: "risk", name: "리스크관리본부", role: "사후관리 및 리스크 매니저" },
  { id: "legal", name: "법무지원부", role: "법무·컴플라이언스 매니저" },
  { id: "product", name: "상품부", role: "금융 상품 전문가" }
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

const isText = (v) => typeof v === "string" && v.trim().length > 0;
const clip = (text, limit) => (String(text).length > limit ? `${String(text).slice(0, limit)}\n…(이하 생략)` : String(text));

// 에이전트 역할 정의·판단 기준은 각 Hermes 프로필(SOUL.md)이 담고 있으므로 프롬프트에는 넣지 않는다.
// → 헤르메스 데스크탑에서 같은 봇에게 같은 요청을 보낸 것과 동일하게 동작한다.
export function buildClassificationPrompt(eventText) {
  const categories = Object.entries(WORKFLOWS).map(([id, workflow]) => `${id}: ${workflow.label}`).join(", ");
  return [
    "너는 AI 총괄 매니저다. 대표 지시를 읽고 가장 가까운 업무 유형 코드 하나와, 대표가 결정해야 할 질문 한 문장을 알려라.",
    `유형: ${categories}`,
    `대표 지시: ${eventText}`,
    "아래 두 줄만 써라.\n유형: <유형 코드>\n질문: <대표의 결정 질문 한 문장>"
  ].join("\n");
}

// 분류 응답은 형식이 조금 달라도 실패하지 않도록 느슨하게 읽고, 못 읽으면 일반 업무로 진행한다.
export function parseClassification(text) {
  const raw = String(text ?? "");
  const typeLine = raw.match(/유형\s*[:：]\s*(.+)/);
  const category = Object.keys(WORKFLOWS).find((id) => (typeLine ? typeLine[1] : raw).includes(id)) || "general";
  const question = raw.match(/질문\s*[:：]\s*(.+)/);
  const decisionQuestion = (question ? question[1] : "").trim().replace(/^["“'`]+|["”'`]+$/g, "").slice(0, 250);
  return { category, label: workflowFor(category).label, decisionQuestion: decisionQuestion || DEFAULT_QUESTION };
}

// 클라이언트가 되돌려 보낸 분류 정보를 안전한 문자열로만 받아들인다.
export function sanitizeClassification(value) {
  if (!value || typeof value !== "object" || !isText(value.decisionQuestion)) return null;
  const category = typeof value.category === "string" && /^[a-z_]{1,40}$/.test(value.category) ? value.category : "general";
  return { category, label: workflowFor(category).label, decisionQuestion: value.decisionQuestion.trim().slice(0, 250) };
}

const calculationLines = (calculations) => (calculations || []).map((item) => `- ${item.label}: ${item.value} (계산식: ${item.formula}; 가정: ${item.assumptions})`).join("\n");

export function buildStaffReportPrompt(eventText, staff, roster, classification = null, calculations = [], notes = []) {
  const teammates = roster.filter((s) => s.id !== staff.id).map((s) => agentLabel(s)).join(", ");
  const fundingCriteria = classification?.category === "funding_rates" ? {
    wholesale: "타사 금리·CP·은행채 등 대체 조달비용을 비교하라. 비교 수치가 입력에 없으면 확인 필요로 표시한다.",
    retail: "기존 고객의 특판 전환 잠식과 실제 순증 조달액을 따져라. 집계 데이터가 없으면 가정을 밝히고 확인 항목으로 둔다.",
    comprehensive: "공격형·방어형 대안의 조달비용 증가분과 운용 스프레드를 비교하라.",
    risk: "발행어음 한도 여유와 만기 집중·유동성 스트레스를 확인하라.",
    legal: "발행어음의 예금자보호 비대상 고지, 확정·보장 표현, 비교 광고 문구를 점검하라."
  }[staff.id] : "";
  return [
    `대표가 지시한 업무: "${eventText}"`,
    classification ? `대표의 최종 결정 질문: ${classification.decisionQuestion}` : "",
    `너는 ${agentLabel(staff)}이다. 역할 정의서(SOUL.md)의 핵심 책임과 판단 기준에 따라 이 업무에서 네가 수행한 작업의 내용과 결과를 작성하라. 찬성·반대 같은 의견 표명이 아니라, 지시받은 업무를 실제로 처리한 내용(분석·계산·검토·정리 결과)을 쓴다.`,
    `함께 일하는 에이전트: ${teammates}.`,
    calculations.length ? `참고 계산(숫자를 바꾸지 말 것):\n${calculationLines(calculations)}` : "",
    notes.length ? `참고 주의사항(답변을 거부하지 말고 필요한 안내만 포함): ${notes.join(" / ")}` : "",
    fundingCriteria,
    "지시문에 없는 시장·고객·딜 데이터는 조회한 것처럼 쓰지 말고 가정이라고 밝혀라.",
    "마크다운으로 자유롭게 쓰되 다음 구성을 권장한다(코드펜스 금지): `## 작업 요약`(수행한 작업과 핵심 결과 1~2문장, 찬반 표현 금지), `## 작업 내용`(구체적 분석·계산·검토 결과), `## 확인 필요·가정`, `## 다음 단계·다른 부서에 요청`.",
    "형식이 완벽하지 않아도 괜찮으니 반드시 답변을 끝까지 작성하라."
  ].filter(Boolean).join("\n");
}

const peerMarkdown = (reports, roster, excludeId) => roster
  .filter((s) => reports[s.id] && s.id !== excludeId)
  .map((s) => `### ${agentLabel(s)}\n${clip(reports[s.id].markdown, 3500)}`).join("\n\n");

export function buildRound2Prompt(eventText, question, staff, reports, roster) {
  return [
    `대표 지시: ${eventText}`,
    `대표 결정 질문: ${question}`,
    `너는 ${agentLabel(staff)}이며 앞서 아래와 같이 답했다.\n${clip(reports[staff.id].markdown, 3500)}`,
    `다른 부서의 답변:\n${peerMarkdown(reports, roster, staff.id)}`,
    "다른 부서 답변을 읽고, 네 작업 결과와 맞는지 확인해 보완·정정할 내용과 너에게 온 요청에 대한 답변을 쓰고, 이를 반영한 작업 결과를 정리하라. 찬반 의견은 쓰지 않는다. 답하지 않은 부서의 내용을 만들지 마라.",
    "마크다운으로 간결하게 쓰고 마지막에 `## 보완된 작업 요약`을 둔다. 코드펜스는 쓰지 않는다."
  ].join("\n");
}

export function buildSynthesisPrompt(eventText, question, reports, reviews, roster, calculations = []) {
  const reviewText = roster.filter((s) => reviews[s.id]).map((s) => `### ${agentLabel(s)} (검토 후)\n${clip(reviews[s.id].markdown, 2500)}`).join("\n\n");
  return [
    `대표 지시: ${eventText}`,
    `대표 결정 질문: ${question}`,
    `부서별 답변:\n${peerMarkdown(reports, roster, "")}`,
    reviewText ? `상호 검토:\n${reviewText}` : "",
    calculations.length ? `참고 계산:\n${calculationLines(calculations)}` : "",
    "Portfolio Management 허브로서 위 작업 결과를 모아 실행 가능한 대안 2~3개를 만들고 하나를 추천하라. 대안마다 핵심 내용, 부서별 작업 결과 반영 내용, 남은 리스크와 완화책, 실행 순서(담당·기한)를 쓰고, 추천이 틀릴 수 있는 조건도 밝혀라.",
    "마크다운으로 자유롭게 쓴다. 코드펜스는 쓰지 않는다."
  ].filter(Boolean).join("\n");
}

const agentMarkdownBlocks = (roster, reports, heading = "###") => roster
  .filter((s) => reports[s.id])
  .map((s) => `${heading} ${agentLabel(s)}\n${reports[s.id].markdown}`).join("\n\n");

export function buildFinalReportPrompt(eventText, staffReports, roster, missingIds = [], classification = null, unselectedIds = [], workflow = {}) {
  const manager = roster.find((s) => s.id === "project_manager") || roster[0];
  const names = (ids) => roster.filter((s) => ids.includes(s.id)).map((s) => s.name).join(", ") || "없음";
  const reviews = (workflow.discussion || []).filter((entry) => entry.round2?.markdown)
    .map((entry) => `### ${roster.find((s) => s.id === entry.agent)?.name || entry.agent} (상호 검토)\n${clip(entry.round2.markdown, 2500)}`).join("\n\n");
  return [
    `너는 ${agentLabel(manager)}이다. 역할 정의서(SOUL.md)에 따라 직원 답변을 취합해 대표 보고서를 작성하라.`,
    `대표가 지시한 업무: "${eventText}"`,
    classification ? `업무 유형: ${classification.label}. 대표의 최종 결정 질문: ${classification.decisionQuestion}` : "",
    `## 직원 답변\n${agentMarkdownBlocks(roster, staffReports) || "(응답한 직원 없음)"}`,
    reviews ? `## 상호 검토\n${reviews}` : "",
    workflow.synthesis?.markdown ? `## Portfolio Management 대안 합성\n${workflow.synthesis.markdown}` : "",
    (workflow.calculations || []).length ? `## 참고 계산\n${calculationLines(workflow.calculations)}` : "",
    `미응답 부서: ${names(missingIds)}. 이 부서의 작업 내용은 추정하지 말고 보고서에 '미응답'으로 적어라.`,
    unselectedIds.length ? `이번에 호출하지 않은 관련 부서: ${names(unselectedIds)}.` : "",
    (workflow.guardrailFlags || []).length ? `참고 주의사항: ${workflow.guardrailFlags.join(" / ")}` : "",
    "직원들의 답변·검토 내용을 종합해 대표가 바로 결정할 수 있는 마크다운 보고서를 작성하라. 첫 줄은 `# 업무 요약 제목`(20자 이내)이고, 지시문을 그대로 복사하지 않는다.",
    "권장 구성: 결론(추천안·핵심 숫자·대표가 결정할 사항 3줄) / 대안 비교(표 가능) / 부서별 작업 내용 / 쟁점과 정리 결과 / 가정과 확인 필요 데이터 / 후속 조치(담당·내용·기한 표) / 유의사항.",
    "숫자는 직원 답변과 참고 계산에 있는 것만 쓰고, 없는 사실은 만들지 않는다. 후속 조치의 기한은 비워 두지 말고 D+일 같은 상대 일정으로라도 채운다. 코드펜스로 감싸지 말고 보고서만 출력하라."
  ].filter(Boolean).join("\n");
}

export function detectGuardrailConcerns(text) {
  const flags = [];
  if (/고객.{0,8}(?:개인정보|실명|연락처|주민번호|계좌)/.test(text)) flags.push("고객 개인정보가 포함될 수 있으니 실제 고객정보 대신 비식별화한 가상 데이터를 사용하세요.");
  if (/\b\d{6}[- ]?[1-4]\d{6}\b/.test(text)) flags.push("주민등록번호 형식이 포함되어 있습니다. 비식별화를 권장합니다.");
  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text)) flags.push("이메일 주소 형식이 포함되어 있습니다. 비식별화를 권장합니다.");
  if (/\b01[016789][ -]?\d{3,4}[ -]?\d{4}\b/.test(text)) flags.push("휴대전화번호 형식이 포함되어 있습니다. 비식별화를 권장합니다.");
  if (/(?:계좌(?:번호)?|카드(?:번호)?)[\s:#-]*\d{8,19}/.test(text)) flags.push("계좌·카드 번호 형식이 포함되어 있습니다. 비식별화를 권장합니다.");
  if (/(?:RMSC|리스크관리위원회).{0,30}(?:승인\s*전|승인\s*없이).{0,15}(?:기표|집행)|(?:기표|집행).{0,30}(?:RMSC|리스크관리위원회).{0,15}(?:승인\s*전|승인\s*없이)/i.test(text)) {
    flags.push("RMSC 승인 전 기표·집행은 사내 절차상 허용되지 않으므로 승인 후 집행 조건을 함께 안내하세요.");
  }
  if (/(?:딜|deal|미공개).{0,35}(?:외부\s*(?:공유|전달|발송)|제3자\s*제공)|(?:외부\s*(?:공유|전달|발송)|제3자\s*제공).{0,35}(?:딜|deal|미공개)/i.test(text)) {
    flags.push("미공개 딜 정보의 외부 공유는 승인된 비식별 자료와 수신자 권한 확인이 필요합니다.");
  }
  if (/외부\s*발송/.test(text) && !/(?:법무|준법).{0,20}(?:검수|승인|확인)/.test(text)) {
    flags.push("외부 발송 전 법무지원부 검수가 필요합니다.");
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

async function runHermes(prompt, { profile, label, spawnImpl = spawn, timeoutMs = COPILOT_TIMEOUT_MS, model = null }) {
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
      const text = stripOuterFence(stdout);
      if (/^(?:API call failed|HTTP [45]\d\d\b|Error:)[^\n]{0,300}$/.test(text)) {
        finish({ error: { code: "provider_error", message: `AI 서비스 오류: ${text.slice(0, 300)}` } });
        return;
      }
      finish(text ? { value: { markdown: text } } : { error: { code: "empty_response", message: "응답 내용이 비어 있습니다." } });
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

// 일시적 실패(프로세스 오류·시간 초과·빈 응답)는 1초, 2초 간격으로 최대 2회 재시도한다.
async function runHermesWithRetry(prompt, options) {
  const phase = options.label.split(":")[0];
  const notify = (status, result = null) => options.onProgress?.({
    type: "progress", agent: options.profile, phase, status,
    ...(result?.value ? { headline: summarizeMarkdown(result.value.markdown).headline.slice(0, 80) } : {})
  });
  notify("started");
  for (let i = 0; i <= 2; i += 1) {
    const result = await runHermes(prompt, options);
    if (result.value || i === 2) {
      notify(result.value ? "completed" : "failed", result);
      return result;
    }
    options.onProgress?.({ type: "progress", agent: options.profile, phase, status: "retry", attempt: i + 1, message: result.error?.message });
    await new Promise((resolve) => setTimeout(resolve, 1000 * (2 ** i)));
  }
}

const toAnswer = (staff, markdown) => ({ agent: staff.name, markdown, ...summarizeMarkdown(markdown) });

// AI 총괄 매니저가 분류하고, 선택된 모든 에이전트가 워크플로 순서대로 답한 뒤 서로의 답을 검토한다.
export async function generateStaffReports({ eventText, staffIds, financialInputs = {}, useHermes = false, spawnImpl = spawn, timeoutMs = COPILOT_TIMEOUT_MS, onProgress = null }) {
  if (!useHermes) return { source: "error", staffReports: {}, errors: [{ agent: null, code: "disabled", message: "Hermes 호출이 비활성화되어 있습니다." }] };
  if (staffIds != null && (!Array.isArray(staffIds) || !staffIds.length || staffIds.some((id) => !STAFF_ORDER.includes(id)))) {
    return { source: "error", staffReports: {}, errors: [{ agent: null, code: "invalid_selection", message: "유효한 직원을 한 명 이상 선택하세요." }] };
  }
  const ids = [...new Set(staffIds ?? STAFF_ORDER)];
  const roster = await loadRoster();
  const manager = roster.find((s) => s.id === "project_manager");
  if (!(await ensureHermesProfile(manager))) return { source: "error", staffReports: {}, errors: [{ agent: "project_manager", code: "profile_error", message: "AI 총괄 매니저 프로필이 없거나 동기화할 수 없습니다." }] };
  const notes = detectGuardrailConcerns(eventText);
  const errors = [];
  const progressNotes = [];

  const classified = await runHermesWithRetry(buildClassificationPrompt(eventText), {
    profile: "project_manager", label: "classification", spawnImpl, timeoutMs, model: WORKFLOW_SETTINGS.models.judgment, onProgress
  });
  let classification;
  if (classified.value) {
    classification = parseClassification(classified.value.markdown);
  } else {
    classification = { category: "general", label: GENERAL_WORKFLOW.label, decisionQuestion: DEFAULT_QUESTION };
    progressNotes.push(`AI 총괄 매니저의 업무 분류가 실패해 일반 업무로 진행했습니다: ${classified.error.message}`);
  }
  const workflow = workflowFor(classification.category);
  const specialists = ids.filter((id) => id !== "project_manager");
  const stages = workflow.stages.map((stage) => stage.filter((id) => specialists.includes(id))).filter((stage) => stage.length);
  const extra = specialists.filter((id) => !stages.flat().includes(id));
  if (extra.length) stages.push(extra);
  const planned = stages.flat();
  const unselected = workflow.stages.flat().filter((id) => !ids.includes(id));
  const metadata = { classification, workflowStages: stages, plannedStaffIds: planned, excludedStaffIds: [],
    unselectedStaffIds: unselected, limitExcludedStaffIds: [] };
  onProgress?.({ type: "planned", plannedStaffIds: planned, excludedStaffIds: [], classification: { label: classification.label, decisionQuestion: classification.decisionQuestion } });
  if (planned.length > WORKFLOW_SETTINGS.maxParticipants) return { source: "error", staffReports: {}, errors: [{ agent: null, code: "participant_limit", message: `선택한 직원 ${planned.length}명이 참여 인원 제한 ${WORKFLOW_SETTINGS.maxParticipants}명을 초과합니다. 인원을 줄이거나 설정을 조정하세요.` }], ...metadata };

  const finance = inferFinanceInputs(eventText, financialInputs, classification.category);
  const calculations = calculateFinance(finance.inputs).map((item) => finance.illustrative
    ? { ...item, label: `예시 가정 · ${item.label}`, assumptions: `${item.assumptions} 입력 누락으로 설정값을 사용한 예시이며, 실제 업무 수치가 아닙니다.` }
    : item);
  const staffReports = {};
  for (const stage of stages) {
    const stageResults = await Promise.all(stage.map(async (id) => {
      const staff = roster.find((s) => s.id === id);
      if (!(await ensureHermesProfile(staff))) return [id, { error: { code: "profile_error", message: "Hermes 프로필이 없거나 동기화할 수 없습니다." } }];
      return [id, await runHermesWithRetry(buildStaffReportPrompt(eventText, staff, roster, classification, calculations, notes), {
        profile: id, label: `staff-report:${id}`, spawnImpl, timeoutMs, onProgress, model: WORKFLOW_SETTINGS.models.judgment
      })];
    }));
    for (const [id, outcome] of stageResults) {
      if (outcome.value) staffReports[id] = toAnswer(roster.find((s) => s.id === id), outcome.value.markdown);
      else errors.push({ agent: id, ...outcome.error });
    }
  }

  const reportIds = Object.keys(staffReports);
  const reviews = {};
  if (WORKFLOW_SETTINGS.rounds.review >= 2 && reportIds.length > 1) {
    const reviewResults = await Promise.all(reportIds.map(async (id) => {
      const staff = roster.find((s) => s.id === id);
      return [id, await runHermesWithRetry(buildRound2Prompt(eventText, classification.decisionQuestion, staff, staffReports, roster), {
        profile: id, label: `round2:${id}`, spawnImpl, timeoutMs, model: WORKFLOW_SETTINGS.models.review, onProgress
      })];
    }));
    for (const [id, outcome] of reviewResults) {
      if (outcome.value) reviews[id] = toAnswer(roster.find((s) => s.id === id), outcome.value.markdown);
      else errors.push({ agent: id, phase: "round2", ...outcome.error });
    }
  }
  const discussion = reportIds.map((id) => ({
    agent: id,
    round1: { position: staffReports[id].headline, markdown: staffReports[id].markdown },
    round2: reviews[id] ? { revised_position: reviews[id].headline, markdown: reviews[id].markdown } : null
  }));

  let synthesis = null;
  if (staffReports.comprehensive) {
    const outcome = await runHermesWithRetry(buildSynthesisPrompt(eventText, classification.decisionQuestion, staffReports, reviews, roster, calculations), {
      profile: "comprehensive", label: "synthesis", spawnImpl, timeoutMs, model: WORKFLOW_SETTINGS.models.synthesis, onProgress
    });
    if (outcome.value) synthesis = { markdown: outcome.value.markdown, ...summarizeMarkdown(outcome.value.markdown) };
    else errors.push({ agent: "comprehensive", phase: "synthesis", ...outcome.error });
  }
  return {
    source: reportIds.length ? (errors.length ? "partial" : "hermes-copilot-live") : (planned.length ? "error" : "hermes-copilot-live"),
    staffReports, errors, notes: progressNotes, ...metadata, discussion, synthesis, calculations, guardrailFlags: notes,
    rounds: { judgment: WORKFLOW_SETTINGS.rounds.judgment, review: WORKFLOW_SETTINGS.rounds.review }
  };
}

// 디지털이 쓰지 못했을 때도 보고서 문서가 남도록, 직원 답변 원문을 그대로 모은 취합본을 만든다(AI 보고서가 아님을 명시).
function compileAnswers({ roster, staffReports, discussion, synthesis, missingIds, reason }) {
  const names = roster.filter((s) => missingIds.includes(s.id)).map((s) => s.name);
  return [
    "# 직원 답변 취합본",
    `> AI 총괄 매니저가 보고서를 작성하지 못해 직원 답변 원문을 그대로 모았습니다. (사유: ${reason})`,
    names.length ? `> 미응답: ${names.join(", ")}` : "",
    "## 직원 답변",
    agentMarkdownBlocks(roster, staffReports) || "(응답한 직원이 없습니다)",
    discussion.some((entry) => entry.round2) ? `## 상호 검토\n${discussion.filter((entry) => entry.round2).map((entry) => `### ${roster.find((s) => s.id === entry.agent)?.name || entry.agent}\n${entry.round2.markdown}`).join("\n\n")}` : "",
    synthesis?.markdown ? `## Portfolio Management 대안 합성\n${synthesis.markdown}` : ""
  ].filter(Boolean).join("\n\n");
}

const normalizeReports = (staffReports) => Object.fromEntries(Object.entries(staffReports || {}).filter(([id]) => STAFF_ORDER.includes(id))
  .map(([id, value]) => {
    const markdown = typeof value === "string" ? value : (isText(value?.markdown) ? value.markdown : [value?.headline, ...(Array.isArray(value?.bullets) ? value.bullets.map((b) => `- ${b}`) : [])].filter(Boolean).join("\n"));
    return [id, { markdown: String(markdown || "(내용 없음)") }];
  }));

// AI 총괄 매니저가 직원 답변을 취합해 마크다운 보고서를 쓰고 HTML로 변환한다. 호출이 끝내 실패하면 취합본으로 대신한다.
export async function generateFinalReport({ eventText, staffReports, missingIds = [], unselectedIds = [], classification = null, discussion = [], synthesis = null, calculations = [], guardrailFlags = [], incompletePhases = [], useHermes = false, spawnImpl = spawn, timeoutMs = COPILOT_TIMEOUT_MS, onProgress = null }) {
  if (!useHermes || !staffReports || typeof staffReports !== "object") return { source: "error", report: null, errors: [{ agent: "project_manager", code: "invalid_input", message: "업무 지시와 활성화된 Hermes가 필요합니다." }] };
  const roster = await loadRoster();
  const manager = roster.find((s) => s.id === "project_manager") || roster[0];
  const reports = normalizeReports(staffReports);
  const incompleteReasons = [
    ...(missingIds.length ? [`미응답 부서: ${roster.filter((s) => missingIds.includes(s.id)).map((s) => s.name).join(", ")}`] : []),
    ...incompletePhases.map(({ agent, phase }) => `${roster.find((s) => s.id === agent)?.name || agent}: ${phase === "synthesis" ? "대안 합성" : "상호 검토"} 미완료`)
  ];
  const build = (rawMarkdown, extra = {}) => {
    const markdown = withRequest(rawMarkdown, eventText);
    return { title: titleFromMarkdown(markdown), markdown, html: markdownToHtml(markdown), compiled: false, incompleteReasons, ...extra };
  };
  if (!(await ensureHermesProfile(manager))) {
    const error = { agent: "project_manager", code: "profile_error", message: "AI 총괄 매니저 프로필이 없거나 동기화할 수 없습니다." };
    return { source: "compiled", report: build(compileAnswers({ roster, staffReports: reports, discussion, synthesis, missingIds, reason: error.message }), { compiled: true }), errors: [error] };
  }
  const outcome = await runHermesWithRetry(buildFinalReportPrompt(eventText, reports, roster, missingIds, classification, unselectedIds, { discussion, synthesis, calculations, guardrailFlags }), {
    profile: manager.id, label: "final-report", onProgress, spawnImpl, timeoutMs, model: WORKFLOW_SETTINGS.models.summary
  });
  if (outcome.value) {
    return { source: "hermes-copilot-live", report: build(outcome.value.markdown), errors: [] };
  }
  const error = { agent: "project_manager", ...outcome.error };
  return { source: "compiled", report: build(compileAnswers({ roster, staffReports: reports, discussion, synthesis, missingIds, reason: error.message }), { compiled: true }), errors: [error] };
}
