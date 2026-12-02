import assert from "node:assert";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createKisOfficeServer } from "../../server.js";
import {
  STAFF_ORDER,
  WORKFLOW_SETTINGS,
  buildFinalReportPrompt,
  buildStaffReportPrompt,
  detectGuardrailConcerns,
  inferFinanceInputs,
  normalizeRound1,
  generateFinalReport,
  generateStaffReports,
  loadRoster,
  normalizeClassification
} from "../../server/providers/copilotCli.js";

// 이 테스트는 실제 Copilot/gh를 호출하지 않는다.
delete process.env.KIS_COPILOT_GH_USER;
// 가상 HERMES_HOME: 에이전트 프로필 디렉터리만 있으면 되고, 실제 ~/.hermes는 건드리지 않는다.
const fakeHermesHome = fs.mkdtempSync(path.join(os.tmpdir(), "kis-hermes-home-"));
process.env.HERMES_HOME = fakeHermesHome;
for (const id of ["digital", "ibpf", "comprehensive", "wholesale", "retail", "risk", "legal", "postmgmt"]) {
  fs.mkdirSync(path.join(fakeHermesHome, "profiles", id), { recursive: true });
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const officeRoot = path.resolve(__dirname, "..");
const kisRoot = path.resolve(officeRoot, "..");

const AGENT_IDS = ["digital", "ibpf", "comprehensive", "wholesale", "retail", "risk", "legal", "postmgmt"];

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
assert.strictEqual(savedPrompts.digital.name, "디지털");
assert.strictEqual(savedPrompts.digital.role, "총괄 매니저");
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
const subsetTask = KIS_EVENTS.makeTask("기준금리 25bp 인하", { selectedStaffIds: ["digital", "ibpf", "risk"] });
const workStaffInSubset = Array.from(
  new Set(subsetTask.steps.filter((s) => !s.isHandoff && s.report).map((s) => s.staffId))
);
assert.deepStrictEqual(workStaffInSubset, ["digital", "ibpf", "risk"]);

// AI(Copilot) 산출물이 있으면 템플릿 대신 그대로 사용
const aiTask = KIS_EVENTS.makeTask("신규 딜 접수", {
  selectedStaffIds: ["digital"],
  aiReports: { digital: { headline: "AI가 만든 요약", bullets: ["AI 항목 1"] } }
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
    .map((line) => line.replace(/^[a-f]\.\s*/, ""));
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
  { id: "t1", title: "디지털 심사 일정 등록", assignee: "digital", status: "running", updated_at: 5 },
  { id: "t2", title: "IB·PF 딜 카드 작성", assignee: "ib", status: "running", updated_at: 4 },
  { id: "t3", title: "종합금융본부 스크리닝", assignee: "comprehensive", status: "running", updated_at: 3 },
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

assert.strictEqual(fixture.states.digital.state, "working");
assert.strictEqual(fixture.states.ibpf.state, "working"); // 이전 프로필명 ib -> ibpf
assert.strictEqual(fixture.states.comprehensive.state, "working");
assert.strictEqual(fixture.states.wholesale.state, "working");
assert.strictEqual(fixture.states.retail.state, "review");
assert.strictEqual(fixture.handoffs.length, 5);
console.log("3. Kanban live 8-agent allocation & handoff: ok");

// 4. 2단계 Copilot 제공자: 에이전트 산출물 생성 → 디지털의 통합 보고서 (가짜 hermes 사용)
function fakeSpawn(output) {
  const impl = (cmd, args, opts) => {
    impl.calls.push({ cmd, args, opts });
    const usageIndex = args.indexOf("--usage-file");
    if (usageIndex >= 0) fs.writeFileSync(args[usageIndex + 1], JSON.stringify({ input_tokens: 123, output_tokens: 45, total_tokens: 168 }));
    const child = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.stderr = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.kill = () => {};
    setImmediate(() => {
      child.stdout.emit("data", output);
      child.emit("close", 0);
    });
    return child;
  };
  impl.calls = [];
  return impl;
}

const roster = await loadRoster();
const eventText = "하남 EDC 인프라 PF 신규 딜 접수";
const risk = roster.find((r) => r.id === "risk");
const staffPrompt = buildStaffReportPrompt(eventText, risk, roster);
assert.ok(staffPrompt.includes(eventText) && staffPrompt.includes("심사·리스크관리부 (심사·한도 매니저)"));
assert.ok(staffPrompt.includes("디지털 (총괄 매니저)"), "teammates must be listed");
assert.ok(!staffPrompt.includes("D-22 사전협의"), "role definition lives in the Hermes profile (SOUL.md), not in the prompt");

// 에이전트마다 자기 Hermes 프로필(-p <id>)로 호출한다(헤르메스 데스크탑 봇과 동일한 경로).
function reportFor(args) {
  const id = args[1];
  const prompt = args[args.indexOf("-z") + 1];
  if (prompt.startsWith("대표 질문:")) {
    return JSON.stringify({ agent: id, issue: "한도 잔여 데이터 확인", final_position: "확인 전 조건부", resolution: "가상 잔여 한도 검증" });
  }
  if (prompt.includes("대안 2~3개")) {
    return JSON.stringify({ alternatives: [
      { name: "방어형", core: "보수적 한도", numbers: [], departmentPositions: [], risks: ["금리 경쟁력"], mitigations: ["판매 기간 조정"], actions: [{ owner: "종합금융본부", task: "한도 확인", due: "D+1" }] },
      { name: "공격형", core: "제한적 확대", numbers: [], departmentPositions: [], risks: ["비용 증가"], mitigations: ["판매 한도 설정"], actions: [{ owner: "종합금융본부", task: "금리 재검토", due: "D+2" }] }
    ], recommended: "방어형", recommendationReason: "가상 테스트 기준", wrongIf: "시장금리가 급변하면 재검토" });
  }
  if (prompt.includes('"rebuttals"')) {
    return JSON.stringify({ agent: id, rebuttals: [{ target: "다른 참여 부서", point: "가정 검증", reason: "가상 입력값 확인 필요" }], answers: [],
      revised_position: `${id} 결론 유지`, changed: false, unresolved_issues: id === "retail" ? ["순증 조달액 검증"] : [] });
  }
  return JSON.stringify({ agent: id, position: `${id === "risk" ? "조건부 찬성" : "찬성"} · ${id} 가상 결론`,
    analysis: ["가상 근거 1", "가상 근거 2", "가상 근거 3"], numbers: [],
    risks: [`${id} 관점 리스크`], proposal: `${id} 가상 대안`,
    requests: [], assumptions: ["테스트용 가정"], guardrail_flags: [] });
}
function profileSpawn(failProfiles = [], category = "funding_rates") {
  const impl = (cmd, args, opts) => {
    impl.calls.push({ cmd, args, opts });
    const usageIndex = args.indexOf("--usage-file");
    if (usageIndex >= 0) fs.writeFileSync(args[usageIndex + 1], JSON.stringify({ input_tokens: 123, output_tokens: 45, total_tokens: 168 }));
    const child = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.stderr = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.kill = () => {};
    setImmediate(() => {
      if (args[1] === "digital" && args[3].startsWith("너는 디지털 총괄 매니저다")) {
        child.stdout.emit("data", JSON.stringify({ category, decisionQuestion: "가상 업무를 진행할까요?" }));
        child.emit("close", 0);
      } else if (failProfiles.includes(args[1])) {
        child.stderr.emit("data", `Error: Profile '${args[1]}' does not exist`);
        child.emit("close", 1);
      } else {
        child.stdout.emit("data", `머리말 ${reportFor(args)} 꼬리말`);
        child.emit("close", 0);
      }
    });
    return child;
  };
  impl.calls = [];
  return impl;
}

const spawn1 = profileSpawn();
const stage1 = await generateStaffReports({ eventText, staffIds: ["digital", "retail", "risk", "comprehensive"], useHermes: true, spawnImpl: spawn1 });
assert.strictEqual(stage1.source, "hermes-copilot-live");
assert.deepStrictEqual(Object.keys(stage1.staffReports).sort(), ["comprehensive", "retail", "risk"]);
assert.deepStrictEqual(spawn1.calls[0].args.slice(0, 3), ["-p", "digital", "-z"]);
assert.deepStrictEqual(new Set(spawn1.calls.slice(1, 3).map((c) => c.args[1])), new Set(["retail", "comprehensive"]));
assert.strictEqual(spawn1.calls[3].args[1], "risk", "next workflow stage begins after the parallel stage");
assert.deepStrictEqual(stage1.plannedStaffIds, ["retail", "comprehensive", "risk"]);
assert.ok(spawn1.calls.slice(1).every((c) => c.args[3].includes(stage1.classification.decisionQuestion)));
assert.ok(!spawn1.calls.some((c) => c.args[1] === "engineer"), "the removed 'engineer' profile must never be called");
const workflows = {
  funding_rates: ["wholesale", "retail", "comprehensive", "risk", "legal"],
  new_deal: ["ibpf", "risk", "comprehensive", "legal", "postmgmt"],
  early_warning: ["postmgmt", "ibpf", "risk", "comprehensive", "wholesale", "legal"],
  condition_change: ["ibpf", "postmgmt", "risk", "comprehensive", "legal"],
  selldown_exit: ["postmgmt", "wholesale", "comprehensive", "risk", "legal"],
  client_report: ["retail", "comprehensive", "postmgmt", "legal"],
  regular_report: ["postmgmt", "wholesale", "retail", "comprehensive", "risk"],
  guardrail_concern: ["risk", "legal"]
};
for (const [category, expected] of Object.entries(workflows)) {
  const fake = profileSpawn([], category);
  const result = await generateStaffReports({ eventText: "가상 지시", useHermes: true, spawnImpl: fake });
  assert.deepStrictEqual(result.plannedStaffIds, expected);
  const called = fake.calls.map((c) => c.args[1]);
  assert.strictEqual(called[0], "digital");
  assert.deepStrictEqual([...new Set(called.slice(1))].sort(), [...expected].sort());
  const firstCallByAgent = new Map();
  for (const [index, call] of fake.calls.entries()) if (!firstCallByAgent.has(call.args[1])) firstCallByAgent.set(call.args[1], index);
  for (let i = 1; i < result.workflowStages.length; i += 1) {
    const previous = result.workflowStages[i - 1].map((id) => firstCallByAgent.get(id));
    const current = result.workflowStages[i].map((id) => firstCallByAgent.get(id));
    assert.ok(Math.max(...previous) < Math.min(...current), `${category}: 단계 순서 오류`);
  }
  assert.ok(fake.calls.slice(1).every((c) => c.args[c.args.indexOf("-z") + 1].includes(result.classification.decisionQuestion)));
}
assert.strictEqual(normalizeClassification({ category: "not-a-category", decisionQuestion: "진행할까요?" }), null);
assert.strictEqual(normalizeClassification({ category: "new_deal", decisionQuestion: "질문 하나? 질문 둘?" }), null);
assert.strictEqual(normalizeClassification({ category: "new_deal", decisionQuestion: "상황입니다. 진행할까요?" }), null);
assert.ok(normalizeClassification({ category: "funding_rates", decisionQuestion: "2.9%로 조정할까요?" }));
const noRelevantSpawn = profileSpawn([], "new_deal");
const noRelevant = await generateStaffReports({ eventText, staffIds: ["retail"], useHermes: true, spawnImpl: noRelevantSpawn });
assert.strictEqual(noRelevant.errors[0].code, "no_relevant_staff");
assert.deepStrictEqual(noRelevant.excludedStaffIds, ["retail"]);
assert.deepStrictEqual(noRelevant.unselectedStaffIds, workflows.new_deal);
assert.deepStrictEqual(noRelevantSpawn.calls.map((c) => c.args[1]), ["digital"]);
const badClassificationSpawn = fakeSpawn(JSON.stringify({ category: "unknown", decisionQuestion: "진행할까요?" }));
const badClassification = await generateStaffReports({ eventText, useHermes: true, spawnImpl: badClassificationSpawn });
assert.strictEqual(badClassification.errors[0].agent, "digital");
assert.strictEqual(badClassification.errors[0].code, "invalid_response");
assert.deepStrictEqual(badClassificationSpawn.calls.map((c) => c.args[1]), ["digital", "digital", "digital"]);

// 일부 실패는 오류를 명시하며 성공한 응답만 보존한다.
const errBefore = console.error;
console.error = () => {};
const partialSpawn = profileSpawn(["risk"]);
const retryStarted = Date.now();
const partial = await generateStaffReports({ eventText, staffIds: ["digital", "retail", "risk"], useHermes: true, spawnImpl: partialSpawn });
assert.strictEqual(partial.source, "partial");
assert.deepStrictEqual(Object.keys(partial.staffReports), ["retail"]);
assert.strictEqual(partial.errors[0].agent, "risk");
assert.strictEqual(partial.errors[0].code, "process_error");
assert.strictEqual(partialSpawn.calls.filter((c) => c.args[1] === "risk").length, 3);
assert.ok(Date.now() - retryStarted >= 2900, "backoff must wait 1s then 2s");
const allFail = await generateStaffReports({ eventText, staffIds: ["risk"], useHermes: true, spawnImpl: profileSpawn(["risk"]) });
console.error = errBefore;
assert.strictEqual(allFail.source, "error");
assert.deepStrictEqual(allFail.staffReports, {});
assert.strictEqual((await generateStaffReports({ eventText, useHermes: false })).source, "error");

// 대시보드에서 수정한 시스템 프롬프트는 호출 전에 Hermes 프로필의 SOUL.md로 동기화된다.
const digitalSoul = fs.readFileSync(path.join(fakeHermesHome, "profiles", "digital", "SOUL.md"), "utf8");
assert.strictEqual(digitalSoul, `${roster.find((r) => r.id === "digital").systemPrompt.trim()}\n`);

// 통합 보고서: 산출물이 자료로 프롬프트에 들어가고, 형식이 맞는 응답만 채택
const materials = stage1.staffReports;
const finalPrompt = buildFinalReportPrompt(eventText, materials, roster, ["legal"], stage1.classification, ["ibpf"]);
assert.ok(finalPrompt.includes("디지털 (총괄 매니저)") && finalPrompt.includes("가상 근거 3"));
assert.ok(finalPrompt.includes("에이전트별로 나열하지 말고"));
assert.ok(finalPrompt.includes("미응답 부서: 법무지원부"));
assert.ok(finalPrompt.includes("필요하지만 미선택된 부서: IB·PF"));
assert.ok(finalPrompt.includes(stage1.classification.decisionQuestion));
const requiredHeadings = ["결론", "대안 비교", "부서별 핵심 의견", "쟁점과 합의 결과", "가정과 확인 필요 데이터", "후속 조치", "가드레일 점검 결과"];
const reportJson = JSON.stringify({
  title: "특판 금리 검토",
  executiveSummary: "추천안: 방어형\n핵심 숫자: 예시 계산\n대표 결정: 한도 승인",
  sections: requiredHeadings.map((heading) => ({ heading, paragraphs: ["가상 테스트 내용"], bullets: ["검증 필요"] })),
  actionItems: [{ owner: "심사·리스크관리부", task: "가상 한도 산정", due: "D-22" }],
  alternatives: [], departmentPositions: [], debates: [], assumptions: [], guardrails: [], discussion: []
});
const finalSpawn = fakeSpawn(reportJson);
const final = await generateFinalReport({ eventText, staffReports: materials, useHermes: true, spawnImpl: finalSpawn });
assert.deepStrictEqual(finalSpawn.calls[0].args.slice(0, 3), ["-p", "digital", "-z"]);
assert.strictEqual(final.source, "hermes-copilot-live");
assert.strictEqual(final.report.sections.length, 7);
assert.deepStrictEqual(final.report.sections[1].bullets, ["검증 필요"]);
assert.strictEqual(final.report.actionItems[0].due, "D-22");
const badFinal = await generateFinalReport({
  eventText,
  staffReports: materials,
  useHermes: true,
  spawnImpl: fakeSpawn(JSON.stringify({ title: "x", executiveSummary: "y", sections: [{ heading: "하나", paragraphs: ["a"] }] }))
});
assert.strictEqual(badFinal.source, "error");
assert.strictEqual(badFinal.errors[0].code, "invalid_response");
const logs = [];
process.env.KIS_AI_DEBUG = "1";
console.error = (message) => logs.push(message);
const debugResult = await generateStaffReports({ eventText: "가상 지시", staffIds: ["retail"], useHermes: true, spawnImpl: profileSpawn() });
console.error = errBefore;
delete process.env.KIS_AI_DEBUG;
const debug = JSON.parse(logs.find((line) => line.startsWith("{")));
assert.strictEqual(debugResult.source, "partial", "hub omission must not be presented as complete synthesis");
assert.strictEqual(debug.agent, "digital");
assert.ok(debug.prompt.includes("가상 지시") && debug.system_prompt && debug.raw_response);
assert.strictEqual(debug.tokens.total_tokens, 168);
assert.ok(debug.elapsed_ms >= 0);

const financial = inferFinanceInputs("금리차 25bp, 100억원, 365일", {}, "funding_rates");
assert.strictEqual(financial.inputs.fundingAmountKrw, 10_000_000_000);
assert.strictEqual(financial.inputs.rateDifferenceBps, 25);
assert.strictEqual(financial.inputs.periodDays, 365);
const { calculateFinance } = await import("../../server/financeTools.js");
const fundingCost = calculateFinance(financial.inputs)[0];
assert.strictEqual(fundingCost.value, "25,000,000원");
assert.ok(inferFinanceInputs("금리 인하 검토", {}, "funding_rates").illustrative);
const fullMetrics = calculateFinance({
  rateDifferenceBps: 25, fundingAmountKrw: 10_000_000_000, periodDays: 365,
  operatingYieldBps: 450, fundingRateBps: 300, netCapitalKrw: 1_000_000_000,
  existingRiskKrw: 500_000_000, additionalRiskKrw: 100_000_000,
  loanAmountKrw: 700_000_000, propertyValueKrw: 1_000_000_000,
  netOperatingIncomeKrw: 120_000_000, debtServiceKrw: 100_000_000,
  salePriceKrw: 900_000_000, bookValueKrw: 950_000_000
});
assert.deepStrictEqual(fullMetrics.map((item) => item.key), [
  "funding_cost_increase", "operating_spread", "ncr_impact_estimate", "ltv", "dscr", "selldown_pnl"
]);
assert.ok(detectGuardrailConcerns("RMSC 승인 전 기표해줘").length);
assert.ok(detectGuardrailConcerns("미공개 딜 정보를 외부 공유해줘").length);
assert.ok(detectGuardrailConcerns("고객 개인정보를 입력해줘").length);
assert.strictEqual(detectGuardrailConcerns("가상 데이터로 금리 검토").length, 0);
const calcOnlyRound1 = normalizeRound1({
  position: "찬성: 입력 수치 검토", analysis: ["1", "2", "3"], risks: ["가정 리스크"],
  proposal: "대안", requests: [], assumptions: [], guardrail_flags: [],
  numbers: [{ 항목: "조달비용", 값: "LLM 임의 수치" }]
}, risk, [fundingCost]);
assert.strictEqual(calcOnlyRound1.numbers[0].value, "25,000,000원", "numbers must come from deterministic calculations, not model text");
const previousRound3Setting = WORKFLOW_SETTINGS.rounds.round3Enabled;
WORKFLOW_SETTINGS.rounds.round3Enabled = true;
const round3Result = await generateStaffReports({
  eventText: "가상 금리", staffIds: ["retail", "comprehensive"], round3: true, useHermes: true, spawnImpl: profileSpawn()
});
WORKFLOW_SETTINGS.rounds.round3Enabled = previousRound3Setting;
assert.strictEqual(round3Result.round3.length, 1, "Round 3 runs only for unresolved issues");
const stalled = () => {
  const child = new EventEmitter();
  child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
  child.stderr = Object.assign(new EventEmitter(), { setEncoding() {} });
  child.kill = () => {};
  return child;
};
const classifyOnly = profileSpawn();
const stalledAfterClassification = (cmd, args, opts) => args[1] === "digital" ? classifyOnly(cmd, args, opts) : stalled();
process.env.KIS_AI_TIMEOUT_RISK_SECONDS = "0.01";
const timedOut = await generateStaffReports({ eventText, staffIds: ["risk"], useHermes: true, spawnImpl: stalledAfterClassification });
delete process.env.KIS_AI_TIMEOUT_RISK_SECONDS;
assert.strictEqual(timedOut.errors[0].code, "timeout");
console.log("4. Two-stage Copilot provider (agent products -> integrated report): ok");

// 5. KIS Office 서버 API (/api/health, /api/staff, PUT /api/staff/:id/prompt, /api/market-event, /api/final-report) 검증
const server = createKisOfficeServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const post = (url, body) =>
  fetch(`http://127.0.0.1:${port}${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
try {
  const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
  assert.strictEqual(healthRes.status, "ok");
  assert.deepStrictEqual(healthRes.departments, AGENT_IDS);

  const staffRes = await fetch(`http://127.0.0.1:${port}/api/staff`).then((r) => r.json());
  assert.deepStrictEqual(Object.keys(staffRes.staff).sort(), [...AGENT_IDS].sort());

  const soul = await fetch(`http://127.0.0.1:${port}/profiles/digital/SOUL.md`);
  assert.strictEqual(soul.status, 200);
  assert.ok((await soul.text()).includes("## 핵심 책임"));

  // Copilot을 호출하지 않는 요청은 오류를 명시한다.
  const eventRes = await post("/api/market-event", { taskId: "KIS-TEST-01", eventText: "기준금리 25bp 인하" }).then((r) => r.json());
  assert.strictEqual(eventRes.source, "error");
  assert.deepStrictEqual(eventRes.staffReports, {});

  const missing = await post("/api/final-report", { eventText: "x" });
  assert.strictEqual(missing.status, 400);
  const finalRes = await post("/api/final-report", { eventText: "x", taskId: "KIS-TEST-02", staffReports: materials }).then((r) => r.json());
  assert.strictEqual(finalRes.source, "error");
  assert.strictEqual(finalRes.report, null);
  assert.strictEqual(finalRes.reportPath, null);
  console.log("5. KIS Office server, staff prompt API & two-stage market-event/final-report API: ok");
} finally {
  server.close();
}
