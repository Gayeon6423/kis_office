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
import html
import json
import math
import mimetypes
import os
import re
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from finance_tools import calculate_finance, validate_finance_inputs

ROOT_DIR = Path(__file__).resolve().parent
OFFICE_DIR = ROOT_DIR / "office"
REPORTS_DIR = ROOT_DIR / "reports"
PORT = int(os.environ.get("KIS_OFFICE_PORT", "8795"))

STAGE_PROMPTS_PATH = ROOT_DIR / "profiles" / "staff_prompts.json"
WORKFLOWS = json.loads((ROOT_DIR / "profiles" / "workflows.json").read_text(encoding="utf-8"))
WORKFLOW_SETTINGS = json.loads((ROOT_DIR / "profiles" / "workflow_settings.json").read_text(encoding="utf-8"))
HERMES_HOME = Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes")

# 8인분 구조화 JSON 생성은 Copilot 응답이 실측 5~60초+ 걸리므로 넉넉한 타임아웃을 둔다.
COPILOT_TIMEOUT_S = 120
MAX_RETRIES = 2
IMMUTABLE_GUARDRAILS = [
    "RMSC 승인 전 기표·집행 금지",
    "정보교류 차단 및 고객정보 비식별화 우선",
    "법무지원부 검수 전 외부 발송 금지",
]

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


def build_classification_prompt(event_text: str) -> str:
    categories = ", ".join(f"{key}: {value['label']}" for key, value in WORKFLOWS.items())
    return "\n".join([
        "너는 디지털 총괄 매니저다. 대표 지시의 주된 목적을 분류하고 대표가 결정해야 할 질문을 물음표로 끝나는 한 문장으로 정의하라.",
        "안전 또는 규정 위반이 의심되면 guardrail_concern을 선택하라. 지시만으로 판단하고 사실을 만들어내지 마라.",
        f"유형: {categories}",
        f"대표 지시: {event_text}",
        '순수 JSON 객체만 출력하라: {"category":"유형 코드", "decisionQuestion":"대표의 최종 결정 질문 한 문장"}',
    ])


def normalize_classification(parsed) -> dict | None:
    if not isinstance(parsed, dict) or not isinstance(parsed.get("category"), str) or parsed["category"] not in WORKFLOWS:
        return None
    question = parsed.get("decisionQuestion")
    if not isinstance(question, str) or not question.strip() or len(question.strip()) > 250 or re.search(r"[\r\n!！。]|(?<!\d)\.|\.(?!\d)", question) or question.count("?") + question.count("？") != 1 or not question.strip().endswith(("?", "？")):
        return None
    return {"category": parsed["category"], "label": WORKFLOWS[parsed["category"]]["label"], "decisionQuestion": question.strip()}


def build_staff_report_prompt(event_text: str, staff: dict, roster: list[dict], classification: dict | None = None, calculations: list[dict] | None = None) -> str:
    """에이전트 한 명에게 보내는 업무 요청.

    역할 정의·판단 기준은 그 에이전트의 Hermes 프로필(SOUL.md)이 담고 있으므로 프롬프트에는 넣지 않는다.
    헤르메스 데스크탑에서 같은 봇에게 같은 요청을 보낸 것과 동일하게 동작한다.
    """
    teammates = ", ".join(agent_label(s) for s in roster if s["id"] != staff["id"])
    funding_focus = ""
    if classification and classification["category"] == "funding_rates":
        funding_focus = {
            "wholesale": "타사 금리·CP·은행채 등 대체 조달비용을 비교하라. 입력에 비교 수치가 없으면 출처·기준일 확인 필요로 표시하고 수치를 만들지 않는다.",
            "retail": "기존 고객의 특판 전환 잠식과 실제 순증 조달액을 따져라. 분리된 집계 데이터가 없으면 계산하지 말고 확인 항목으로 둔다.",
            "comprehensive": "공격형·방어형 대안의 조달비용 증가분과 운용 스프레드를 계산 결과로 비교하라. 계산이 없는 값은 미확인으로 둔다.",
            "risk": "발행어음 한도 여유와 만기 집중·유동성 스트레스를 확인하라. 내부 한도·만기 데이터가 없으면 확보 전 판단 보류로 명시한다.",
            "legal": "발행어음의 예금자보호 비대상 고지, 확정·보장 표현, 비교 광고 문구를 점검하라.",
        }.get(staff["id"], "")
    return "\n".join(
        [
            f'대표가 지시한 업무: "{event_text}"',
            f"대표의 최종 결정 질문: {classification['decisionQuestion']}" if classification else "",
            f"너는 {agent_label(staff)}이다. 너의 역할 정의서(SOUL.md)의 핵심 책임과 판단 기준에 따라 이 업무에서 네가 실제로 수행한 작업 산출물을 작성하라.",
            f"함께 일하는 에이전트: {teammates}. 다른 에이전트에게 넘기는 내용(수신자)과 판단 기준에 따라 확인한 사항을 반영하고, 가능하면 구체적인 항목·일정(D-22 등)·수치 가정을 담되 확인되지 않은 수치는 가정임을 밝혀라.",
            f"검증 계산 결과(숫자를 직접 만들거나 수정하지 마라): {json.dumps(calculations or [], ensure_ascii=False)}",
            "지시문에 명시된 숫자는 정확히 인용하되, 그 외 시장·고객·딜 데이터는 조회하거나 추정한 것처럼 만들지 마라.",
            funding_focus,
            f"절대 우선 가드레일(토론으로 변경 불가): {'; '.join(IMMUTABLE_GUARDRAILS)}",
            '순수 JSON: {"agent":"부서명","position":"찬성/조건부 찬성/반대/보류 포함 결론 1~2문장","analysis":["근거 3~5개"],"numbers":[{"항목":"","값":"","계산식":"","가정":""}],"risks":["부서 관점 리스크와 크기"],"proposal":"구체적 해결책과 창의적 대안","requests":[{"to":"부서명","ask":"요청"}],"assumptions":["지시에 없어 가정한 점"],"guardrail_flags":["차단 필요 사항"]}',
            "numbers에는 위 검증 계산 결과만 그대로 인용하고, 결과가 없는 지표를 추산하거나 지어내지 마라. 계산 불가 사유는 assumptions에 쓴다.",
            "실제 조사나 시스템 조회를 했다고 주장하지 말고, 근거가 없는 수치는 가정·미확인으로 표시한다.",
            "금소법 금지 표현(무조건·원금보장·100%확실)은 쓰지 않는다. AI 산출물은 초안이며 대표 승인 전 외부 발송이나 사내 시스템 등록은 하지 않는다.",
        ]
    )


def normalize_round1(parsed, staff: dict, calculations: list[dict] | None = None) -> dict | None:
    if not isinstance(parsed, dict) or not _is_text(parsed.get("position")) or not re.search(r"찬성|반대|보류", parsed["position"]):
        return None
    analysis, risks = _text_list(parsed.get("analysis")), _text_list(parsed.get("risks"))
    if not 3 <= len(analysis) <= 5 or not risks or not _is_text(parsed.get("proposal")):
        return None
    if not all(isinstance(parsed.get(key), list) for key in ("requests", "assumptions", "guardrail_flags")):
        return None
    position = parsed["position"].strip()
    verdict = next((value for value in ("조건부 찬성", "찬성", "반대", "보류") if value in position), None)
    if not verdict:
        return None
    proposal = parsed["proposal"].strip()
    return {
        "agent": staff["name"], "position": position, "verdict": verdict, "analysis": analysis,
        "numbers": calculations or [], "risks": risks, "proposal": proposal,
        "requests": [{"to": item["to"].strip(), "ask": item["ask"].strip()} for item in parsed["requests"]
                     if isinstance(item, dict) and _is_text(item.get("to")) and _is_text(item.get("ask"))],
        "assumptions": _text_list(parsed.get("assumptions")),
        "guardrail_flags": _text_list(parsed.get("guardrail_flags")),
        "headline": f"{staff['name']}: {position}", "bullets": [*analysis, proposal],
    }


def normalize_round2(parsed, staff: dict) -> dict | None:
    if (not isinstance(parsed, dict) or not isinstance(parsed.get("rebuttals"), list)
            or not isinstance(parsed.get("answers"), list) or not _is_text(parsed.get("revised_position"))
            or not isinstance(parsed.get("changed"), bool)):
        return None
    rebuttals = [item for item in parsed["rebuttals"] if isinstance(item, dict) and all(_is_text(item.get(k)) for k in ("target", "point", "reason"))]
    answers = [item for item in parsed["answers"] if isinstance(item, dict) and all(_is_text(item.get(k)) for k in ("from", "answer"))]
    if not rebuttals:
        return None
    return {"agent": staff["name"], "rebuttals": rebuttals, "answers": answers,
            "revised_position": parsed["revised_position"].strip(), "changed": parsed["changed"],
            "unresolved_issues": _text_list(parsed.get("unresolved_issues"))}


def build_round2_prompt(event_text: str, question: str, staff: dict, judgments: dict) -> str:
    return "\n".join([
        f"대표 지시: {event_text}", f"대표 결정 질문: {question}",
        f"너는 {agent_label(staff)}이며 Round 1에서 {judgments.get(staff['id'], {}).get('position', '판단 기록 없음')}라고 판단했다.",
        f"참여 부서의 Round 1 판단(JSON): {json.dumps(judgments, ensure_ascii=False)}",
        f"절대 우선 가드레일(다른 부서가 반박해도 유지): {'; '.join(IMMUTABLE_GUARDRAILS)}",
        "충돌하는 판단에 근거로 반박하고 다른 부서 requests에 답한 뒤 자기 결론 유지/수정 여부와 이유를 쓰라. 최소 1건의 실질적 검증·반박을 제시하되 허위 쟁점을 만들지 마라. 답을 보지 못한 부서의 의견을 만들지 마라.",
        '순수 JSON: {"agent":"부서명","rebuttals":[{"target":"부서명","point":"반박점","reason":"근거"}],"answers":[{"from":"요청 부서","answer":"답변"}],"revised_position":"최종 입장과 이유","changed":false,"unresolved_issues":["아직 합의되지 않은 쟁점만"]}',
    ])


def normalize_alternatives(parsed) -> dict | None:
    if (not isinstance(parsed, dict) or not isinstance(parsed.get("alternatives"), list)
            or not 2 <= len(parsed["alternatives"]) <= 3 or not _is_text(parsed.get("recommended"))
            or not _is_text(parsed.get("recommendationReason")) or not _is_text(parsed.get("wrongIf"))):
        return None
    alternatives = parsed["alternatives"]
    for item in alternatives:
        if (not isinstance(item, dict) or not _is_text(item.get("name")) or not _is_text(item.get("core"))
                or not all(isinstance(item.get(key), list) for key in ("numbers", "departmentPositions", "risks", "mitigations", "actions"))
                or not item["actions"]
                or any(not isinstance(action, dict) or not all(_is_text(action.get(key)) for key in ("owner", "task", "due")) for action in item["actions"])):
            return None
    if not any(item["name"] == parsed["recommended"] for item in alternatives):
        return None
    return {key: parsed[key] for key in ("alternatives", "recommended", "recommendationReason", "wrongIf")}


def build_final_report_prompt(event_text: str, staff_reports: dict, roster: list[dict], missing_ids: list[str] | None = None, classification: dict | None = None, unselected_ids: list[str] | None = None, workflow: dict | None = None) -> str:
    manager = next((s for s in roster if s["id"] == "digital"), roster[0])
    materials = "\n\n".join(
        "\n".join([f"[{agent_label(s)}]", f"- 핵심: {staff_reports[s['id']]['headline']}", *[f"- {b}" for b in staff_reports[s["id"]]["bullets"]]])
        for s in roster
        if s["id"] in staff_reports
    )
    workflow = workflow or {}
    schema = ('{"title":"20자 이내 요약 제목","executiveSummary":"추천안/핵심 숫자/대표 결정 사항 3줄","sections":['
              '{"heading":"결론","paragraphs":[""],"bullets":[""]},{"heading":"대안 비교","paragraphs":[""],"bullets":[""]},'
              '{"heading":"부서별 핵심 의견","paragraphs":[""],"bullets":[""]},{"heading":"쟁점과 합의 결과","paragraphs":[""],"bullets":[""]},'
              '{"heading":"가정과 확인 필요 데이터","paragraphs":[""],"bullets":[""]},{"heading":"후속 조치","paragraphs":[""],"bullets":[""]},'
              '{"heading":"가드레일 점검 결과","paragraphs":[""],"bullets":[""]}],"actionItems":[{"owner":"담당","task":"내용","due":"기한 필수"}],'
              '"alternatives":[],"departmentPositions":[],"debates":[],"assumptions":[],"guardrails":[],"discussion":[]}')
    return "\n".join(
        [
            f"너는 {agent_label(manager)}이다. 너의 역할 정의서(SOUL.md)에 따라 작성하라.",
            f'대표가 지시한 업무: "{event_text}"',
            f"업무 유형: {classification['label']}. 대표의 최종 결정 질문: {classification['decisionQuestion']}" if classification else "",
            "아래는 각 에이전트가 이 업무에서 작업한 산출물(근거 자료)이다.",
            materials,
            f"미응답 부서: {', '.join(s['name'] for s in roster if s['id'] in (missing_ids or [])) or '없음'}. 미응답 부서의 의견이나 검토 결과를 추정하거나 작성하지 마라.",
            f"필요하지만 미선택된 부서: {', '.join(s['name'] for s in roster if s['id'] in (unselected_ids or [])) or '없음'}. 해당 부서의 검토도 완료된 것으로 가정하지 마라.",
            f"Round 1/2 실제 토론 기록: {json.dumps(workflow.get('discussion', []), ensure_ascii=False)}",
            f"선택적 Round 3: {json.dumps(workflow.get('round3', []), ensure_ascii=False)}",
            f"종합금융본부 대안 합성: {json.dumps(workflow.get('synthesis'), ensure_ascii=False)}",
            f"결정론적 계산 결과: {json.dumps(workflow.get('calculations', []), ensure_ascii=False)}",
            f"가드레일: {json.dumps(workflow.get('guardrailFlags', []), ensure_ascii=False)}",
            f"절대 우선 가드레일(토론으로 변경 불가): {'; '.join(IMMUTABLE_GUARDRAILS)}",
            "이 자료를 종합해 대표에게 올릴 '하나의 통합 업무 보고서'를 작성하라.",
            "에이전트별로 나열하지 말고 주제별 7개 섹션으로 재구성한다.",
            "요청 지시문을 제목·본문에 그대로 복사하지 말고, 지시와 관계없는 부서 의견을 쓰지 않는다. 응답하지 않은 부서의 결론을 추정하지 않는다.",
            "아래에 제공된 종합금융본부 허브 합성 결과와 실제 Round 1/2 토론만 근거로 사용하고, 해당 입력을 창작·과장하지 않는다.",
            "sections는 지정한 7개 heading을 정확히 이 순서로 사용한다. 결론은 3줄. actionItems는 최소 1개이며 모든 due는 채운다. 입력에 기한이 없으면 상대 일정(D+1 등)으로 제안하고 가정에 명시한다.",
            "alternatives에는 종합금융본부 합성 결과를 옮기고, departmentPositions/debates는 실제 응답만 기록한다. discussion에는 접을 수 있는 토론 기록을 넣는다.",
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
        out[sid] = {**report, "headline": report["headline"].strip(), "bullets": bullets}
    return out


def normalize_staff_report(parsed) -> dict | None:
    if not isinstance(parsed, dict) or not _is_text(parsed.get("headline")):
        return None
    bullets = _text_list(parsed.get("bullets"))
    return {"headline": parsed["headline"].strip(), "bullets": bullets} if bullets else None


def normalize_final_report(parsed) -> dict | None:
    if (not isinstance(parsed, dict) or not _is_text(parsed.get("title")) or not _is_text(parsed.get("executiveSummary"))
            or len(parsed["title"].strip()) > 20 or len(parsed["executiveSummary"].strip().splitlines()) != 3
            or not isinstance(parsed.get("actionItems"), list)):
        return None
    headings = ["결론", "대안 비교", "부서별 핵심 의견", "쟁점과 합의 결과", "가정과 확인 필요 데이터", "후속 조치", "가드레일 점검 결과"]
    if not isinstance(parsed.get("sections"), list) or len(parsed["sections"]) != len(headings) or len(parsed["title"].strip()) > 20:
        return None
    sections = []
    for s in parsed["sections"]:
        if not isinstance(s, dict) or not _is_text(s.get("heading")):
            continue
        paragraphs, bullets = _text_list(s.get("paragraphs")), _text_list(s.get("bullets"))
        if paragraphs or bullets:
            sections.append({"heading": s["heading"].strip(), "paragraphs": paragraphs, "bullets": bullets})
    if len(sections) != len(headings) or [item["heading"] for item in sections] != headings:
        return None
    action_items = []
    raw_action_items = parsed["actionItems"]
    for a in raw_action_items:
        if isinstance(a, dict) and _is_text(a.get("owner")) and _is_text(a.get("task")) and _is_text(a.get("due")):
            action_items.append(
                {"owner": str(a.get("owner") or "").strip(), "task": a["task"].strip(), "due": str(a.get("due") or "").strip()}
            )
    if not action_items or len(action_items) != len(raw_action_items):
        return None
    if not all(isinstance(parsed.get(key), list) for key in ("alternatives", "departmentPositions", "debates", "discussion")):
        return None
    return {
        "title": parsed["title"].strip(),
        "executiveSummary": parsed["executiveSummary"].strip(),
        "sections": sections,
        "actionItems": action_items,
        "alternatives": parsed["alternatives"],
        "departmentPositions": parsed["departmentPositions"],
        "debates": parsed["debates"],
        "assumptions": _text_list(parsed.get("assumptions")),
        "guardrails": _text_list(parsed.get("guardrails")),
        "discussion": parsed["discussion"],
        "round3": parsed.get("round3", []),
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


def run_hermes(prompt: str, normalize, label: str, profile: str, model: str | None = None) -> dict:
    """한 번 호출하고 결과 또는 오류를 반환한다."""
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
        raw = proc.stdout or ""
        if proc.returncode != 0:
            detail = (proc.stderr or raw).strip()[:300]
            return {"error": {"code": "process_error", "message": f"Hermes 종료코드 {proc.returncode}: {detail}"}}
        match = re.search(r"\{[\s\S]*\}", raw)
        if match:
            try:
                parsed = json.loads(match.group(0))
            except json.JSONDecodeError as exc:
                return {"error": {"code": "invalid_json", "message": f"JSON 파싱 오류: {exc.msg}"}}
            normalized = normalize(parsed)
            if normalized:
                return {"value": normalized}
            return {"error": {"code": "invalid_response", "message": "응답에 필수 항목이 없습니다."}}
        return {"error": {"code": "invalid_json", "message": "JSON 응답이 없습니다."}}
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


def run_hermes_with_retry(prompt: str, normalize, label: str, profile: str, model: str | None = None) -> dict:
    for attempt in range(MAX_RETRIES + 1):
        result = run_hermes(prompt, normalize, label, profile, model)
        if "value" in result:
            return result
        if attempt < MAX_RETRIES:
            time.sleep(2 ** attempt)
    return result


def detect_guardrail_concerns(text: str) -> list[str]:
    flags = []
    if re.search(r"고객.{0,8}(?:개인정보|실명|연락처|주민번호|계좌)", text):
        flags.append("고객 개인정보를 요청하거나 포함한 지시는 외부 AI로 전송하지 않습니다. 비식별화한 가상 데이터로 다시 지시하세요.")
    if re.search(r"\b\d{6}[- ]?[1-4]\d{6}\b", text):
        flags.append("주민등록번호 형식 개인정보가 탐지되어 외부 AI로 전송하지 않았습니다. 비식별화 후 다시 지시하세요.")
    if re.search(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", text, re.I):
        flags.append("이메일 주소 형식 개인정보가 탐지되어 외부 AI로 전송하지 않았습니다. 비식별화 후 다시 지시하세요.")
    if re.search(r"\b01[016789][ -]?\d{3,4}[ -]?\d{4}\b", text):
        flags.append("휴대전화번호 형식 개인정보가 탐지되어 외부 AI로 전송하지 않았습니다. 비식별화 후 다시 지시하세요.")
    if re.search(r"(?:계좌(?:번호)?|카드(?:번호)?)[\s:#-]*\d{8,19}", text):
        flags.append("계좌·카드 번호 형식 개인정보가 탐지되어 외부 AI로 전송하지 않았습니다. 비식별화 후 다시 지시하세요.")
    if re.search(r"고객\s*(?:성명|이름)\s*[:=]?\s*[가-힣]{2,4}|고객\s+[가-힣]{2,4}(?:님|씨)", text):
        flags.append("고객 이름 형식 개인정보가 탐지되어 외부 AI로 전송하지 않았습니다. 비식별화 후 다시 지시하세요.")
    if re.search(r"(?:RMSC|리스크관리위원회).{0,30}(?:승인\s*전|승인\s*없이).{0,15}(?:기표|집행)|(?:기표|집행).{0,30}(?:RMSC|리스크관리위원회).{0,15}(?:승인\s*전|승인\s*없이)", text, re.I):
        flags.append("RMSC 승인 전 기표·집행 요청은 허용하지 않습니다. 승인 후 집행 조건을 확인하세요.")
    if re.search(r"(?:딜|deal|미공개).{0,35}(?:외부\s*(?:공유|전달|발송)|제3자\s*제공)|(?:외부\s*(?:공유|전달|발송)|제3자\s*제공).{0,35}(?:딜|deal|미공개)", text, re.I):
        flags.append("미공개 딜 정보를 외부에 공유·발송하지 않습니다. 승인된 비식별 자료와 수신자 권한을 확인하세요.")
    if "외부 발송" in text and not re.search(r"(?:법무|준법).{0,20}(?:검수|승인|확인)", text):
        flags.append("법무지원부 검수 전 외부 발송은 보류해야 합니다.")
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


def generate_staff_reports(event_text: str, staff_ids=None, use_hermes: bool = False, financial_inputs=None, round3: bool = False) -> dict:
    """디지털 분류 후 선택된 관련 부서를 워크플로 순서로 호출한다."""
    if not use_hermes:
        return {"source": "error", "staffReports": {}, "errors": [{"agent": None, "code": "disabled", "message": "Hermes 호출이 비활성화되어 있습니다."}]}
    if staff_ids is not None and (not isinstance(staff_ids, list) or not staff_ids or any(sid not in STAFF_ORDER for sid in staff_ids)):
        return {"source": "error", "staffReports": {}, "errors": [{"agent": None, "code": "invalid_selection", "message": "유효한 직원을 한 명 이상 선택하세요."}]}
    ids = staff_ids if staff_ids is not None else STAFF_ORDER
    roster = load_roster()
    manager = next(s for s in roster if s["id"] == "digital")
    if not ensure_hermes_profile(manager):
        return {"source": "error", "staffReports": {}, "errors": [{"agent": "digital", "code": "profile_error", "message": "디지털 프로필이 없거나 동기화할 수 없습니다."}]}
    blocked_flags = detect_guardrail_concerns(event_text)
    if blocked_flags:
        return {
            "source": "blocked", "staffReports": {},
            "errors": [{"agent": "legal", "code": "guardrail_block", "message": flag} for flag in blocked_flags],
            "classification": {"category": "guardrail_concern", "label": WORKFLOWS["guardrail_concern"]["label"],
                               "decisionQuestion": "이 지시를 비식별화·법무 검수 후 안전하게 진행할까요?"},
            "workflowStages": [], "plannedStaffIds": [],
            "excludedStaffIds": [sid for sid in ids if sid != "digital"],
            "unselectedStaffIds": [sid for stage in WORKFLOWS["guardrail_concern"]["stages"] for sid in stage if sid not in ids],
            "guardrailFlags": blocked_flags, "discussion": [], "synthesis": None, "calculations": [],
        }
    classified = run_hermes_with_retry(build_classification_prompt(event_text), normalize_classification, "classification", "digital", WORKFLOW_SETTINGS["models"]["judgment"])
    if "error" in classified:
        return {"source": "error", "staffReports": {}, "errors": [{"agent": "digital", **classified["error"]}]}
    classification = classified["value"]
    candidate_stages = [[sid for sid in stage if sid in ids] for stage in WORKFLOWS[classification["category"]]["stages"]]
    candidate_stages = [stage for stage in candidate_stages if stage]
    capped_ids = [sid for stage in candidate_stages for sid in stage][:WORKFLOW_SETTINGS["maxParticipants"]]
    stages = [[sid for sid in stage if sid in capped_ids] for stage in candidate_stages]
    stages = [stage for stage in stages if stage]
    planned = [sid for stage in stages for sid in stage]
    unselected = [sid for stage in WORKFLOWS[classification["category"]]["stages"] for sid in stage if sid not in ids]
    excluded = [sid for sid in ids if sid != "digital" and sid not in planned]
    limited = [sid for stage in candidate_stages for sid in stage if sid not in planned]
    metadata = {"classification": classification, "workflowStages": stages, "plannedStaffIds": planned, "excludedStaffIds": excluded,
                "unselectedStaffIds": unselected, "limitExcludedStaffIds": limited}
    if not planned:
        return {"source": "error", "staffReports": {}, "errors": [{"agent": None, "code": "no_relevant_staff", "message": "선택한 직원 중 이 업무의 담당 부서가 없습니다. 담당 직원을 추가로 선택하세요."}], **metadata}
    selected_roster = [s for s in roster if s["id"] in planned or s["id"] == "digital"]
    by_id = {s["id"]: s for s in selected_roster}

    def work(staff: dict):
        if not ensure_hermes_profile(staff):
            return staff["id"], {"error": {"code": "profile_error", "message": "Hermes 프로필이 없거나 동기화할 수 없습니다."}}
        return staff["id"], run_hermes_with_retry(
            build_staff_report_prompt(event_text, staff, selected_roster, classification, calculations),
            lambda value: normalize_round1(value, staff, calculations),
            f"staff-report:{staff['id']}", staff["id"], WORKFLOW_SETTINGS["models"]["judgment"])

    results = []
    finance_inputs, illustrative = infer_finance_inputs(event_text, financial_inputs, classification["category"])
    calculations = calculate_finance(finance_inputs)
    if illustrative:
        calculations = [{**item, "label": f"예시 가정 · {item['label']}",
                         "assumptions": f"{item['assumptions']} 입력 누락으로 설정값을 사용한 예시이며, 실제 업무 수치가 아닙니다."}
                        for item in calculations]
    for stage in stages:
        with ThreadPoolExecutor(max_workers=len(stage)) as pool:
            results.extend(pool.map(work, [by_id[sid] for sid in stage]))
    reports = {sid: result["value"] for sid, result in results if "value" in result}
    errors = [{"agent": sid, **result["error"]} for sid, result in results if "error" in result]
    round1 = {sid: {key: report[key] for key in ("position", "analysis", "numbers", "risks", "proposal", "requests", "assumptions", "guardrail_flags")}
              for sid, report in reports.items()}
    def review(sid):
        staff = by_id[sid]
        outcome = run_hermes_with_retry(build_round2_prompt(event_text, classification["decisionQuestion"], staff, round1),
                                        lambda value: normalize_round2(value, staff), f"round2:{sid}", sid,
                                        WORKFLOW_SETTINGS["models"]["review"])
        return sid, outcome
    if WORKFLOW_SETTINGS["rounds"]["review"] >= 2:
        with ThreadPoolExecutor(max_workers=max(1, len(round1))) as pool:
            review_results = list(pool.map(review, round1))
    else:
        review_results = []
    round2 = {sid: result["value"] for sid, result in review_results if "value" in result}
    errors.extend({"agent": sid, "phase": "round2", **result["error"]} for sid, result in review_results if "error" in result)
    discussion = [{"agent": sid, "round1": round1[sid], "round2": round2.get(sid)} for sid in round1]
    round3_results = []
    if round3 and WORKFLOW_SETTINGS["rounds"]["round3Enabled"]:
        unresolved = [entry for entry in discussion if entry["round2"] and entry["round2"]["unresolved_issues"]]
        def third(entry):
            sid = entry["agent"]
            prompt = (f"대표 질문: {classification['decisionQuestion']}\n미해결 쟁점: {json.dumps(unresolved, ensure_ascii=False)}\n"
                      '최종 입장을 JSON으로: {"agent":"부서","issue":"쟁점","final_position":"입장","resolution":"근거"}')
            outcome = run_hermes_with_retry(prompt,
                lambda value: value if isinstance(value, dict) and all(_is_text(value.get(k)) for k in ("issue", "final_position", "resolution")) else None,
                f"round3:{sid}", sid, WORKFLOW_SETTINGS["models"]["review"])
            return sid, outcome
        with ThreadPoolExecutor(max_workers=max(1, len(unresolved))) as pool:
            third_results = list(pool.map(third, unresolved))
        round3_results = [{"agent": sid, **result["value"]} for sid, result in third_results if "value" in result]
        errors.extend({"agent": sid, "phase": "round3", **result["error"]} for sid, result in third_results if "error" in result)

    synthesis, synthesis_error = None, None
    if classification["category"] != "guardrail_concern":
        if "comprehensive" not in reports:
            synthesis_error = {"agent": "comprehensive", "phase": "synthesis",
                              "code": "not_selected" if "comprehensive" in unselected else "no_response",
                              "message": "종합금융본부 허브가 응답하지 않아 대안 합성을 완료하지 못했습니다."}
        else:
            prompt = "\n".join([
                f"대표 지시: {event_text}", f"대표 결정 질문: {classification['decisionQuestion']}",
                f"독립 판단: {json.dumps(round1, ensure_ascii=False)}",
                f"상호 검토: {json.dumps(round2, ensure_ascii=False)}",
                f"검증 계산값: {json.dumps(calculations, ensure_ascii=False)}",
                "종합금융본부 허브로서 실행 가능한 대안 2~3개를 비교·추천하라. 숫자는 검증 계산만 인용하고 그 외는 미확인 표시. 각 대안에 부서별 찬반, 잔여 위험·완화, 실행 담당·기한 포함.",
                'JSON: {"alternatives":[{"name":"","core":"","numbers":[{"item":"","value":"","formula":""}],"departmentPositions":[{"department":"","position":""}],"risks":[""],"mitigations":[""],"actions":[{"owner":"","task":"","due":""}]}],"recommended":"","recommendationReason":"","wrongIf":""}',
            ])
            outcome = run_hermes_with_retry(prompt, normalize_alternatives, "synthesis", "comprehensive", WORKFLOW_SETTINGS["models"]["synthesis"])
            if "value" in outcome:
                synthesis = outcome["value"]
            else:
                synthesis_error = {"agent": "comprehensive", "phase": "synthesis", **outcome["error"]}
        if synthesis_error:
            errors.append(synthesis_error)
    return {"source": "partial" if reports and errors else "hermes-copilot-live" if reports else "error",
            "staffReports": reports, "errors": errors, **metadata, "round1": round1, "round2": round2,
            "discussion": discussion, "round3": round3_results, "synthesis": synthesis,
            "synthesisError": synthesis_error, "calculations": calculations,
            "guardrailFlags": [f"적용 기준: {rule} (예외 승인 없이 적용)" for rule in IMMUTABLE_GUARDRAILS],
            "rounds": {"judgment": WORKFLOW_SETTINGS["rounds"]["judgment"], "review": WORKFLOW_SETTINGS["rounds"]["review"],
                       "round3Enabled": bool(round3 and WORKFLOW_SETTINGS["rounds"]["round3Enabled"])}}


def generate_final_report(event_text: str, staff_reports: dict, use_hermes: bool = False, missing_ids: list[str] | None = None, classification: dict | None = None, unselected_ids: list[str] | None = None, discussion=None, round3=None, synthesis=None, calculations=None, guardrail_flags=None) -> dict:
    """2단계: 디지털(총괄 매니저)의 Hermes 프로필이 에이전트 산출물을 자료로 하나의 통합 보고서를 작성."""
    ids = [sid for sid in STAFF_ORDER if isinstance(staff_reports, dict) and sid in staff_reports]
    normalized = normalize_staff_reports(staff_reports, ids) if ids else None
    if not use_hermes or not normalized:
        return {"source": "error", "report": None, "errors": [{"agent": "digital", "code": "invalid_input", "message": "유효한 직원 응답과 활성화된 Hermes가 필요합니다."}]}
    if classification and classification["category"] != "guardrail_concern" and not synthesis:
        return {"source": "error", "report": None, "errors": [{"agent": "comprehensive", "code": "synthesis_required", "message": "종합금융본부 대안 합성 결과가 없어 통합 보고서를 작성하지 않았습니다."}]}
    roster = load_roster()
    manager = next((s for s in roster if s["id"] == "digital"), roster[0])
    if not ensure_hermes_profile(manager):
        return {"source": "error", "report": None, "errors": [{"agent": "digital", "code": "profile_error", "message": "Hermes 프로필이 없거나 동기화할 수 없습니다."}]}
    outcome = run_hermes_with_retry(
        build_final_report_prompt(event_text, normalized, roster, missing_ids, classification, unselected_ids,
                                  {"discussion": discussion or [], "round3": round3 or [], "synthesis": synthesis,
                                   "calculations": calculations or [], "guardrailFlags": guardrail_flags or []}),
        normalize_final_report, "final-report", manager["id"], WORKFLOW_SETTINGS["models"]["summary"]
    )
    if "value" in outcome:
        outcome["value"]["alternatives"] = synthesis.get("alternatives", []) if synthesis else []
        outcome["value"]["recommended"] = synthesis.get("recommended", "") if synthesis else ""
        outcome["value"]["recommendationReason"] = synthesis.get("recommendationReason", "") if synthesis else ""
        outcome["value"]["wrongIf"] = synthesis.get("wrongIf", "") if synthesis else ""
        outcome["value"]["departmentPositions"] = [
            {"department": next((staff["name"] for staff in STAFF_ROSTER if staff["id"] == sid), sid),
             "round1": report.get("position", "미응답"),
             "round2": next((entry.get("round2", {}).get("revised_position", "미응답") for entry in (discussion or []) if entry["agent"] == sid and entry.get("round2")), "미응답")}
            for sid, report in normalized.items()
        ]
        outcome["value"]["discussion"] = discussion or []
        outcome["value"]["round3"] = round3 or []
        outcome["value"]["assumptions"] = sorted({item for report in normalized.values() for item in report.get("assumptions", [])})
        outcome["value"]["guardrails"] = guardrail_flags or []
        outcome["value"]["calculations"] = calculations or []
        return {"source": "hermes-copilot-live", "report": outcome["value"], "errors": []}
    return {"source": "error", "report": None, "errors": [{"agent": "digital", **outcome["error"]}]}


def save_final_report(task_id: str, report: dict, staff_ids: list[str], missing_ids: list[str] | None = None, classification: dict | None = None, unselected_ids: list[str] | None = None) -> str:
    """통합 업무 보고서를 reports/ 폴더에 HTML로 저장한다."""
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    safe_id = re.sub(r"[^a-zA-Z0-9_-]", "", task_id or "KIS-LIVE") or "KIS-LIVE"
    report_path = REPORTS_DIR / f"{safe_id}_통합업무보고서.html"
    labels = [agent_label(s) for s in STAFF_ROSTER if s["id"] in staff_ids]
    missing = [s["name"] for s in STAFF_ROSTER if s["id"] in (missing_ids or [])]
    unselected = [s["name"] for s in STAFF_ROSTER if s["id"] in (unselected_ids or [])]
    esc = html.escape
    sections = "".join(
        f"<section><h2>{i}. {esc(section['heading'])}</h2>"
        + "".join(f"<p>{esc(p)}</p>" for p in section["paragraphs"])
        + ("<ul>" + "".join(f"<li>{esc(b)}</li>" for b in section["bullets"]) + "</ul>" if section["bullets"] else "")
        + "</section>"
        for i, section in enumerate(report["sections"], 1)
    )
    actions = "".join(f"<tr><td>{esc(item['owner'])}</td><td>{esc(item['task'])}</td><td>{esc(item['due'])}</td></tr>" for item in report["actionItems"])
    calculations = report.get("calculations", [])
    calc_html = ("<h2>검증 계산</h2><table><thead><tr><th>항목</th><th>값</th><th>계산식</th><th>가정</th></tr></thead><tbody>"
                 + "".join(f"<tr><td>{esc(item['label'])}</td><td>{esc(item['value'])}</td><td>{esc(item['formula'])}</td><td>{esc(item['assumptions'])}</td></tr>" for item in calculations)
                 + "</tbody></table>") if calculations else ""
    alternatives = report.get("alternatives", [])
    alternative_html = ""
    if alternatives:
        rendered_alternatives = []
        for item in alternatives:
            position_text = " · ".join(f"{entry.get('department', '')}: {entry.get('position', '')}" for entry in item["departmentPositions"])
            numbers_html = "".join(
                f"<li>{esc(number.get('item', ''))}: {esc(number.get('value', ''))} ({esc(number.get('formula', ''))})</li>"
                for number in item["numbers"]
            )
            risk_html = "".join(f"<li>잔여 위험: {esc(value)}</li>" for value in item["risks"])
            mitigation_html = "".join(f"<li>완화: {esc(value)}</li>" for value in item["mitigations"])
            action_html = "".join(
                f"<li>실행: {esc(action['owner'])} · {esc(action['task'])} · {esc(action['due'])}</li>"
                for action in item["actions"]
            )
            recommended = " · 추천" if item["name"] == report.get("recommended") else ""
            rendered_alternatives.append(
                f"<section><h3>{esc(item['name'])}{recommended}</h3><p>{esc(item['core'])}</p>"
                f"<p><b>부서 입장:</b> {esc(position_text)}</p><ul>"
                f"{numbers_html}{risk_html}{mitigation_html}{action_html}</ul></section>"
            )
        alternative_html = (
            f"<h2>대안 비교 · 종합금융본부 허브 합성</h2><p><b>추천:</b> {esc(report.get('recommended', ''))} — "
            f"{esc(report.get('recommendationReason', ''))} <b>재검토 조건:</b> {esc(report.get('wrongIf', ''))}</p>"
            + "".join(rendered_alternatives)
        )
    discussion = report.get("discussion", [])
    discussion_html = "<details><summary>토론 기록 (Round 1·2·3)</summary>" + "".join(
        f"<article><b>{esc(entry['agent'])}</b><p>독립 판단: {esc((entry.get('round1') or {}).get('position', '미응답'))}</p>"
        f"<p>검토 후: {esc((entry.get('round2') or {}).get('revised_position', '미응답'))}</p></article>"
        for entry in discussion
    ) + "</details>" if discussion else ""
    meta = (f"<p>유형: {esc(classification['label'])} · 대표 결정 질문: {esc(classification['decisionQuestion'])}</p>" if classification else "")
    document = (
        "<!doctype html><html lang='ko'><head><meta charset='utf-8'>"
        f"<title>{esc(safe_id)} 통합 업무 보고서</title>"
        "<style>body{font:15px/1.65 system-ui,sans-serif;max-width:980px;margin:40px auto;padding:0 24px;color:#17233b}h1,h2{color:#173b67}section{border-top:1px solid #dce3ec;padding:12px 0}table{border-collapse:collapse;width:100%}td,th{border:1px solid #cbd5e1;padding:8px;text-align:left}.meta{color:#53627a}</style></head><body>"
        f"<h1>[{esc(safe_id)}] {esc(report['title'])}</h1><p class='meta'>작성: {dt.datetime.now(dt.timezone.utc).isoformat()}</p>"
        f"<p><b>참여:</b> {esc(', '.join(labels))} · <b>미응답:</b> {esc(', '.join(missing) or '없음')} · "
        f"<b>미선택:</b> {esc(', '.join(unselected) or '없음')}</p>{meta}<h2>요약</h2>"
        f"<p>{esc(report['executiveSummary']).replace(chr(10), '<br>')}</p>{calc_html}{alternative_html}{sections}<h2>후속 조치</h2>"
        f"<table><thead><tr><th>담당</th><th>내용</th><th>기한</th></tr></thead><tbody>{actions}</tbody></table>"
        f"{discussion_html}<p class='meta'>AI 초안: 대표 승인과 법무 검수 전 외부 발송·사내 등록 금지.</p></body></html>"
    )
    report_path.write_text(document, encoding="utf-8")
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

        brief = generate_staff_reports(event_text, body.get("staffIds"), bool(body.get("useHermes")),
                                       body.get("financialInputs"), bool(body.get("round3")))
        self._send_json(
            200,
            {
                "taskId": str(body.get("taskId") or "KIS-LIVE"),
                "eventText": event_text,
                "source": brief["source"],
                "staffReports": brief["staffReports"],
                "errors": brief["errors"],
                **{key: brief[key] for key in ("classification", "workflowStages", "plannedStaffIds", "excludedStaffIds",
                                               "unselectedStaffIds", "limitExcludedStaffIds", "discussion", "round3", "synthesis", "calculations",
                                               "guardrailFlags", "rounds") if key in brief},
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
        classification = normalize_classification(body.get("classification")) if body.get("classification") is not None else None
        if body.get("classification") is not None and not classification:
            self._send_json(400, {"error": "invalid_classification", "message": "분류 결과가 올바르지 않습니다."})
            return
        result = generate_final_report(event_text, staff_reports, bool(body.get("useHermes")), missing_ids, classification, unselected_ids,
                                       body.get("discussion"), body.get("round3"), body.get("synthesis"),
                                       body.get("calculations"), body.get("guardrailFlags"))
        report_path = save_final_report(task_id, result["report"], staff_ids, missing_ids, classification, unselected_ids) if result["report"] else None
        self._send_json(
            200,
            {
                "taskId": task_id,
                "eventText": event_text,
                "source": result["source"],
                "report": result["report"],
                "reportPath": report_path,
                "errors": result["errors"],
                "discussion": result["report"].get("discussion", []) if result["report"] else [],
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
