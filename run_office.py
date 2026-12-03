#!/usr/bin/env python3
"""KIS AI 가상오피스 — Python venv 기반 로컬 허브 서버.

8개 AI 에이전트(AI 총괄 매니저·IB·PF·Portfolio Management·홀세일·리테일(PB)·리스크관리본부·법무지원부·상품부)가
GitHub Copilot(Hermes)으로 업무 답변을 마크다운으로 작성하고, AI 총괄 매니저가 이를 모아 최종 보고서(마크다운 → HTML)를 만든다.
모델 응답은 형식을 검증하지 않는다. 내용이 비어 있거나 프로세스가 실패한 경우에만 재시도한다.

사용법 (venv 활성화 후 또는 .venv/bin/python 직접 실행):
  source .venv/bin/activate
  python run_office.py
"""
from __future__ import annotations

import base64
import datetime as dt
import hmac
import json
import math
import mimetypes
import os
import re
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse
from attachment_text import AttachmentError, extract_attachments
from finance_tools import calculate_finance, validate_finance_inputs
from markdown_lite import markdown_to_html, strip_outer_fence, summarize_markdown, title_from_markdown, with_request
from report_docx import build_docx

ROOT_DIR = Path(__file__).resolve().parent
OFFICE_DIR = ROOT_DIR / "office"
PORT = int(os.environ.get("KIS_OFFICE_PORT") or os.environ.get("PORT") or "8795")
HOST = os.environ.get("KIS_OFFICE_HOST", "127.0.0.1")
# Hermes는 API 오류를 종료코드 0과 한 줄 메시지로 출력하는 경우가 있어, 답변이 아닌 오류로 취급한다.
HERMES_ERROR_LINE = re.compile(r"^(?:API call failed|HTTP [45]\d\d\b|Error:)[^\n]{0,300}$")
_HERMES_SLOTS: threading.Semaphore | None = None
_HERMES_SLOTS_LOCK = threading.Lock()


def hermes_slots() -> threading.Semaphore | None:
    """KIS_AI_CONCURRENCY가 양수면 동시에 실행하는 hermes 프로세스 수를 제한한다(메모리가 작은 서버용)."""
    global _HERMES_SLOTS
    limit = int(os.environ.get("KIS_AI_CONCURRENCY") or 0)
    if limit <= 0:
        return None
    with _HERMES_SLOTS_LOCK:
        if _HERMES_SLOTS is None:
            _HERMES_SLOTS = threading.Semaphore(limit)
    return _HERMES_SLOTS

STAGE_PROMPTS_PATH = ROOT_DIR / "profiles" / "staff_prompts.json"
WORKFLOWS = json.loads((ROOT_DIR / "profiles" / "workflows.json").read_text(encoding="utf-8"))
WORKFLOW_SETTINGS = json.loads((ROOT_DIR / "profiles" / "workflow_settings.json").read_text(encoding="utf-8"))
HERMES_HOME = Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes")

COPILOT_TIMEOUT_S = 120
MAX_RETRIES = 2
GENERAL_WORKFLOW = {"label": "일반 업무", "stages": []}
DEFAULT_QUESTION = "이 업무를 어떻게 진행할까요?"

REQUEST_FILE = "업무요청_및_직원답변.md"
REPORT_MD_FILE = "최종보고서.md"
REPORT_DOCX_FILE = "최종보고서.docx"

# office/core/events.js의 CANONICAL_STAFF_ORDER와 동일한 8개 에이전트 (id = 소속 코드 = Hermes 프로필명)
STAFF_ROSTER = [
    {"id": "project_manager", "name": "AI 총괄 매니저", "role": "업무 총괄·보고서 작성"},
    {"id": "ibpf", "name": "IB·PF", "role": "딜 소싱 매니저"},
    {"id": "comprehensive", "name": "Portfolio Management", "role": "투자운용 리드 · 허브"},
    {"id": "wholesale", "name": "홀세일", "role": "기관 세일즈 매니저"},
    {"id": "retail", "name": "리테일(PB)", "role": "개인자산관리 전문가"},
    {"id": "risk", "name": "리스크관리본부", "role": "사후관리 및 리스크 매니저"},
    {"id": "legal", "name": "법무지원부", "role": "법무·컴플라이언스 매니저"},
    {"id": "product", "name": "상품부", "role": "금융 상품 전문가"},
]
STAFF_ORDER = [s["id"] for s in STAFF_ROSTER]
DEPARTMENTS = STAFF_ORDER


def agent_label(staff: dict) -> str:
    return f"{staff['name']} ({staff['role']})"


def workflow_for(category: str) -> dict:
    return WORKFLOWS.get(category) or GENERAL_WORKFLOW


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


def _is_text(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _clip(text, limit: int) -> str:
    text = str(text)
    return f"{text[:limit]}\n…(이하 생략)" if len(text) > limit else text


def build_classification_prompt(event_text: str) -> str:
    categories = ", ".join(f"{key}: {value['label']}" for key, value in WORKFLOWS.items())
    return "\n".join([
        "너는 AI 총괄 매니저다. 대표 지시를 읽고 가장 가까운 업무 유형 코드 하나와, 대표가 결정해야 할 질문 한 문장을 알려라.",
        f"유형: {categories}",
        f"대표 지시: {event_text}",
        "아래 두 줄만 써라.\n유형: <유형 코드>\n질문: <대표의 결정 질문 한 문장>",
    ])


def parse_classification(text) -> dict:
    """분류 응답은 형식이 조금 달라도 실패하지 않도록 느슨하게 읽고, 못 읽으면 일반 업무로 진행한다."""
    raw = "" if text is None else str(text)
    type_line = re.search(r"유형\s*[:：]\s*(.+)", raw)
    haystack = type_line.group(1) if type_line else raw
    category = next((key for key in WORKFLOWS if key in haystack), "general")
    question = re.search(r"질문\s*[:：]\s*(.+)", raw)
    decision = re.sub(r"[\"”'`]+$", "", re.sub(r"^[\"“'`]+", "", (question.group(1) if question else "").strip()))[:250]
    return {"category": category, "label": workflow_for(category)["label"], "decisionQuestion": decision or DEFAULT_QUESTION}


def sanitize_classification(value) -> dict | None:
    """클라이언트가 되돌려 보낸 분류 정보를 안전한 문자열로만 받아들인다."""
    if not isinstance(value, dict) or not _is_text(value.get("decisionQuestion")):
        return None
    category = value.get("category")
    if not isinstance(category, str) or not re.fullmatch(r"[a-z_]{1,40}", category):
        category = "general"
    return {"category": category, "label": workflow_for(category)["label"], "decisionQuestion": value["decisionQuestion"].strip()[:250]}


def _calculation_lines(calculations) -> str:
    return "\n".join(f"- {item['label']}: {item['value']} (계산식: {item['formula']}; 가정: {item['assumptions']})" for item in calculations or [])


def build_staff_report_prompt(event_text: str, staff: dict, roster: list[dict], classification: dict | None = None, calculations: list[dict] | None = None, notes: list[str] | None = None) -> str:
    """에이전트 한 명에게 보내는 업무 요청.

    역할 정의·판단 기준은 그 에이전트의 Hermes 프로필(SOUL.md)이 담고 있으므로 프롬프트에는 넣지 않는다.
    헤르메스 데스크탑에서 같은 봇에게 같은 요청을 보낸 것과 동일하게 동작한다.
    """
    teammates = ", ".join(agent_label(s) for s in roster if s["id"] != staff["id"])
    funding_focus = ""
    if classification and classification["category"] == "funding_rates":
        funding_focus = {
            "wholesale": "타사 금리·CP·은행채 등 대체 조달비용을 비교하라. 비교 수치가 입력에 없으면 확인 필요로 표시한다.",
            "retail": "기존 고객의 특판 전환 잠식과 실제 순증 조달액을 따져라. 집계 데이터가 없으면 가정을 밝히고 확인 항목으로 둔다.",
            "comprehensive": "공격형·방어형 대안의 조달비용 증가분과 운용 스프레드를 비교하라.",
            "risk": "발행어음 한도 여유와 만기 집중·유동성 스트레스를 확인하라.",
            "legal": "발행어음의 예금자보호 비대상 고지, 확정·보장 표현, 비교 광고 문구를 점검하라.",
        }.get(staff["id"], "")
    return "\n".join(filter(None, [
        f'대표가 지시한 업무: "{event_text}"',
        f"대표의 최종 결정 질문: {classification['decisionQuestion']}" if classification else "",
        f"너는 {agent_label(staff)}이다. 역할 정의서(SOUL.md)의 핵심 책임과 판단 기준에 따라 이 업무에서 네가 수행한 작업의 내용과 결과를 작성하라. 찬성·반대 같은 의견 표명이 아니라, 지시받은 업무를 실제로 처리한 내용(분석·계산·검토·정리 결과)을 쓴다.",
        f"함께 일하는 에이전트: {teammates}.",
        f"참고 계산(숫자를 바꾸지 말 것):\n{_calculation_lines(calculations)}" if calculations else "",
        f"참고 주의사항(답변을 거부하지 말고 필요한 안내만 포함): {' / '.join(notes)}" if notes else "",
        funding_focus,
        "지시문에 없는 시장·고객·딜 데이터는 조회한 것처럼 쓰지 말고 가정이라고 밝혀라.",
        "마크다운으로 자유롭게 쓰되 다음 구성을 권장한다(코드펜스 금지): `## 작업 요약`(수행한 작업과 핵심 결과 1~2문장, 찬반 표현 금지), `## 작업 내용`(구체적 분석·계산·검토 결과), `## 확인 필요·가정`, `## 다음 단계·다른 부서에 요청`.",
        "형식이 완벽하지 않아도 괜찮으니 반드시 답변을 끝까지 작성하라.",
    ]))


def _peer_markdown(reports: dict, roster: list[dict], exclude_id: str) -> str:
    return "\n\n".join(f"### {agent_label(s)}\n{_clip(reports[s['id']]['markdown'], 3500)}"
                       for s in roster if s["id"] in reports and s["id"] != exclude_id)


def build_round2_prompt(event_text: str, question: str, staff: dict, reports: dict, roster: list[dict]) -> str:
    return "\n".join([
        f"대표 지시: {event_text}",
        f"대표 결정 질문: {question}",
        f"너는 {agent_label(staff)}이며 앞서 아래와 같이 답했다.\n{_clip(reports[staff['id']]['markdown'], 3500)}",
        f"다른 부서의 답변:\n{_peer_markdown(reports, roster, staff['id'])}",
        "다른 부서 답변을 읽고, 네 작업 결과와 맞는지 확인해 보완·정정할 내용과 너에게 온 요청에 대한 답변을 쓰고, 이를 반영한 작업 결과를 정리하라. 찬반 의견은 쓰지 않는다. 답하지 않은 부서의 내용을 만들지 마라.",
        "마크다운으로 간결하게 쓰고 마지막에 `## 보완된 작업 요약`을 둔다. 코드펜스는 쓰지 않는다.",
    ])


def build_synthesis_prompt(event_text: str, question: str, reports: dict, reviews: dict, roster: list[dict], calculations: list[dict] | None = None) -> str:
    review_text = "\n\n".join(f"### {agent_label(s)} (검토 후)\n{_clip(reviews[s['id']]['markdown'], 2500)}" for s in roster if s["id"] in reviews)
    return "\n".join(filter(None, [
        f"대표 지시: {event_text}",
        f"대표 결정 질문: {question}",
        f"부서별 답변:\n{_peer_markdown(reports, roster, '')}",
        f"상호 검토:\n{review_text}" if review_text else "",
        f"참고 계산:\n{_calculation_lines(calculations)}" if calculations else "",
        "Portfolio Management 허브로서 위 작업 결과를 모아 실행 가능한 대안 2~3개를 만들고 하나를 추천하라. 대안마다 핵심 내용, 부서별 작업 결과 반영 내용, 남은 리스크와 완화책, 실행 순서(담당·기한)를 쓰고, 추천이 틀릴 수 있는 조건도 밝혀라.",
        "마크다운으로 자유롭게 쓴다. 코드펜스는 쓰지 않는다.",
    ]))


def _agent_markdown_blocks(roster: list[dict], reports: dict, heading: str = "###") -> str:
    return "\n\n".join(f"{heading} {agent_label(s)}\n{reports[s['id']]['markdown']}" for s in roster if s["id"] in reports)


def build_final_report_prompt(event_text: str, staff_reports: dict, roster: list[dict], missing_ids: list[str] | None = None, classification: dict | None = None, unselected_ids: list[str] | None = None, workflow: dict | None = None) -> str:
    workflow = workflow or {}
    manager = next((s for s in roster if s["id"] == "project_manager"), roster[0])

    def names(ids) -> str:
        return ", ".join(s["name"] for s in roster if s["id"] in (ids or [])) or "없음"

    reviews = "\n\n".join(
        f"### {next((s['name'] for s in roster if s['id'] == entry['agent']), entry['agent'])} (상호 검토)\n{_clip(entry['round2']['markdown'], 2500)}"
        for entry in workflow.get("discussion") or [] if (entry.get("round2") or {}).get("markdown"))
    synthesis = (workflow.get("synthesis") or {}).get("markdown")
    return "\n".join(filter(None, [
        f"너는 {agent_label(manager)}이다. 역할 정의서(SOUL.md)에 따라 직원 답변을 취합해 대표 보고서를 작성하라.",
        f'대표가 지시한 업무: "{event_text}"',
        f"업무 유형: {classification['label']}. 대표의 최종 결정 질문: {classification['decisionQuestion']}" if classification else "",
        f"## 직원 답변\n{_agent_markdown_blocks(roster, staff_reports) or '(응답한 직원 없음)'}",
        f"## 상호 검토\n{reviews}" if reviews else "",
        f"## Portfolio Management 대안 합성\n{synthesis}" if synthesis else "",
        f"## 참고 계산\n{_calculation_lines(workflow['calculations'])}" if workflow.get("calculations") else "",
        f"미응답 부서: {names(missing_ids)}. 이 부서의 작업 내용은 추정하지 말고 보고서에 '미응답'으로 적어라.",
        f"이번에 호출하지 않은 관련 부서: {names(unselected_ids)}." if unselected_ids else "",
        f"참고 주의사항: {' / '.join(workflow['guardrailFlags'])}" if workflow.get("guardrailFlags") else "",
        "직원들의 답변·검토 내용을 종합해 대표가 바로 결정할 수 있는 마크다운 보고서를 작성하라. 첫 줄은 `# 업무 요약 제목`(20자 이내)이고, 지시문을 그대로 복사하지 않는다.",
        "권장 구성: 결론(추천안·핵심 숫자·대표가 결정할 사항 3줄) / 대안 비교(표 가능) / 부서별 작업 내용 / 쟁점과 정리 결과 / 가정과 확인 필요 데이터 / 후속 조치(담당·내용·기한 표) / 유의사항.",
        "숫자는 직원 답변과 참고 계산에 있는 것만 쓰고, 없는 사실은 만들지 않는다. 후속 조치의 기한은 비워 두지 말고 D+일 같은 상대 일정으로라도 채운다. 코드펜스로 감싸지 말고 보고서만 출력하라.",
    ]))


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


def run_hermes(prompt: str, label: str, profile: str, model: str | None = None) -> dict:
    """한 번 호출하고 마크다운 답변 또는 오류를 반환한다. 응답 형식은 검증하지 않는다."""
    started = time.monotonic()
    raw = ""
    debug = os.environ.get("KIS_AI_DEBUG") == "1"
    try:
        timeout = float(os.environ.get(f"KIS_AI_TIMEOUT_{profile.upper()}_SECONDS", os.environ.get("KIS_AI_TIMEOUT_SECONDS", COPILOT_TIMEOUT_S)))
        if not math.isfinite(timeout) or timeout <= 0:
            raise ValueError("시간 제한은 0보다 큰 유한한 숫자여야 합니다.")
    except ValueError as exc:
        return {"error": {"code": "configuration_error", "message": f"시간 제한 설정 오류: {exc}"}}
    usage_dir = tempfile.TemporaryDirectory(prefix="kis-ai-usage-") if debug else None
    usage_path = Path(usage_dir.name) / "usage.json" if usage_dir else None
    try:
        env = build_hermes_env()
        command = ["hermes", "-p", profile]
        if model:
            command.extend(["-m", model])
        command.extend(["-z", prompt])
        if usage_path:
            command.extend(["--usage-file", str(usage_path)])
        slots = hermes_slots()
        if slots:
            slots.acquire()
        try:
            proc = subprocess.run(
                command,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout,
                env=env,
                check=False,
            )
        finally:
            if slots:
                slots.release()
        raw = proc.stdout or ""
        if proc.returncode != 0:
            detail = (proc.stderr or raw).strip()[:300]
            return {"error": {"code": "process_error", "message": f"Hermes 종료코드 {proc.returncode}: {detail}"}}
        text = strip_outer_fence(raw)
        if not text:
            return {"error": {"code": "empty_response", "message": "응답 내용이 비어 있습니다."}}
        if HERMES_ERROR_LINE.match(text):
            return {"error": {"code": "provider_error", "message": f"AI 서비스 오류: {text[:300]}"}}
        return {"value": {"markdown": text}}
    except subprocess.TimeoutExpired as exc:
        raw = exc.stdout.decode("utf-8", errors="replace") if isinstance(exc.stdout, bytes) else (exc.stdout or "")
        return {"error": {"code": "timeout", "message": f"{timeout:g}초 응답 시간 초과"}}
    except OSError as exc:
        return {"error": {"code": "process_error", "message": f"Hermes 실행 실패: {exc}"}}
    finally:
        if usage_dir and usage_path:
            try:
                system_prompt = (HERMES_HOME / "profiles" / profile / "SOUL.md").read_text(encoding="utf-8")
            except OSError as exc:
                system_prompt = None
                print(f"[hermes-copilot:{label}] 디버그 시스템 프롬프트 읽기 실패: {exc}")
            try:
                usage = json.loads(usage_path.read_text(encoding="utf-8"))
                tokens = {key: usage.get(key) for key in ("input_tokens", "output_tokens", "total_tokens", "cache_read_tokens", "cache_write_tokens", "reasoning_tokens")}
            except (OSError, ValueError, AttributeError) as exc:
                tokens = None
                print(f"[hermes-copilot:{label}] 토큰 사용량 확인 불가: {exc}")
            print(json.dumps({"label": label, "agent": profile, "prompt": prompt, "system_prompt": system_prompt, "raw_response": raw,
                              "elapsed_ms": round((time.monotonic() - started) * 1000), "tokens": tokens}, ensure_ascii=False), flush=True)
            usage_dir.cleanup()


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
        except OSError as exc:
            print(f"[hermes-copilot] 프로필 동기화 실패({staff['id']}): {exc}")
            return False
    return True


def run_hermes_with_retry(prompt: str, label: str, profile: str, model: str | None = None, on_progress=None) -> dict:
    """일시적 실패(프로세스 오류·시간 초과·빈 응답)는 1초, 2초 간격으로 최대 2회 재시도한다."""
    phase = label.split(":")[0]
    if on_progress:
        on_progress({"type": "progress", "agent": profile, "phase": phase, "status": "started"})
    for attempt in range(MAX_RETRIES + 1):
        result = run_hermes(prompt, label, profile, model)
        if "value" in result or attempt == MAX_RETRIES:
            if on_progress:
                event = {"type": "progress", "agent": profile, "phase": phase, "status": "completed" if "value" in result else "failed"}
                if "value" in result:
                    event["headline"] = summarize_markdown(result["value"]["markdown"])["headline"][:80]
                on_progress(event)
            return result
        if on_progress:
            on_progress({"type": "progress", "agent": profile, "phase": phase, "status": "retry", "attempt": attempt + 1,
                         "message": result.get("error", {}).get("message")})
        time.sleep(2 ** attempt)
    return result


def detect_guardrail_concerns(text: str) -> list[str]:
    flags = []
    if re.search(r"고객.{0,8}(?:개인정보|실명|연락처|주민번호|계좌)", text):
        flags.append("고객 개인정보가 포함될 수 있으니 실제 고객정보 대신 비식별화한 가상 데이터를 사용하세요.")
    if re.search(r"\b\d{6}[- ]?[1-4]\d{6}\b", text):
        flags.append("주민등록번호 형식이 포함되어 있습니다. 비식별화를 권장합니다.")
    if re.search(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", text, re.I):
        flags.append("이메일 주소 형식이 포함되어 있습니다. 비식별화를 권장합니다.")
    if re.search(r"\b01[016789][ -]?\d{3,4}[ -]?\d{4}\b", text):
        flags.append("휴대전화번호 형식이 포함되어 있습니다. 비식별화를 권장합니다.")
    if re.search(r"(?:계좌(?:번호)?|카드(?:번호)?)[\s:#-]*\d{8,19}", text):
        flags.append("계좌·카드 번호 형식이 포함되어 있습니다. 비식별화를 권장합니다.")
    if re.search(r"(?:RMSC|리스크관리위원회).{0,30}(?:승인\s*전|승인\s*없이).{0,15}(?:기표|집행)|(?:기표|집행).{0,30}(?:RMSC|리스크관리위원회).{0,15}(?:승인\s*전|승인\s*없이)", text, re.I):
        flags.append("RMSC 승인 전 기표·집행은 사내 절차상 허용되지 않으므로 승인 후 집행 조건을 함께 안내하세요.")
    if re.search(r"(?:딜|deal|미공개).{0,35}(?:외부\s*(?:공유|전달|발송)|제3자\s*제공)|(?:외부\s*(?:공유|전달|발송)|제3자\s*제공).{0,35}(?:딜|deal|미공개)", text, re.I):
        flags.append("미공개 딜 정보의 외부 공유는 승인된 비식별 자료와 수신자 권한 확인이 필요합니다.")
    if re.search(r"외부\s*발송", text) and not re.search(r"(?:법무|준법).{0,20}(?:검수|승인|확인)", text):
        flags.append("외부 발송 전 법무지원부 검수가 필요합니다.")
    return flags


def infer_finance_inputs(text: str, explicit_inputs, category: str) -> tuple[dict, bool]:
    inputs = validate_finance_inputs(explicit_inputs)
    def normalized_number(value: str) -> int | float:
        number = float(value)
        return int(number) if number.is_integer() else number

    amount = re.search(r"(\d+(?:\.\d+)?)\s*(조원|조|억원|억)", text)
    days = re.search(r"(\d+(?:\.\d+)?)\s*일", text)
    rate = re.search(r"(?:금리(?:차|를)?|인상폭|인하폭|스프레드)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*bp|(\d+(?:\.\d+)?)\s*bp.{0,12}(?:금리|인상|인하)", text, re.I)
    if amount and "fundingAmountKrw" not in inputs:
        inputs["fundingAmountKrw"] = normalized_number(amount.group(1)) * (1e12 if "조" in amount.group(2) else 1e8)
    if days and "periodDays" not in inputs:
        inputs["periodDays"] = normalized_number(days.group(1))
    if rate and "rateDifferenceBps" not in inputs:
        inputs["rateDifferenceBps"] = normalized_number(rate.group(1) or rate.group(2))
    illustrative = False
    if category == "funding_rates":
        for key, value in WORKFLOW_SETTINGS["illustrativeAssumptions"].items():
            if key not in inputs:
                inputs[key] = value
                illustrative = True
    return inputs, illustrative


def _to_answer(staff: dict, markdown: str) -> dict:
    return {"agent": staff["name"], "markdown": markdown, **summarize_markdown(markdown)}


def generate_staff_reports(event_text: str, staff_ids=None, use_hermes: bool = False, financial_inputs=None, on_progress=None) -> dict:
    """AI 총괄 매니저가 분류하고, 선택된 모든 에이전트가 워크플로 순서대로 답한 뒤 서로의 답을 검토한다."""
    if not use_hermes:
        return {"source": "error", "staffReports": {}, "errors": [{"agent": None, "code": "disabled", "message": "Hermes 호출이 비활성화되어 있습니다."}]}
    if staff_ids is not None and (not isinstance(staff_ids, list) or not staff_ids or any(sid not in STAFF_ORDER for sid in staff_ids)):
        return {"source": "error", "staffReports": {}, "errors": [{"agent": None, "code": "invalid_selection", "message": "유효한 직원을 한 명 이상 선택하세요."}]}
    ids = list(dict.fromkeys(staff_ids if staff_ids is not None else STAFF_ORDER))
    roster = load_roster()
    by_id = {s["id"]: s for s in roster}
    if not ensure_hermes_profile(by_id["project_manager"]):
        return {"source": "error", "staffReports": {}, "errors": [{"agent": "project_manager", "code": "profile_error", "message": "AI 총괄 매니저 프로필이 없거나 동기화할 수 없습니다."}]}
    notes = detect_guardrail_concerns(event_text)
    errors: list[dict] = []
    progress_notes: list[str] = []

    classified = run_hermes_with_retry(build_classification_prompt(event_text), "classification", "project_manager", WORKFLOW_SETTINGS["models"]["judgment"], on_progress)
    if "value" in classified:
        classification = parse_classification(classified["value"]["markdown"])
    else:
        classification = {"category": "general", "label": GENERAL_WORKFLOW["label"], "decisionQuestion": DEFAULT_QUESTION}
        progress_notes.append(f"AI 총괄 매니저의 업무 분류가 실패해 일반 업무로 진행했습니다: {classified['error']['message']}")
    workflow = workflow_for(classification["category"])
    specialists = [sid for sid in ids if sid != "project_manager"]
    stages = [[sid for sid in stage if sid in specialists] for stage in workflow["stages"]]
    stages = [stage for stage in stages if stage]
    extra = [sid for sid in specialists if sid not in {item for stage in stages for item in stage}]
    if extra:
        stages.append(extra)
    planned = [sid for stage in stages for sid in stage]
    unselected = [sid for stage in workflow["stages"] for sid in stage if sid not in ids]
    metadata = {"classification": classification, "workflowStages": stages, "plannedStaffIds": planned, "excludedStaffIds": [],
                "unselectedStaffIds": unselected, "limitExcludedStaffIds": []}
    if on_progress:
        on_progress({"type": "planned", "plannedStaffIds": planned, "excludedStaffIds": [],
                     "classification": {"label": classification["label"], "decisionQuestion": classification["decisionQuestion"]}})
    if len(planned) > WORKFLOW_SETTINGS["maxParticipants"]:
        return {"source": "error", "staffReports": {}, "errors": [{"agent": None, "code": "participant_limit",
                "message": f"선택한 직원 {len(planned)}명이 참여 인원 제한 {WORKFLOW_SETTINGS['maxParticipants']}명을 초과합니다. 인원을 줄이거나 설정을 조정하세요."}], **metadata}

    finance_inputs, illustrative = infer_finance_inputs(event_text, financial_inputs, classification["category"])
    calculations = calculate_finance(finance_inputs)
    if illustrative:
        calculations = [{**item, "label": f"예시 가정 · {item['label']}",
                         "assumptions": f"{item['assumptions']} 입력 누락으로 설정값을 사용한 예시이며, 실제 업무 수치가 아닙니다."}
                        for item in calculations]

    def work(sid: str):
        staff = by_id[sid]
        if not ensure_hermes_profile(staff):
            return sid, {"error": {"code": "profile_error", "message": "Hermes 프로필이 없거나 동기화할 수 없습니다."}}
        return sid, run_hermes_with_retry(
            build_staff_report_prompt(event_text, staff, roster, classification, calculations, notes),
            f"staff-report:{sid}", sid, WORKFLOW_SETTINGS["models"]["judgment"], on_progress)

    staff_reports: dict[str, dict] = {}
    for stage in stages:
        with ThreadPoolExecutor(max_workers=len(stage)) as pool:
            stage_results = list(pool.map(work, stage))
        for sid, outcome in stage_results:
            if "value" in outcome:
                staff_reports[sid] = _to_answer(by_id[sid], outcome["value"]["markdown"])
            else:
                errors.append({"agent": sid, **outcome["error"]})

    report_ids = list(staff_reports)
    reviews: dict[str, dict] = {}
    if WORKFLOW_SETTINGS["rounds"]["review"] >= 2 and len(report_ids) > 1:
        def review(sid: str):
            return sid, run_hermes_with_retry(
                build_round2_prompt(event_text, classification["decisionQuestion"], by_id[sid], staff_reports, roster),
                f"round2:{sid}", sid, WORKFLOW_SETTINGS["models"]["review"], on_progress)

        with ThreadPoolExecutor(max_workers=len(report_ids)) as pool:
            review_results = list(pool.map(review, report_ids))
        for sid, outcome in review_results:
            if "value" in outcome:
                reviews[sid] = _to_answer(by_id[sid], outcome["value"]["markdown"])
            else:
                errors.append({"agent": sid, "phase": "round2", **outcome["error"]})
    discussion = [{"agent": sid,
                   "round1": {"position": staff_reports[sid]["headline"], "markdown": staff_reports[sid]["markdown"]},
                   "round2": {"revised_position": reviews[sid]["headline"], "markdown": reviews[sid]["markdown"]} if sid in reviews else None}
                  for sid in report_ids]

    synthesis = None
    if "comprehensive" in staff_reports:
        outcome = run_hermes_with_retry(
            build_synthesis_prompt(event_text, classification["decisionQuestion"], staff_reports, reviews, roster, calculations),
            "synthesis", "comprehensive", WORKFLOW_SETTINGS["models"]["synthesis"], on_progress)
        if "value" in outcome:
            markdown = outcome["value"]["markdown"]
            synthesis = {"markdown": markdown, **summarize_markdown(markdown)}
        else:
            errors.append({"agent": "comprehensive", "phase": "synthesis", **outcome["error"]})
    if report_ids:
        source = "partial" if errors else "hermes-copilot-live"
    else:
        source = "error" if planned else "hermes-copilot-live"
    return {"source": source, "staffReports": staff_reports, "errors": errors, "notes": progress_notes, **metadata,
            "discussion": discussion, "synthesis": synthesis, "calculations": calculations, "guardrailFlags": notes,
            "rounds": {"judgment": WORKFLOW_SETTINGS["rounds"]["judgment"], "review": WORKFLOW_SETTINGS["rounds"]["review"]}}


def _compile_answers(roster: list[dict], staff_reports: dict, discussion: list, synthesis, missing_ids: list[str], reason: str) -> str:
    """AI 총괄 매니저가 쓰지 못했을 때도 보고서 문서가 남도록, 직원 답변 원문을 그대로 모은 취합본을 만든다(AI 보고서가 아님을 명시)."""
    names = [s["name"] for s in roster if s["id"] in missing_ids]
    reviewed = [entry for entry in discussion if isinstance(entry, dict) and entry.get("round2")]
    review_blocks = "\n\n".join(
        f"### {next((s['name'] for s in roster if s['id'] == entry.get('agent')), entry.get('agent'))}\n{entry['round2'].get('markdown', '')}"
        for entry in reviewed)
    return "\n\n".join(filter(None, [
        "# 직원 답변 취합본",
        f"> AI 총괄 매니저가 보고서를 작성하지 못해 직원 답변 원문을 그대로 모았습니다. (사유: {reason})",
        f"> 미응답: {', '.join(names)}" if names else "",
        "## 직원 답변",
        _agent_markdown_blocks(roster, staff_reports) or "(응답한 직원이 없습니다)",
        f"## 상호 검토\n{review_blocks}" if reviewed else "",
        f"## Portfolio Management 대안 합성\n{synthesis['markdown']}" if isinstance(synthesis, dict) and synthesis.get("markdown") else "",
    ]))


def _normalize_reports(staff_reports: dict) -> dict:
    out = {}
    for sid in STAFF_ORDER:
        if sid not in staff_reports:
            continue
        value = staff_reports[sid]
        if isinstance(value, str):
            markdown = value
        elif isinstance(value, dict) and _is_text(value.get("markdown")):
            markdown = value["markdown"]
        else:
            value = value if isinstance(value, dict) else {}
            bullets = [f"- {item}" for item in value["bullets"]] if isinstance(value.get("bullets"), list) else []
            markdown = "\n".join(item for item in [value.get("headline"), *bullets] if item)
        out[sid] = {"markdown": str(markdown or "(내용 없음)")}
    return out


def generate_final_report(event_text: str, staff_reports: dict, use_hermes: bool = False, missing_ids: list[str] | None = None, classification: dict | None = None, unselected_ids: list[str] | None = None, discussion=None, synthesis=None, calculations=None, guardrail_flags=None, on_progress=None, incomplete_phases=None) -> dict:
    """AI 총괄 매니저가 직원 답변을 취합해 마크다운 보고서를 쓰고 HTML로 변환한다. 호출이 끝내 실패하면 취합본으로 대신한다."""
    if not use_hermes or not isinstance(staff_reports, dict):
        return {"source": "error", "report": None, "errors": [{"agent": "project_manager", "code": "invalid_input", "message": "업무 지시와 활성화된 Hermes가 필요합니다."}]}
    missing_ids, unselected_ids = missing_ids or [], unselected_ids or []
    discussion = discussion or []
    roster = load_roster()
    manager = next((s for s in roster if s["id"] == "project_manager"), roster[0])
    reports = _normalize_reports(staff_reports)
    name_of = {s["id"]: s["name"] for s in roster}
    incomplete_reasons = [
        *([f"미응답 부서: {', '.join(s['name'] for s in roster if s['id'] in missing_ids)}"] if missing_ids else []),
        *[f"{name_of.get(item['agent'], item['agent'])}: {'대안 합성' if item['phase'] == 'synthesis' else '상호 검토'} 미완료" for item in incomplete_phases or []],
    ]

    def build(markdown: str, compiled: bool = False) -> dict:
        markdown = with_request(markdown, event_text)
        return {"title": title_from_markdown(markdown), "markdown": markdown, "html": markdown_to_html(markdown),
                "compiled": compiled, "incompleteReasons": incomplete_reasons}

    def fallback(error: dict) -> dict:
        markdown = _compile_answers(roster, reports, discussion, synthesis, missing_ids, error["message"])
        return {"source": "compiled", "report": build(markdown, True), "errors": [error]}

    if not ensure_hermes_profile(manager):
        return fallback({"agent": "project_manager", "code": "profile_error", "message": "AI 총괄 매니저 프로필이 없거나 동기화할 수 없습니다."})
    outcome = run_hermes_with_retry(
        build_final_report_prompt(event_text, reports, roster, missing_ids, classification, unselected_ids,
                                  {"discussion": discussion, "synthesis": synthesis, "calculations": calculations or [],
                                   "guardrailFlags": guardrail_flags or []}),
        "final-report", manager["id"], WORKFLOW_SETTINGS["models"]["summary"], on_progress)
    if "value" in outcome:
        return {"source": "hermes-copilot-live", "report": build(outcome["value"]["markdown"]), "errors": []}
    return fallback({"agent": "project_manager", **outcome["error"]})


def work_records_dir() -> Path:
    return Path(os.environ.get("KIS_WORK_DIR") or ROOT_DIR / "work_records")


RECORD_ID = r"[0-9A-Za-z가-힣_-]{1,60}"


def safe_task_id(task_id) -> str:
    return re.sub(r"[^0-9A-Za-z가-힣_-]", "", str(task_id or ""))[:60] or f"KIS-{int(time.time() * 1000)}"


def _now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _staff_name(sid: str) -> str:
    return next((s["name"] for s in STAFF_ROSTER if s["id"] == sid), sid)


def _staff_label(sid: str) -> str:
    staff = next((s for s in STAFF_ROSTER if s["id"] == sid), None)
    return agent_label(staff) if staff else sid


def _demote(markdown) -> str:
    return re.sub(r"^(#{1,4})(\s)", r"\1##\2", str(markdown), flags=re.M)


def _record_folder(task_id) -> Path:
    folder = work_records_dir() / safe_task_id(task_id)
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def build_request_markdown(task_id, event_text: str, result: dict) -> str:
    reports = result.get("staffReports") or {}
    errors = result.get("errors") or []
    classification = result.get("classification")
    lines = [
        f"# [{safe_task_id(task_id)}] 업무 요청 및 직원 답변",
        "",
        f"- 기록 시각: {_now_iso()}",
        f"- 업무 유형: {classification['label']}" if classification else "",
        f"- 대표 결정 질문: {classification['decisionQuestion']}" if classification else "",
        f"- 답변한 직원: {', '.join(_staff_name(sid) for sid in reports) or '없음'}",
        ("- 미응답·오류: " + " / ".join(
            f"{_staff_name(e['agent']) if e.get('agent') else '서버'}{'(' + e['phase'] + ')' if e.get('phase') else ''} — {e.get('message')}"
            for e in errors)) if errors else "",
        "",
        "## 업무 요청",
        "\n".join(f"> {line}" for line in str(event_text).split("\n")),
        "",
        "## 직원 답변",
    ]
    for sid in reports:
        lines.extend([f"### {_staff_label(sid)}", _demote(reports[sid]["markdown"]), ""])
    if not reports:
        lines.extend(["(응답한 직원이 없습니다)", ""])
    reviews = [entry for entry in result.get("discussion") or [] if (entry.get("round2") or {}).get("markdown")]
    if reviews:
        lines.append("## 상호 검토")
        for entry in reviews:
            lines.extend([f"### {_staff_label(entry['agent'])}", _demote(entry["round2"]["markdown"]), ""])
    synthesis = result.get("synthesis")
    if synthesis and synthesis.get("markdown"):
        lines.extend(["## Portfolio Management 대안 합성", _demote(synthesis["markdown"]), ""])
    if result.get("calculations"):
        lines.extend(["## 참고 계산", *[f"- {c['label']}: {c['value']} (계산식: {c['formula']}; 가정: {c['assumptions']})" for c in result["calculations"]], ""])
    if result.get("guardrailFlags"):
        lines.extend(["## 참고 주의사항", *[f"- {flag}" for flag in result["guardrailFlags"]], ""])
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip() + "\n"


def save_work_record(task_id, event_text: str, result: dict) -> str:
    folder = _record_folder(task_id)
    (folder / REQUEST_FILE).write_text(build_request_markdown(task_id, event_text, result), encoding="utf-8")
    return str(folder.absolute())


def _record_summary(folder: Path) -> dict | None:
    request_path, report_path = folder / REQUEST_FILE, folder / REPORT_MD_FILE
    if not request_path.is_file() and not report_path.is_file():
        return None
    request_md = request_path.read_text(encoding="utf-8") if request_path.is_file() else ""
    report_md = report_path.read_text(encoding="utf-8") if report_path.is_file() else ""
    instruction = ""
    match = re.search(r"^## 업무 요청\n((?:>.*\n?)+)", request_md, re.M)
    if match:
        instruction = "\n".join(re.sub(r"^>\s?", "", line) for line in match.group(1).strip().splitlines()).strip()
    participants = re.search(r"^- 답변한 직원: (.+)$", request_md, re.M)
    newest = max((path.stat().st_mtime for path in (request_path, report_path) if path.is_file()))
    return {
        "id": folder.name,
        "title": title_from_markdown(report_md, "") if report_md else "",
        "instruction": instruction,
        "participants": [name.strip() for name in participants.group(1).split(",")] if participants and participants.group(1) != "없음" else [],
        "createdAt": dt.datetime.fromtimestamp(newest, dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "hasReport": bool(report_md),
        "hasDocx": (folder / REPORT_DOCX_FILE).is_file(),
        "_reportMd": report_md,
        "_requestMd": request_md,
    }


def list_work_records() -> list[dict]:
    root = work_records_dir()
    if not root.is_dir():
        return []
    records = []
    for folder in root.iterdir():
        if folder.is_dir() and re.fullmatch(RECORD_ID, folder.name):
            summary = _record_summary(folder)
            if summary:
                records.append({key: value for key, value in summary.items() if not key.startswith("_")})
    return sorted(records, key=lambda item: item["createdAt"], reverse=True)


def read_work_record(task_id: str) -> dict | None:
    if not re.fullmatch(RECORD_ID, str(task_id)):
        return None
    folder = work_records_dir() / task_id
    summary = _record_summary(folder) if folder.is_dir() else None
    if not summary:
        return None
    report_md, request_md = summary.pop("_reportMd"), summary.pop("_requestMd")
    return {**summary, "markdown": report_md, "html": markdown_to_html(report_md) if report_md else "",
            "requestMarkdown": request_md, "requestHtml": markdown_to_html(request_md) if request_md else ""}


def report_notice(report: dict) -> str:
    notes = []
    if report.get("compiled"):
        notes.append("AI 총괄 매니저 응답 실패 · 직원 답변 취합본입니다. 정식 보고서가 아닙니다.")
    if report.get("incompleteReasons"):
        notes.append("미완성 항목: " + " · ".join(report["incompleteReasons"]))
    return "\n".join(notes)


def save_final_report_files(task_id, report: dict, meta: dict | None = None) -> tuple[str, str]:
    folder = _record_folder(task_id)
    (folder / REPORT_MD_FILE).write_text(report["markdown"].strip() + "\n", encoding="utf-8")
    docx_path = folder / REPORT_DOCX_FILE
    build_docx(report["markdown"], docx_path, report_notice(report))
    return str(folder.absolute()), str(docx_path.absolute())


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

    def _progress_response(self, enabled: bool):
        if not enabled:
            return None, lambda payload: self._send_json(200, payload)
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        lock = threading.Lock()
        disconnected = False

        def write(event):
            nonlocal disconnected
            with lock:
                if disconnected:
                    return
                try:
                    self.wfile.write((json.dumps(event, ensure_ascii=False) + "\n").encode("utf-8"))
                    self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError) as exc:
                    disconnected = True
                    print(f"[kis-office] 진행 상황 연결 종료: {exc}", flush=True)

        return write, lambda payload: write({"type": "result", "data": payload})

    def _authorized(self) -> bool:
        """KIS_APP_PASSWORD가 설정되면 모든 요청에 공용 비밀번호(Basic 인증)를 요구한다. /api/health는 예외."""
        password = os.environ.get("KIS_APP_PASSWORD")
        if not password or urlparse(self.path).path == "/api/health":
            return True
        header = self.headers.get("Authorization", "")
        if header.startswith("Basic "):
            try:
                supplied = base64.b64decode(header[6:]).decode("utf-8").partition(":")[2]
                if hmac.compare_digest(supplied.encode("utf-8"), password.encode("utf-8")):
                    return True
            except (ValueError, UnicodeDecodeError):
                pass
        self.send_response(401)
        self.send_header("WWW-Authenticate", 'Basic realm="KIS AI Office", charset="UTF-8"')
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        body = "접속 비밀번호가 필요합니다.".encode("utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        return False

    def _admin_allowed(self) -> bool:
        """공용 비밀번호를 쓰는 배포 환경에서는 프롬프트 수정에 별도 관리자 비밀번호(X-Admin-Password)를 요구한다."""
        admin = os.environ.get("KIS_ADMIN_PASSWORD")
        if not admin:
            return not os.environ.get("KIS_APP_PASSWORD")
        return hmac.compare_digest(self.headers.get("X-Admin-Password", "").encode("utf-8"), admin.encode("utf-8"))

    def do_GET(self) -> None:
        if not self._authorized():
            return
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

        if pathname == "/api/records":
            self._send_json(200, {"records": list_work_records()})
            return
        record_match = re.match(r"^/api/records/([^/]+)$", pathname)
        if record_match:
            record = read_work_record(unquote(record_match.group(1)))
            if record is None:
                self._send_json(404, {"error": "not_found", "message": "저장된 업무 기록이 없습니다."})
            else:
                self._send_json(200, record)
            return

        report_match = re.match(r"^/api/report/([^/]+)\.docx$", pathname)
        if report_match:
            docx_path = work_records_dir() / safe_task_id(unquote(report_match.group(1))) / REPORT_DOCX_FILE
            if not docx_path.is_file():
                self._send_json(404, {"error": "not_found", "message": "저장된 Word 보고서가 없습니다. 서버가 재시작되면 기록이 사라질 수 있습니다."})
                return
            data = docx_path.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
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
        if not self._authorized():
            return
        parsed = urlparse(self.path)
        m = re.match(r"^/api/staff/([a-z0-9_]+)/prompt$", parsed.path or "", re.I)
        if not m:
            self._send_json(405, {"error": "method_not_allowed"})
            return
        if not self._admin_allowed():
            self._send_json(403, {"error": "admin_required", "message": "프롬프트 수정은 관리자 비밀번호가 필요합니다."})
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
        if not self._authorized():
            return
        parsed = urlparse(self.path)
        if parsed.path == "/api/extract-attachments":
            try:
                if int(self.headers.get("Content-Length", "0")) > 9 * 1024 * 1024:
                    raise AttachmentError("요청 크기가 9MB를 초과합니다.")
                body = self._read_body()
                if not isinstance(body, dict):
                    raise AttachmentError("첨부 요청은 JSON 객체여야 합니다.")
                self._send_json(200, {"attachments": extract_attachments(body.get("files"))})
            except (ValueError, UnicodeDecodeError) as exc:
                self._send_json(400, {"error": "attachment_error", "message": str(exc)})
        elif parsed.path == "/api/market-event":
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

        on_progress, finish = self._progress_response(body.get("streamProgress") is True)
        try:
            brief = generate_staff_reports(event_text, body.get("staffIds"), bool(body.get("useHermes")),
                                           body.get("financialInputs"), on_progress)
        except Exception as exc:
            if on_progress is None:
                raise
            finish({"source": "error", "errors": [{"message": f"업무 처리 오류: {exc}"}]})
            return
        task_id = str(body.get("taskId") or "KIS-LIVE")
        errors = list(brief.get("errors") or [])
        record_dir = None
        if brief.get("staffReports"):
            try:
                record_dir = save_work_record(task_id, event_text, brief)
            except OSError as exc:
                errors.append({"agent": None, "code": "record_error", "message": f"업무 기록 저장 실패: {exc}"})
        finish(
            {
                "taskId": task_id,
                "eventText": event_text,
                "source": brief["source"],
                "staffReports": brief["staffReports"],
                "errors": errors,
                "notes": brief.get("notes") or [],
                "recordDir": record_dir,
                "discussion": brief.get("discussion") or [],
                "synthesis": brief.get("synthesis"),
                "calculations": brief.get("calculations") or [],
                "guardrailFlags": brief.get("guardrailFlags") or [],
                **{key: brief[key] for key in ("classification", "workflowStages", "plannedStaffIds", "excludedStaffIds",
                                               "unselectedStaffIds", "limitExcludedStaffIds") if brief.get("classification")},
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
        staff_ids = [sid for sid in STAFF_ORDER if sid in staff_reports]
        missing_ids: list[str] = body.get("missingStaffIds") if isinstance(body.get("missingStaffIds"), list) else []
        missing_ids = [sid for sid in STAFF_ORDER if sid in missing_ids and sid not in staff_ids]
        unselected_ids: list[str] = body.get("unselectedStaffIds") if isinstance(body.get("unselectedStaffIds"), list) else []
        unselected_ids = [sid for sid in STAFF_ORDER if sid in unselected_ids and sid not in staff_ids and sid not in missing_ids]
        classification = sanitize_classification(body.get("classification")) if body.get("classification") is not None else None
        if body.get("classification") is not None and not classification:
            self._send_json(400, {"error": "invalid_classification", "message": "분류 결과가 올바르지 않습니다."})
            return
        on_progress, finish = self._progress_response(body.get("streamProgress") is True)
        phases = body.get("incompletePhases")
        try:
            result = generate_final_report(
                event_text, staff_reports, bool(body.get("useHermes")), missing_ids, classification, unselected_ids,
                body.get("discussion") if isinstance(body.get("discussion"), list) else [],
                body.get("synthesis") if isinstance(body.get("synthesis"), dict) else None,
                body.get("calculations") if isinstance(body.get("calculations"), list) else [],
                body.get("guardrailFlags") if isinstance(body.get("guardrailFlags"), list) else [],
                on_progress,
                [item for item in phases if isinstance(item, dict) and item.get("agent") in STAFF_ORDER and item.get("phase") in ("round2", "synthesis")] if isinstance(phases, list) else [])
        except Exception as exc:
            if on_progress is None:
                raise
            finish({"source": "error", "report": None, "errors": [{"agent": "project_manager", "message": f"보고서 처리 오류: {exc}"}]})
            return
        errors = list(result["errors"])
        record_dir = report_path = None
        if result["report"]:
            try:
                record_dir, report_path = save_final_report_files(task_id, result["report"], {"classification": classification})
            except OSError as exc:
                errors.append({"agent": None, "code": "record_error", "message": f"보고서 저장 실패: {exc}"})
        finish(
            {
                "taskId": task_id,
                "eventText": event_text,
                "source": result["source"],
                "report": result["report"],
                "reportPath": report_path,
                "recordDir": record_dir,
                "errors": errors,
                "discussion": [],
            },
        )


def create_server(port: int = PORT, host: str | None = None) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host or HOST, port), KisOfficeHandler)


if __name__ == "__main__":
    srv = create_server(PORT)
    print("==========================================================")
    print(f"  KIS AI 가상오피스 (Python venv): http://{HOST}:{PORT}")
    print("  에이전트: AI 총괄 매니저 · IB·PF · Portfolio Management · 홀세일 · 리테일(PB) · 리스크관리본부 · 법무지원부 · 상품부")
    print("  모델 엔진: GitHub Copilot (Hermes Provider: copilot)")
    print("  업무 기록 폴더: work_records/")
    print("==========================================================")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        srv.server_close()
