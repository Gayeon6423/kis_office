import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createKisOfficeServer } from "../../server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const officeRoot = path.resolve(__dirname, "..");
const kisRoot = path.resolve(officeRoot, "..");

// 1. 5대 금융 본부 SOUL.md 존재 및 필수 섹션 검증
const REQUIRED_PROFILES = ["aidev", "pb", "ib", "wholesale", "trading"];
for (const profile of REQUIRED_PROFILES) {
  const soulPath = path.join(kisRoot, "profiles", profile, "SOUL.md");
  assert.ok(fs.existsSync(soulPath), `Missing SOUL.md for profile: ${profile}`);
  const content = fs.readFileSync(soulPath, "utf8");
  assert.ok(content.includes("## 역할"), `${profile} SOUL.md missing 역할 section`);
  assert.ok(content.includes("## 일하는 순서"), `${profile} SOUL.md missing 일하는 순서 section`);
  assert.ok(content.includes("## 금지사항"), `${profile} SOUL.md missing 금지사항 section`);
}
console.log("1. 5 financial profiles (aidev, pb, ib, wholesale, trading) SOUL.md check: ok");

// 2. 시장 이벤트 연쇄 작동(Chain Reaction) 파이프라인 검증
const eventsCtx = { window: {} };
vm.createContext(eventsCtx);
vm.runInContext(fs.readFileSync(path.join(officeRoot, "core/events.js"), "utf8"), eventsCtx);

const KIS_EVENTS = eventsCtx.window.KIS_EVENTS;
assert.ok(KIS_EVENTS, "window.KIS_EVENTS not initialized");

const rateTask = KIS_EVENTS.makeTask("한국은행 기준금리 25bp 전격 인하 결정");
assert.strictEqual(rateTask.presetId, "rate_cut");

const corpTask = KIS_EVENTS.makeTask("삼성전자 HBM3E 2.8조원 단일판매 공급계약 공시");
assert.strictEqual(corpTask.presetId, "corp_disclosure");

// 연쇄 파이프라인이 5개 본부(aidev -> ib -> trading -> wholesale -> pb) 순서로 산출물을 만드는지 확인
const artifactOrder = Array.from(corpTask.steps.filter((s) => s.artifactKey).map((s) => s.artifactKey));
assert.deepStrictEqual(artifactOrder, ["aidev", "ib", "trading", "wholesale", "pb"]);

// 컴플라이언스 검수(qa_desk) 및 금소법 반려 재작업(rework) 루프 포함 확인
const qaStep = corpTask.steps.find((s) => s.zoneId === "qa_desk" && s.rework);
assert.ok(qaStep, "Compliance gate step with rework loop missing");
assert.strictEqual(qaStep.staffId, "gangpanjeong");
assert.strictEqual(qaStep.rework.dept, "pb");
console.log("2. Market event chain reaction (aidev -> ib -> trading -> wholesale -> pb -> qa): ok");

// 3. kanban_live.js 5대 금융 본부 할당 및 인계 검증
function makeMockOffice() {
  const staff = [
    { id: "handoyun", name: "한도윤", role: "AI개발자 리드", dept: "aidev", isLead: true },
    { id: "songharin", name: "송하린", role: "퀀트 데이터 엔지니어", dept: "aidev" },
    { id: "gangpanjeong", name: "강판정", role: "컴플라이언스 가드", dept: "aidev" },
    { id: "parkseyeon", name: "박세연", role: "PB 본부장", dept: "pb", isLead: true },
    { id: "kimminjae", name: "김민재", role: "WM 포트폴리오 플래너", dept: "pb" },
    { id: "leedohyun", name: "이도현", role: "IB 본부장", dept: "ib", isLead: true },
    { id: "imchaewon", name: "임채원", role: "밸류에이션 모델러", dept: "ib" },
    { id: "jeongsua", name: "정수아", role: "홀세일 본부장", dept: "wholesale", isLead: true },
    { id: "seojiwoo", name: "서지우", role: "기관 수급 전략가", dept: "wholesale" },
    { id: "chaminhyuk", name: "차민혁", role: "운용 본부장", dept: "trading", isLead: true },
    { id: "hansoyul", name: "한소율", role: "FICC 채권 운용역", dept: "trading" }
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
  { id: "t1", title: "한도윤 금리 이벤트 파싱", assignee: "aidev", status: "running", updated_at: 5 },
  { id: "t2", title: "임채원 HBM3E DCF 밸류에이션", assignee: "ib", status: "running", updated_at: 4 },
  { id: "t3", title: "한소율 국고채 듀레이션 확대", assignee: "trading", status: "running", updated_at: 3 },
  { id: "t4", title: "정수아 연기금 세일즈 노트", assignee: "wholesale", status: "running", updated_at: 2 },
  { id: "t5", title: "박세연 WM 고객 리밸런싱 제안", assignee: "pb", status: "review", updated_at: 1 }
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

assert.strictEqual(fixture.states.handoyun.state, "working");
assert.strictEqual(fixture.states.imchaewon.state, "working");
assert.strictEqual(fixture.states.hansoyul.state, "working");
assert.strictEqual(fixture.states.jeongsua.state, "working");
assert.strictEqual(fixture.states.parkseyeon.state, "review");
assert.strictEqual(fixture.handoffs.length, 5);
console.log("3. Kanban live 5-department allocation & handoff: ok");

// 4. KIS Office Hub 서버 API (/api/health, /api/market-event) 검증
const server = createKisOfficeServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
try {
  const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
  assert.strictEqual(healthRes.status, "ok");
  assert.strictEqual(healthRes.provider, "copilot");
  assert.deepStrictEqual(healthRes.departments, ["aidev", "pb", "ib", "wholesale", "trading"]);

  const eventRes = await fetch(`http://127.0.0.1:${port}/api/market-event`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      taskId: "KIS-TEST-01",
      eventText: "한국은행 금통위 기준금리 25bp 인하 결정"
    })
  }).then((r) => r.json());

  assert.ok(eventRes.outputs.aidev && eventRes.outputs.ib && eventRes.outputs.trading && eventRes.outputs.wholesale && eventRes.outputs.pb);
  assert.ok(fs.existsSync(eventRes.reportPath), "Generated markdown report file missing");
  console.log("4. KIS Office server & Copilot market-event API: ok");
} finally {
  server.close();
}
