// KIS AI 가상오피스 — 2층 아늑한 증권사 오피스 & 직원 선택형 구조화 '업무 보고' 시스템
// 2층(2F): 정가연(Engineer·여·니트), 김상우(IB·남·셔츠), 김의재(Trading·남·니트), 이정무(Wholesale·남·셔츠)
// 1층(1F PB): 이수(남·정장), 김유진(여·정장), 남서현(여·정장), 최만기(남·정장)
// 캐릭터는 절대 모니터에 가려지지 않도록 책상 옆 전면(z-index: 10)에 배치되며, 작업 시 옆 책상의 컴퓨터가 켜짐(PC ON).

const DEPT_COLOR = {
  engineer:  "#3b6ea5",
  ib:        "#2b7a78",
  trading:   "#6c4fb0",
  wholesale: "#d95d4e",
  pb:        "#2e6b4f"
};

const DEPT_LABEL = {
  engineer:  "Engineer",
  ib:        "IB",
  trading:   "Trading",
  wholesale: "Wholesale",
  pb:        "PB"
};

const STATE_LABEL = {
  idle:    "대기",
  walking: "이동·전달",
  working: "작업 중",
  review:  "검수 중",
  rework:  "보완 중",
  done:    "보고 완료",
  resting: "휴식"
};

const STATE_COLOR = {
  idle:    "#8b95a7",
  walking: "#3b6ea5",
  working: "#15965f",
  review:  "#d9822b",
  rework:  "#c2402f",
  done:    "#7b61ff",
  resting: "#64748b"
};

// 2층 건물 바닥 기준선 (1층: 88.5%, 2층: 43%) 및 우측 계단 x% (84%)
const FLOOR_Y = { 1: 88.5, 2: 43.0 };
const STAIR_X = 84;

const ZONES = {
  // 2F 부서별 4석 (파티션으로 구분된 4개 방 중심)
  eng_desk:       { x: 14, floor: 2, label: "2F Engineer실 (정가연)", dept: "engineer",  screenTag: "DATA·QUANT" },
  ib_desk:        { x: 33, floor: 2, label: "2F IB실 (김상우)",       dept: "ib",        screenTag: "IB·VALUATION" },
  trading_desk:   { x: 52, floor: 2, label: "2F Trading실 (김의재)",  dept: "trading",   screenTag: "FICC·EQUITY" },
  wholesale_desk: { x: 71, floor: 2, label: "2F Wholesale실 (이정무)",dept: "wholesale", screenTag: "INST FLOW" },

  // 1F PB 라운지 4석 (우드 파티션으로 구분된 4개 부스 중심)
  pb_desk_1:      { x: 14, floor: 1, label: "1F PB 1석 (이수)",       dept: "pb",        screenTag: "PB 총괄" },
  pb_desk_2:      { x: 33, floor: 1, label: "1F PB 2석 (김유진)",     dept: "pb",        screenTag: "WM 포트폴리오" },
  pb_desk_3:      { x: 52, floor: 1, label: "1F PB 3석 (남서현)",     dept: "pb",        screenTag: "절세·인컴" },
  pb_desk_4:      { x: 71, floor: 1, label: "1F PB 4석 (최만기)",     dept: "pb",        screenTag: "연금·금소법" }
};

const DEFAULT_PROMPTS = {
  jeonggayeon: "# 정가연 (Engineer · 2F AI·데이터 엔지니어)\n- 복장/캐릭터: 여자 · 니트\n- 핵심 역할: 공시·금리·시장 데이터를 수집하고 검증해 다른 부서 직원들이 이해하기 쉬운 기초 자료로 정리한다.\n- 보고 원칙: 어려운 전문용어 나열 대신 [확인한 데이터 / 핵심 수치 변화 / 다음 전달 사항] 3가지로 명확히 보고한다.",
  kimsangwoo: "# 김상우 (IB · 2F 기업금융 분석 리드)\n- 복장/캐릭터: 남자 · 셔츠\n- 핵심 역할: 기업 공시(수주·실적·자사주)와 금리 변화가 기업 실적과 적정 기업가치에 미치는 영향을 분석한다.\n- 보고 원칙: 긍정적 요인과 함께 주의해야 할 리스크 요인을 균형 있게 정리해 보고한다.",
  kimuijae: "# 김의재 (Trading · 2F 자산운용 리드)\n- 복장/캐릭터: 남자 · 니트\n- 핵심 역할: 시장 상황에 맞춰 채권·주식·현금성 자산의 추천 비중과 분할 매수·리스크 관리 기준을 수립한다.\n- 보고 원칙: 구체적인 비중 조정 방향과 변동성 방어 기준을 알기 쉽게 정리해 보고한다.",
  leejungmoo: "# 이정무 (Wholesale · 2F 기관영업 리드)\n- 복장/캐릭터: 남자 · 셔츠\n- 핵심 역할: 연기금·보험사·자산운용사·외국인 투자자의 자금 흐름을 분석하고 기관 영업 포인트를 정리한다.\n- 보고 원칙: 큰손 자금이 어디로 이동하는지와 핵심 이유 3가지를 명쾌하게 보고한다.",
  leesoo: "# 이수 (PB · 1F 자산관리 수석 총괄)\n- 복장/캐릭터: 남자 · 정장\n- 핵심 역할: 2층 부서의 분석을 종합해 개인·고액자산가 고객을 위한 자산배분 총괄 방향을 수립한다.\n- 보고 원칙: 고객의 눈높이에서 왜 지금 포트폴리오 점검이 필요한지 친절하고 정돈된 문장으로 보고한다.",
  kimyujin: "# 김유진 (PB · 1F WM 포트폴리오 플래너)\n- 복장/캐릭터: 여자 · 정장\n- 핵심 역할: 고객 투자성향(안정형·중립형·공격형)에 맞춘 상품 구성과 권장 비중표를 설계한다.\n- 보고 원칙: 성향별 추천 비중과 분할 편입 방법을 누구나 이해할 수 있게 표와 항목으로 보고한다.",
  namseohyun: "# 남서현 (PB · 1F 절세·인컴 컨설턴트)\n- 복장/캐릭터: 여자 · 정장\n- 핵심 역할: 채권·배당·ETF 투자 시 세금을 아끼는 방법(절세채권, ISA, 종합과세 관리)과 고객 단골 질문(FAQ)을 정리한다.\n- 보고 원칙: 세후 실질 수익률을 높이는 팁과 상담 Q&A를 알기 쉽게 보고한다.",
  choimangi: "# 최만기 (PB · 1F 연금·금소법 검수 담당)\n- 복장/캐릭터: 남자 · 정장\n- 핵심 역할: 퇴직연금(IRP/DC) 활용법을 안내하고, 전체 보고서에 과장·단정 표현('무조건 수익', '원금 보장')이 없는지 최종 검수한다.\n- 보고 원칙: 금융소비자보호법 준수 여부와 필수 투자 유의사항을 명확히 점검해 보고한다."
};

const STAFF = [
  // 2F (4명)
  { id: "jeonggayeon", no: "01", name: "정가연", outfit: "여자·니트", role: "Engineer · 데이터/퀀트", dept: "engineer",  floor: 2, home: "eng_desk",       isLead: true },
  { id: "kimsangwoo",  no: "02", name: "김상우", outfit: "남자·셔츠", role: "IB · 기업금융 분석",     dept: "ib",        floor: 2, home: "ib_desk",        isLead: true },
  { id: "kimuijae",    no: "03", name: "김의재", outfit: "남자·니트", role: "Trading · 자산운용",     dept: "trading",   floor: 2, home: "trading_desk",   isLead: true },
  { id: "leejungmoo",  no: "04", name: "이정무", outfit: "남자·셔츠", role: "Wholesale · 기관영업",   dept: "wholesale", floor: 2, home: "wholesale_desk", isLead: true },

  // 1F PB (4명)
  { id: "leesoo",      no: "05", name: "이수",   outfit: "남자·정장", role: "PB · 자산관리 총괄",     dept: "pb",        floor: 1, home: "pb_desk_1",      isLead: true },
  { id: "kimyujin",    no: "06", name: "김유진", outfit: "여자·정장", role: "PB · 포트폴리오 설계",   dept: "pb",        floor: 1, home: "pb_desk_2",      isLead: false },
  { id: "namseohyun",  no: "07", name: "남서현", outfit: "여자·정장", role: "PB · 절세·인컴 자문",    dept: "pb",        floor: 1, home: "pb_desk_3",      isLead: false },
  { id: "choimangi",   no: "08", name: "최만기", outfit: "남자·정장", role: "PB · 연금·금소법 검수",  dept: "pb",        floor: 1, home: "pb_desk_4",      isLead: false }
];

const SEARCH_PARAMS = new URLSearchParams(location.search);
const LIVE = SEARCH_PARAMS.has("live");

const MAX_ACTIVE = 1;
const SPEED_MULTIPLIER = 1.6;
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
  artifactBadge: document.getElementById("artifactBadge"),
  reportBoard: document.getElementById("reportBoard"),
  deliverableBadge: document.getElementById("deliverableBadge"),
  deliverableBoard: document.getElementById("deliverableBoard"),
  deliverableSelect: document.getElementById("deliverableSelect"),
  copyDeliverableBtn: document.getElementById("copyDeliverableBtn"),
  downloadWordBtn: document.getElementById("downloadWordBtn"),
  downloadPdfBtn: document.getElementById("downloadPdfBtn"),
  downloadHtmlBtn: document.getElementById("downloadHtmlBtn"),
  printArea: document.getElementById("printArea")
};

function loadStoredPromptOverrides() {
  try {
    return JSON.parse(localStorage.getItem("kis_staff_prompts_v3") || "{}");
  } catch (_) {
    return {};
  }
}

function saveStoredPromptOverride(staffId, data) {
  try {
    const all = loadStoredPromptOverrides();
    all[staffId] = data;
    localStorage.setItem("kis_staff_prompts_v3", JSON.stringify(all));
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
    lane: ((i % 4) - 1.5) * 1.2,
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
let submittedReports = []; // 직원들이 제출한 구조화된 '업무 보고' 카드 목록
let deliverables = []; // 완료된 업무별 종합 '업무 결과물' 목록 (최신순)
let selectedDeliverableId = null;
let activeTaskTitle = "";
let running = true;
let selectedId = "jeonggayeon";
let lastTime = performance.now();

// 귀여운 플랫 벡터 SVG 캐릭터 경로 (어느 경로에서 열어도 깨지지 않도록 다단계 폴백)
function avatarSrc(no) {
  return `characters/singles_cut/staff_${no}.svg`;
}
function avatarFallbackAttr(no) {
  return `this.onerror=function(){this.onerror=null;this.src='/characters/singles_cut/staff_${no}.svg';};this.src='../characters/singles_cut/staff_${no}.svg';`;
}

// ---------- 각 좌석의 아늑한 원목 책상 + 의자 + 컴퓨터(PC ON/OFF) ----------
// 캐릭터는 좌석 왼쪽(x - 2.6%) 전면에 서서 절대 가려지지 않고, 책상과 모니터는 오른쪽(x + 2.8%)에 나란히 배치!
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
      <div class="ws-chair" title="${s.name} 의자">
        <div class="ws-chair__back"></div>
        <div class="ws-chair__seat"></div>
        <div class="ws-chair__leg"></div>
      </div>
      <div class="ws-desk" title="${s.name} 전용 데스크 & 컴퓨터">
        <div class="ws-monitors">
          <div class="ws-monitor">
            <div class="ws-screen">
              <span class="ws-screen__tag">${zone.screenTag}</span>
              <div class="ws-screen__bars"><i></i><i></i><i></i><i></i></div>
              <div class="ws-screen__line"></div>
            </div>
            <span class="ws-power-led"></span>
          </div>
          <span class="ws-pc-pill">OFF</span>
        </div>
        <div class="ws-desk__top"></div>
        <div class="ws-desk__body">
          <div class="ws-desk__drawer"></div>
        </div>
      </div>
    `;
    els.workstations.appendChild(ws);
    s.wsEl = ws;
  }
}

// ---------- 귀여운 소형 캐릭터 DOM ----------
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
        <small>${DEPT_LABEL[s.dept]}</small>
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
            <small>${s.floor}F · ${DEPT_LABEL[s.dept]}</small>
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

// 직원이 자기 책상에서 컴퓨터를 켜고 작업 중인지 판별
function isWorkingAtOwnDesk(s) {
  const activeWorkState =
    s.state === "working" || s.state === "review" || s.state === "rework" || s.state === "done";
  if (!activeWorkState || s.waypoints.length > 0) return false;
  const homeZone = ZONES[s.home];
  return Math.abs(s.x - homeZone.x) < 2.5 && floorOf(s.y) === homeZone.floor;
}

// ---------- 구조화된 '업무 보고' 보드 렌더링 ----------
function renderReportBoard() {
  if (!els.reportBoard) return;
  if (els.artifactBadge) {
    const doneCount = submittedReports.filter((r) => r.status === "done").length;
    const totalCount = submittedReports.length;
    els.artifactBadge.textContent =
      totalCount === 0
        ? "대기 중"
        : doneCount < totalCount
        ? `보고서 작성 중 (${doneCount}/${totalCount}명)`
        : `보고 완료 (${doneCount}명)`;
  }

  if (!submittedReports.length) {
    els.reportBoard.innerHTML = `<p class="empty">위에서 직원을 선택하고 업무를 지시하면, 담당 직원들이 컴퓨터를 켜고 작업한 뒤 이해하기 쉽게 정리된 <b>업무 보고</b>를 올립니다.</p>`;
    return;
  }

  els.reportBoard.innerHTML = submittedReports
    .map((item) => {
      const s = byId[item.staffId] || staff[0];
      const isWorking = item.status === "working";
      const bulletsHtml = (item.bullets || [])
        .map((b) => `<li>${b}</li>`)
        .join("");
      const aiBadge = item.isAiGenerated ? `<span class="ai-badge" title="GitHub Copilot이 생성한 보고입니다">🤖 Copilot</span>` : "";

      return `
        <article class="report-card ${isWorking ? "is-working" : "is-done"}" style="--dept:${DEPT_COLOR[s.dept]}">
          <header class="report-card__head">
            <img src="${avatarSrc(s.no)}" onerror="${avatarFallbackAttr(s.no)}" alt="${s.name}" />
            <div class="report-card__who">
              <strong>${s.name} <span class="dept-tag" style="background:${DEPT_COLOR[s.dept]}">${s.floor}F ${DEPT_LABEL[s.dept]}</span>${aiBadge}</strong>
              <small>${s.role}</small>
            </div>
            <span class="report-card__status">${isWorking ? "💻 작성 중..." : "✓ 보고 완료"}</span>
          </header>
          <p class="report-card__headline">${item.headline}</p>
          ${isWorking ? `<p class="report-card__working-note">현재 자리에서 컴퓨터를 켜고 세부 항목을 정리하고 있습니다...</p>` : `<ul class="report-card__bullets">${bulletsHtml}</ul>`}
        </article>
      `;
    })
    .join("");
}

// ---------- 업무 결과물(최종 보고서) 생성 & 렌더링 ----------
function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function buildDeliverableFromTask(task) {
  const order =
    Array.isArray(task.selectedStaffIds) && task.selectedStaffIds.length
      ? task.selectedStaffIds
      : CANONICAL_STAFF_ORDER;
  const participants = order
    .map((id) => submittedReports.find((r) => r.staffId === id && r.status === "done"))
    .filter(Boolean)
    .map((r) => {
      const s = byId[r.staffId] || {};
      return {
        staffId: r.staffId,
        name: s.name || r.staffId,
        dept: s.dept || "",
        role: s.role || "",
        floor: s.floor || "",
        headline: r.headline,
        bullets: (r.bullets || []).slice(),
        isAiGenerated: Boolean(r.isAiGenerated)
      };
    });

  return {
    id: task.id,
    title: task.title || task.instruction,
    instruction: task.instruction,
    participants,
    isAiGenerated: Boolean(task.isAiGenerated),
    generatedAt: new Date()
  };
}

function getSelectedDeliverable() {
  if (!deliverables.length) return null;
  return deliverables.find((d) => d.id === selectedDeliverableId) || deliverables[0];
}

function buildDeliverablePlainText(d) {
  const lines = [`[${d.id}] ${d.title}`, `업무 지시: ${d.instruction}`, `작성 시각: ${d.generatedAt.toLocaleString("ko-KR")}`, ""];
  d.participants.forEach((p) => {
    lines.push(`■ ${p.name} (${p.floor}F ${DEPT_LABEL[p.dept] || ""})`);
    lines.push(p.headline);
    p.bullets.forEach((b) => lines.push(`- ${b}`));
    lines.push("");
  });
  lines.push("※ 본 결과물은 시뮬레이션 보고서이며, 실제 활용 전 담당자 최종 검수가 필요합니다.");
  return lines.join("\n");
}

function buildDeliverableBodyMarkup(d) {
  return `
    <h1>[${escapeHtml(d.id)}] ${escapeHtml(d.title)}</h1>
    <p><b>업무 지시:</b> ${escapeHtml(d.instruction)}</p>
    <p><b>작성 시각:</b> ${escapeHtml(d.generatedAt.toLocaleString("ko-KR"))}</p>
    <hr />
    ${d.participants
      .map(
        (p) => `
      <h3>${escapeHtml(p.name)} (${escapeHtml(String(p.floor))}F ${escapeHtml(DEPT_LABEL[p.dept] || "")})</h3>
      <p style="font-weight:bold;">${escapeHtml(p.headline)}</p>
      <ul>${p.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`
      )
      .join("")}
    <hr />
    <p style="color:#64748b;font-size:12px;">※ 본 결과물은 시뮬레이션 보고서이며, 실제 활용 전 담당자 최종 검수가 필요합니다.</p>
  `;
}

function buildDeliverableHtmlDocument(d) {
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(d.id)}_업무결과물</title>
<style>
  body { font-family: "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; padding: 24px; color:#1f2937; line-height:1.6; }
  h1 { font-size: 20px; margin-bottom: 6px; }
  h3 { font-size: 15px; margin-top: 18px; color:#1f3a5f; }
  ul { padding-left: 20px; }
  li { margin-bottom: 4px; }
  hr { border: none; border-top: 1px solid #dcd6cc; margin: 16px 0; }
</style>
</head>
<body>${buildDeliverableBodyMarkup(d)}</body>
</html>`;
}

function downloadBlob(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function renderDeliverableBoard() {
  if (!els.deliverableBoard) return;
  const d = getSelectedDeliverable();

  if (els.deliverableBadge) {
    els.deliverableBadge.textContent = deliverables.length ? `완료 ${deliverables.length}건` : "대기 중";
  }
  if (els.deliverableSelect) {
    els.deliverableSelect.hidden = deliverables.length === 0;
    els.deliverableSelect.innerHTML = deliverables
      .map((item, i) => `<option value="${item.id}">${i === 0 ? "최신 · " : ""}${item.id} · ${item.title}</option>`)
      .join("");
    if (d) els.deliverableSelect.value = d.id;
  }
  [els.copyDeliverableBtn, els.downloadWordBtn, els.downloadPdfBtn, els.downloadHtmlBtn].forEach((btn) => {
    if (btn) btn.disabled = !d;
  });

  if (!d) {
    els.deliverableBoard.innerHTML = `<p class="empty">업무 지시가 완료되면 담당 직원들의 보고를 종합한 <b>최종 업무 결과물</b>을 이곳에서 확인하고 복사·다운로드할 수 있습니다.</p>`;
    return;
  }

  els.deliverableBoard.innerHTML = `
    <div class="deliverable-doc">
      <header class="deliverable-doc__head">
        <h3>[${d.id}] ${d.title} ${d.isAiGenerated ? `<span class="ai-badge" title="GitHub Copilot이 생성한 결과물입니다">🤖 Copilot 생성</span>` : ""}</h3>
        <small>업무 지시: ${d.instruction}</small>
        <small>작성 시각: ${d.generatedAt.toLocaleString("ko-KR")}</small>
      </header>
      ${d.participants
        .map(
          (p) => `
        <section class="deliverable-doc__item" style="--dept:${DEPT_COLOR[p.dept] || "#8b95a7"}">
          <h4>${p.name} <span class="dept-tag" style="background:${DEPT_COLOR[p.dept] || "#8b95a7"}">${p.floor}F ${DEPT_LABEL[p.dept] || ""}</span></h4>
          <p class="deliverable-doc__headline">${p.headline}</p>
          <ul>${p.bullets.map((b) => `<li>${b}</li>`).join("")}</ul>
        </section>`
        )
        .join("")}
      <p class="deliverable-doc__footer">※ 본 결과물은 ${d.isAiGenerated ? "GitHub Copilot이 생성한 AI 브리프이며" : "시뮬레이션 보고서이며"}, 실제 활용 전 담당자 최종 검수가 필요합니다.</p>
    </div>
  `;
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
  activeTaskTitle = next.title || next.instruction;
  submittedReports = [];
  log(
    "업무 지시 시작",
    `${next.id} · "${next.instruction}" (담당: ${next.selectedStaffIds.length}명)`,
    "info"
  );
  advance(next, now);
}

function advance(task, now) {
  task.stepIndex += 1;
  const step = task.steps[task.stepIndex];
  if (!step) {
    task.status = "done";
    log("전체 업무 보고 완료", `${task.id} · ${task.result}`, "success");
    const deliverable = buildDeliverableFromTask(task);
    if (deliverable.participants.length) {
      deliverables.unshift(deliverable);
      deliverables = deliverables.slice(0, 20);
      selectedDeliverableId = deliverable.id;
      log("업무 결과물 생성", `${deliverable.id} · "${deliverable.title}" 종합 보고서가 완성되었습니다.`, "success");
    }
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

  // 보고 스텝이면 '작성 중...' 상태로 업무 보고 카드 먼저 등록
  if (step.report) {
    const existing = submittedReports.find((r) => r.staffId === s.id);
    if (!existing) {
      submittedReports.push({
        staffId: s.id,
        status: "working",
        headline: step.report.headline,
        bullets: step.report.bullets,
        isAiGenerated: Boolean(step.report.isAiGenerated)
      });
    }
  }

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

  if (step.report) {
    const target = submittedReports.find((r) => r.staffId === s.id);
    if (target) {
      target.status = "done";
      target.headline = step.report.headline;
      target.bullets = step.report.bullets;
      target.isAiGenerated = Boolean(step.report.isAiGenerated);
    } else {
      submittedReports.push({
        staffId: s.id,
        status: "done",
        headline: step.report.headline,
        bullets: step.report.bullets,
        isAiGenerated: Boolean(step.report.isAiGenerated)
      });
    }
    if (!task.completedDepts.includes(s.dept)) {
      task.completedDepts.push(s.dept);
    }
    log(
      `${s.name} (${DEPT_LABEL[s.dept]}) 업무 보고 완료`,
      step.report.headline,
      "success"
    );
  }

  s.busyTask = null;
  s.lastResult = step.report ? step.report.headline : step.message;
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
  { zoneId, state = "working", message, bubble = true, durationMs = 1000 },
  onDone
) {
  s.liveMove = { state, message, bubble, durationMs, onDone, until: 0 };
  s.busyTask = null;
  s.waypoints = [];
  hideBubble(s);
  s.message = message || "업무 전달 중";
  walkTo(s, zoneId);
  renderDom();
}

function onLiveMoveArrive(s, now) {
  const move = s.liveMove;
  if (!move) return;
  s.state = move.state;
  s.message = move.message || STATE_LABEL[move.state] || "업무 전달 중";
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
  const worker = byId[payload.workerId];
  if (!manager || !worker) {
    runNextLiveHandoff();
    return;
  }

  liveHandoffRunning = true;
  const managerBefore = captureLiveState(manager);
  const workerBefore = captureLiveState(worker);
  const managerInstruction = `${worker.name}님, ${payload.title} 업무 부탁드려요!`;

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
    { zoneId: worker.home, state: "working", message: managerInstruction, durationMs: 1000 },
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
  // 아늑한 2D 오피스에 어울리는 작고 귀여운 비율 (스테이지 높이의 13%)
  const chH = h * 0.132;
  els.stage.style.setProperty("--chH", `${chH}px`);

  for (const s of staff) {
    const workingAtDesk = isWorkingAtOwnDesk(s);
    // 캐릭터는 항상 책상/모니터에 가려지지 않도록 좌석 왼쪽 전면(x - 2.4%)에 선명하게 위치!
    const homeZone = ZONES[s.home];
    const atOwnSpot = !s.waypoints.length && Math.abs(s.x - homeZone.x) < 2.5 && floorOf(s.y) === homeZone.floor;
    const visualX = atOwnSpot ? s.x - 2.4 : s.x;
    const px = (visualX / 100) * w;
    const py = (s.y / 100) * h;
    s._px = px;
    s._py = py;

    const bob = s.state === "walking" ? Math.abs(Math.sin(now / 125)) * 5 : 0;

    s.el.style.transform = `translate(${px}px, ${py - bob}px)`;
    s.el.classList.toggle("walking", s.state === "walking");
    s.el.classList.toggle("is-working", workingAtDesk);
    s.imgEl.style.transform = s.facing === -1 ? "scaleX(-1)" : "";

    s.badgeEl.textContent = workingAtDesk ? "작업 중" : STATE_LABEL[s.state];
    s.badgeEl.style.background = STATE_COLOR[s.state];
    s.el.classList.toggle("selected", s.id === selectedId);

    // 작업할 때만 옆 책상의 컴퓨터가 환하게 켜지고(is-on), 작업 안 하면 꺼짐(is-off)
    if (s.wsEl) {
      s.wsEl.classList.toggle("is-on", workingAtDesk);
      s.wsEl.classList.toggle("is-off", !workingAtDesk);
      const pill = s.wsEl.querySelector(".ws-pc-pill");
      if (pill) pill.textContent = workingAtDesk ? "PC ON" : "OFF";
    }
  }
  deOverlapBubbles(chH);
}

function deOverlapBubbles(chH) {
  const BW = 210;
  const BH = 52;
  const STEP = 50;
  const MAX_LIFT = 160;
  const vis = staff
    .filter((s) => s.bubbleEl && !s.bubbleEl.hidden)
    .sort((a, b) => b._py - a._py);
  const placed = [];
  for (const s of vis) {
    const bx0 = s._px + 10;
    const bx1 = bx0 + BW;
    const baseTop = s._py - (chH + 16) - BH;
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
  renderReportBoard();
  renderDeliverableBoard();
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
          ? "대기 중"
          : step && byId[step.staffId]
          ? `${byId[step.staffId].name} · ${step.message}`
          : "마무리";
        return `<div class="queue-item ${t.status === "active" ? "active" : ""}">
          <strong>${t.title || t.instruction}</strong>
          <span>${t.id} · ${t.dept || ""} · ${stateText}</span>
        </div>`;
      })
      .join("") || `<p class="empty">현재 진행 중인 업무가 없습니다.</p>`;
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
        <span>${s.role}</span>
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
  const pcOn = isWorkingAtOwnDesk(s);
  els.selectedState.textContent = pcOn ? "작업 중 (PC ON)" : STATE_LABEL[s.state];
  els.selectedState.style.background = STATE_COLOR[s.state];
  const zone = s.currentZone ? ZONES[s.currentZone] : ZONES[s.home];
  els.agentDetail.innerHTML = `
    <div class="detail-header">
      <img src="${avatarSrc(s.no)}" onerror="${avatarFallbackAttr(s.no)}" alt="${s.name}" />
      <div>
        <h3>${s.name} <small>(${s.floor}F ${DEPT_LABEL[s.dept]})</small></h3>
        <p>${s.role} · 프로필: <code>${s.dept}</code></p>
      </div>
    </div>
    <dl>
      <dt>컴퓨터</dt><dd><b>${pcOn ? "🟢 켜짐 (작업 중)" : "⚪ 꺼짐 (대기 중)"}</b></dd>
      <dt>위치</dt><dd>${zone.label}</dd>
      <dt>현재 상태</dt><dd>${s.busyTask ? s.busyTask.title : s.message}</dd>
      <dt>최근 보고</dt><dd>${s.lastResult}</dd>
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
        els.promptSaveStatus.textContent = `✓ ${s.name} 프롬프트 저장 완료`;
      }
      log("시스템 프롬프트 저장", `${s.name}(${DEPT_LABEL[s.dept]}) 설정이 저장되었습니다.`, "success");
      renderDom();
      return;
    }
  } catch (_) {}

  if (els.promptSaveStatus) {
    els.promptSaveStatus.textContent = `✓ ${s.name} 저장 완료`;
  }
  log("시스템 프롬프트 저장", `${s.name}(${DEPT_LABEL[s.dept]}) 프롬프트가 반영되었습니다.`, "success");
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

// ---------- 업무 지시 트리거 ----------
function getOrderedSelectedStaffIds() {
  const list = window.KIS_EVENTS.CANONICAL_STAFF_ORDER.filter((id) =>
    selectedAssignees.has(id)
  );
  return list.length ? list : window.KIS_EVENTS.CANONICAL_STAFF_ORDER.slice();
}

// 백엔드 /api/market-event(Hermes × GitHub Copilot)에 실제 AI 생성을 요청한다.
// 실패/타임아웃 시 null을 반환하며, 호출부는 null이면 템플릿 시뮬레이션으로 자연스럽게 대체한다.
async function requestAiStaffReports(eventText, taskId) {
  try {
    const res = await fetch("/api/market-event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventText, useHermes: true, taskId })
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.source === "hermes-copilot-live" && data.staffReports) {
      return data.staffReports;
    }
    return null;
  } catch (_) {
    return null;
  }
}

function setCommandUiBusy(isBusy) {
  const submitBtn = els.form?.querySelector("button[type=submit]");
  if (submitBtn) submitBtn.disabled = isBusy;
  if (els.copilotBtn) els.copilotBtn.disabled = isBusy;
  if (els.input) els.input.disabled = isBusy;
}

async function triggerMarketEvent(input, options = {}) {
  const chosenIds = options.selectedStaffIds || getOrderedSelectedStaffIds();
  const eventTextForAi = typeof input === "string" ? input : (input && input.instruction) || "";
  const pendingTaskId = `KIS-${Date.now()}`;

  setCommandUiBusy(true);
  log(
    "AI 분석 요청",
    `GitHub Copilot에게 "${eventTextForAi}" 업무 분석을 요청했습니다. 응답까지 최대 1~2분 정도 걸릴 수 있어요. 잠시만 기다려 주세요...`,
    "info"
  );
  renderDom();

  const aiReports = await requestAiStaffReports(eventTextForAi, pendingTaskId);

  const task = window.KIS_EVENTS.makeTask(input, {
    ...options,
    selectedStaffIds: chosenIds,
    aiReports
  });
  tasks.push(task);
  log(
    aiReports ? "업무 지시 접수 (Copilot 생성)" : "업무 지시 접수 (템플릿)",
    `${task.id} · "${task.title}" (담당: ${chosenIds.length}명)`,
    "info"
  );
  setCommandUiBusy(false);
  renderDom();
  return task;
}

function reset() {
  tasks = [];
  logs = [];
  submittedReports = [];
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
  log(
    "KIS 2층 증권 오피스 준비 완료",
    "직원을 선택하고 업무를 지시하면 컴퓨터를 켜고 작업한 뒤 '업무 보고'를 제출합니다.",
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
    const v = els.input.value.trim();
    if (v) {
      triggerMarketEvent(v);
      els.input.value = "";
    } else {
      const chosenIds = getOrderedSelectedStaffIds();
      triggerMarketEvent(window.KIS_EVENTS.nextSample(chosenIds), {
        selectedStaffIds: chosenIds
      });
    }
  });
}

els.reset.addEventListener("click", reset);
els.pause.addEventListener("click", () => {
  running = !running;
  els.pause.textContent = running ? "일시정지" : "재개";
});

// ---------- 업무 결과물 복사 / Word / PDF / HTML 다운로드 ----------
if (els.deliverableSelect) {
  els.deliverableSelect.addEventListener("change", () => {
    selectedDeliverableId = els.deliverableSelect.value;
    renderDeliverableBoard();
  });
}

if (els.copyDeliverableBtn) {
  els.copyDeliverableBtn.addEventListener("click", async () => {
    const d = getSelectedDeliverable();
    if (!d) return;
    const text = buildDeliverablePlainText(d);
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch (copyError) {
        log("복사 실패", "브라우저에서 클립보드 복사를 지원하지 않습니다.", "warn");
        document.body.removeChild(ta);
        return;
      }
      document.body.removeChild(ta);
    }
    log("업무 결과물 복사", `${d.id} 결과물 내용을 클립보드에 복사했습니다.`, "success");
  });
}

if (els.downloadHtmlBtn) {
  els.downloadHtmlBtn.addEventListener("click", () => {
    const d = getSelectedDeliverable();
    if (!d) return;
    downloadBlob(`${d.id}_업무결과물.html`, buildDeliverableHtmlDocument(d), "text/html;charset=utf-8");
    log("업무 결과물 다운로드", `${d.id} 결과물을 HTML 파일로 저장했습니다.`, "success");
  });
}

if (els.downloadWordBtn) {
  els.downloadWordBtn.addEventListener("click", () => {
    const d = getSelectedDeliverable();
    if (!d) return;
    const wordHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="UTF-8" /><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]--></head>
<body>${buildDeliverableBodyMarkup(d)}</body></html>`;
    downloadBlob(`${d.id}_업무결과물.doc`, wordHtml, "application/msword;charset=utf-8");
    log("업무 결과물 다운로드", `${d.id} 결과물을 Word 파일로 저장했습니다.`, "success");
  });
}

if (els.downloadPdfBtn) {
  els.downloadPdfBtn.addEventListener("click", () => {
    const d = getSelectedDeliverable();
    if (!d || !els.printArea) return;
    els.printArea.innerHTML = buildDeliverableBodyMarkup(d);
    log("업무 결과물 PDF 저장", `인쇄 창에서 프린터를 'PDF로 저장'으로 선택하면 ${d.id} 결과물이 PDF로 저장됩니다.`, "info");
    setTimeout(() => window.print(), 60);
  });
}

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
