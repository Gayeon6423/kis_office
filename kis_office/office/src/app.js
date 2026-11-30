// KIS AI 가상오피스 — 금융 5대 본부(AI개발자·PB·IB·홀세일·운용) 2D 오피스 & 시장 이벤트 연쇄 엔진
// 좌표 튜닝: ?debug=1 로 열면 존 마커 표시. ZONES 값은 스테이지 대비 퍼센트.

const DEPT_COLOR = {
  aidev:     "#1F3A5F", // 1F AI개발자 본부 (네이비)
  pb:        "#2E6B4F", // 2F 좌 PB 본부 (딥그린)
  ib:        "#0E7490", // 2F 우 IB 본부 (시안블루)
  wholesale: "#D95D4E", // 3F 좌 홀세일 본부 (코랄레드)
  trading:   "#6C4FB0"  // 3F 우 운용 본부 (퍼플)
};

const DEPT_LABEL = {
  aidev:     "AI개발자 본부",
  pb:        "PB 본부",
  ib:        "IB 본부",
  wholesale: "홀세일 본부",
  trading:   "운용 본부"
};

const STATE_LABEL = {
  idle: "대기",
  walking: "이동/인계",
  working: "분석·작업",
  review: "컴플라이언스",
  rework: "금소법재작업",
  done: "완료",
  resting: "휴식"
};
const STATE_COLOR = {
  idle: "#8b95a7",
  walking: "#2f6fed",
  working: "#15965f",
  review: "#d9822b",
  rework: "#c2402f",
  done: "#7b61ff",
  resting: "#697386"
};

// 층 기준선(캐릭터 발 위치 y%)과 계단 x% — office_3floor_v1.png 기준 캘리브레이션
const FLOOR_Y = { 1: 91, 2: 62, 3: 32.5 };
const STAIR_X = 78;

const ZONES = {
  // 1F: AI개발자 본부 (퀀트·데이터 파이프라인) + 컴플라이언스 검수 게이트
  aidev_lead:      { x: 38, floor: 1, label: "AI개발자 리드석" },
  aidev_data:      { x: 26, floor: 1, label: "퀀트·공시 데이터석" },
  qa_desk:         { x: 56, floor: 1, label: "컴플라이언스 게이트" },
  lounge:          { x: 14, floor: 1, label: "1F 리서치 라운지" },

  // 2F 좌측: PB 본부 (개인·HNWI 자산관리)
  pb_lead:         { x: 18, floor: 2, label: "PB 본부장석" },
  pb_port:         { x: 29, floor: 2, label: "WM 포트폴리오석" },
  pb_tax:          { x: 40, floor: 2, label: "세무·금소법 에디터석" },

  // 2F 우측: IB 본부 (기업금융·ECM/DCM·밸류에이션)
  ib_lead:         { x: 52, floor: 2, label: "IB 본부장석" },
  ib_ecm:          { x: 61, floor: 2, label: "ECM/DCM 커버리지석" },
  ib_model:        { x: 70, floor: 2, label: "밸류에이션 모델링석" },

  // 3F 좌측: 홀세일 본부 (연기금·기관영업·수급)
  wholesale_lead:  { x: 16, floor: 3, label: "홀세일 본부장석" },
  wholesale_flow:  { x: 30, floor: 3, label: "기관 수급·패시브석" },

  // 3F 우측: 운용 본부 (FICC·에쿼티·파생리스크)
  trading_lead:    { x: 47, floor: 3, label: "운용 본부장석" },
  trading_ficc:    { x: 56, floor: 3, label: "FICC 채권운용석" },
  trading_equity:  { x: 64, floor: 3, label: "에쿼티 퀀트운용석" },
  trading_risk:    { x: 72, floor: 3, label: "파생·VaR 리스크석" }
};

// 5대 금융 본부 15명 AI 직원 (본부장 5명: 한도윤[AI개발자], 박세연[PB], 이도현[IB], 정수아[홀세일], 차민혁[운용])
const STAFF = [
  // 1F AI개발자 본부 (aidev)
  { id: "handoyun",     no: "01", name: "한도윤", role: "AI개발자 리드",          dept: "aidev",     home: "aidev_lead",     isLead: true },
  { id: "songharin",    no: "02", name: "송하린", role: "퀀트 데이터 엔지니어",   dept: "aidev",     home: "aidev_data" },
  { id: "gangpanjeong", no: "03", name: "강판정", role: "컴플라이언스 가드",      dept: "aidev",     home: "qa_desk" },

  // 2F 좌측 PB 본부 (pb)
  { id: "parkseyeon",   no: "04", name: "박세연", role: "PB 본부장",              dept: "pb",        home: "pb_lead",        isLead: true },
  { id: "kimminjae",    no: "06", name: "김민재", role: "WM 포트폴리오 플래너",   dept: "pb",        home: "pb_port" },
  { id: "choiyujin",    no: "07", name: "최유진", role: "세무·금소법 에디터",     dept: "pb",        home: "pb_tax" },

  // 2F 우측 IB 본부 (ib)
  { id: "leedohyun",    no: "05", name: "이도현", role: "IB 본부장",              dept: "ib",        home: "ib_lead",        isLead: true },
  { id: "otaeyang",     no: "09", name: "오태양", role: "ECM/DCM 애널리스트",     dept: "ib",        home: "ib_ecm" },
  { id: "imchaewon",    no: "10", name: "임채원", role: "밸류에이션 모델러",      dept: "ib",        home: "ib_model" },

  // 3F 좌측 홀세일 본부 (wholesale)
  { id: "jeongsua",     no: "08", name: "정수아", role: "홀세일 본부장",          dept: "wholesale", home: "wholesale_lead", isLead: true },
  { id: "seojiwoo",     no: "11", name: "서지우", role: "기관 수급 전략가",       dept: "wholesale", home: "wholesale_flow" },

  // 3F 우측 운용 본부 (trading)
  { id: "chaminhyuk",   no: "12", name: "차민혁", role: "운용 본부장",            dept: "trading",   home: "trading_lead",   isLead: true },
  { id: "hansoyul",     no: "13", name: "한소율", role: "FICC 채권 운용역",       dept: "trading",   home: "trading_ficc" },
  { id: "noeungyeol",   no: "14", name: "노은결", role: "에쿼티 퀀트 운용역",     dept: "trading",   home: "trading_equity" },
  { id: "baeksian",     no: "15", name: "백시안", role: "파생·리스크 매니저",     dept: "trading",   home: "trading_risk" }
];

const SEARCH_PARAMS = new URLSearchParams(location.search);
const CAPTURE = SEARCH_PARAMS.has("capture");
const CHAT = CAPTURE && SEARCH_PARAMS.has("chat");
const LIVE = SEARCH_PARAMS.has("live");

const MAX_ACTIVE = 1; // 시장 이벤트 1건당 5대 본부 연쇄 파이프라인을 명확하게 순차 추적
const ROAM_TARGET = CHAT ? 0 : 3;
const SPEED_MULTIPLIER = CHAT ? 3.0 : 1.75;
const WALK_SPEED = 9.5 * SPEED_MULTIPLIER;

const els = {
  stage: document.getElementById("stage"),
  chars: document.getElementById("chars"),
  zoneDebug: document.getElementById("zoneDebug"),
  form: document.getElementById("commandForm"),
  input: document.getElementById("commandInput"),
  copilotBtn: document.getElementById("copilotGenBtn"),
  queue: document.getElementById("queueList"),
  queueCount: document.getElementById("queueCount"),
  agentList: document.getElementById("agentList"),
  agentDetail: document.getElementById("agentDetail"),
  selectedState: document.getElementById("selectedState"),
  eventLog: document.getElementById("eventLog"),
  eventCount: document.getElementById("eventCount"),
  pause: document.getElementById("pauseBtn"),
  reset: document.getElementById("resetBtn"),
  chainTitle: document.getElementById("chainEventTitle"),
  chainSteps: document.getElementById("chainSteps"),
  artifactBadge: document.getElementById("artifactBadge"),
  artifactBoard: document.getElementById("artifactBoard"),
  chatPanel: document.getElementById("chatPanel"),
  chatMessages: document.getElementById("chatMessages")
};

const staff = STAFF.map((s, i) => {
  const home = ZONES[s.home];
  return {
    ...s,
    lane: (i % 5 - 2) * 1.7,
    x: home.x,
    y: FLOOR_Y[home.floor],
    waypoints: [],
    facing: 1,
    state: "idle",
    stateUntil: 0,
    message: "대기 중",
    lastResult: "-",
    busyTask: null,
    ambientBubbleUntil: 0,
    liveMove: null,
    liveProjected: null,
    roaming: false,
    dwellUntil: 0,
    lastRoamEnd: 0,
    roamLine: "",
    staffIndex: i,
    idleAmplitude: 1.5 + (i % 6) * 0.2,
    idlePeriodMs: 2400 + ((i * 277) % 1201),
    idlePhase: (i / STAFF.length) * Math.PI * 2,
    idleFlipCount: 0,
    idleFlipAt: 0,
    _px: 0,
    _py: 0,
    el: null,
    bubbleEl: null,
    badgeEl: null,
    imgEl: null
  };
});
const byId = Object.fromEntries(staff.map((s) => [s.id, s]));

let tasks = [];
let logs = [];
let running = true;
let selectedId = "handoyun";
let lastTime = performance.now();

// 현재 연쇄 파이프라인 진행 상태
const CHAIN_ORDER = ["aidev", "ib", "trading", "wholesale", "pb", "qa"];
let currentChainState = {
  eventTitle: "시장 이벤트를 선택하거나 입력하면 5개 본부가 연쇄 작동합니다.",
  activeStage: null,
  completedStages: new Set(),
  reworkStage: false,
  artifacts: {
    aidev: "이벤트 대기 중",
    ib: "이벤트 대기 중",
    trading: "이벤트 대기 중",
    wholesale: "이벤트 대기 중",
    pb: "이벤트 대기 중"
  }
};

// ---------- 실시간 지시 채널 (?capture=1&chat=1) ----------
const CHAT_MAX_MESSAGES = 30;
const chatTimers = new Set();
let chatTypingCursor = 0;

function scrollChatToLatest() {
  if (!CHAT || !els.chatMessages) return;
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function trimChatMessages() {
  if (!els.chatMessages) return;
  const committed = [...els.chatMessages.querySelectorAll("[data-chat-message]")];
  while (committed.length > CHAT_MAX_MESSAGES) committed.shift().remove();
}

function appendChatMessage(row) {
  if (!els.chatMessages) return;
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
  role.textContent = ` · ${s.role} (${DEPT_LABEL[s.dept]})`;
  meta.append(name, role);

  const bubble = document.createElement("div");
  bubble.className = "chat-message__bubble";
  if (typing) {
    bubble.setAttribute("aria-label", `${s.name} 입력 중`);
    bubble.innerHTML = "<i></i><i></i><i></i>";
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
  label.textContent = "시장 이벤트 / 대표 지시";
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
  const delay = 500 + ((chatTypingCursor++ * 137 + s.staffIndex * 47) % 501);
  const timer = setTimeout(() => {
    chatTimers.delete(timer);
    if (!typing.isConnected) return;
    typing.replaceWith(createStaffChatRow(s, text));
    trimChatMessages();
    scrollChatToLatest();
  }, delay);
  chatTimers.add(timer);
}

function resetChat() {
  for (const timer of chatTimers) clearTimeout(timer);
  chatTimers.clear();
  chatTypingCursor = 0;
  if (els.chatMessages) els.chatMessages.innerHTML = "";
}

// ---------- 캐릭터 DOM ----------
function buildChars() {
  els.chars.innerHTML = "";
  for (const s of staff) {
    const el = document.createElement("div");
    el.className = "char";
    el.dataset.staff = s.id;
    el.dataset.dept = s.dept;
    el.innerHTML = `
      <div class="bubble" hidden></div>
      <div class="badge"></div>
      <img src="../characters/singles_cut/staff_${s.no}_${s.name}_single.png" alt="${s.name}" draggable="false" />
      <div class="nametag" style="--dept:${DEPT_COLOR[s.dept]}"><b>${s.name}</b><small>${s.role}</small></div>`;
    el.addEventListener("click", () => {
      selectedId = s.id;
      renderDom();
    });
    els.chars.appendChild(el);
    s.el = el;
    s.bubbleEl = el.querySelector(".bubble");
    s.badgeEl = el.querySelector(".badge");
    s.imgEl = el.querySelector("img");
  }
}

// ---------- 이동 (계단 경유 웨이포인트) ----------
function floorOf(y) {
  let best = 1;
  let dist = Infinity;
  for (const [f, fy] of Object.entries(FLOOR_Y)) {
    const d = Math.abs(fy - y);
    if (d < dist) {
      dist = d;
      best = Number(f);
    }
  }
  return best;
}

function walkTo(s, zoneId) {
  const zone = ZONES[zoneId];
  const targetY = FLOOR_Y[zone.floor];
  const fromFloor = floorOf(s.y);
  const isOwner = s.home === zoneId;
  const targetX = isOwner ? zone.x : zone.x - 4.2;
  const pts = [];
  if (fromFloor !== zone.floor) {
    const lane = STAIR_X + (s.lane || 0);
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
    s.x = wp.x;
    s.y = wp.y;
    s.waypoints.shift();
    return s.waypoints.length > 0;
  }
  s.x += (dx / dist) * step;
  s.y += (dy / dist) * step;
  return true;
}

// ---------- 연쇄 파이프라인 상태 업데이트 ----------
function stageForStep(step) {
  if (!step) return null;
  if (step.zoneId === "qa_desk") return "qa";
  return step.dept || "aidev";
}

function updateChainProgressOnStep(task, step) {
  const stage = stageForStep(step);
  const prevStage = currentChainState.activeStage;
  if (prevStage && prevStage !== stage && prevStage !== "qa") {
    currentChainState.completedStages.add(prevStage);
  }
  currentChainState.activeStage = stage;
  currentChainState.reworkStage = Boolean(task.rw);
  currentChainState.eventTitle = `${task.id} · [${task.category}] ${task.title}`;
}

function renderChainBar() {
  if (!els.chainSteps) return;
  if (els.chainTitle) els.chainTitle.textContent = currentChainState.eventTitle;
  const items = els.chainSteps.querySelectorAll("[data-chain-dept]");
  items.forEach((li) => {
    const key = li.dataset.chainDept;
    li.classList.toggle("is-active", currentChainState.activeStage === key);
    li.classList.toggle("is-done", currentChainState.completedStages.has(key));
    li.classList.toggle(
      "is-rework",
      currentChainState.reworkStage && (key === "qa" || key === "pb")
    );
  });

  if (els.artifactBoard) {
    for (const [dept, text] of Object.entries(currentChainState.artifacts)) {
      const row = els.artifactBoard.querySelector(`[data-artifact-dept="${dept}"] span`);
      const wrap = els.artifactBoard.querySelector(`[data-artifact-dept="${dept}"]`);
      if (row) row.textContent = text;
      if (wrap) {
        wrap.classList.toggle("done", text !== "이벤트 대기 중" && !text.endsWith("분석 중..."));
        wrap.classList.toggle("working", text.endsWith("분석 중..."));
      }
    }
  }
  if (els.artifactBadge) {
    const doneCount = currentChainState.completedStages.size;
    els.artifactBadge.textContent = currentChainState.activeStage
      ? `연쇄 진행 (${doneCount}/6)`
      : doneCount >= 5
      ? "전 본부 PASS"
      : "대기 중";
  }
}

// ---------- 파이프라인 엔진 ----------
function activeTasks() {
  return tasks.filter((t) => t.status === "active");
}

function tryStartTasks(now) {
  if (LIVE) return;
  if (activeTasks().length >= MAX_ACTIVE) return;
  const next = tasks.find((t) => t.status === "queued");
  if (!next) return;
  next.status = "active";
  currentChainState = {
    eventTitle: `${next.id} · [${next.category}] ${next.title}`,
    activeStage: "aidev",
    completedStages: new Set(),
    reworkStage: false,
    artifacts: {
      aidev: "AI개발자 파싱 및 시그널 분석 중...",
      ib: "대기 (선행: AI개발자)",
      trading: "대기 (선행: IB 본부)",
      wholesale: "대기 (선행: 운용 본부)",
      pb: "대기 (선행: 홀세일 본부)"
    }
  };
  log("시장 이벤트 발동", `${next.id} · ${next.instruction}`, "info");
  if (CHAT) {
    pushCeoChat(next.instruction);
    pushSystemChat(`5대 본부 연쇄 시작 ${next.id}`);
  }
  advance(next, now);
}

function advance(task, now) {
  task.stepIndex += 1;
  const step = task.steps[task.stepIndex];
  if (!step) {
    task.status = "done";
    CHAIN_ORDER.forEach((k) => currentChainState.completedStages.add(k));
    currentChainState.activeStage = null;
    currentChainState.reworkStage = false;
    log("5대 본부 연쇄 완료", `${task.id} · ${task.result}`, "success");
    tasks = tasks.filter((t) => t !== task);
    renderDom();
    return;
  }

  const s = byId[step.staffId];
  if (s.busyTask && s.busyTask !== task) {
    task.stepIndex -= 1;
    task.waitUntil = now + 800 / SPEED_MULTIPLIER;
    return;
  }

  s.busyTask = task;
  s.roaming = false;
  s.dwellUntil = 0;
  task.currentStaff = s.id;
  s.message = step.message;

  const stg = stageForStep(step);
  if (stg && stg !== "qa" && currentChainState.artifacts[stg]?.startsWith("대기")) {
    currentChainState.artifacts[stg] = `${DEPT_LABEL[stg]} 분석 중...`;
  }
  updateChainProgressOnStep(task, step);

  walkTo(s, step.zoneId);
  selectedId = s.id;
  log(
    `[${DEPT_LABEL[s.dept]}] ${s.name}`,
    `${ZONES[step.zoneId].label} 이동 · ${step.message}`,
    "info"
  );
  renderDom();
}

function onArrive(s, now) {
  const task = s.busyTask;
  if (!task) {
    s.state = "idle";
    s.message = "대기 중";
    return;
  }
  const step = task.steps[task.stepIndex];
  s.state =
    step.state === "review"
      ? "review"
      : step.state === "done"
      ? "done"
      : task.rw
      ? "rework"
      : "working";
  s.stateUntil = now + step.durationMs / SPEED_MULTIPLIER;
  showBubble(s, step.line || step.message);
  if (CHAT) pushStaffChat(s, step.line || step.message);
  renderDom();
}

function onStepDone(s, now) {
  const task = s.busyTask;
  const step = task.steps[task.stepIndex];
  hideBubble(s);

  if (step.artifactKey && step.artifactText) {
    currentChainState.artifacts[step.artifactKey] = step.artifactText;
    currentChainState.completedStages.add(step.artifactKey);
    if (!task.completedDepts.includes(step.artifactKey)) {
      task.completedDepts.push(step.artifactKey);
    }
    log(
      `${DEPT_LABEL[step.artifactKey]} 산출물 완료`,
      step.artifactText,
      "success"
    );
  }

  // 컴플라이언스 검수 반려 루프 (금소법·내부통제 위반 표현 발견 시 PB 재작업 → 재검수)
  if (step.rework && !task.reworked) {
    task.reworked = true;
    task.rw = true;
    currentChainState.reworkStage = true;
    log(
      "컴플라이언스 반려",
      `${s.name}: 금소법 단정 표현 발견 → ${byId[step.rework.staffId].name}(PB 본부) 재작업 지시`,
      "warn"
    );
    task.steps.splice(
      task.stepIndex + 1,
      0,
      {
        staffId: step.rework.staffId,
        dept: step.rework.dept || "pb",
        zoneId: step.rework.zoneId,
        state: "working",
        message: step.rework.message,
        durationMs: step.rework.durationMs,
        line: step.rework.line
      },
      {
        staffId: s.id,
        dept: "aidev",
        zoneId: "qa_desk",
        state: "review",
        message: "금소법·리스크 고지 재검수 통과",
        durationMs: 2200,
        line: step.rework.recheckLine
      }
    );
  } else {
    if (step.zoneId === "qa_desk") {
      currentChainState.completedStages.add("qa");
    }
    task.rw = false;
    currentChainState.reworkStage = false;
  }

  s.busyTask = null;
  s.lastResult = step.artifactText || step.message;
  s.state = "idle";
  s.message = "대기 중";
  goHome(s);
  advance(task, now);
}

// ---------- 라이브 칸반 인계 연출 (?live=1) ----------
const liveHandoffQueue = [];
let liveHandoffRunning = false;

function applyLiveStateNow(s, opts = {}) {
  const state = STATE_LABEL[opts.state] ? opts.state : "idle";
  s.busyTask = null;
  s.roaming = false;
  s.waypoints = [];
  s.stateUntil = 0;
  s.state = state;
  s.message = opts.message || (state === "idle" ? "대기 중" : STATE_LABEL[state]);
  if (opts.result) s.lastResult = opts.result;
  if (opts.bubble && opts.message) {
    showBubble(s, opts.message);
    s.ambientBubbleUntil = 0;
  } else {
    hideBubble(s);
  }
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

function startLiveMove(
  s,
  { zoneId, state = "working", message, bubble = true, durationMs = 1200 },
  onDone
) {
  s.liveMove = { state, message, bubble, durationMs, onDone, until: 0 };
  s.roaming = false;
  s.busyTask = null;
  s.waypoints = [];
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
  if (!manager || !lead || !worker) {
    runNextLiveHandoff();
    return;
  }

  liveHandoffRunning = true;
  const managerBefore = captureLiveState(manager);
  const leadBefore = captureLiveState(lead);
  const workerBefore = captureLiveState(worker);
  const managerInstruction = `${lead.name} 본부장님, ${payload.title} 분석을 인계합니다.`;

  startLiveMove(
    manager,
    { zoneId: lead.home, state: "working", message: managerInstruction, durationMs: 1300 },
    () => {
      startLiveMove(
        manager,
        {
          zoneId: manager.home,
          state: "idle",
          message: "AI개발자 리드석으로 복귀",
          bubble: false,
          durationMs: 250
        },
        () => {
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

          startLiveMove(
            lead,
            {
              zoneId: worker.home,
              state: "working",
              message: `${worker.name}님, ${payload.title} 진행해 주세요.`,
              durationMs: 1300
            },
            () => {
              startLiveMove(
                lead,
                {
                  zoneId: lead.home,
                  state: "idle",
                  message: "본부장석으로 복귀",
                  bubble: false,
                  durationMs: 250
                },
                () => {
                  restoreLiveState(lead, leadBefore);
                  restoreLiveState(worker, {
                    ...workerBefore,
                    state: payload.workerState || "working",
                    message: payload.title
                  });
                  showBubble(worker, payload.title);
                  worker.ambientBubbleUntil = performance.now() + 2200;
                  finishLiveHandoff();
                }
              );
            }
          );
        }
      );
    }
  );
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
    if (task.waitUntil && now >= task.waitUntil) {
      task.waitUntil = null;
      advance(task, now);
    }
  }
  for (const s of staff) {
    if (s.ambientBubbleUntil && now >= s.ambientBubbleUntil && !s.busyTask) {
      s.ambientBubbleUntil = 0;
      hideBubble(s);
    }
    if (s.waypoints.length) {
      const moving = stepMove(s, dt);
      if (!moving && s.liveMove) onLiveMoveArrive(s, now);
      else if (!moving && s.busyTask) onArrive(s, now);
      else if (!moving && s.roaming) onRoamArrive(s, now);
      else if (!moving) {
        s.state = "idle";
        s.message = "대기 중";
      }
      continue;
    }
    if (s.liveMove && s.liveMove.until && now >= s.liveMove.until) {
      finishLiveMove(s);
    } else if (s.busyTask && s.stateUntil && now >= s.stateUntil && s.state !== "walking") {
      s.stateUntil = 0;
      onStepDone(s, now);
    } else if (s.roaming && s.dwellUntil && now >= s.dwellUntil) {
      s.dwellUntil = 0;
      s.roaming = false;
      s.lastRoamEnd = now;
      hideBubble(s);
      s.state = "idle";
      s.message = "대기 중";
      goHome(s);
    }
  }
  if (CAPTURE && !LIVE && running) maybeRoam(now);
  draw(now);
}

function draw(now) {
  const w = els.stage.clientWidth;
  const h = els.stage.clientHeight;
  const chH = h * 0.15;
  els.stage.style.setProperty("--chH", `${chH}px`);
  for (const s of staff) {
    const px = (s.x / 100) * w;
    const py = (s.y / 100) * h;
    s._px = px;
    s._py = py;
    const idleBob =
      CAPTURE && s.state === "idle" && !s.waypoints.length
        ? Math.sin((now / s.idlePeriodMs) * Math.PI * 2 + s.idlePhase) * s.idleAmplitude
        : 0;
    const bob = s.state === "walking" ? Math.abs(Math.sin(now / 130)) * 6 : idleBob;
    s.el.style.transform = `translate(${px}px, ${py - bob}px)`;
    s.el.classList.toggle("walking", s.state === "walking");
    s.imgEl.style.transform = s.facing === -1 ? "scaleX(-1)" : "";
    const capIdle = CAPTURE && !LIVE && s.state === "idle";
    s.badgeEl.textContent = capIdle ? "근무" : STATE_LABEL[s.state];
    s.badgeEl.style.background = capIdle ? "#2f8f63" : STATE_COLOR[s.state];
    s.el.classList.toggle("selected", s.id === selectedId);
  }
  deOverlapBubbles(chH);
}

function deOverlapBubbles(chH) {
  const BW = 210;
  const BH = 52;
  const STEP = 52;
  const MAX_LIFT = 210;
  const vis = staff
    .filter((s) => s.bubbleEl && !s.bubbleEl.hidden)
    .sort((a, b) => b._py - a._py);
  const placed = [];
  for (const s of vis) {
    const bx0 = s._px + 16;
    const bx1 = bx0 + BW;
    const baseTop = s._py - (chH + 20) - BH;
    let lift = 0;
    const hits = (top) =>
      placed.some((p) => bx0 < p.x1 && bx1 > p.x0 && top < p.bottom && top + BH > p.top);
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
  const dt = Math.min(1000, now - lastTime);
  lastTime = now;
  update(dt, now);
  requestAnimationFrame(frame);
}

// ---------- 패널 렌더 ----------
function log(title, body, type = "info") {
  logs.unshift({
    title,
    body,
    type,
    time: new Date().toLocaleTimeString("ko-KR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    })
  });
  logs = logs.slice(0, 18);
  renderLogs();
}

function renderDom() {
  renderChainBar();
  renderQueue();
  renderAgents();
  renderDetail();
  renderLogs();
}

function renderQueue() {
  els.queueCount.textContent = `${tasks.length}개`;
  els.queue.innerHTML =
    tasks
      .map((t) => {
        const step = t.steps[t.stepIndex];
        const stateText = t.live
          ? { queued: "대기", active: "작업 중", done: "완료" }[t.status] || t.status
          : t.status === "queued"
          ? "연쇄 대기"
          : step
          ? `${byId[step.staffId].name}(${DEPT_LABEL[byId[step.staffId].dept]}) · ${step.message}`
          : "마무리";
        return `<div class="queue-item ${t.status === "active" ? "active" : ""}">
          <strong>${t.title || t.instruction}</strong>
          <span>${t.id} · ${stateText}</span>
        </div>`;
      })
      .join("") || `<p class="empty">대기 중인 시장 이벤트가 없습니다. 상단 프리셋 버튼이나 입력창으로 이벤트를 발동하세요.</p>`;
}

function renderAgents() {
  els.agentList.innerHTML = staff
    .map(
      (s) => `
    <button class="agent-card ${s.id === selectedId ? "active" : ""}" data-staff="${s.id}" style="--dept:${DEPT_COLOR[s.dept]}" type="button">
      <img src="../characters/singles_cut/staff_${s.no}_${s.name}_single.png" alt="" />
      <span>
        <strong>${s.name} · ${s.role}</strong>
        <span>[${DEPT_LABEL[s.dept]}] ${s.message}</span>
      </span>
      <b class="state-pill" style="background:${STATE_COLOR[s.state]}">${STATE_LABEL[s.state]}</b>
    </button>`
    )
    .join("");
  els.agentList.querySelectorAll("[data-staff]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedId = btn.dataset.staff;
      renderDom();
    });
  });
}

function renderDetail() {
  const s = byId[selectedId] || staff[0];
  els.selectedState.textContent = STATE_LABEL[s.state];
  const zone = s.currentZone ? ZONES[s.currentZone] : ZONES[s.home];
  els.agentDetail.innerHTML = `
    <h3>${s.name}</h3>
    <span>${s.role} · ${DEPT_LABEL[s.dept]} (Hermes 프로필: <code>${s.dept}</code>)</span>
    <dl>
      <dt>상태</dt><dd>${STATE_LABEL[s.state]}</dd>
      <dt>진행 이벤트</dt><dd>${s.busyTask ? s.busyTask.title : "대기 중"}</dd>
      <dt>위치</dt><dd>${zone.floor}F ${zone.label}</dd>
      <dt>최근 산출물</dt><dd>${s.lastResult}</dd>
    </dl>`;
}

function renderLogs() {
  els.eventCount.textContent = `${logs.length} logs`;
  els.eventLog.innerHTML = logs
    .map(
      (l) => `
    <div class="event-item ${l.type}"><strong>${l.title}</strong><span>${l.time} · ${l.body}</span></div>`
    )
    .join("");
}

// ---------- 앰비언트 & 목적성 순회 ----------
const AMBIENT = window.KIS_EVENTS.AMBIENT_LINES;
const ambientCursor = {};
let ambientRot = 0;

function idleStaff() {
  return staff.filter((s) => !s.busyTask && !s.waypoints.length && s.state === "idle");
}

function hasVisibleBubble(s) {
  return s.bubbleEl && !s.bubbleEl.hidden;
}

function bubbleWouldOverlap(cand) {
  return staff.some(
    (o) =>
      o !== cand &&
      hasVisibleBubble(o) &&
      Math.abs(o.y - cand.y) < 8 &&
      Math.abs(o.x - cand.x) < 22
  );
}

function ambientChatter(now) {
  const pool = idleStaff().filter(
    (s) => !s.ambientBubbleUntil && !hasVisibleBubble(s) && !bubbleWouldOverlap(s)
  );
  if (!pool.length) return;
  const s = pool[ambientRot++ % pool.length];
  const lines = AMBIENT[s.dept] || AMBIENT.aidev;
  if (ambientCursor[s.id] === undefined) ambientCursor[s.id] = staff.indexOf(s);
  const i = (ambientCursor[s.id] = ambientCursor[s.id] + 1) % lines.length;
  showBubble(s, lines[i]);
  s.ambientBubbleUntil = now + 2600;
}

const ROAM_ZONES = [
  "qa_desk",
  "lounge",
  "aidev_lead",
  "pb_lead",
  "ib_lead",
  "trading_lead",
  "wholesale_lead"
];
const ROAM_LINES = [
  "공시 원문 수치 크로스체크 부탁드려요.",
  "듀레이션 민감도 표 잠깐 같이 보시죠.",
  "기관 수급 동향 업데이트 공유드립니다.",
  "금소법 고지 문구 사전 점검할게요."
];
let roamRot = 0;
let lastRoamDispatch = 0;

function movingCount() {
  return staff.reduce((n, s) => n + (s.waypoints.length ? 1 : 0), 0);
}

function maybeRoam(now) {
  if (now - lastRoamDispatch < 450) return;
  if (movingCount() >= ROAM_TARGET) return;
  const pool = staff.filter(
    (s) =>
      !s.isLead &&
      s.id !== "gangpanjeong" &&
      !s.busyTask &&
      !s.roaming &&
      !s.waypoints.length &&
      s.state === "idle" &&
      now - s.lastRoamEnd > 2800
  );
  if (!pool.length) return;
  const s = pool[roamRot++ % pool.length];
  const cands = ROAM_ZONES.filter((z) => z !== s.home && z !== s.currentZone);
  if (!cands.length) return;
  const dest = cands[Math.floor(Math.random() * cands.length)];
  lastRoamDispatch = now;
  s.roaming = true;
  s.roamLine = ROAM_LINES[roamRot % ROAM_LINES.length];
  s.message = "타 본부 협의 이동";
  walkTo(s, dest);
}

function onRoamArrive(s, now) {
  s.state = "working";
  s.message = "본부 간 크로스체크";
  s.dwellUntil = now + 1300;
  s.ambientBubbleUntil = s.dwellUntil;
  if (!bubbleWouldOverlap(s)) showBubble(s, s.roamLine);
}

// ---------- 시장 이벤트 트리거 & AI 심층 브리프 ----------
function triggerMarketEvent(input, options = {}) {
  const task = window.KIS_EVENTS.makeTask(input, options);
  tasks.push(task);
  log("시장 이벤트 접수", `${task.id} · [${task.category}] ${task.title}`, "info");
  renderDom();
  return task;
}

async function triggerWithCopilotBrief(rawEventText) {
  const eventText =
    rawEventText ||
    els.input.value.trim() ||
    "[금리 변동] 한국은행 금융통화위원회 기준금리 25bp 인하(3.00%→2.75%) 결정";
  els.input.value = "";
  const task = triggerMarketEvent(eventText);

  // 로컬 서버(/api/market-event)가 켜져 있으면 Copilot/Hermes 브리지로 실시간 본부별 브리프를 받아 업데이트한다.
  try {
    const res = await fetch("/api/market-event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventText, taskId: task.id })
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.outputs) {
      Object.assign(task.outputs, data.outputs);
      for (const step of task.steps) {
        if (step.artifactKey && data.outputs[step.artifactKey]) {
          step.artifactText = data.outputs[step.artifactKey];
        }
      }
      log(
        "Copilot 5대 본부 심층 분석 반영",
        `${task.id} · ${data.source || "copilot-engine"} 산출물 연동 완료`,
        "success"
      );
      renderDom();
    }
  } catch (_) {
    // 정적 파일(file://)로 열었을 때는 내장 금융 시뮬레이션 엔진으로 끊김 없이 작동
  }
}

function reset() {
  tasks = [];
  logs = [];
  for (const s of staff) {
    const home = ZONES[s.home];
    Object.assign(s, {
      x: home.x,
      y: FLOOR_Y[home.floor],
      waypoints: [],
      state: "idle",
      stateUntil: 0,
      message: "대기 중",
      lastResult: "-",
      busyTask: null,
      currentZone: s.home
    });
    hideBubble(s);
  }
  currentChainState = {
    eventTitle: "시장 이벤트를 선택하거나 입력하면 5개 본부가 연쇄 작동합니다.",
    activeStage: null,
    completedStages: new Set(),
    reworkStage: false,
    artifacts: {
      aidev: "이벤트 대기 중",
      ib: "이벤트 대기 중",
      trading: "이벤트 대기 중",
      wholesale: "이벤트 대기 중",
      pb: "이벤트 대기 중"
    }
  };
  if (CHAT) resetChat();
  log(
    "KIS 오피스 오픈",
    "5대 본부(AI개발자·PB·IB·홀세일·운용) 15명 에이전트가 대기 중입니다.",
    "success"
  );
  renderDom();
}

els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = els.input.value.trim();
  if (!v) return;
  triggerMarketEvent(v);
  els.input.value = "";
});

if (els.copilotBtn) {
  els.copilotBtn.addEventListener("click", () => {
    triggerWithCopilotBrief(els.input.value.trim());
  });
}

document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const presetId = btn.dataset.preset;
    triggerMarketEvent(window.KIS_EVENTS.getPresetById(presetId));
  });
});

els.reset.addEventListener("click", reset);
els.pause.addEventListener("click", () => {
  running = !running;
  els.pause.textContent = running ? "일시정지" : "재개";
});

if (new URLSearchParams(location.search).get("debug")) {
  els.zoneDebug.hidden = false;
  els.zoneDebug.innerHTML = Object.entries(ZONES)
    .map(
      ([id, z]) =>
        `<i style="left:${z.x}%;top:${FLOOR_Y[z.floor]}%" title="${id}">${z.label}</i>`
    )
    .join("");
}

buildChars();
reset();
requestAnimationFrame(frame);

// ---------- 운영판 연결 API (?live=1) ----------
function liveSetState(id, opts = {}) {
  const s = byId[id];
  if (!s) return false;
  if (s.liveMove) {
    s.liveProjected = { ...opts };
    return true;
  }
  return applyLiveStateNow(s, opts);
}

window.OFFICE = {
  live: LIVE,
  staff: STAFF.map((x) => ({
    id: x.id,
    no: x.no,
    name: x.name,
    role: x.role,
    dept: x.dept,
    isLead: Boolean(x.isLead)
  })),
  depts: DEPT_LABEL,
  triggerMarketEvent,
  setState: liveSetState,
  playHandoff: livePlayHandoff,
  setDept(dept, opts = {}) {
    let n = 0;
    for (const x of STAFF) if (x.dept === dept) n += liveSetState(x.id, opts) ? 1 : 0;
    return n;
  },
  clearAll() {
    for (const x of STAFF) liveSetState(x.id, { state: "idle" });
  },
  setBoard(items = []) {
    tasks = items.map((it, i) => ({
      id: it.id || `k${i}`,
      title: it.title || "",
      instruction: it.title || "",
      dept: DEPT_LABEL[it.dept] || it.dept || "AI개발자 본부",
      status: it.status === "running" ? "active" : it.status === "done" ? "done" : "queued",
      result: it.result || "-",
      steps: [],
      stepIndex: 0,
      live: true
    }));
    renderDom();
  }
};
if (LIVE) document.body.classList.add("live");

if (CAPTURE) {
  document.body.classList.add("capture");
  if (CHAT) {
    document.body.classList.add("chat");
    els.chatPanel.hidden = false;
  }
  if (!LIVE) {
    triggerMarketEvent(window.KIS_EVENTS.nextSample());
    setInterval(() => {
      if (running && tasks.length === 0) triggerMarketEvent(window.KIS_EVENTS.nextSample());
    }, 3000);
    setInterval(() => {
      if (running) ambientChatter(performance.now());
    }, 3400);
  }
}

setInterval(() => {
  const now = performance.now();
  const dt = Math.min(1000, now - lastTime);
  if (dt >= 100) {
    lastTime = now;
    update(dt, now);
  }
}, 250);
