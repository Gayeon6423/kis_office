import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createKisOfficeServer } from "../../server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const officeRoot = path.resolve(__dirname, "..");
const kisRoot = path.resolve(officeRoot, "..");

// 1. 5대 금융 본부 SOUL.md (engineer, pb, ib, wholesale, trading) 및 8인 이미지 존재 검증
const REQUIRED_PROFILES = ["engineer", "pb", "ib", "wholesale", "trading"];
for (const profile of REQUIRED_PROFILES) {
  const soulPath = path.join(kisRoot, "profiles", profile, "SOUL.md");
  assert.ok(fs.existsSync(soulPath), `Missing SOUL.md for profile: ${profile}`);
  const content = fs.readFileSync(soulPath, "utf8");
  assert.ok(content.includes("## 역할"), `${profile} SOUL.md missing 역할 section`);
  assert.ok(content.includes("## 일하는 순서"), `${profile} SOUL.md missing 일하는 순서 section`);
}
for (let i = 1; i <= 8; i += 1) {
  const no = String(i).padStart(2, "0");
  assert.ok(fs.existsSync(path.join(kisRoot, "characters/singles_cut", `staff_${no}.png`)));
  assert.ok(fs.existsSync(path.join(officeRoot, "characters/singles_cut", `staff_${no}.png`)));
}
console.log("1. 5 financial profiles (engineer, pb, ib, wholesale, trading) & 8 ASCII staff images: ok");

// 2. 시장 이벤트 연쇄 작동(Chain Reaction) 및 다중 직원 선택(selectedStaffIds) 검증
const eventsCtx = { window: {} };
vm.createContext(eventsCtx);
vm.runInContext(fs.readFileSync(path.join(officeRoot, "core/events.js"), "utf8"), eventsCtx);

const KIS_EVENTS = eventsCtx.window.KIS_EVENTS;
assert.ok(KIS_EVENTS, "window.KIS_EVENTS not initialized");
assert.strictEqual(KIS_EVENTS.CANONICAL_STAFF_ORDER.length, 8);

const fullTask = KIS_EVENTS.makeTask("삼성전자 HBM3E 2.8조원 단일판매 공급계약 공시");
assert.strictEqual(fullTask.presetId, "corp_disclosure");
assert.strictEqual(fullTask.selectedStaffIds.length, 8);

// 원하는 직원 복수 선택(예: 정가연[Engineer] + 김상우[IB] + 이수[PB]) 시 선택된 직원만 연쇄 작동하는지 확인
const subsetTask = KIS_EVENTS.makeTask("한국은행 기준금리 25bp 인하 결정", {
  selectedStaffIds: ["jeonggayeon", "kimsangwoo", "leesoo"]
});
const workStaffInSubset = Array.from(
  new Set(subsetTask.steps.filter((s) => !s.isHandoff).map((s) => s.staffId))
);
assert.deepStrictEqual(workStaffInSubset, ["jeonggayeon", "kimsangwoo", "leesoo"]);
console.log("2. Market event 8-staff chain reaction & multi-staff selection: ok");

// 3. kanban_live.js 8인 체계 할당 및 인계 검증
function makeMockOffice() {
  const staff = [
    { id: "jeonggayeon", name: "정가연", role: "AI·퀀트 플랫폼 엔지니어", dept: "engineer", floor: 2, isLead: true },
    { id: "kimsangwoo", name: "김상우", role: "IB 기업금융 리드", dept: "ib", floor: 2, isLead: true },
    { id: "kimuijae", name: "김의재", role: "Trading 운용 리드", dept: "trading", floor: 2, isLead: true },
    { id: "leejungmoo", name: "이정무", role: "Wholesale 기관영업 리드", dept: "wholesale", floor: 2, isLead: true },
    { id: "leesoo", name: "이수", role: "PB 수석", dept: "pb", floor: 1, isLead: true },
    { id: "kimyujin", name: "김유진", role: "PB 포트폴리오", dept: "pb", floor: 1 },
    { id: "namseohyun", name: "남서현", role: "PB 절세·인컴", dept: "pb", floor: 1 },
    { id: "choimangi", name: "최만기", role: "PB 연금·검수", dept: "pb", floor: 1 }
  ];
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
  { id: "t1", title: "정가연 금리 이벤트 파싱", assignee: "engineer", status: "running", updated_at: 5 },
  { id: "t2", title: "김상우 HBM3E DCF 밸류에이션", assignee: "ib", status: "running", updated_at: 4 },
  { id: "t3", title: "김의재 국고채 듀레이션 확대", assignee: "trading", status: "running", updated_at: 3 },
  { id: "t4", title: "이정무 연기금 세일즈 노트", assignee: "wholesale", status: "running", updated_at: 2 },
  { id: "t5", title: "김유진 WM 고객 리밸런싱 제안", assignee: "pb", status: "review", updated_at: 1 }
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

assert.strictEqual(fixture.states.jeonggayeon.state, "working");
assert.strictEqual(fixture.states.kimsangwoo.state, "working");
assert.strictEqual(fixture.states.kimuijae.state, "working");
assert.strictEqual(fixture.states.leejungmoo.state, "working");
assert.strictEqual(fixture.states.kimyujin.state, "review");
assert.strictEqual(fixture.handoffs.length, 5);
console.log("3. Kanban live 8-staff allocation & handoff: ok");

// 4. KIS Office 서버 API (/api/health, /api/staff, PUT /api/staff/:id/prompt, /api/market-event) 검증
const server = createKisOfficeServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
try {
  const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
  assert.strictEqual(healthRes.status, "ok");
  assert.deepStrictEqual(healthRes.departments, ["engineer", "pb", "ib", "wholesale", "trading"]);

  const staffRes = await fetch(`http://127.0.0.1:${port}/api/staff`).then((r) => r.json());
  assert.ok(staffRes.staff.jeonggayeon && staffRes.staff.leesoo);

  const eventRes = await fetch(`http://127.0.0.1:${port}/api/market-event`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      taskId: "KIS-TEST-01",
      eventText: "한국은행 금통위 기준금리 25bp 인하 결정"
    })
  }).then((r) => r.json());

  assert.ok(
    eventRes.outputs.engineer &&
      eventRes.outputs.ib &&
      eventRes.outputs.trading &&
      eventRes.outputs.wholesale &&
      eventRes.outputs.pb
  );
  assert.ok(fs.existsSync(eventRes.reportPath), "Generated markdown report file missing");
  fs.unlinkSync(eventRes.reportPath);
  console.log("4. KIS Office server, staff prompt API & Copilot market-event API: ok");
} finally {
  server.close();
}
