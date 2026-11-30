// 메이크콘텐츠 AI 오피스 — 3층 리스킨 (7/2 v2 이벤트 모델 계승, PNG 캐릭터판)
// 좌표 튜닝: ?debug=1 로 열면 존 마커 표시. ZONES 값은 스테이지 대비 퍼센트.

const DEPT_COLOR = { hq: "#1F3A5F", blog: "#2E6B4F", card: "#D95D4E", short: "#6C4FB0" };

const STATE_LABEL = { idle: "대기", walking: "이동", working: "작업", review: "검수", rework: "재작업", done: "완료", resting: "휴식" };
const STATE_COLOR = { idle: "#8b95a7", walking: "#2f6fed", working: "#15965f", review: "#d9822b", rework: "#c2402f", done: "#7b61ff", resting: "#697386" };

// 층 기준선(캐릭터 발 위치 y%)과 계단 x% — office_3floor_v1.png 기준 캘리브레이션 (7/3)
const FLOOR_Y = { 1: 91, 2: 62, 3: 32.5 };
const STAIR_X = 78;

const ZONES = {
  lobby_desk:    { x: 38, floor: 1, label: "총괄 데스크" },
  ops_desk:      { x: 27, floor: 1, label: "운영석" },
  qa_desk:       { x: 55, floor: 1, label: "검수 게이트" },
  lounge:        { x: 15, floor: 1, label: "라운지" },
  blog_lead:     { x: 27, floor: 2, label: "블로그 본부장석" },
  blog_research: { x: 39, floor: 2, label: "조사석" },
  blog_writer:   { x: 51, floor: 2, label: "작가석" },
  blog_seo:      { x: 62, floor: 2, label: "SEO 검수석" },
  card_lead:     { x: 12, floor: 3, label: "카드뉴스 본부장석" },
  card_plan:     { x: 20, floor: 3, label: "구성 기획석" },
  card_copy:     { x: 28, floor: 3, label: "카피석" },
  card_design:   { x: 37, floor: 3, label: "디자인석" },
  short_lead:    { x: 48, floor: 3, label: "숏폼 본부장석" },
  short_hook:    { x: 56, floor: 3, label: "훅 라이터석" },
  short_story:   { x: 64, floor: 3, label: "스토리보드석" },
  short_edit:    { x: 71, floor: 3, label: "편집 지시석" }
};

const STAFF = [
  { id: "handoyun",     no: "01", name: "한도윤", role: "총괄 매니저",        dept: "hq",    home: "lobby_desk" },
  { id: "songharin",    no: "02", name: "송하린", role: "운영비서",           dept: "hq",    home: "ops_desk" },
  { id: "gangpanjeong", no: "03", name: "강판정", role: "품질 검수 총괄",     dept: "hq",    home: "qa_desk" },
  { id: "parkseyeon",   no: "04", name: "박세연", role: "블로그 본부장",      dept: "blog",  home: "blog_lead" },
  { id: "leedohyun",    no: "05", name: "이도현", role: "키워드 조사원",      dept: "blog",  home: "blog_research" },
  { id: "kimminjae",    no: "06", name: "김민재", role: "본문 작가",          dept: "blog",  home: "blog_writer" },
  { id: "choiyujin",    no: "07", name: "최유진", role: "SEO 에디터",         dept: "blog",  home: "blog_seo" },
  { id: "jeongsua",     no: "08", name: "정수아", role: "카드뉴스 본부장",    dept: "card",  home: "card_lead" },
  { id: "otaeyang",     no: "09", name: "오태양", role: "카피라이터",         dept: "card",  home: "card_copy" },
  { id: "imchaewon",    no: "10", name: "임채원", role: "구성 기획자",        dept: "card",  home: "card_plan" },
  { id: "seojiwoo",     no: "11", name: "서지우", role: "디자인 지시서 담당", dept: "card",  home: "card_design" },
  { id: "chaminhyuk",   no: "12", name: "차민혁", role: "숏폼 본부장",        dept: "short", home: "short_lead" },
  { id: "hansoyul",     no: "13", name: "한소율", role: "훅 라이터",          dept: "short", home: "short_hook" },
  { id: "noeungyeol",   no: "14", name: "노은결", role: "스토리보더",         dept: "short", home: "short_story" },
  { id: "baeksian",     no: "15", name: "백시안", role: "컷 편집 지시 담당",  dept: "short", home: "short_edit" }
];

// 시네마 캡처 모드: ?capture=1 → 크롬 전부 숨기고 오피스만 꽉 차게 + 4본부 동시 루프 + 앰비언트
const SEARCH_PARAMS = new URLSearchParams(location.search);
const CAPTURE = SEARCH_PARAMS.has("capture");
const CHAT = CAPTURE && SEARCH_PARAMS.has("chat");
// 실시간 운영판 모드: ?live=1 → 샘플 업무 없이 외부 스크립트(kanban_live.js)가 window.OFFICE로 상태를 넣는다
const LIVE = SEARCH_PARAMS.has("live");

const MAX_ACTIVE = CHAT ? 1 : CAPTURE ? 4 : 3; // 채팅은 반려→완료 한 흐름 가독성 우선, 기존 캡처의 4본부 동시 가동은 유지
const ROAM_TARGET = CHAT ? 0 : 4; // 채팅은 실제 파이프라인 이동에 집중하고, 기존 캡처의 3~4명 목적성 순회는 유지
const SPEED_MULTIPLIER = CHAT ? 3.2 : 1.6; // 채팅 녹화는 35초 안에 반려→재검수→완료까지 담고, 기존 캡처 속도는 유지
const WALK_SPEED = 9 * SPEED_MULTIPLIER; // %/s (스테이지 가로 기준)

const els = {
  stage: document.getElementById("stage"),
  chars: document.getElementById("chars"),
  zoneDebug: document.getElementById("zoneDebug"),
  form: document.getElementById("commandForm"),
  input: document.getElementById("commandInput"),
  queue: document.getElementById("queueList"),
  queueCount: document.getElementById("queueCount"),
  agentList: document.getElementById("agentList"),
  agentDetail: document.getElementById("agentDetail"),
  selectedState: document.getElementById("selectedState"),
  eventLog: document.getElementById("eventLog"),
  eventCount: document.getElementById("eventCount"),
  pause: document.getElementById("pauseBtn"),
  sample: document.getElementById("sampleBtn"),
  sampleAll: document.getElementById("sampleAllBtn"),
  reset: document.getElementById("resetBtn"),
  chatPanel: document.getElementById("chatPanel"),
  chatMessages: document.getElementById("chatMessages")
};

const staff = STAFF.map((s, i) => {
  const home = ZONES[s.home];
  return {
    ...s,
    // 계단 레인 오프셋: 여러 명이 동시에 층 이동해도 계단(x=78)에서 겹치지 않게 좌우로 분산
    lane: (i % 5 - 2) * 1.7,
    x: home.x, y: FLOOR_Y[home.floor],
    waypoints: [], facing: 1,
    state: "idle", stateUntil: 0,
    message: "대기 중", lastResult: "-",
    busyTask: null, ambientBubbleUntil: 0, ambientWalk: false,
    liveMove: null, liveProjected: null,
    roaming: false, dwellUntil: 0, lastRoamEnd: 0, roamLine: "",
    staffIndex: i,
    idleAmplitude: 1.5 + (i % 6) * 0.2,
    idlePeriodMs: 2400 + ((i * 277) % 1201),
    idlePhase: (i / STAFF.length) * Math.PI * 2,
    idleFlipCount: 0, idleFlipAt: 0,
    _px: 0, _py: 0,
    el: null, bubbleEl: null, badgeEl: null, imgEl: null
  };
});
const byId = Object.fromEntries(staff.map((s) => [s.id, s]));

let tasks = [];
let logs = [];
let running = true;
let selectedId = "handoyun";
let lastTime = performance.now();

// ---------- 실시간 지시 채널 (?capture=1&chat=1) ----------
const CHAT_MAX_MESSAGES = 30;
const chatTimers = new Set();
let chatTypingCursor = 0;

function scrollChatToLatest() {
  if (!CHAT) return;
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function trimChatMessages() {
  const committed = [...els.chatMessages.querySelectorAll("[data-chat-message]")];
  while (committed.length > CHAT_MAX_MESSAGES) committed.shift().remove();
}

function appendChatMessage(row) {
  els.chatMessages.appendChild(row);
  trimChatMessages();
  scrollChatToLatest();
}

function createStaffChatRow(s, text, typing = false) {
  const row = document.createElement("article");
  row.className = `chat-message chat-message--staff${typing ? " is-typing" : ""}`;
  row.style.setProperty("--dept", DEPT_COLOR[s.dept]);
  if (typing) row.dataset.chatTyping = s.id;
  else row.dataset.chatMessage = "staff";

  const avatar = document.createElement("span");
  avatar.className = "chat-message__avatar";
  const img = document.createElement("img");
  img.src = `../characters/singles_cut/staff_${s.no}_${s.name}_single.png`;
  img.alt = "";
  avatar.appendChild(img);

  const content = document.createElement("div");
  content.className = "chat-message__content";
  const meta = document.createElement("p");
  meta.className = "chat-message__meta";
  const name = document.createElement("strong");
  name.textContent = s.name;
  const role = document.createElement("span");
  role.textContent = ` · ${s.role}`;
  meta.append(name, role);

  const bubble = document.createElement("div");
  bubble.className = "chat-message__bubble";
  if (typing) {
    bubble.setAttribute("aria-label", `${s.name} 입력 중`);
    bubble.innerHTML = '<i></i><i></i><i></i>';
  } else {
    bubble.textContent = text;
  }
  content.append(meta, bubble);
  row.append(avatar, content);
  return row;
}

function pushCeoChat(text) {
  const row = document.createElement("article");
  row.className = "chat-message chat-message--ceo";
  row.dataset.chatMessage = "ceo";
  const label = document.createElement("p");
  label.className = "chat-message__meta";
  label.textContent = "대표";
  const bubble = document.createElement("div");
  bubble.className = "chat-message__bubble";
  bubble.textContent = text;
  row.append(label, bubble);
  appendChatMessage(row);
}

function pushSystemChat(text) {
  const row = document.createElement("p");
  row.className = "chat-message chat-message--system";
  row.dataset.chatMessage = "system";
  row.textContent = text;
  appendChatMessage(row);
}

function pushStaffChat(s, text) {
  const typing = createStaffChatRow(s, "", true);
  appendChatMessage(typing);
  const delay = 600 + ((chatTypingCursor++ * 137 + s.staffIndex * 47) % 601);
  const timer = setTimeout(() => {
    chatTimers.delete(timer);
    if (!typing.isConnected) return;
    typing.replaceWith(createStaffChatRow(s, text));
    trimChatMessages();
    scrollChatToLatest();
  }, delay);
  chatTimers.add(timer);
}

function chatTaskStarted(task) {
  pushCeoChat(task.instruction);
  pushSystemChat(`업무 시작 ${task.id}`);
}

function resetChat() {
  for (const timer of chatTimers) clearTimeout(timer);
  chatTimers.clear();
  chatTypingCursor = 0;
  els.chatMessages.innerHTML = "";
}

function nextIdleFlipDelay(s) {
  return 6000 + ((s.staffIndex * 977 + s.idleFlipCount * 1861) % 6001);
}

function scheduleNextIdleFlip(s, now) {
  s.idleFlipAt = now + nextIdleFlipDelay(s);
}

function updateIdleFacing(s, now) {
  if (!CAPTURE || s.state !== "idle" || s.busyTask || s.waypoints.length || now < s.idleFlipAt) return;
  s.facing *= -1;
  s.idleFlipCount += 1;
  scheduleNextIdleFlip(s, now);
}

// ---------- 캐릭터 DOM ----------
function buildChars() {
  els.chars.innerHTML = "";
  for (const s of staff) {
    const el = document.createElement("div");
    el.className = "char";
    el.dataset.staff = s.id;
    el.innerHTML = `
      <div class="bubble" hidden></div>
      <div class="badge"></div>
      <img src="../characters/singles_cut/staff_${s.no}_${s.name}_single.png" alt="${s.name}" draggable="false" />
      <div class="nametag" style="--dept:${DEPT_COLOR[s.dept]}"><b>${s.name}</b><small>${s.role}</small></div>`;
    el.addEventListener("click", () => { selectedId = s.id; renderDom(); });
    els.chars.appendChild(el);
    s.el = el;
    s.bubbleEl = el.querySelector(".bubble");
    s.badgeEl = el.querySelector(".badge");
    s.imgEl = el.querySelector("img");
  }
}

// ---------- 이동 (계단 경유 웨이포인트) ----------
function floorOf(y) {
  let best = 1, dist = Infinity;
  for (const [f, fy] of Object.entries(FLOOR_Y)) {
    const d = Math.abs(fy - y);
    if (d < dist) { dist = d; best = Number(f); }
  }
  return best;
}

function walkTo(s, zoneId) {
  const zone = ZONES[zoneId];
  const targetY = FLOOR_Y[zone.floor];
  const fromFloor = floorOf(s.y);
  // 자리 주인이 아닌 방문자는 살짝 왼쪽에 선다 (겹침 방지)
  const isOwner = s.home === zoneId;
  const targetX = isOwner ? zone.x : zone.x - 4.5;
  const pts = [];
  if (fromFloor !== zone.floor) {
    const lane = STAIR_X + (s.lane || 0); // 계단 레인 분산으로 동시 이동자 겹침 방지
    pts.push({ x: lane, y: FLOOR_Y[fromFloor] });
    pts.push({ x: lane, y: targetY });
  }
  pts.push({ x: targetX, y: targetY });
  s.waypoints = pts;
  s.state = "walking";
  s.currentZone = zoneId;
}

function stepMove(s, dt) {
  if (!s.waypoints.length) return false;
  const wp = s.waypoints[0];
  const dx = wp.x - s.x;
  const dy = wp.y - s.y;
  const dist = Math.hypot(dx, dy);
  const step = WALK_SPEED * (s.liveMove ? 4 : 1) * (dt / 1000);
  if (Math.abs(dx) > 0.3) s.facing = dx >= 0 ? 1 : -1;
  if (dist <= step) {
    s.x = wp.x; s.y = wp.y;
    s.waypoints.shift();
    return s.waypoints.length > 0;
  }
  s.x += (dx / dist) * step;
  s.y += (dy / dist) * step;
  return true;
}

// ---------- 파이프라인 엔진 ----------
function activeTasks() { return tasks.filter((t) => t.status === "active"); }

function tryStartTasks(now) {
  if (LIVE) return;
  if (activeTasks().length >= MAX_ACTIVE) return;
  const next = tasks.find((t) => t.status === "queued");
  if (!next) return;
  next.status = "active";
  log("업무 시작", `${next.id} · ${next.instruction}`, "info");
  if (CHAT) chatTaskStarted(next);
  advance(next, now);
}

function advance(task, now) {
  task.stepIndex += 1;
  const step = task.steps[task.stepIndex];
  if (!step) {
    task.status = "done";
    log("완료 보고", `${task.id} · ${task.result}`, "success");
    tasks = tasks.filter((t) => t !== task);
    renderDom();
    return;
  }
  const s = byId[step.staffId];
  if (s.busyTask && s.busyTask !== task) {
    // 담당 직원이 다른 업무 중이면 이 스텝을 잠시 뒤 재시도
    task.stepIndex -= 1;
    task.waitUntil = now + 900 / SPEED_MULTIPLIER;
    return;
  }
  s.busyTask = task;
  s.roaming = false; s.dwellUntil = 0; // 순회 중이었다면 업무 배정으로 즉시 전환
  task.currentStaff = s.id;
  s.message = step.message;
  walkTo(s, step.zoneId);
  selectedId = s.id;
  log(`${s.name} 이동`, `${ZONES[step.zoneId].label} · ${step.message}`, "info");
  renderDom();
}

function onArrive(s, now) {
  const task = s.busyTask;
  if (!task) { s.state = "idle"; s.message = "대기 중"; return; }
  const step = task.steps[task.stepIndex];
  s.state = step.state === "review" ? "review" : step.state === "done" ? "done" : task.rw ? "rework" : "working";
  s.stateUntil = now + step.durationMs / SPEED_MULTIPLIER;
  showBubble(s, step.line || step.message);
  if (CHAT) pushStaffChat(s, step.line || step.message);
  renderDom();
}

function onStepDone(s, now) {
  const task = s.busyTask;
  const step = task.steps[task.stepIndex];
  hideBubble(s);
  // 검수 반려 루프: rework 지정 + 아직 반려 안 했으면 반려 발생
  if (step.rework && !task.reworked) {
    task.reworked = true;
    task.rw = true;
    log("검수 반려", `${s.name}: 과장 표현 발견, ${byId[step.rework.staffId].name} 재작업 요청`, "warn");
    task.steps.splice(task.stepIndex + 1, 0,
      { staffId: step.rework.staffId, zoneId: step.rework.zoneId, state: "working", message: step.rework.message, durationMs: step.rework.durationMs, line: step.rework.line },
      { staffId: s.id, zoneId: "qa_desk", state: "review", message: "재검수 진행", durationMs: 2400, line: step.rework.recheckLine });
  } else {
    task.rw = false;
  }
  s.busyTask = null;
  s.lastResult = step.message;
  s.state = "idle";
  s.message = "대기 중";
  goHome(s);
  advance(task, now);
}

// ---------- 라이브 칸반 인계 연출 ----------
const liveHandoffQueue = [];
let liveHandoffRunning = false;

function applyLiveStateNow(s, opts = {}) {
  const state = STATE_LABEL[opts.state] ? opts.state : "idle";
  s.busyTask = null; s.roaming = false; s.waypoints = []; s.stateUntil = 0;
  s.state = state;
  s.message = opts.message || (state === "idle" ? "대기 중" : STATE_LABEL[state]);
  if (opts.result) s.lastResult = opts.result;
  if (opts.bubble && opts.message) { showBubble(s, opts.message); s.ambientBubbleUntil = 0; }
  else hideBubble(s);
  renderDom();
  return true;
}

function captureLiveState(s) {
  return { state: s.state, message: s.message, bubble: false, result: s.lastResult };
}

function restoreLiveState(s, fallback) {
  const projected = s.liveProjected || fallback;
  s.liveProjected = null;
  applyLiveStateNow(s, projected);
}

function startLiveMove(s, { zoneId, state = "working", message, bubble = true, durationMs = 1200 }, onDone) {
  s.liveMove = { state, message, bubble, durationMs, onDone, until: 0 };
  s.roaming = false; s.busyTask = null; s.waypoints = [];
  hideBubble(s);
  s.message = message || "업무 인계 중";
  walkTo(s, zoneId);
  renderDom();
}

function onLiveMoveArrive(s, now) {
  const move = s.liveMove;
  if (!move) return;
  s.state = move.state;
  s.message = move.message || STATE_LABEL[move.state] || "업무 인계 중";
  if (move.bubble && move.message) showBubble(s, move.message);
  else hideBubble(s);
  move.until = now + move.durationMs;
  renderDom();
}

function finishLiveMove(s) {
  const move = s.liveMove;
  if (!move) return;
  const onDone = move.onDone;
  s.liveMove = null;
  hideBubble(s);
  if (onDone) onDone();
}

function finishLiveHandoff() {
  liveHandoffRunning = false;
  runNextLiveHandoff();
}

function runNextLiveHandoff() {
  if (liveHandoffRunning || !liveHandoffQueue.length) return;
  const payload = liveHandoffQueue.shift();
  const manager = byId.handoyun;
  const lead = byId[payload.leadId];
  const worker = byId[payload.workerId];
  if (!manager || !lead || !worker) { runNextLiveHandoff(); return; }

  liveHandoffRunning = true;
  const managerBefore = captureLiveState(manager);
  const leadBefore = captureLiveState(lead);
  const workerBefore = captureLiveState(worker);
  const managerInstruction = `${lead.name}님, ${payload.title} 업무를 배정합니다.`;

  startLiveMove(manager, {
    zoneId: lead.home, state: "working", message: managerInstruction, durationMs: 1400
  }, () => {
    startLiveMove(manager, {
      zoneId: manager.home, state: "idle", message: "총괄 데스크로 복귀", bubble: false, durationMs: 250
    }, () => {
      restoreLiveState(manager, managerBefore);
      if (worker.id === lead.id) {
        restoreLiveState(lead, {
          ...leadBefore,
          state: payload.workerState || "working",
          message: payload.title
        });
        finishLiveHandoff();
        return;
      }

      startLiveMove(lead, {
        zoneId: worker.home,
        state: "working",
        message: `${worker.name}님, ${payload.title} 진행해 주세요.`,
        durationMs: 1400
      }, () => {
        startLiveMove(lead, {
          zoneId: lead.home, state: "idle", message: "본부장석으로 복귀", bubble: false, durationMs: 250
        }, () => {
          restoreLiveState(lead, leadBefore);
          restoreLiveState(worker, {
            ...workerBefore,
            state: payload.workerState || "working",
            message: payload.title
          });
          showBubble(worker, payload.title);
          worker.ambientBubbleUntil = performance.now() + 2200;
          finishLiveHandoff();
        });
      });
    });
  });
}

function livePlayHandoff(payload = {}) {
  if (!payload.taskId || !payload.leadId || !payload.workerId) return false;
  liveHandoffQueue.push({ ...payload });
  runNextLiveHandoff();
  return true;
}

function goHome(s) {
  const home = ZONES[s.home];
  if (Math.abs(s.x - home.x) > 1 || floorOf(s.y) !== home.floor) walkTo(s, s.home);
  else s.state = "idle";
}

// ---------- 말풍선 ----------
function showBubble(s, text) {
  s.bubbleEl.textContent = text;
  s.bubbleEl.hidden = false;
  s.el.classList.add("speaking");
}
function hideBubble(s) {
  s.bubbleEl.hidden = true;
  s.el.classList.remove("speaking");
}

// ---------- 메인 루프 ----------
function update(dt, now) {
  if (!running) return;
  tryStartTasks(now);
  for (const task of activeTasks()) {
    if (task.waitUntil && now >= task.waitUntil) { task.waitUntil = null; advance(task, now); }
  }
  for (const s of staff) {
    updateIdleFacing(s, now);
    // 앰비언트 말풍선 만료 정리 (업무 중이 아닐 때만)
    if (s.ambientBubbleUntil && now >= s.ambientBubbleUntil && !s.busyTask) {
      s.ambientBubbleUntil = 0;
      hideBubble(s);
    }
    if (s.waypoints.length) {
      const moving = stepMove(s, dt);
      if (!moving && s.liveMove) onLiveMoveArrive(s, now);
      else if (!moving && s.busyTask) onArrive(s, now);
      else if (!moving && s.roaming) onRoamArrive(s, now);
      else if (!moving) { s.state = "idle"; s.message = "대기 중"; }
      continue;
    }
    if (s.liveMove && s.liveMove.until && now >= s.liveMove.until) {
      finishLiveMove(s);
    } else if (s.busyTask && s.stateUntil && now >= s.stateUntil && s.state !== "walking") {
      s.stateUntil = 0;
      onStepDone(s, now);
    } else if (s.roaming && s.dwellUntil && now >= s.dwellUntil) {
      // 순회 체류 종료 → 복귀 이동 (복귀도 이동이라 movingCount에 계속 잡힘)
      s.dwellUntil = 0; s.roaming = false; s.lastRoamEnd = now;
      hideBubble(s); s.state = "idle"; s.message = "대기 중"; goHome(s);
    }
  }
  if (CAPTURE && !LIVE && running) maybeRoam(now);
  draw(now);
}

function draw(now) {
  // clientWidth/Height는 transform 영향을 안 받는 레이아웃 크기 — 캡처 모드에서 #stage를
  // scale로 크롭해도(흰 여백 제거) 캐릭터 좌표계는 원본 그대로 유지된다.
  const w = els.stage.clientWidth, h = els.stage.clientHeight;
  const chH = h * 0.15;
  els.stage.style.setProperty("--chH", `${chH}px`);
  for (const s of staff) {
    const px = (s.x / 100) * w;
    const py = (s.y / 100) * h;
    s._px = px; s._py = py;
    const idleBob = CAPTURE && s.state === "idle" && !s.waypoints.length
      ? Math.sin((now / s.idlePeriodMs) * Math.PI * 2 + s.idlePhase) * s.idleAmplitude : 0;
    const bob = s.state === "walking" ? Math.abs(Math.sin(now / 130)) * 6 : idleBob;
    s.el.style.transform = `translate(${px}px, ${py - bob}px)`;
    s.el.classList.toggle("walking", s.state === "walking");
    s.imgEl.style.transform = s.facing === -1 ? "scaleX(-1)" : "";
    // 캡처 모드: 유휴 직원도 '근무'(초록)로 표시 → 전원 근무 중인 회사로 읽히게. 이동/작업/검수만 별색 구분
    const capIdle = CAPTURE && !LIVE && s.state === "idle";
    s.badgeEl.textContent = capIdle ? "근무" : STATE_LABEL[s.state];
    s.badgeEl.style.background = capIdle ? "#2f8f63" : STATE_COLOR[s.state];
    s.el.classList.toggle("selected", s.id === selectedId);
  }
  deOverlapBubbles(chH);
}

// 말풍선 실시간 겹침 회피: 보이는 말풍선을 앞(아래)쪽부터 배치하고, 화면상 겹치면 세로로 lift 스택.
// 캐릭터가 이동하며 위치가 계속 바뀌므로 매 프레임 재계산한다.
function deOverlapBubbles(chH) {
  const BW = 190, BH = 46, STEP = 50, MAX_LIFT = 200;
  const vis = staff.filter((s) => s.bubbleEl && !s.bubbleEl.hidden)
    .sort((a, b) => b._py - a._py); // py 큰(아래=앞) 캐릭터 먼저 → lift 0 우선
  const placed = [];
  for (const s of vis) {
    const bx0 = s._px + 16, bx1 = bx0 + BW;
    const baseTop = s._py - (chH + 20) - BH; // lift 0일 때 말풍선 top (CSS bottom:calc(h+20))
    let lift = 0;
    const hits = (top) => placed.some((p) =>
      bx0 < p.x1 && bx1 > p.x0 && top < p.bottom && top + BH > p.top);
    while (hits(baseTop - lift) && lift < MAX_LIFT) lift += STEP;
    const top = baseTop - lift;
    placed.push({ x0: bx0, x1: bx1, top, bottom: top + BH });
    s.el.style.setProperty("--lift", `${lift}px`);
  }
  for (const s of staff) {
    if (s.bubbleEl && s.bubbleEl.hidden) s.el.style.setProperty("--lift", "0px");
  }
}

function frame(now) {
  // 상한 1000ms: 백그라운드 탭에서 rAF가 1fps로 제한돼도 이동 속도가 실시간을 따라간다
  const dt = Math.min(1000, now - lastTime);
  lastTime = now;
  update(dt, now);
  requestAnimationFrame(frame);
}

// ---------- 패널 렌더 ----------
function log(title, body, type = "info") {
  logs.unshift({ title, body, type, time: new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) });
  logs = logs.slice(0, 14);
  renderLogs();
}

function renderDom() { renderQueue(); renderAgents(); renderDetail(); renderLogs(); }

function renderQueue() {
  els.queueCount.textContent = `${tasks.length}개`;
  els.queue.innerHTML = tasks.map((t) => {
    const step = t.steps[t.stepIndex];
    const stateText = t.live ? ({ queued: "대기", active: "작업 중", done: "완료" }[t.status] || t.status)
      : t.status === "queued" ? "대기" : step ? `${byId[step.staffId].name} · ${step.message}` : "마무리";
    return `<div class="queue-item ${t.status === "active" ? "active" : ""}">
      <strong>${t.instruction || t.title}</strong>
      <span>${t.id} · ${t.dept} · ${stateText}</span></div>`;
  }).join("") || `<p class="empty">대기 중인 업무가 없습니다. 대표 지시를 입력해보세요.</p>`;
}

function renderAgents() {
  els.agentList.innerHTML = staff.map((s) => `
    <button class="agent-card ${s.id === selectedId ? "active" : ""}" data-staff="${s.id}" style="--dept:${DEPT_COLOR[s.dept]}" type="button">
      <img src="../characters/singles_cut/staff_${s.no}_${s.name}_single.png" alt="" />
      <span><strong>${s.name} · ${s.role}</strong><span>${s.message}</span></span>
      <b class="state-pill" style="background:${STATE_COLOR[s.state]}">${STATE_LABEL[s.state]}</b>
    </button>`).join("");
  els.agentList.querySelectorAll("[data-staff]").forEach((btn) => {
    btn.addEventListener("click", () => { selectedId = btn.dataset.staff; renderDom(); });
  });
}

function renderDetail() {
  const s = byId[selectedId] || staff[0];
  els.selectedState.textContent = STATE_LABEL[s.state];
  const zone = s.currentZone ? ZONES[s.currentZone] : ZONES[s.home];
  els.agentDetail.innerHTML = `
    <h3>${s.name}</h3>
    <span>${s.role} · ${{ hq: "총괄본부", blog: "블로그 본부", card: "카드뉴스 본부", short: "숏폼 본부" }[s.dept]}</span>
    <dl>
      <dt>상태</dt><dd>${STATE_LABEL[s.state]}</dd>
      <dt>현재 업무</dt><dd>${s.busyTask ? s.busyTask.instruction : "대기 중"}</dd>
      <dt>위치</dt><dd>${zone.floor}F ${zone.label}</dd>
      <dt>최근 활동</dt><dd>${s.lastResult}</dd>
    </dl>`;
}

function renderLogs() {
  els.eventCount.textContent = `${logs.length} logs`;
  els.eventLog.innerHTML = logs.map((l) => `
    <div class="event-item ${l.type}"><strong>${l.title}</strong><span>${l.time} · ${l.body}</span></div>`).join("");
}

// ---------- 앰비언트 (유휴 직원 잡담·소소한 이동) ----------
// 목적: 업무 파이프라인과 별개로 항상 여러 말풍선·여러 이동이 동시에 보이게 (피그마 B1 "말풍선 다양화+병렬 움직임")
const AMBIENT = window.MC_EVENTS.AMBIENT_LINES;
const ambientCursor = {};

function idleStaff() {
  return staff.filter((s) => !s.busyTask && !s.waypoints.length && s.state === "idle");
}

let ambientRot = 0;
function hasVisibleBubble(s) { return s.bubbleEl && !s.bubbleEl.hidden; }
// 같은 층(y 근접)에서 x가 가까운 곳에 이미 말풍선이 떠 있으면 겹침 방지로 스킵
function bubbleWouldOverlap(cand) {
  return staff.some((o) => o !== cand && hasVisibleBubble(o)
    && Math.abs(o.y - cand.y) < 8 && Math.abs(o.x - cand.x) < 22);
}
function ambientChatter(now) {
  // 한 번에 딱 한 명만, 근처에 말풍선 없을 때만 → 겹침 대폭 감소
  const pool = idleStaff().filter((s) => !s.ambientBubbleUntil && !hasVisibleBubble(s) && !bubbleWouldOverlap(s));
  if (!pool.length) return;
  const s = pool[(ambientRot++) % pool.length];
  const lines = AMBIENT[s.dept] || AMBIENT.hq;
  // 시작 커서를 직원 순번으로 시드 → 같은 부서가 같은 대사를 내지 않게
  if (ambientCursor[s.id] === undefined) ambientCursor[s.id] = staff.indexOf(s);
  const i = (ambientCursor[s.id] = ambientCursor[s.id] + 1) % lines.length;
  showBubble(s, lines[i]);
  s.ambientBubbleUntil = now + 2400;
}
// 앰비언트 "산책"(제자리 표류)은 폐지 — "일하는 느낌"을 깎았음(민수 피드백 7/8).
// 대신 아래 목적성 순회로 움직임을 만든다: 실제 구역으로 걸어가 동료와 상의/전달 후 복귀.
// 랜덤 드리프트가 아니라 실좌표 이동+목적성 대사라 "분주하게 움직이는 사무실"로 읽힌다(민수 7/8 오후).

// ---------- 목적성 순회 (항상 3~4명이 동시에 이동하도록 유지) ----------
// 카드뉴스 본부(3F 좌측 x12~37)는 4석이 좁게 붙어 밀집 → 순회 목적지에서 제외해 겹침 유입 방지.
// (카드 직원의 '순회 출발'은 계속 허용되어 오히려 그 자리가 비며 밀집이 완화됨)
const ROAM_ZONES = ["qa_desk", "lounge", "lobby_desk", "blog_research", "blog_lead",
  "short_story", "short_lead", "ops_desk"];
const ROAM_LINES = [
  "이 부분 잠깐 같이 보시죠.", "검수 전에 미리 확인 부탁드려요.",
  "자료 하나 공유하러 왔어요.", "방향 맞는지 크로스체크 할게요.",
  "레퍼런스 같이 볼까요?", "이거 피드백 한 번만 주세요.",
  "지금 진행 상황 공유드려요.", "여기 톤 이대로 가면 될까요?"
];
let roamRot = 0, lastRoamDispatch = 0;

function movingCount() {
  return staff.reduce((n, s) => n + (s.waypoints.length ? 1 : 0), 0);
}

function pickRoamer(now) {
  // 파이프라인 백본(총괄 한도윤·검수총괄 강판정)은 제외 — 자주 호출돼 순회로 끊기면 안 됨
  const pool = staff.filter((s) =>
    s.id !== "handoyun" && s.id !== "gangpanjeong" &&
    !s.busyTask && !s.roaming && !s.waypoints.length && s.state === "idle" &&
    now - s.lastRoamEnd > 2600);
  if (!pool.length) return null;
  return pool[(roamRot++) % pool.length];
}

function pickRoamDest(s) {
  const cands = ROAM_ZONES.filter((z) => z !== s.home && z !== s.currentZone);
  if (!cands.length) return null;
  return cands[Math.floor(Math.random() * cands.length)];
}

// 이동 인원이 목표(3~4명) 미만이면 유휴 직원 한 명을 목적성 순회로 내보낸다.
function maybeRoam(now) {
  if (now - lastRoamDispatch < 380) return; // 디스패치 쿨다운 (한 번에 한 명씩 자연스럽게)
  if (movingCount() >= ROAM_TARGET) return;
  const s = pickRoamer(now);
  if (!s) return;
  const dest = pickRoamDest(s);
  if (!dest) return;
  lastRoamDispatch = now;
  s.roaming = true;
  s.roamLine = ROAM_LINES[roamRot % ROAM_LINES.length];
  s.message = "이동";
  walkTo(s, dest); // state=walking, currentZone=dest
}

// 순회 목적지 도착 → 짧게 상의/전달(목적성 대사) 후 복귀. '작업' 상태로 표시(제자리 유휴 아님)
function onRoamArrive(s, now) {
  s.state = "working";
  s.message = "동료와 상의";
  s.dwellUntil = now + 1200 + Math.floor(Math.random() * 900);
  s.ambientBubbleUntil = s.dwellUntil;
  if (!bubbleWouldOverlap(s)) showBubble(s, s.roamLine);
}

// ---------- 컨트롤 ----------
function addTask(input) {
  const task = window.MC_EVENTS.makeTask(input);
  tasks.push(task);
  log("대표 지시 접수", `${task.id} · ${task.instruction}`, "info");
  renderDom();
}

function addTasksParallel(newTasks) {
  for (const task of newTasks) {
    tasks.push(task);
    log("대표 지시 접수", `${task.id} · ${task.instruction}`, "info");
  }
  renderDom();
}

function reset() {
  tasks = []; logs = [];
  const now = performance.now();
  for (const s of staff) {
    const home = ZONES[s.home];
    Object.assign(s, { x: home.x, y: FLOOR_Y[home.floor], waypoints: [], state: "idle", stateUntil: 0, message: "대기 중", lastResult: "-", busyTask: null, currentZone: s.home, idleFlipCount: 0 });
    scheduleNextIdleFlip(s, now);
    hideBubble(s);
  }
  if (CHAT) resetChat();
  log("오피스 오픈", "메이크콘텐츠 AI 오피스가 준비됐습니다.", "success");
  renderDom();
}

els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = els.input.value.trim();
  if (!v) return;
  addTask(v);
  els.input.value = "";
});
els.sample.addEventListener("click", () => addTask(window.MC_EVENTS.nextSample()));
els.sampleAll.addEventListener("click", () => addTasksParallel(window.MC_EVENTS.sampleParallelThree()));
els.reset.addEventListener("click", reset);
els.pause.addEventListener("click", () => {
  running = !running;
  els.pause.textContent = running ? "일시정지" : "재개";
});

// 디버그: 존 마커
if (new URLSearchParams(location.search).get("debug")) {
  els.zoneDebug.hidden = false;
  els.zoneDebug.innerHTML = Object.entries(ZONES).map(([id, z]) =>
    `<i style="left:${z.x}%;top:${FLOOR_Y[z.floor]}%" title="${id}">${z.label}</i>`).join("");
}

buildChars();
reset();
requestAnimationFrame(frame);

// ---------- 운영판 연결 API (?live=1) ----------
// 외부 스크립트가 실제 칸반 상태를 캐릭터에 얹을 때 쓰는 공개 함수. 화면은 읽기만 하고 칸반을 고치지 않는다.
//   OFFICE.staff                    → [{id, no, name, role, dept}]  (dept: hq | blog | card | short)
//   OFFICE.setState(id, opts)       → opts = { state: "idle"|"working"|"review"|"done"|"resting", message: "지금 하는 일 한 줄", bubble: true|false, result: "결과물 위치" }
//   OFFICE.playHandoff(payload)     → 한도윤→본부장→실무자 이동 인계 큐
//   OFFICE.setDept(dept, opts)      → 그 본부 전원에게 setState
//   OFFICE.clearAll()               → 전원 대기로
//   OFFICE.setBoard(items)          → 왼쪽 '진행 업무' 패널 항목 [{id, title, dept, status: "queued"|"running"|"done", result}]
const DEPT_LABEL = { hq: "총괄본부", blog: "블로그 본부", card: "카드뉴스 본부", short: "숏폼 본부" };
function liveSetState(id, opts = {}) {
  const s = byId[id]; if (!s) return false;
  if (s.liveMove) {
    s.liveProjected = { ...opts };
    return true;
  }
  return applyLiveStateNow(s, opts);
}
window.OFFICE = {
  live: LIVE,
  staff: STAFF.map((x) => ({ id: x.id, no: x.no, name: x.name, role: x.role, dept: x.dept })),
  depts: DEPT_LABEL,
  setState: liveSetState,
  playHandoff: livePlayHandoff,
  setDept(dept, opts = {}) { let n = 0; for (const x of STAFF) if (x.dept === dept) n += liveSetState(x.id, opts) ? 1 : 0; return n; },
  clearAll() { for (const x of STAFF) liveSetState(x.id, { state: "idle" }); },
  setBoard(items = []) {
    tasks = items.map((it, i) => ({
      id: it.id || `k${i}`, title: it.title || "", dept: it.dept || "hq",
      status: it.status === "running" ? "active" : it.status === "done" ? "done" : "queued",
      result: it.result || "-", steps: [], stepIndex: 0, live: true
    }));
    renderDom();
  }
};
if (LIVE) document.body.classList.add("live");

// ---------- 시네마 캡처 모드 부트스트랩 ----------
if (CAPTURE) {
  document.body.classList.add("capture");
  if (CHAT) {
    document.body.classList.add("chat");
    els.chatPanel.hidden = false;
  }
  // 기존 캡처는 4본부 병렬, 채팅은 한 업무의 대화 흐름이 끝난 뒤 다음 지시로 이어지게 refill한다.
  const refill = () => {
    if (CHAT && tasks.length < 4) addTasksParallel(window.MC_EVENTS.sampleFloorFullChat());
    else if (!CHAT && activeTasks().length < 3) addTasksParallel(window.MC_EVENTS.sampleFloorFull());
  };
  if (!LIVE) { refill(); setInterval(refill, 2600); }
  // 목적성 순회(maybeRoam)가 update 루프에서 이동 인원을 3~4명으로 유지 → 별도 타이머 불필요.
  // 잡담 말풍선은 드물게 한 명씩 (순회 대사와 겹치지 않게 간격 넉넉히, 위치 겹침은 deOverlap이 처리)
  if (!LIVE) setInterval(() => { if (running) ambientChatter(performance.now()); }, 3400);
}

// 창이 가려지면 rAF가 멈추므로 타이머로 보조 틱 — rAF가 활발할 땐 dt<100ms라 스킵된다
setInterval(() => {
  const now = performance.now();
  const dt = Math.min(1000, now - lastTime);
  if (dt >= 100) { lastTime = now; update(dt, now); }
}, 250);
