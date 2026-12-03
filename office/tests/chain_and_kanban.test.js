import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { STAFF_ORDER } from "../../server/providers/copilotCli.js";


const __dirname = path.dirname(fileURLToPath(import.meta.url));
const officeRoot = path.resolve(__dirname, "..");
const kisRoot = path.resolve(officeRoot, "..");

const AGENT_IDS = ["project_manager", "ibpf", "comprehensive", "wholesale", "retail", "risk", "legal", "product"];

// 1. 8개 에이전트 역할 정의서(SOUL.md)·프롬프트 저장소·캐릭터 이미지 존재 검증
assert.deepStrictEqual(STAFF_ORDER, AGENT_IDS);
const savedPrompts = JSON.parse(fs.readFileSync(path.join(kisRoot, "profiles", "staff_prompts.json"), "utf8"));
for (const id of AGENT_IDS) {
  const soulPath = path.join(kisRoot, "profiles", id, "SOUL.md");
  assert.ok(fs.existsSync(soulPath), `Missing SOUL.md for agent: ${id}`);
  const content = fs.readFileSync(soulPath, "utf8");
  assert.ok(content.includes("- 소속:"), `${id} SOUL.md missing 소속`);
  assert.ok(content.includes("## 핵심 책임"), `${id} SOUL.md missing 핵심 책임 section`);
  assert.ok(content.includes("## 판단 기준"), `${id} SOUL.md missing 판단 기준 section`);
  assert.ok(savedPrompts[id] && savedPrompts[id].systemPrompt.includes("## 핵심 책임"), `${id} missing in staff_prompts.json`);
}
assert.strictEqual(savedPrompts.project_manager.name, "AI 총괄 매니저");
assert.strictEqual(savedPrompts.project_manager.role, "업무 총괄·보고서 작성");
for (let i = 1; i <= 8; i += 1) {
  const no = String(i).padStart(2, "0");
  assert.ok(fs.existsSync(path.join(kisRoot, "characters/singles_cut", `staff_${no}.png`)));
  assert.ok(fs.existsSync(path.join(officeRoot, "characters/singles_cut", `staff_${no}.png`)));
}
console.log("1. 8 agent SOUL.md definitions, prompt store & staff images: ok");

// 2. 업무 지시 연쇄·다중 에이전트 선택·통합 보고서 구성 검증
const eventsCtx = { window: {} };
vm.createContext(eventsCtx);
vm.runInContext(fs.readFileSync(path.join(officeRoot, "core/events.js"), "utf8"), eventsCtx);

const KIS_EVENTS = eventsCtx.window.KIS_EVENTS;
assert.ok(KIS_EVENTS, "window.KIS_EVENTS not initialized");
assert.deepStrictEqual(Array.from(KIS_EVENTS.CANONICAL_STAFF_ORDER), AGENT_IDS);

const fullTask = KIS_EVENTS.makeTask("하남 EDC 인프라 PF 신규 딜 접수");
assert.strictEqual(fullTask.presetId, "new_deal");
assert.strictEqual(fullTask.selectedStaffIds.length, 8);
assert.strictEqual(KIS_EVENTS.classifyMarketEvent("발행어음 한도 소진 임박").id, "limit_mix");
assert.strictEqual(KIS_EVENTS.classifyMarketEvent("기준금리 인하").id, "rate_cut");

// 원하는 에이전트만 선택하면 선택된 에이전트만 연쇄 작동
const subsetTask = KIS_EVENTS.makeTask("기준금리 25bp 인하", { selectedStaffIds: ["project_manager", "ibpf", "risk"] });
const workStaffInSubset = Array.from(
  new Set(subsetTask.steps.filter((s) => !s.isHandoff && s.report).map((s) => s.staffId))
);
assert.deepStrictEqual(workStaffInSubset, ["project_manager", "ibpf", "risk"]);

// AI(Copilot) 산출물이 있으면 템플릿 대신 그대로 사용
const aiTask = KIS_EVENTS.makeTask("신규 딜 접수", {
  selectedStaffIds: ["project_manager"],
  aiReports: { project_manager: { headline: "AI가 만든 요약", bullets: ["AI 항목 1"] } }
});
const aiStep = aiTask.steps.find((s) => s.report);
assert.strictEqual(aiStep.report.headline, "AI가 만든 요약");
assert.strictEqual(aiStep.report.isAiGenerated, true);
const workflowTask = KIS_EVENTS.makeTask("가상 금리", {
  selectedStaffIds: ["retail", "risk"],
  workflowOrder: true,
  aiReports: {
    retail: { headline: "PB 의견", bullets: ["근거"] },
    risk: { headline: "리스크 의견", bullets: ["근거"] }
  }
});
assert.deepStrictEqual(Array.from(workflowTask.steps.filter((s) => s.report).map((s) => s.staffId)), ["retail", "risk"]);
assert.ok(workflowTask.steps.every((s) => !s.isHandoff), "아직 없는 부서간 전달을 연출하지 않는다");

// 에이전트별 산출물을 '하나의 통합 보고서'로 구성: 에이전트 이름이 아닌 주제별 소제목, 후속 조치 포함
const preset = KIS_EVENTS.MARKET_EVENT_PRESETS[1];
const reports = {};
for (const id of AGENT_IDS) {
  const r = KIS_EVENTS.buildStructuredStaffReport(id, preset, "", null);
  const soul = fs.readFileSync(path.join(kisRoot, "profiles", id, "SOUL.md"), "utf8");
  const coreResponsibilities = soul
    .split("## 핵심 책임\n")[1]
    .split("\n\n## 판단 기준")[0]
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => line.replace(/^[a-k]\.\s*/, ""));
  assert.ok(r.headline.includes("핵심 책임"), `${id} template headline must describe role responsibilities`);
  assert.deepStrictEqual(Array.from(r.bullets), coreResponsibilities, `${id} fallback must use its SOUL.md core responsibilities`);
  reports[id] = r;
}
const report = KIS_EVENTS.composeFinalReport({ title: preset.title, reports });
assert.ok(report.title.includes("통합 업무 보고서"));
assert.ok(report.executiveSummary.includes("응답"));
assert.ok(report.sections.length >= 5);
const names = Object.values(JSON.parse(JSON.stringify(KIS_EVENTS.STAFF_NAMES)));
assert.ok(report.sections.every((s) => !names.includes(s.heading)), "section headings must be topics, not agent names");
assert.strictEqual(report.actionItems.length, 0, "core responsibilities must not be presented as follow-up actions");
console.log("2. Agent chain, multi-select, AI report passthrough & integrated report composer: ok");

// 3. kanban_live.js 8개 에이전트 할당 및 인계 검증 (이전 5대 본부 프로필명 호환 포함)
function makeMockOffice() {
  const staff = AGENT_IDS.map((id, i) => ({ id, name: id, role: "", dept: id, floor: i < 4 ? 2 : 1, isLead: true }));
  const states = Object.fromEntries(staff.map((p) => [p.id, { state: "idle" }]));
  const handoffs = [];
  let board = [];
  const office = {
    live: true,
    staff,
    clearAll() {
      for (const p of staff) states[p.id] = { state: "idle" };
    },
    setState(id, opts) {
      states[id] = { ...states[id], ...opts };
      return true;
    },
    setBoard(items) {
      board = items;
    },
    playHandoff(payload) {
      handoffs.push(payload);
    }
  };
  return { office, states, handoffs, getBoard: () => board };
}

const fixture = makeMockOffice();
const kanbanTasks = [
  { id: "t1", title: "디지털 심사 일정 등록", assignee: "project_manager", status: "running", updated_at: 5 },
  { id: "t2", title: "IB·PF 딜 카드 작성", assignee: "ib", status: "running", updated_at: 4 },
  { id: "t3", title: "Portfolio Management 스크리닝", assignee: "comprehensive", status: "running", updated_at: 3 },
  { id: "t4", title: "홀세일 셀다운 수요 점검", assignee: "wholesale", status: "running", updated_at: 2 },
  { id: "t5", title: "리테일 금리 비교", assignee: "retail", status: "review", updated_at: 1 }
];

const liveCtx = {
  console,
  OFFICE: fixture.office,
  KANBAN: kanbanTasks,
  Date,
  document: {
    createElement() {
      return { remove() {} };
    },
    head: {
      appendChild(script) {
        script.onload();
      }
    },
    addEventListener() {}
  },
  setInterval() {
    return 1;
  }
};
liveCtx.window = liveCtx;
vm.createContext(liveCtx);
vm.runInContext(fs.readFileSync(path.join(officeRoot, "src/kanban_live.js"), "utf8"), liveCtx);

assert.strictEqual(fixture.states.project_manager.state, "working");
assert.strictEqual(fixture.states.ibpf.state, "working"); // 이전 프로필명 ib -> ibpf
assert.strictEqual(fixture.states.comprehensive.state, "working");
assert.strictEqual(fixture.states.wholesale.state, "working");
assert.strictEqual(fixture.states.retail.state, "review");
assert.strictEqual(fixture.handoffs.length, 5);
console.log("3. Kanban live 8-agent allocation & handoff: ok");
