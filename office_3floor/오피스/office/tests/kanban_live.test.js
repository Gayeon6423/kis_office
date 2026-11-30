const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

function makeOffice() {
  const staff = [
    ["handoyun", "한도윤", "총괄 매니저", "hq"],
    ["songharin", "송하린", "운영비서", "hq"],
    ["gangpanjeong", "강판정", "품질 검수 총괄", "hq"],
    ["parkseyeon", "박세연", "블로그 본부장", "blog"],
    ["leedohyun", "이도현", "키워드 조사원", "blog"],
    ["kimminjae", "김민재", "본문 작가", "blog"],
    ["choiyujin", "최유진", "SEO 에디터", "blog"],
    ["jeongsua", "정수아", "카드뉴스 본부장", "card"],
    ["otaeyang", "오태양", "카피라이터", "card"],
    ["imchaewon", "임채원", "구성 기획자", "card"],
    ["seojiwoo", "서지우", "디자인 지시서 담당", "card"],
    ["chaminhyuk", "차민혁", "숏폼 본부장", "short"],
    ["hansoyul", "한소율", "훅 라이터", "short"],
    ["noeungyeol", "노은결", "스토리보더", "short"],
    ["baeksian", "백시안", "컷 편집 지시 담당", "short"]
  ].map(([id, name, role, dept]) => ({ id, name, role, dept }));
  const states = Object.fromEntries(staff.map((person) => [person.id, { state: "idle" }]));
  const handoffs = [];
  let board = [];
  const office = {
    live: true,
    staff,
    clearAll() { for (const person of staff) states[person.id] = { state: "idle" }; },
    setState(id, opts) { states[id] = { ...states[id], ...opts }; return true; },
    setDept(dept, opts) { for (const person of staff.filter((p) => p.dept === dept)) this.setState(person.id, opts); },
    setBoard(items) { board = items; },
    playHandoff(payload) { handoffs.push(payload); }
  };
  return { office, states, handoffs, getBoard: () => board };
}

const fixture = makeOffice();
let intervalCallback;
const tasks = [
  { id: "blog_lead", title: "박세연 블로그 원고 작성", assignee: "blog", status: "running", created_at: 3 },
  { id: "blog_parallel", title: "추가 블로그 원고 작성", assignee: "blog", status: "running", created_at: 2 },
  { id: "card_copy", title: "오태양 카드 카피 검토", assignee: "cardnews", status: "todo", created_at: 1 }
];
const context = {
  console,
  OFFICE: fixture.office,
  KANBAN: tasks,
  Date,
  document: {
    createElement() { return { remove() {} }; },
    head: { appendChild(script) { script.onload(); } },
    addEventListener() {}
  },
  setInterval(callback, ms) { assert.strictEqual(ms, 5000); intervalCallback = callback; return 1; }
};
context.window = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync("src/kanban_live.js", "utf8"), context);

const active = Object.entries(fixture.states).filter(([, value]) => value.state !== "idle");
assert.deepStrictEqual(active.map(([id, value]) => [id, value.state]), [
  ["parkseyeon", "working"],
  ["leedohyun", "working"],
  ["otaeyang", "review"]
]);
assert.strictEqual(fixture.handoffs.length, 3);
assert.deepStrictEqual(fixture.handoffs.map((item) => [item.taskId, item.workerId]), [
  ["blog_lead", "parkseyeon"],
  ["blog_parallel", "leedohyun"],
  ["card_copy", "otaeyang"]
]);
assert.strictEqual(fixture.getBoard().length, 3);
assert.strictEqual(typeof intervalCallback, "function");
intervalCallback();
assert.strictEqual(fixture.handoffs.length, 3, "unchanged snapshot replayed handoffs");

console.log("kanban_live individual allocation and handoff: ok");
