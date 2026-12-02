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
  buildFinalReportPrompt,
  buildStaffReportPrompt,
  generateFinalReport,
  generateStaffReports,
  loadRoster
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

// 에이전트별 산출물을 '하나의 통합 보고서'로 구성: 에이전트 이름이 아닌 주제별 소제목, 후속 조치 포함
const preset = KIS_EVENTS.MARKET_EVENT_PRESETS[1];
const reports = {};
for (const id of AGENT_IDS) {
  const r = KIS_EVENTS.buildStructuredStaffReport(id, preset, "", null);
  assert.ok(r.headline && r.bullets.length >= 3, `${id} template report incomplete`);
  reports[id] = r;
}
const report = KIS_EVENTS.composeFinalReport({ title: preset.title, reports });
assert.ok(report.title.includes("통합 업무 보고서"));
assert.ok(report.executiveSummary.includes("8개 에이전트"));
assert.ok(report.sections.length >= 5);
const names = Object.values(JSON.parse(JSON.stringify(KIS_EVENTS.STAFF_NAMES)));
assert.ok(report.sections.every((s) => !names.includes(s.heading)), "section headings must be topics, not agent names");
assert.ok(report.actionItems.length >= 6 && report.actionItems.every((a) => a.owner && a.task));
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
  return JSON.stringify({ headline: `${id} 요약`, bullets: [`${id} 항목 1`, `${id} 항목 2`] });
}
function profileSpawn(failProfiles = []) {
  const impl = (cmd, args, opts) => {
    impl.calls.push({ cmd, args, opts });
    const child = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.stderr = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.kill = () => {};
    setImmediate(() => {
      if (failProfiles.includes(args[1])) {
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
const stage1 = await generateStaffReports({ eventText, staffIds: ["digital", "risk"], useHermes: true, spawnImpl: spawn1 });
assert.strictEqual(stage1.source, "hermes-copilot-live");
assert.deepStrictEqual(Object.keys(stage1.staffReports).sort(), ["digital", "risk"]);
assert.deepStrictEqual(spawn1.calls.map((c) => c.args.slice(0, 3)).sort(), [["-p", "digital", "-z"], ["-p", "risk", "-z"]]);
assert.ok(!spawn1.calls.some((c) => c.args[1] === "engineer"), "the removed 'engineer' profile must never be called");

// 일부 에이전트가 실패(프로필 없음 등)해도 나머지 산출물은 살린다. 전원 실패면 템플릿 fallback.
const errBefore = console.error;
console.error = () => {};
const partial = await generateStaffReports({ eventText, staffIds: ["digital", "risk"], useHermes: true, spawnImpl: profileSpawn(["risk"]) });
assert.strictEqual(partial.source, "hermes-copilot-live");
assert.deepStrictEqual(Object.keys(partial.staffReports), ["digital"]);
const allFail = await generateStaffReports({ eventText, staffIds: ["digital"], useHermes: true, spawnImpl: profileSpawn(["digital"]) });
console.error = errBefore;
assert.strictEqual(allFail.source, "template-fallback");
assert.strictEqual(allFail.staffReports, null);
assert.strictEqual((await generateStaffReports({ eventText, useHermes: false })).staffReports, null);

// 대시보드에서 수정한 시스템 프롬프트는 호출 전에 Hermes 프로필의 SOUL.md로 동기화된다.
const digitalSoul = fs.readFileSync(path.join(fakeHermesHome, "profiles", "digital", "SOUL.md"), "utf8");
assert.strictEqual(digitalSoul, `${roster.find((r) => r.id === "digital").systemPrompt.trim()}\n`);

// 통합 보고서: 산출물이 자료로 프롬프트에 들어가고, 형식이 맞는 응답만 채택
const materials = stage1.staffReports;
const finalPrompt = buildFinalReportPrompt(eventText, materials, roster);
assert.ok(finalPrompt.includes("디지털 (총괄 매니저)") && finalPrompt.includes("risk 항목 2"));
assert.ok(finalPrompt.includes("에이전트별로 나열하지 말고"));
const reportJson = JSON.stringify({
  title: "통합 보고서",
  executiveSummary: "요약",
  sections: [
    { heading: "개요", paragraphs: ["문단"], bullets: ["항목"] },
    { heading: "리스크", paragraphs: ["문단"] }
  ],
  actionItems: [{ owner: "심사·리스크관리부", task: "한도 산정", due: "D-22" }]
});
const finalSpawn = fakeSpawn(reportJson);
const final = await generateFinalReport({ eventText, staffReports: materials, useHermes: true, spawnImpl: finalSpawn });
assert.deepStrictEqual(finalSpawn.calls[0].args.slice(0, 3), ["-p", "digital", "-z"]);
assert.strictEqual(final.source, "hermes-copilot-live");
assert.strictEqual(final.report.sections.length, 2);
assert.deepStrictEqual(final.report.sections[1].bullets, []);
assert.strictEqual(final.report.actionItems[0].due, "D-22");
const badFinal = await generateFinalReport({
  eventText,
  staffReports: materials,
  useHermes: true,
  spawnImpl: fakeSpawn(JSON.stringify({ title: "x", executiveSummary: "y", sections: [{ heading: "하나", paragraphs: ["a"] }] }))
});
assert.strictEqual(badFinal.source, "template-fallback");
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

  // Copilot을 호출하지 않는 요청(useHermes 미지정)은 템플릿 fallback 신호를 돌려준다.
  const eventRes = await post("/api/market-event", { taskId: "KIS-TEST-01", eventText: "기준금리 25bp 인하" }).then((r) => r.json());
  assert.strictEqual(eventRes.source, "template-fallback");
  assert.strictEqual(eventRes.staffReports, null);

  const missing = await post("/api/final-report", { eventText: "x" });
  assert.strictEqual(missing.status, 400);
  const finalRes = await post("/api/final-report", { eventText: "x", taskId: "KIS-TEST-02", staffReports: materials }).then((r) => r.json());
  assert.strictEqual(finalRes.source, "template-fallback");
  assert.strictEqual(finalRes.report, null);
  assert.strictEqual(finalRes.reportPath, null);
  console.log("5. KIS Office server, staff prompt API & two-stage market-event/final-report API: ok");
} finally {
  server.close();
}
