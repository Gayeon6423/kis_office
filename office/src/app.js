// KIS AI 가상오피스 — 2층 증권사 오피스 (Engineer·IB·Trading·Wholesale·PB 8인 체제)
// 1F: PB 직군 4명 (이수, 김유진, 남서현, 최만기)
// 2F: Engineer(정가연), IB(김상우), Trading(김의재), Wholesale(이정무)
// 각 좌석에는 책상·의자·듀얼 모니터 PC가 배치되며 작업 시 착석 + PC 화면 ON, 대기/이동 시 기립 + PC 화면 OFF.

const DEPT_COLOR = {
  engineer:  "#2563EB", // 2F Engineer (블루)
  ib:        "#0891B2", // 2F IB (시안)
  trading:   "#7C3AED", // 2F Trading (퍼플)
  wholesale: "#E11D48", // 2F Wholesale (로즈)
  pb:        "#059669"  // 1F PB (에메랄드 그린)
};

const DEPT_LABEL = {
  engineer:  "Engineer",
  ib:        "IB",
  trading:   "Trading",
  wholesale: "Wholesale",
  pb:        "PB"
};

const STATE_LABEL = {
  idle:    "대기 (PC OFF)",
  walking: "이동·인계",
  working: "작업 중 (PC ON)",
  review:  "검수 중 (PC ON)",
  rework:  "재작업 (PC ON)",
  done:    "완료 (PC ON)",
  resting: "휴식"
};

const STATE_COLOR = {
  idle:    "#64748b",
  walking: "#2563eb",
  working: "#10b981",
  review:  "#f59e0b",
  rework:  "#ef4444",
  done:    "#8b5cf6",
  resting: "#64748b"
};

// 2층 건물 바닥 기준선 (1층: 89%, 2층: 43.5%) 및 우측 계단 x% (84%)
const FLOOR_Y = { 1: 89, 2: 43.5 };
const STAIR_X = 84;

const ZONES = {
  // 2F: Engineer(정가연), IB(김상우), Trading(김의재), Wholesale(이정무)
  eng_desk:       { x: 16, floor: 2, label: "2F Engineer석 (정가연)", dept: "engineer",  screenTag: "QUANT/API" },
  ib_desk:        { x: 34, floor: 2, label: "2F IB석 (김상우)",       dept: "ib",        screenTag: "DCF/WACC" },
  trading_desk:   { x: 52, floor: 2, label: "2F Trading석 (김의재)",  dept: "trading",   screenTag: "FICC/VaR" },
  wholesale_desk: { x: 70, floor: 2, label: "2F Wholesale석 (이정무)",dept: "wholesale", screenTag: "INST FLOW" },

  // 1F: PB 직군 4명 (이수, 김유진, 남서현, 최만기)
  pb_desk_1:      { x: 16, floor: 1, label: "1F PB 수석석 (이수)",     dept: "pb",        screenTag: "HNWI WM" },
  pb_desk_2:      { x: 34, floor: 1, label: "1F PB 포트폴리오석 (김유진)", dept: "pb",    screenTag: "MP ALLOC" },
  pb_desk_3:      { x: 52, floor: 1, label: "1F PB 절세·인컴석 (남서현)",  dept: "pb",    screenTag: "TAX/BOND" },
  pb_desk_4:      { x: 70, floor: 1, label: "1F PB 연금·검수석 (최만기)",  dept: "pb",    screenTag: "IRP/금소법" }
};

const DEFAULT_PROMPTS = {
  jeonggayeon: "# 정가연 (Engineer · 2F AI·퀀트 플랫폼 엔지니어)\n- 소속: Engineer 본부 (`engineer`)\n- 핵심 책임: 실시간 시장 이벤트(한국은행 금리 결정, DART 주요 기업 공시, KRX 시세)를 수집·정규화해 2층(IB·Trading·Wholesale)과 1층(PB 4인) 연쇄 파이프라인에 데이터 패킷과 퀀트 시그널을 공급한다.\n- 판단 기준: 공시 원문 수치 무결성 최우선, 미확인 수치는 N/A 표시, 실계좌 무단 주문 금지.",
  kimsangwoo: "# 김상우 (IB · 2F 기업금융·ECM/DCM 리드)\n- 소속: IB 본부 (`ib`)\n- 핵심 책임: 주요 기업 공시(수주·실적·유상증자·자사주 소각) 및 금리 변동에 따른 기업가치(DCF/WACC), 영업이익률(OPM), 회사채 발행 스프레드(DCM) 영향을 정량 분석해 Trading·Wholesale에 인계한다.\n- 판단 기준: DART 원문 수치와 매출 대비 비중(%) 명시, 상승 요인과 하방 리스크(Downside) 균형 제시.",
  kimuijae: "# 김의재 (Trading · 2F 채권·에쿼티 운용 리드)\n- 소속: Trading 본부 (`trading`)\n- 핵심 책임: Engineer의 퀀트 시그널과 IB의 밸류에이션 메모를 결합해 채권 듀레이션, 주식 섹터 비중(MP), 파생 헤지 비율 및 99% VaR·손절(Stop-loss) 가드레일을 산출한다.\n- 판단 기준: 모든 포지션에 진입 조건과 손절/헤지 한도를 쌍으로 제시하며, 대표 승인 전 실계좌 매매 금지.",
  leejungmoo: "# 이정무 (Wholesale · 2F 기관영업·수급 리드)\n- 소속: Wholesale 본부 (`wholesale`)\n- 핵심 책임: IB 분석과 Trading의 하우스 뷰를 바탕으로 연기금·보험사·자산운용사·외국인 수급 이동 시나리오를 추산하고 기관투자가용 세일즈 노트(Key Talking Points 3선)를 작성해 1층 PB 본부로 인계한다.\n- 판단 기준: 첫 3줄 내 수급 카탈리스트 명시, 비공개 기관 주문 내역 유출 및 선행매매 금지.",
  leesoo: "# 이수 (PB · 1F 프라이빗 뱅킹 수석/총괄)\n- 소속: 1F PB 본부 (`pb`)\n- 핵심 책임: 2층(Engineer·IB·Trading·Wholesale) 분석을 인계받아 1층 PB팀(김유진·남서현·최만기)과 함께 고액자산가(HNWI) 및 일반 고객용 종합 WM 자산배분 전략을 총괄한다.\n- 판단 기준: 고객 투자성향 적합성 최우선, 원금보장/무조건 수익 등 금소법 금지 표현 엄금.",
  kimyujin: "# 김유진 (PB · 1F WM 포트폴리오 플래너)\n- 소속: 1F PB 본부 (`pb`)\n- 핵심 책임: 고객 투자성향별(안정형·중립형·공격형) 국내외 채권, 대형주, 배당/테마 ETF, 단기 RP 리밸런싱 권장 비중표와 분할매수 가이드를 작성한다.\n- 판단 기준: 단일 종목 편중 권유 금지, 시나리오별(Base/Bear) 기대수익과 변동성 위험 병기.",
  namseohyun: "# 남서현 (PB · 1F 절세·인컴 컨설턴트)\n- 소속: 1F PB 본부 (`pb`)\n- 핵심 책임: 금리 변동 및 배당·자사주 공시에 따른 채권 자본차익 비과세, 금융소득종합과세 체크포인트와 고객 상담 FAQ 3문 3답 스크립트를 작성한다.\n- 판단 기준: 세후 실질수익률 기준 설명, 개별 세무 확정은 세무 전문가 확인 필요로 안내.",
  choimangi: "# 최만기 (PB · 1F 연금·금소법 컴플라이언스 담당)\n- 소속: 1F PB 본부 (`pb`)\n- 핵심 책임: 퇴직연금(IRP/DC) 리밸런싱 가이드를 작성하고, 전 본부 및 PB 고객 제안서에 금소법 위반 단정 표현('무조건', '100% 확실', '원금 보장')이 없는지 최종 검수(반려/재검수)한다.\n- 판단 기준: 원금손실 가능성(0~100%) 및 투자자 자기책임 고지 문구 100% 포함 확인."
};

const STAFF = [
  // 2F: Engineer, IB, Trading, Wholesale (4명)
  { id: "jeonggayeon", no: "01", name: "정가연", role: "AI·퀀트 플랫폼 엔지니어", dept: "engineer",  floor: 2, home: "eng_desk",       isLead: true },
  { id: "kimsangwoo",  no: "02", name: "김상우", role: "IB 기업금융·ECM/DCM 리드", dept: "ib",        floor: 2, home: "ib_desk",        isLead: true },
  { id: "kimuijae",    no: "03", name: "김의재", role: "Trading 채권·에쿼티 리드", dept: "trading",   floor: 2, home: "trading_desk",   isLead: true },
  { id: "leejungmoo",  no: "04", name: "이정무", role: "Wholesale 기관영업 리드",  dept: "wholesale", floor: 2, home: "wholesale_desk", isLead: true },

  // 1F: PB 직군 (4명)
  { id: "leesoo",      no: "05", name: "이수",   role: "PB 수석 · HNWI 총괄",      dept: "pb",        floor: 1, home: "pb_desk_1",      isLead: true },
  { id: "kimyujin",    no: "06", name: "김유진", role: "PB · WM 포트폴리오",       dept: "pb",        floor: 1, home: "pb_desk_2",      isLead: false },
  { id: "namseohyun",  no: "07", name: "남서현", role: "PB · 절세·인컴 자문",      dept: "pb",        floor: 1, home: "pb_desk_3",      isLead: false },
  { id: "choimangi",   no: "08", name: "최만기", role: "PB · 연금·금소법 검수",    dept: "pb",        floor: 1, home: "pb_desk_4",      isLead: false }
];

const SEARCH_PARAMS = new URLSearchParams(location.search);
const CAPTURE = SEARCH_PARAMS.has("capture");
const CHAT = CAPTURE && SEARCH_PARAMS.has("chat");
const LIVE = SEARCH_PARAMS.has("live");

const MAX_ACTIVE = 1;
const SPEED_MULTIPLIER = CHAT ? 2.8 : 1.65;
const WALK_SPEED = 10 * SPEED_MULTIPLIER;

const els = {
  stage: document.getElementById("stage"),
  workstations: document.getElementById("workstations"),
  chars: document.getElementById("chars"),
  zoneDebug: document.getElementById("zoneDebug"),
  form: document.getElementById("commandForm"),
  input: document.getElementById("commandInput"),
  copilotBtn: document.getElementById("copilotGenBtn"),
  staffCheckList: document.getElementById("staffCheckList"),
  selectedAssigneeCount: document.getElementById("selectedAssigneeCount"),
  selectAllStaffBtn: document.getElementById("selectAllStaffBtn"),
  selectFloor2Btn: document.getElementById("selectFloor2Btn"),
  selectFloor1PbBtn: document.getElementById("selectFloor1PbBtn"),
  queue: document.getElementById("queueList"),
  queueCount: document.getElementById("queueCount"),
  agentList: document.getElementById("agentList"),
  agentDetail: document.getElementById("agentDetail"),
  selectedState: document.getElementById("selectedState"),
  staffRoleInput: document.getElementById("staffRoleInput"),
  promptTextarea: document.getElementById("promptTextarea"),
  savePromptBtn: document.getElementById("savePromptBtn"),
  resetPromptBtn: document.getElementById("resetPromptBtn"),
  promptSaveStatus: document.getElementById("promptSaveStatus"),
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

// 로컬 스토리지 프롬프트 오버라이드 로드
function loadStoredPromptOverrides() {
  try {
    return JSON.parse(localStorage.getItem("kis_staff_prompts_v2") || "{}");
  } catch (_) {
    return {};
  }
}

function saveStoredPromptOverride(staffId, data) {
  try {
    const all = loadStoredPromptOverrides();
    all[staffId] = data;
    localStorage.setItem("kis_staff_prompts_v2", JSON.stringify(all));
  } catch (_) {}
}

const storedOverrides = loadStoredPromptOverrides();

const staff = STAFF.map((s, i) => {
  const home = ZONES[s.home];
  const ov = storedOverrides[s.id] || {};
  return {
    ...s,
    role: ov.role || s.role,
    systemPrompt: ov.systemPrompt || DEFAULT_PROMPTS[s.id] || "",
    lane: ((i % 4) - 1.5) * 1.4,
    x: home.x,
    y: FLOOR_Y[home.floor],
    waypoints: [],
    facing: 1,
    state: "idle",
    stateUntil: 0,
    message: "대기 중 (컴퓨터 꺼짐)",
    lastResult: "-",
    busyTask: null,
    ambientBubbleUntil: 0,
    liveMove: null,
    liveProjected: null,
    currentZone: s.home,
    staffIndex: i,
    _px: 0,
    _py: 0,
    el: null,
    bubbleEl: null,
    badgeEl: null,
    imgEl: null,
    wsEl: null
  };
});
const byId = Object.fromEntries(staff.map((s) => [s.id, s]));

// 업무 지시 시 선택된 직원 ID 집합 (기본: 8명 전체 선택)
const selectedAssignees = new Set(staff.map((s) => s.id));

let tasks = [];
let logs = [];
let running = true;
let selectedId = "jeonggayeon";
let lastTime = performance.now();

const CHAIN_ORDER = ["engineer", "ib", "trading", "wholesale", "pb", "qa"];
let currentChainState = {
  eventTitle: "시장 이벤트를 선택하거나 직원을 지정해 업무를 지시하면 2층·1층 오피스가 연쇄 작동합니다.",
  activeStage: null,
  completedStages: new Set(),
  reworkStage: false,
  artifacts: {
    engineer: "이벤트 대기 중",
    ib: "이벤트 대기 중",
    trading: "이벤트 대기 중",
    wholesale: "이벤트 대기 중",
    pb: "이벤트 대기 중"
  }
};

// ASCII 파일명 이미지 경로 (어느 URL에서 열어도 깨지지 않도록 onerror 다단계 폴백 제공)
function avatarSrc(no) {
  return `characters/singles_cut/staff_${no}.png`;
}
function avatarFallbackAttr(no) {
  return `this.onerror=function(){this.onerror=null;this.src='/characters/singles_cut/staff_${no}.png';};this.src='../characters/singles_cut/staff_${no}.png';`;
}

// ---------- 각 직원 자리의 책상·의자·컴퓨터(PC) 워크스테이션 생성 ----------
function buildWorkstations() {
  if (!els.workstations) return;
  els.workstations.innerHTML = "";
  for (const s of staff) {
    const zone = ZONES[s.home];
    const ws = document.createElement("div");
    ws.className = "workstation is-off";
    ws.dataset.staff = s.id;
    ws.dataset.zone = s.home;
    ws.style.left = `${zone.x}%`;
    ws.style.top = `${FLOOR_Y[zone.floor]}%`;
    ws.style.setProperty("--dept", DEPT_COLOR[s.dept]);
    ws.innerHTML = `
      <div class="ws-chair" title="${s.name} 전용 의자">
        <div class="ws-chair__back"></div>
        <div class="ws-chair__seat"></div>
        <div class="ws-chair__leg"></div>
      </div>
      <div class="ws-desk" title="${s.name} 전용 컴퓨터 워크스테이션">
        <div class="ws-monitors">
          <div class="ws-monitor ws-monitor--main">
            <div class="ws-screen">
              <span class="ws-screen__tag">${zone.screenTag}</span>
              <div class="ws-screen__bars"><i></i><i></i><i></i><i></i></div>
              <div class="ws-screen__line"></div>
            </div>
            <span class="ws-power-led"></span>
          </div>
          <div class="ws-monitor ws-monitor--sub">
            <div class="ws-screen">
              <div class="ws-screen__code"><i></i><i></i><i></i></div>
            </div>
          </div>
        </div>
        <div class="ws-desk__top">
          <span class="ws-keyboard"></span>
          <span class="ws-pc-pill">PC OFF</span>
        </div>
        <div class="ws-desk__front">
          <span class="ws-desk__id">KIS-${s.no} · ${zone.screenTag}</span>
        </div>
      </div>
    `;
    els.workstations.appendChild(ws);
    s.wsEl = ws;
  }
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
      <img src="${avatarSrc(s.no)}" onerror="${avatarFallbackAttr(s.no)}" alt="${s.name}" draggable="false" />
      <div class="nametag" style="--dept:${DEPT_COLOR[s.dept]}">
        <b>${s.name}</b>
        <small>${DEPT_LABEL[s.dept]} · ${s.role}</small>
      </div>`;
    el.addEventListener("click", () => {
      selectStaffForManagement(s.id);
    });
    els.chars.appendChild(el);
    s.el = el;
    s.bubbleEl = el.querySelector(".bubble");
    s.badgeEl = el.querySelector(".badge");
    s.imgEl = el.querySelector("img");
  }
}

// ---------- 업무 지시용 직원 복수 선택 UI ----------
function renderStaffSelector() {
  if (!els.staffCheckList) return;
  els.staffCheckList.innerHTML = staff
    .map((s) => {
      const checked = selectedAssignees.has(s.id);
      return `
        <button type="button" class="staff-chip ${checked ? "is-checked" : ""}" data-toggle-staff="${s.id}" style="--dept:${DEPT_COLOR[s.dept]}">
          <span class="staff-chip__check">${checked ? "✓" : ""}</span>
          <img src="${avatarSrc(s.no)}" onerror="${avatarFallbackAttr(s.no)}" alt="" />
          <span class="staff-chip__info">
            <b>${s.name}</b>
            <small>${s.floor}F ${DEPT_LABEL[s.dept]}</small>
          </span>
        </button>`;
    })
    .join("");

  els.staffCheckList.querySelectorAll("[data-toggle-staff]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.toggleStaff;
      if (selectedAssignees.has(id)) {
        if (selectedAssignees.size > 1) selectedAssignees.delete(id);
      } else {
        selectedAssignees.add(id);
      }
      renderStaffSelector();
    });
  });

  if (els.selectedAssigneeCount) {
    els.selectedAssigneeCount.textContent = `${selectedAssignees.size}명 선택됨`;
  }
}

if (els.selectAllStaffBtn) {
  els.selectAllStaffBtn.addEventListener("click", () => {
    staff.forEach((s) => selectedAssignees.add(s.id));
    renderStaffSelector();
  });
}
if (els.selectFloor2Btn) {
  els.selectFloor2Btn.addEventListener("click", () => {
    selectedAssignees.clear();
    staff.filter((s) => s.floor === 2).forEach((s) => selectedAssignees.add(s.id));
    renderStaffSelector();
  });
}
if (els.selectFloor1PbBtn) {
  els.selectFloor1PbBtn.addEventListener("click", () => {
    selectedAssignees.clear();
    staff.filter((s) => s.floor === 1).forEach((s) => selectedAssignees.add(s.id));
    renderStaffSelector();
  });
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
  if (!zone) return;
  const targetY = FLOOR_Y[zone.floor];
  const fromFloor = floorOf(s.y);
  const isOwner = s.home === zoneId;
  const targetX = isOwner ? zone.x : zone.x - 5.2;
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
  const step = WALK_SPEED * (s.liveMove ? 3.5 : 1) * (dt / 1000);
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

// 직원이 자기 책상에 앉아서 컴퓨터를 켜고 작업 중인지 판별
function isWorkingAtOwnDesk(s) {
  const activeWorkState =
    s.state === "working" || s.state === "review" || s.state === "rework" || s.state === "done";
  if (!activeWorkState || s.waypoints.length > 0) return false;
  const homeZone = ZONES[s.home];
  return Math.abs(s.x - homeZone.x) < 2.5 && floorOf(s.y) === homeZone.floor;
}

// ---------- 연쇄 파이프라인 상태 업데이트 ----------
function stageForStep(step) {
  if (!step) return null;
  if (step.staffId === "choimangi" && step.state === "review") return "qa";
  return step.dept || "engineer";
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
      : doneCount >= 1
      ? "연쇄 완료 (PASS)"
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
    activeStage: null,
    completedStages: new Set(),
    reworkStage: false,
    artifacts: {
      engineer: "대기",
      ib: "대기",
      trading: "대기",
      wholesale: "대기",
      pb: "대기"
    }
  };
  log("시장 이벤트·업무 발동", `${next.id} · ${next.instruction} (${next.selectedStaffIds.length}명 투입)`, "info");
  advance(next, now);
}

function advance(task, now) {
  task.stepIndex += 1;
  const step = task.steps[task.stepIndex];
  if (!step) {
    task.status = "done";
    currentChainState.activeStage = null;
    currentChainState.reworkStage = false;
    log("연쇄 업무 완료", `${task.id} · ${task.result}`, "success");
    tasks = tasks.filter((t) => t !== task);
    renderDom();
    return;
  }

  const s = byId[step.staffId];
  if (!s) {
    advance(task, now);
    return;
  }
  if (s.busyTask && s.busyTask !== task) {
    task.stepIndex -= 1;
    task.waitUntil = now + 700 / SPEED_MULTIPLIER;
    return;
  }

  s.busyTask = task;
  task.currentStaff = s.id;
  s.message = step.message;

  const stg = stageForStep(step);
  if (stg && stg !== "qa" && currentChainState.artifacts[stg] === "대기") {
    currentChainState.artifacts[stg] = `${DEPT_LABEL[stg]} (${s.name}) PC 작업 중...`;
  }
  updateChainProgressOnStep(task, step);

  walkTo(s, step.zoneId);
  log(
    `[${s.floor}F ${DEPT_LABEL[s.dept]}] ${s.name}`,
    `${ZONES[step.zoneId].label} · ${step.message}`,
    "info"
  );
  renderDom();
}

function onArrive(s, now) {
  const task = s.busyTask;
  if (!task) {
    s.state = "idle";
    s.message = "대기 중 (컴퓨터 꺼짐)";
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
  s.facing = 1;
  s.stateUntil = now + step.durationMs / SPEED_MULTIPLIER;
  showBubble(s, step.line || step.message);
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
      `${DEPT_LABEL[step.artifactKey]} (${s.name}) 산출물 완료`,
      step.artifactText,
      "success"
    );
  }

  // 금소법 검수 반려 -> 재작업 루프
  if (step.rework && !task.reworked) {
    task.reworked = true;
    task.rw = true;
    currentChainState.reworkStage = true;
    log(
      "금소법 검수 반려",
      `${s.name}: 단정적 표현 발견 → ${byId[step.rework.staffId].name} 재작업 요청`,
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
        dept: "pb",
        zoneId: s.home,
        state: "review",
        message: "금소법·리스크 고지 재검수 통과",
        durationMs: 2000,
        line: step.rework.recheckLine
      }
    );
  } else {
    if (s.id === "choimangi" && step.state === "review") {
      currentChainState.completedStages.add("qa");
    }
    task.rw = false;
    currentChainState.reworkStage = false;
  }

  s.busyTask = null;
  s.lastResult = step.artifactText || step.message;
  s.state = "idle";
  s.message = "대기 중 (컴퓨터 꺼짐)";
  goHome(s);
  advance(task, now);
}

// ---------- 라이브 칸반 인계 연출 (?live=1) ----------
const liveHandoffQueue = [];
let liveHandoffRunning = false;

function applyLiveStateNow(s, opts = {}) {
  const state = STATE_LABEL[opts.state] ? opts.state : "idle";
  s.busyTask = null;
  s.waypoints = [];
  s.stateUntil = 0;
  s.state = state;
  s.message = opts.message || (state === "idle" ? "대기 중 (컴퓨터 꺼짐)" : STATE_LABEL[state]);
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
  { zoneId, state = "working", message, bubble = true, durationMs = 1100 },
  onDone
) {
  s.liveMove = { state, message, bubble, durationMs, onDone, until: 0 };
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
  const manager = byId.jeonggayeon;
  const lead = byId[payload.leadId] || byId[payload.workerId];
  const worker = byId[payload.workerId];
  if (!manager || !lead || !worker) {
    runNextLiveHandoff();
    return;
  }

  liveHandoffRunning = true;
  const managerBefore = captureLiveState(manager);
  const workerBefore = captureLiveState(worker);
  const managerInstruction = `${worker.name}님, ${payload.title} 업무를 인계합니다.`;

  if (worker.id === manager.id) {
    restoreLiveState(manager, {
      ...managerBefore,
      state: payload.workerState || "working",
      message: payload.title
    });
    finishLiveHandoff();
    return;
  }

  startLiveMove(
    manager,
    { zoneId: worker.home, state: "working", message: managerInstruction, durationMs: 1100 },
    () => {
      startLiveMove(
        manager,
        {
          zoneId: manager.home,
          state: "idle",
          message: "2F Engineer석 복귀",
          bubble: false,
          durationMs: 200
        },
        () => {
          restoreLiveState(manager, managerBefore);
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

function livePlayHandoff(payload = {}) {
  if (!payload.taskId || !payload.workerId) return false;
  liveHandoffQueue.push({ ...payload, leadId: payload.leadId || payload.workerId });
  runNextLiveHandoff();
  return true;
}

function goHome(s) {
  const home = ZONES[s.home];
  if (Math.abs(s.x - home.x) > 1 || floorOf(s.y) !== home.floor) walkTo(s, s.home);
  else {
    s.x = home.x;
    s.y = FLOOR_Y[home.floor];
    s.state = "idle";
  }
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

// ---------- 메인 루프 & 렌더링 ----------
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
      else if (!moving) {
        s.state = "idle";
        s.message = "대기 중 (컴퓨터 꺼짐)";
      }
      continue;
    }
    if (s.liveMove && s.liveMove.until && now >= s.liveMove.until) {
      finishLiveMove(s);
    } else if (s.busyTask && s.stateUntil && now >= s.stateUntil && s.state !== "walking") {
      s.stateUntil = 0;
      onStepDone(s, now);
    }
  }
  draw(now);
}

function draw(now) {
  const w = els.stage.clientWidth;
  const h = els.stage.clientHeight;
  const chH = h * 0.19; // 2층 구조에 맞춰 캐릭터가 훨씬 선명하고 큼직하게 보이도록 확대
  els.stage.style.setProperty("--chH", `${chH}px`);

  for (const s of staff) {
    const seatedWorking = isWorkingAtOwnDesk(s);
    // 대기 중일 때는 책상 왼쪽에 기립(x - 4.2%), 착석 작업 중일 때는 의자 위치(x + 1.6%)에 앉음
    const visualX =
      s.state === "idle" && !s.waypoints.length
        ? s.x - 4.2
        : seatedWorking
        ? s.x + 1.6
        : s.x;
    const px = (visualX / 100) * w;
    const py = (s.y / 100) * h;
    s._px = px;
    s._py = py;

    const bob = s.state === "walking" ? Math.abs(Math.sin(now / 125)) * 6 : 0;

    s.el.style.transform = `translate(${px}px, ${py - bob}px)`;
    s.el.classList.toggle("walking", s.state === "walking");
    s.el.classList.toggle("is-seated", seatedWorking);
    s.imgEl.style.transform = s.facing === -1 ? "scaleX(-1)" : "";

    s.badgeEl.textContent = seatedWorking ? "착석·작업중" : STATE_LABEL[s.state];
    s.badgeEl.style.background = STATE_COLOR[s.state];
    s.el.classList.toggle("selected", s.id === selectedId);

    // 워크스테이션(책상 컴퓨터) ON/OFF 상태 동기화
    if (s.wsEl) {
      s.wsEl.classList.toggle("is-on", seatedWorking);
      s.wsEl.classList.toggle("is-off", !seatedWorking);
      const pill = s.wsEl.querySelector(".ws-pc-pill");
      if (pill) pill.textContent = seatedWorking ? "PC ON · 작업중" : "PC OFF";
    }
  }
  deOverlapBubbles(chH);
}

function deOverlapBubbles(chH) {
  const BW = 230;
  const BH = 56;
  const STEP = 54;
  const MAX_LIFT = 180;
  const vis = staff
    .filter((s) => s.bubbleEl && !s.bubbleEl.hidden)
    .sort((a, b) => b._py - a._py);
  const placed = [];
  for (const s of vis) {
    const bx0 = s._px + 12;
    const bx1 = bx0 + BW;
    const baseTop = s._py - (chH + 18) - BH;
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

// ---------- 패널 렌더 & 직원 프롬프트 관리 ----------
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
  logs = logs.slice(0, 20);
  renderLogs();
}

function selectStaffForManagement(staffId) {
  selectedId = staffId;
  const s = byId[selectedId] || staff[0];
  if (els.staffRoleInput) els.staffRoleInput.value = s.role;
  if (els.promptTextarea) els.promptTextarea.value = s.systemPrompt || "";
  if (els.promptSaveStatus) els.promptSaveStatus.textContent = `${s.name} (${DEPT_LABEL[s.dept]}) 선택됨`;
  renderDom();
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
          : step && byId[step.staffId]
          ? `${byId[step.staffId].name}(${DEPT_LABEL[byId[step.staffId].dept]}) · ${step.message}`
          : "마무리";
        return `<div class="queue-item ${t.status === "active" ? "active" : ""}">
          <strong>${t.title || t.instruction}</strong>
          <span>${t.id} · ${t.dept || ""} · ${stateText}</span>
        </div>`;
      })
      .join("") || `<p class="empty">대기 중인 업무가 없습니다. 직원을 선택하고 시장 이벤트나 업무를 지시하세요.</p>`;
}

function renderAgents() {
  els.agentList.innerHTML = staff
    .map((s) => {
      const pcOn = isWorkingAtOwnDesk(s);
      return `
    <button class="agent-card ${s.id === selectedId ? "active" : ""}" data-staff="${s.id}" style="--dept:${DEPT_COLOR[s.dept]}" type="button">
      <img src="${avatarSrc(s.no)}" onerror="${avatarFallbackAttr(s.no)}" alt="${s.name}" />
      <span>
        <strong>${s.name} <small class="dept-tag" style="background:${DEPT_COLOR[s.dept]}">${s.floor}F ${DEPT_LABEL[s.dept]}</small></strong>
        <span>${s.role} · ${s.message}</span>
      </span>
      <b class="state-pill" style="background:${STATE_COLOR[s.state]}">${pcOn ? "💻 PC ON" : STATE_LABEL[s.state]}</b>
    </button>`;
    })
    .join("");
  els.agentList.querySelectorAll("[data-staff]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectStaffForManagement(btn.dataset.staff);
    });
  });
}

function renderDetail() {
  const s = byId[selectedId] || staff[0];
  els.selectedState.textContent = isWorkingAtOwnDesk(s) ? "착석 · PC 켜짐" : STATE_LABEL[s.state];
  els.selectedState.style.background = STATE_COLOR[s.state];
  const zone = s.currentZone ? ZONES[s.currentZone] : ZONES[s.home];
  els.agentDetail.innerHTML = `
    <div class="detail-header">
      <img src="${avatarSrc(s.no)}" onerror="${avatarFallbackAttr(s.no)}" alt="${s.name}" />
      <div>
        <h3>${s.name} <small>(${s.floor}F ${DEPT_LABEL[s.dept]})</small></h3>
        <p>${s.role} · Hermes 프로필: <code>${s.dept}</code></p>
      </div>
    </div>
    <dl>
      <dt>컴퓨터 상태</dt><dd><b>${isWorkingAtOwnDesk(s) ? "🟢 ON (착석 작업 중)" : "⚫ OFF (대기/자리비움)"}</b></dd>
      <dt>현재 위치</dt><dd>${zone.label}</dd>
      <dt>진행 업무</dt><dd>${s.busyTask ? s.busyTask.title : s.message}</dd>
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

// ---------- 시스템 프롬프트 저장 & 서버 동기화 ----------
async function loadServerStaffPrompts() {
  try {
    const res = await fetch("/api/staff");
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.staff) {
      for (const s of staff) {
        const srv = data.staff[s.id];
        if (srv) {
          if (srv.role) s.role = srv.role;
          if (srv.systemPrompt) s.systemPrompt = srv.systemPrompt;
        }
      }
      selectStaffForManagement(selectedId);
    }
  } catch (_) {}
}

async function saveCurrentStaffPrompt() {
  const s = byId[selectedId];
  if (!s) return;
  const newRole = (els.staffRoleInput?.value || "").trim() || s.role;
  const newPrompt = (els.promptTextarea?.value || "").trim();
  s.role = newRole;
  s.systemPrompt = newPrompt;

  // 캐릭터 네임태그 텍스트도 즉시 갱신
  const tagSmall = s.el?.querySelector(".nametag small");
  if (tagSmall) tagSmall.textContent = `${DEPT_LABEL[s.dept]} · ${s.role}`;

  saveStoredPromptOverride(s.id, { role: s.role, systemPrompt: s.systemPrompt });

  if (els.promptSaveStatus) {
    els.promptSaveStatus.textContent = "저장 중...";
  }

  try {
    const res = await fetch(`/api/staff/${s.id}/prompt`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: s.id,
        name: s.name,
        dept: s.dept,
        role: s.role,
        systemPrompt: s.systemPrompt
      })
    });
    if (res.ok) {
      if (els.promptSaveStatus) {
        els.promptSaveStatus.textContent = `✓ ${s.name} SOUL.md & 서버 저장 완료`;
      }
      log("시스템 프롬프트 수정", `${s.name}(${DEPT_LABEL[s.dept]}) 역할 및 시스템 프롬프트가 저장되었습니다.`, "success");
      renderDom();
      return;
    }
  } catch (_) {}

  if (els.promptSaveStatus) {
    els.promptSaveStatus.textContent = `✓ ${s.name} 브라우저 저장 완료`;
  }
  log("시스템 프롬프트 수정", `${s.name}(${DEPT_LABEL[s.dept]}) 프롬프트가 로컬에 반영되었습니다.`, "success");
  renderDom();
}

if (els.savePromptBtn) {
  els.savePromptBtn.addEventListener("click", saveCurrentStaffPrompt);
}
if (els.resetPromptBtn) {
  els.resetPromptBtn.addEventListener("click", () => {
    const s = byId[selectedId];
    if (!s) return;
    s.systemPrompt = DEFAULT_PROMPTS[s.id] || "";
    if (els.promptTextarea) els.promptTextarea.value = s.systemPrompt;
    saveCurrentStaffPrompt();
  });
}

// ---------- 시장 이벤트 트리거 & AI 심층 브리프 ----------
function getOrderedSelectedStaffIds() {
  const list = window.KIS_EVENTS.CANONICAL_STAFF_ORDER.filter((id) =>
    selectedAssignees.has(id)
  );
  return list.length ? list : window.KIS_EVENTS.CANONICAL_STAFF_ORDER.slice();
}

function triggerMarketEvent(input, options = {}) {
  const chosenIds = options.selectedStaffIds || getOrderedSelectedStaffIds();
  const task = window.KIS_EVENTS.makeTask(input, {
    ...options,
    selectedStaffIds: chosenIds
  });
  tasks.push(task);
  log(
    "업무·시장 이벤트 접수",
    `${task.id} · [${task.category}] ${task.title} (투입: ${chosenIds.length}명)`,
    "info"
  );
  renderDom();
  return task;
}

async function triggerWithCopilotBrief(rawEventText) {
  const eventText =
    rawEventText ||
    els.input.value.trim() ||
    "[금리 변동] 한국은행 금융통화위원회 기준금리 25bp 인하(3.00%→2.75%) 결정";
  els.input.value = "";
  const chosenIds = getOrderedSelectedStaffIds();
  const task = triggerMarketEvent(eventText, { selectedStaffIds: chosenIds });

  try {
    const customPrompts = Object.fromEntries(
      chosenIds.map((id) => [id, byId[id]?.systemPrompt || ""])
    );
    const res = await fetch("/api/market-event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventText,
        taskId: task.id,
        selectedStaffIds: chosenIds,
        customPrompts
      })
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
        "Copilot 심층 브리프 연동",
        `${task.id} · ${data.source || "copilot-engine"} 산출물 반영 완료`,
        "success"
      );
      renderDom();
    }
  } catch (_) {}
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
      message: "대기 중 (컴퓨터 꺼짐)",
      lastResult: "-",
      busyTask: null,
      currentZone: s.home
    });
    hideBubble(s);
  }
  currentChainState = {
    eventTitle: "시장 이벤트를 선택하거나 직원을 지정해 업무를 지시하면 2층·1층 오피스가 연쇄 작동합니다.",
    activeStage: null,
    completedStages: new Set(),
    reworkStage: false,
    artifacts: {
      engineer: "이벤트 대기 중",
      ib: "이벤트 대기 중",
      trading: "이벤트 대기 중",
      wholesale: "이벤트 대기 중",
      pb: "이벤트 대기 중"
    }
  };
  log(
    "KIS 2층 증권 오피스 오픈",
    "2F(정가연·김상우·김의재·이정무) 및 1F PB(이수·김유진·남서현·최만기) 8인이 대기 중입니다.",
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
    const chosenIds = getOrderedSelectedStaffIds();
    triggerMarketEvent(window.KIS_EVENTS.getPresetById(presetId, chosenIds), {
      selectedStaffIds: chosenIds
    });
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

buildWorkstations();
buildChars();
renderStaffSelector();
reset();
selectStaffForManagement("jeonggayeon");
loadServerStaffPrompts();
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
    floor: x.floor,
    isLead: Boolean(x.isLead)
  })),
  depts: DEPT_LABEL,
  triggerMarketEvent,
  selectStaffForManagement,
  getSelectedAssignees: () => Array.from(selectedAssignees),
  setSelectedAssignees: (ids) => {
    selectedAssignees.clear();
    (ids || []).forEach((id) => {
      if (byId[id]) selectedAssignees.add(id);
    });
    renderStaffSelector();
  },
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
      dept: DEPT_LABEL[it.dept] || it.dept || "Engineer",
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

setInterval(() => {
  const now = performance.now();
  const dt = Math.min(1000, now - lastTime);
  if (dt >= 100) {
    lastTime = now;
    update(dt, now);
  }
}, 250);
