// Hermes Kanban snapshot -> KIS AI 에이전트 8인 오피스 (읽기 전용, 5초 자동 갱신)
(() => {
  "use strict";

  const REFRESH_MS = 5000;
  const SNAPSHOT_URL = "../kanban_status.js";

  // Hermes 프로필명 -> KIS 에이전트(소속 코드) 매핑. 이전 5대 본부 프로필명도 호환용으로 연결한다.
  const DEPT_BY_ASSIGNEE = {
    project_manager: "project_manager",
    digital: "project_manager",
    engineer: "project_manager",
    aidev: "project_manager",
    "kis-dev": "project_manager",
    default: "project_manager",
    ibpf: "ibpf",
    ib: "ibpf",
    comprehensive: "comprehensive",
    trading: "comprehensive",
    "stock-manager": "comprehensive",
    wholesale: "wholesale",
    cardnews: "wholesale",
    retail: "retail",
    pb: "retail",
    wm: "retail",
    blog: "retail",
    risk: "risk",
    legal: "legal",
    postmgmt: "postmgmt",
    shortform: "postmgmt"
  };

  const DEPTS = ["project_manager", "ibpf", "comprehensive", "wholesale", "retail", "risk", "legal", "postmgmt"];
  const PENDING_STATUSES = new Set([
    "queued", "todo", "triage", "ready", "scheduled", "review", "blocked", "failed"
  ]);
  const ACTIVE_STATUSES = new Set(["running", ...PENDING_STATUSES]);
  const assignmentByTask = new Map();
  const announcedTaskIds = new Set();
  let lastSignature = null;
  let refreshInFlight = false;

  const timestamp = (task) => {
    for (const key of ["updated_at", "completed_at", "started_at", "created_at"]) {
      const value = task && task[key];
      if (typeof value === "number" && Number.isFinite(value)) return value;
      if (typeof value === "string" && value) {
        const parsed = Date.parse(value);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
    return 0;
  };

  const newestFirst = (items) =>
    items
      .map((task, index) => ({ task, index }))
      .sort((a, b) => timestamp(b.task) - timestamp(a.task) || a.index - b.index)
      .map(({ task }) => task);

  const boardStatus = (status) => {
    if (status === "running") return "running";
    if (status === "done") return "done";
    return "queued";
  };

  const departmentLead = (members, dept) =>
    members.find((person) => person.isLead) ||
    members.find((person) => String(person.role || "").includes("리드") || String(person.role || "").includes("수석")) ||
    members[0];

  function explicitCandidates(task, members) {
    const sources = [task.current_step_key, task.title, task.body]
      .filter(Boolean)
      .map(String);
    const matches = [];
    for (const source of sources) {
      for (const member of members) {
        if (source.includes(member.name) && !matches.includes(member.id)) {
          matches.push(member.id);
        }
      }
    }
    return matches;
  }

  function allocateTasks(tasks, members, lead) {
    const used = new Set();
    const allocations = [];
    for (const task of tasks) {
      const validIds = new Set(members.map((member) => member.id));
      const previous = assignmentByTask.get(task.id);
      const candidates = [
        previous,
        ...explicitCandidates(task, members),
        lead && lead.id,
        ...members.map((member) => member.id)
      ].filter((id) => id && validIds.has(id));
      const workerId = candidates.find((id) => !used.has(id)) || candidates[0];
      if (!workerId) continue;
      used.add(workerId);
      assignmentByTask.set(task.id, workerId);
      allocations.push({ task, workerId });
    }
    return allocations;
  }

  function applySnapshot(force = false) {
    const office = window.OFFICE;
    if (!office || !office.live || !Array.isArray(office.staff) || !Array.isArray(window.KANBAN)) return;

    const signature = JSON.stringify(window.KANBAN);
    if (!force && signature === lastSignature) return;
    lastSignature = signature;

    const tasks = window.KANBAN.slice();
    const grouped = Object.fromEntries(DEPTS.map((dept) => [dept, []]));
    for (const task of tasks) {
      const dept = DEPT_BY_ASSIGNEE[task && task.assignee];
      if (dept && grouped[dept]) grouped[dept].push(task);
    }

    const desired = Object.fromEntries(
      office.staff.map((person) => [
        person.id,
        { state: "idle", message: "대기 중", bubble: false, result: "-" }
      ])
    );
    const newHandoffs = [];

    for (const dept of DEPTS) {
      const deptTasks = newestFirst(grouped[dept]);
      const members = office.staff.filter((person) => person.dept === dept);
      const lead = departmentLead(members, dept);
      if (!lead) continue;

      const latestDone = deptTasks.find((task) => task.status === "done");
      desired[lead.id].result = latestDone ? latestDone.result || latestDone.title || "-" : "-";

      const activeTasks = deptTasks.filter((task) => ACTIVE_STATUSES.has(task.status));
      const allocations = allocateTasks(activeTasks, members, lead);
      const workByEmployee = new Map();
      for (const allocation of allocations) {
        if (!workByEmployee.has(allocation.workerId)) workByEmployee.set(allocation.workerId, []);
        workByEmployee.get(allocation.workerId).push(allocation.task);
        if (!announcedTaskIds.has(allocation.task.id)) {
          announcedTaskIds.add(allocation.task.id);
          newHandoffs.push({
            taskId: allocation.task.id,
            title: allocation.task.title || "시장 이벤트 대응",
            dept,
            leadId: lead.id,
            workerId: allocation.workerId,
            workerState: allocation.task.status === "running" ? "working" : "review"
          });
        }
      }

      for (const [workerId, workerTasks] of workByEmployee.entries()) {
        const running = workerTasks.find((task) => task.status === "running");
        const primary = running || workerTasks[0];
        desired[workerId] = {
          ...desired[workerId],
          state: running ? "working" : "review",
          message: `${primary.title || "업무 진행"}${workerTasks.length > 1 ? ` 외 ${workerTasks.length - 1}건` : ""}`,
          bubble: false
        };
      }
    }

    office.clearAll();
    for (const person of office.staff) office.setState(person.id, desired[person.id]);

    office.setBoard(
      newestFirst(tasks)
        .slice(0, 20)
        .map((task) => ({
          id: task.id,
          title: task.title || "",
          dept: DEPT_BY_ASSIGNEE[task.assignee] || "project_manager",
          status: boardStatus(task.status),
          result: task.result || ""
        }))
    );

    if (typeof office.playHandoff === "function") {
      for (const handoff of newHandoffs) office.playHandoff(handoff);
    }
  }

  function reloadSnapshot() {
    const office = window.OFFICE;
    if (!office || !office.live || refreshInFlight) return;
    refreshInFlight = true;

    const script = document.createElement("script");
    script.src = `${SNAPSHOT_URL}?kis_refresh=${Date.now()}`;
    script.async = true;
    script.onload = () => {
      refreshInFlight = false;
      script.remove();
      applySnapshot();
    };
    script.onerror = () => {
      refreshInFlight = false;
      script.remove();
    };
    document.head.appendChild(script);
  }

  function start() {
    if (!window.OFFICE || !window.OFFICE.live) return;
    applySnapshot(true);
    window.setInterval(reloadSnapshot, REFRESH_MS);
  }

  if (window.OFFICE) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
