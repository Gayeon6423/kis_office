#!/usr/bin/env python3
"""KIS AI 가상오피스 — Python venv 기반 로컬 허브 서버.

8개 AI 에이전트(디지털·IB·PF·종합금융본부·홀세일·리테일(PB)·심사·리스크관리부·법무지원부·투자·재무관리부)가
GitHub Copilot(Hermes)으로 업무 산출물을 만들고, 디지털(총괄 매니저)이 이를 자료로 통합 보고서를 작성한다.

사용법 (venv 활성화 후 또는 .venv/bin/python 직접 실행):
  source .venv/bin/activate
  python run_office.py
"""
from __future__ import annotations

import datetime as dt
import json
import mimetypes
import os
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parent
OFFICE_DIR = ROOT_DIR / "office"
REPORTS_DIR = ROOT_DIR / "reports"
PORT = int(os.environ.get("KIS_OFFICE_PORT", "8795"))

STAGE_PROMPTS_PATH = ROOT_DIR / "profiles" / "staff_prompts.json"
HERMES_HOME = Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes")

# 8인분 구조화 JSON 생성은 Copilot 응답이 실측 5~60초+ 걸리므로 넉넉한 타임아웃을 둔다.
COPILOT_TIMEOUT_S = 120

# office/core/events.js의 CANONICAL_STAFF_ORDER와 동일한 8개 에이전트 (id = 소속 코드 = Hermes 프로필명)
STAFF_ROSTER = [
    {"id": "digital", "name": "디지털", "role": "총괄 매니저"},
    {"id": "ibpf", "name": "IB·PF", "role": "딜 소싱 매니저"},
    {"id": "comprehensive", "name": "종합금융본부", "role": "투자운용 리드 · 허브"},
    {"id": "wholesale", "name": "홀세일", "role": "기관 조달·세일즈 매니저"},
    {"id": "retail", "name": "리테일(PB)", "role": "리테일 조달 매니저"},
    {"id": "risk", "name": "심사·리스크관리부", "role": "심사·한도 매니저"},
    {"id": "legal", "name": "법무지원부", "role": "법무·컴플라이언스 매니저"},
    {"id": "postmgmt", "name": "투자·재무관리부", "role": "사후관리·재무 매니저"},
]
STAFF_ORDER = [s["id"] for s in STAFF_ROSTER]
DEPARTMENTS = STAFF_ORDER


def agent_label(staff: dict) -> str:
    return f"{staff['name']} ({staff['role']})"


def load_roster() -> list[dict]:
    """대시보드에서 수정한 프롬프트(staff_prompts.json)를 우선, 없으면 profiles/<id>/SOUL.md를 사용."""
    try:
        saved = json.loads(STAGE_PROMPTS_PATH.read_text(encoding="utf-8"))
    except Exception:
        saved = {}
    roster = []
    for base in STAFF_ROSTER:
        entry = saved.get(base["id"], {})
        prompt = (entry.get("systemPrompt") or "").strip()
        if not prompt:
            soul = ROOT_DIR / "profiles" / base["id"] / "SOUL.md"
            if soul.is_file():
                prompt = soul.read_text(encoding="utf-8").strip()
        roster.append(
            {
                **base,
                "name": entry.get("name") or base["name"],
                "role": entry.get("role") or base["role"],
                "systemPrompt": prompt,
            }
        )
    return roster


def build_staff_report_prompt(event_text: str, staff: dict, roster: list[dict]) -> str:
    """에이전트 한 명에게 보내는 업무 요청.

    역할 정의·판단 기준은 그 에이전트의 Hermes 프로필(SOUL.md)이 담고 있으므로 프롬프트에는 넣지 않는다.
    헤르메스 데스크탑에서 같은 봇에게 같은 요청을 보낸 것과 동일하게 동작한다.
    """
    teammates = ", ".join(agent_label(s) for s in roster if s["id"] != staff["id"])
    return "\n".join(
        [
            f'대표가 지시한 업무: "{event_text}"',
            f"너는 {agent_label(staff)}이다. 너의 역할 정의서(SOUL.md)의 핵심 책임과 판단 기준에 따라 이 업무에서 네가 실제로 수행한 작업 산출물을 작성하라.",
            f"함께 일하는 에이전트: {teammates}. 다른 에이전트에게 넘기는 내용(수신자)과 판단 기준에 따라 확인한 사항을 반영하고, 가능하면 구체적인 항목·일정(D-22 등)·수치 가정을 담되 확인되지 않은 수치는 가정임을 밝혀라.",
            '아래 형식의 순수 JSON 객체 하나만 출력하라(코드펜스·머리말 금지): {"headline":"한 줄 핵심 요약(한국어)","bullets":["세부 항목 3개, 각 1~2문장"]}',
            "금소법 금지 표현(무조건·원금보장·100%확실)은 쓰지 않는다. AI 산출물은 초안이며 대표 승인 전 외부 발송이나 사내 시스템 등록은 하지 않는다.",
        ]
    )


def build_final_report_prompt(event_text: str, staff_reports: dict, roster: list[dict]) -> str:
    manager = next((s for s in roster if s["id"] == "digital"), roster[0])
    materials = "\n\n".join(
        "\n".join([f"[{agent_label(s)}]", f"- 핵심: {staff_reports[s['id']]['headline']}", *[f"- {b}" for b in staff_reports[s["id"]]["bullets"]]])
        for s in roster
        if s["id"] in staff_reports
    )
    schema = (
        '{"title":"보고서 제목","executiveSummary":"경영진 요약 2~3문장","sections":[{"heading":"소제목","paragraphs":["문단"],"bullets":["항목"]}],'
        '"actionItems":[{"owner":"담당 에이전트명","task":"해야 할 일","due":"기한 또는 D-day 일정"}]}'
    )
    return "\n".join(
        [
            f"너는 {agent_label(manager)}이다. 너의 역할 정의서(SOUL.md)에 따라 작성하라.",
            f'대표가 지시한 업무: "{event_text}"',
            "아래는 각 에이전트가 이 업무에서 작업한 산출물(근거 자료)이다.",
            materials,
            "이 자료를 종합해 대표에게 올릴 '하나의 통합 업무 보고서'를 작성하라.",
            "에이전트별로 나열하지 말고 주제별(예: 업무 개요·시장 환경, 딜·자산 현황, 조달-운용 전략, 심사·리스크·한도, 법무·컴플라이언스, 사후관리·재무, 일정)로 재구성하고, 서로 이어지는 에이전트들의 내용은 하나의 흐름으로 엮어라. 에이전트 간 상충하거나 확인이 필요한 부분은 명시하라.",
            "sections는 4~6개, 각 section은 paragraphs 1~2개(각 2~3문장)와 bullets 2~4개로 구성하라. actionItems는 3~6개로 담당 에이전트명과 기한(D-day 일정 포함)을 적어라.",
            "금소법 금지 표현(무조건·원금보장·100%확실)은 쓰지 않고, 보고서는 대표 승인 전 초안임을 전제로 작성하라.",
            f"아래 형식의 순수 JSON 객체만 출력하라(코드펜스·머리말 금지).\n{schema}",
        ]
    )


def _is_text(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _text_list(value) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(x).strip() for x in value if str(x).strip()]


def normalize_staff_reports(parsed, ids: list[str] | None = None) -> dict | None:
    if not isinstance(parsed, dict):
        return None
    out = {}
    for sid in ids or STAFF_ORDER:
        report = parsed.get(sid)
        if not isinstance(report, dict) or not _is_text(report.get("headline")):
            return None
        bullets = _text_list(report.get("bullets"))
        if not bullets:
            return None
        out[sid] = {"headline": report["headline"].strip(), "bullets": bullets}
    return out


def normalize_staff_report(parsed) -> dict | None:
    if not isinstance(parsed, dict) or not _is_text(parsed.get("headline")):
        return None
    bullets = _text_list(parsed.get("bullets"))
    return {"headline": parsed["headline"].strip(), "bullets": bullets} if bullets else None


def normalize_final_report(parsed) -> dict | None:
    if not isinstance(parsed, dict) or not _is_text(parsed.get("title")) or not _is_text(parsed.get("executiveSummary")):
        return None
    if not isinstance(parsed.get("sections"), list):
        return None
    sections = []
    for s in parsed["sections"]:
        if not isinstance(s, dict) or not _is_text(s.get("heading")):
            continue
        paragraphs, bullets = _text_list(s.get("paragraphs")), _text_list(s.get("bullets"))
        if paragraphs or bullets:
            sections.append({"heading": s["heading"].strip(), "paragraphs": paragraphs, "bullets": bullets})
    if len(sections) < 2:
        return None
    action_items = []
    for a in parsed.get("actionItems") if isinstance(parsed.get("actionItems"), list) else []:
        if isinstance(a, dict) and _is_text(a.get("task")):
            action_items.append(
                {"owner": str(a.get("owner") or "").strip(), "task": a["task"].strip(), "due": str(a.get("due") or "").strip()}
            )
    return {
        "title": parsed["title"].strip(),
        "executiveSummary": parsed["executiveSummary"].strip(),
        "sections": sections,
        "actionItems": action_items,
    }


def build_hermes_env() -> dict:
    """KIS_COPILOT_GH_USER=<계정명> 이면 해당 gh 계정 토큰을 hermes 프로세스에만 GH_TOKEN으로 전달한다.

    Copilot 라이선스가 있는 계정이 git용 활성 gh 계정과 다를 때 사용한다(활성 계정은 바꾸지 않음).
    """
    # Hermes can emit UTF-8 even when Python inherits the Windows cp949
    # console encoding. Force UTF-8 for the subprocess pipe reader so
    # non-ASCII responses do not crash the reader thread.
    env = {**os.environ, "HERMES_QUIET": "1", "PYTHONUTF8": "1"}
    user = os.environ.get("KIS_COPILOT_GH_USER")
    if user and not env.get("GH_TOKEN"):
        try:
            token = subprocess.run(
                ["gh", "auth", "token", "--user", user], capture_output=True, text=True, timeout=10, check=False
            ).stdout.strip()
            if token:
                env["GH_TOKEN"] = token
        except Exception as exc:  # noqa: BLE001
            print(f"[hermes-copilot] gh 토큰 조회 실패(KIS_COPILOT_GH_USER={user}): {exc}")
    return env


def run_hermes(prompt: str, normalize, label: str, profile: str) -> dict | None:
    """hermes를 실행해 JSON 응답을 파싱한다. 실패/타임아웃/형식 오류면 None (호출부가 템플릿으로 대체)."""
    try:
        env = build_hermes_env()
        proc = subprocess.run(
            ["hermes", "-p", profile, "-z", prompt],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=COPILOT_TIMEOUT_S,
            env=env,
            check=False,
        )
        match = re.search(r"\{[\s\S]*\}", proc.stdout or "")
        if match:
            normalized = normalize(json.loads(match.group(0)))
            if normalized:
                return normalized
            print(f"[hermes-copilot:{label}] 응답 형식 오류(필수 항목 누락), fallback 사용")
        else:
            detail = (proc.stderr or "").strip() or (proc.stdout or "").strip()
            print(
                f"[hermes-copilot:{label}] 유효한 JSON 응답을 받지 못해 fallback 사용 (종료코드={proc.returncode}): {detail[:300]}"
            )
    except subprocess.TimeoutExpired:
        print(f"[hermes-copilot:{label}] 응답 지연({COPILOT_TIMEOUT_S}s 초과), fallback 사용")
    except Exception as exc:  # noqa: BLE001 - log and gracefully fall back
        print(f"[hermes-copilot:{label}] 호출 실패, fallback 사용: {exc}")
    return None


def ensure_hermes_profile(staff: dict) -> bool:
    """에이전트 프로필(~/.hermes/profiles/<id>)이 있는지 확인하고, 대시보드에서 수정한 프롬프트를 SOUL.md에 맞춰 둔다.

    이렇게 해야 대시보드와 헤르메스 데스크탑의 봇이 항상 같은 역할 정의로 동작한다.
    """
    pdir = HERMES_HOME / "profiles" / staff["id"]
    if not pdir.is_dir():
        print(
            f"[hermes-copilot] Hermes 프로필 '{staff['id']}'이(가) 없습니다. 먼저 실행하세요: "
            ".venv/bin/python scripts/sync_hermes_profiles.py"
        )
        return False
    prompt = (staff.get("systemPrompt") or "").strip()
    if prompt:
        desired = prompt + "\n"
        soul = pdir / "SOUL.md"
        try:
            current = soul.read_text(encoding="utf-8") if soul.is_file() else None
            if current != desired:
                soul.write_text(desired, encoding="utf-8")
        except OSError:
            pass
    return True


def run_hermes_with_retry(prompt: str, normalize, label: str, profile: str, attempts: int = 2) -> dict | None:
    """실패한 호출은 한 번 더 시도한다(일시적인 Copilot 지연·오류 대응)."""
    for _ in range(attempts):
        result = run_hermes(prompt, normalize, label, profile)
        if result:
            return result
    return None


def generate_staff_reports(event_text: str, staff_ids=None, use_hermes: bool = False) -> dict:
    """1단계: 선택된 에이전트(기본 8명 전원)가 각자의 Hermes 프로필(= 헤르메스 데스크탑 봇)로 작성한 업무 산출물.

    에이전트를 병렬로 호출하며, 응답을 받은 에이전트의 산출물만 돌려준다(나머지는 대시보드가 템플릿으로 채운다).
    """
    if not use_hermes:
        return {"source": "template-fallback", "staffReports": None}
    requested = [sid for sid in STAFF_ORDER if isinstance(staff_ids, list) and sid in staff_ids]
    ids = requested or STAFF_ORDER
    roster = load_roster()
    selected = [s for s in roster if s["id"] in ids]

    def work(staff: dict):
        if not ensure_hermes_profile(staff):
            return staff["id"], None
        return staff["id"], run_hermes_with_retry(
            build_staff_report_prompt(event_text, staff, roster),
            normalize_staff_report,
            f"staff-report:{staff['id']}",
            staff["id"],
        )

    with ThreadPoolExecutor(max_workers=len(selected) or 1) as pool:
        reports = {sid: report for sid, report in pool.map(work, selected) if report}
    if reports:
        return {"source": "hermes-copilot-live", "staffReports": reports}
    return {"source": "template-fallback", "staffReports": None}


def generate_final_report(event_text: str, staff_reports: dict, use_hermes: bool = False) -> dict:
    """2단계: 디지털(총괄 매니저)의 Hermes 프로필이 에이전트 산출물을 자료로 하나의 통합 보고서를 작성."""
    ids = [sid for sid in STAFF_ORDER if isinstance(staff_reports, dict) and sid in staff_reports]
    normalized = normalize_staff_reports(staff_reports, ids) if ids else None
    if not use_hermes or not normalized:
        return {"source": "template-fallback", "report": None}
    roster = load_roster()
    manager = next((s for s in roster if s["id"] == "digital"), roster[0])
    if not ensure_hermes_profile(manager):
        return {"source": "template-fallback", "report": None}
    report = run_hermes_with_retry(
        build_final_report_prompt(event_text, normalized, roster), normalize_final_report, "final-report", manager["id"]
    )
    if report:
        return {"source": "hermes-copilot-live", "report": report}
    return {"source": "template-fallback", "report": None}


def save_final_report(task_id: str, event_text: str, report: dict, staff_ids: list[str]) -> str:
    """통합 업무 보고서를 reports/ 폴더에 Markdown으로 저장한다."""
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    safe_id = re.sub(r"[^a-zA-Z0-9_-]", "", task_id or "KIS-LIVE") or "KIS-LIVE"
    report_path = REPORTS_DIR / f"{safe_id}_통합업무보고서.md"
    labels = [agent_label(s) for s in STAFF_ROSTER if s["id"] in staff_ids]
    lines = [
        f"# [{safe_id}] {report['title']}",
        "",
        f"- **업무 지시**: {event_text}",
        f"- **작성 시각**: {dt.datetime.now(dt.timezone.utc).isoformat()}",
        f"- **작성**: 디지털 (총괄 매니저) — {len(labels)}개 에이전트의 작업 산출물을 종합",
        f"- **참여 에이전트**: {', '.join(labels)}",
        "- **엔진**: GitHub Copilot (Hermes Provider: `copilot`)",
        "",
        "## 요약",
        report["executiveSummary"],
        "",
    ]
    for i, section in enumerate(report["sections"], start=1):
        lines.append(f"## {i}. {section['heading']}")
        for paragraph in section["paragraphs"]:
            lines.extend(["", paragraph])
        if section["bullets"]:
            lines.extend(["", *[f"- {b}" for b in section["bullets"]]])
        lines.append("")
    if report["actionItems"]:
        lines.extend(["## 후속 조치", "", "| 담당 | 내용 | 기한 |", "|---|---|---|"])
        lines.extend(f"| {a['owner']} | {a['task']} | {a['due']} |" for a in report["actionItems"])
        lines.append("")
    lines.extend(
        [
            "---",
            "> AI가 작성한 초안이며, 외부 발송이나 사내 시스템(BPM, WINK 등) 등록 전 반드시 대표/승인권자의 최종 승인과 법무지원부 검수가 필요합니다.",
        ]
    )
    report_path.write_text("\n".join(lines), encoding="utf-8")
    return str(report_path)


class KisOfficeHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        return

    def _send_json(self, status: int, payload: dict) -> None:
        data = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _read_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        return json.loads(raw or "{}")

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        pathname = parsed.path or "/"

        if pathname == "/api/health":
            self._send_json(
                200,
                {
                    "status": "ok",
                    "runtime": "python-venv",
                    "provider": "copilot",
                    "departments": DEPARTMENTS,
                },
            )
            return

        if pathname == "/api/staff":
            try:
                staff_data = json.loads(STAGE_PROMPTS_PATH.read_text(encoding="utf-8"))
            except Exception:
                staff_data = {}
            self._send_json(200, {"staff": staff_data})
            return

        if pathname == "/":
            self.send_response(302)
            self.send_header("Location", "/office/index.html")
            self.end_headers()
            return

        if pathname == "/index.html":
            target = OFFICE_DIR / "index.html"
        elif (
            pathname.startswith("/characters/")
            or pathname.startswith("/office/")
            or pathname == "/kanban_status.js"
            # 대시보드의 '기본값 복원'이 사용하는 에이전트 기본 역할 정의서
            or re.match(r"^/profiles/[a-z0-9_]+/SOUL\.md$", pathname, re.I)
        ):
            target = ROOT_DIR / pathname.lstrip("/")
        else:
            target = OFFICE_DIR / pathname.lstrip("/")

        resolved = target.resolve()
        if not str(resolved).startswith(str(ROOT_DIR)):
            self._send_json(403, {"error": "forbidden"})
            return

        if not resolved.is_file():
            if pathname == "/kanban_status.js":
                body = b"window.KANBAN = window.KANBAN || [];\n"
                self.send_response(200)
                self.send_header("Content-Type", "application/javascript; charset=utf-8")
                self.end_headers()
                self.wfile.write(body)
                return
            self._send_json(404, {"error": "not_found"})
            return

        mime, _ = mimetypes.guess_type(str(resolved))
        content_type = mime or "application/octet-stream"
        if resolved.suffix.lower() == ".md":
            content_type = "text/markdown"
        if content_type.startswith("text/") or content_type.endswith("javascript") or content_type.endswith("json"):
            content_type += "; charset=utf-8"
        data = resolved.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        m = re.match(r"^/api/staff/([a-z0-9_]+)/prompt$", parsed.path or "", re.I)
        if not m:
            self._send_json(405, {"error": "method_not_allowed"})
            return

        staff_id = m.group(1)
        body = self._read_body()
        try:
            all_staff = json.loads(STAGE_PROMPTS_PATH.read_text(encoding="utf-8"))
        except Exception:
            all_staff = {}

        prev = all_staff.get(staff_id, {})
        all_staff[staff_id] = {
            **prev,
            "id": staff_id,
            "name": body.get("name") or prev.get("name") or staff_id,
            "dept": body.get("dept") or prev.get("dept") or staff_id,
            "role": body.get("role") or prev.get("role") or "",
            "systemPrompt": body.get("systemPrompt") or "",
        }
        STAGE_PROMPTS_PATH.write_text(
            json.dumps(all_staff, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        # Hermes Desktop 프로필(~/.hermes/profiles/<staff_id>/SOUL.md) 실시간 동기화
        sys_prompt = (body.get("systemPrompt") or "").strip()
        if sys_prompt:
            for soul_target in [
                HERMES_HOME / "profiles" / staff_id / "SOUL.md",
                ROOT_DIR / "profiles" / staff_id / "SOUL.md",
            ]:
                try:
                    if soul_target.parent.is_dir():
                        soul_target.write_text(sys_prompt + "\n", encoding="utf-8")
                except Exception:
                    pass
        self._send_json(200, {"status": "saved", "staff": all_staff[staff_id]})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/market-event":
            self._post_market_event()
        elif parsed.path == "/api/final-report":
            self._post_final_report()
        else:
            self._send_json(405, {"error": "method_not_allowed"})

    def _post_market_event(self) -> None:
        body = self._read_body()
        event_text = str(body.get("eventText", "")).strip()
        if not event_text:
            self._send_json(400, {"error": "event_required", "message": "시장 이벤트를 입력해주세요."})
            return

        brief = generate_staff_reports(event_text, body.get("staffIds"), bool(body.get("useHermes")))
        self._send_json(
            200,
            {
                "taskId": str(body.get("taskId") or "KIS-LIVE"),
                "eventText": event_text,
                "source": brief["source"],
                "staffReports": brief["staffReports"],
            },
        )

    def _post_final_report(self) -> None:
        body = self._read_body()
        event_text = str(body.get("eventText", "")).strip()
        staff_reports = body.get("staffReports")
        if not event_text or not isinstance(staff_reports, dict):
            self._send_json(
                400, {"error": "input_required", "message": "업무 지시와 에이전트 산출물(staffReports)이 필요합니다."}
            )
            return

        task_id = str(body.get("taskId") or "KIS-LIVE")
        result = generate_final_report(event_text, staff_reports, bool(body.get("useHermes")))
        staff_ids = [sid for sid in STAFF_ORDER if sid in staff_reports]
        report_path = save_final_report(task_id, event_text, result["report"], staff_ids) if result["report"] else None
        self._send_json(
            200,
            {
                "taskId": task_id,
                "eventText": event_text,
                "source": result["source"],
                "report": result["report"],
                "reportPath": report_path,
            },
        )


def create_server(port: int = PORT) -> ThreadingHTTPServer:
    return ThreadingHTTPServer(("127.0.0.1", port), KisOfficeHandler)


if __name__ == "__main__":
    srv = create_server(PORT)
    print("==========================================================")
    print(f"  KIS AI 가상오피스 (Python venv): http://localhost:{PORT}")
    print("  에이전트: 디지털 · IB·PF · 종합금융본부 · 홀세일 · 리테일(PB) · 심사·리스크관리부 · 법무지원부 · 투자·재무관리부")
    print("  모델 엔진: GitHub Copilot (Hermes Provider: copilot)")
    print("==========================================================")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        srv.server_close()
