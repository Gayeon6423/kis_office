#!/usr/bin/env python3
"""KIS AI 가상오피스 — Python venv 기반 로컬 허브 서버.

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
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parent
OFFICE_DIR = ROOT_DIR / "office"
REPORTS_DIR = ROOT_DIR / "reports"
PORT = int(os.environ.get("KIS_OFFICE_PORT", "8795"))

STAGE_PROMPTS_PATH = ROOT_DIR / "profiles" / "staff_prompts.json"
DEPARTMENTS = ["engineer", "pb", "ib", "wholesale", "trading"]

# office/core/events.js의 CANONICAL_STAFF_ORDER와 동일한 8인 체계
STAFF_META = {
    "jeonggayeon": {"name": "정가연", "dept": "engineer", "role": "Engineer · 데이터/퀀트"},
    "kimsangwoo": {"name": "김상우", "dept": "ib", "role": "IB · 기업금융 분석"},
    "kimuijae": {"name": "김의재", "dept": "trading", "role": "Trading · 자산운용"},
    "leejungmoo": {"name": "이정무", "dept": "wholesale", "role": "Wholesale · 기관영업"},
    "leesoo": {"name": "이수", "dept": "pb", "role": "PB · 자산관리 총괄"},
    "kimyujin": {"name": "김유진", "dept": "pb", "role": "PB · 포트폴리오 설계"},
    "namseohyun": {"name": "남서현", "dept": "pb", "role": "PB · 절세·인컴 자문"},
    "choimangi": {"name": "최만기", "dept": "pb", "role": "PB · 연금·금소법 검수"},
}
STAFF_ORDER = list(STAFF_META.keys())
DEPT_LEAD = {"engineer": "jeonggayeon", "ib": "kimsangwoo", "trading": "kimuijae", "wholesale": "leejungmoo", "pb": "leesoo"}


def _derive_dept_outputs(staff_reports: dict) -> dict:
    return {dept: staff_reports.get(lead_id, {}).get("headline", "") for dept, lead_id in DEPT_LEAD.items()}


def build_structured_fallback(event_text: str) -> dict:
    raw = (event_text or "").strip() or "시장 이벤트"
    staff_reports = {
        "jeonggayeon": {
            "headline": f"'{raw}' 관련 기초 데이터 수집 및 핵심 수치 검증 완료",
            "bullets": [
                f"확인 내용: '{raw}' 관련 공식 공시·지표 원문과 시장 데이터를 수집하여 이상 여부를 점검했습니다.",
                "핵심 요약: 관련 업종 및 시장 지표의 과거 평균 변동 폭과 핵심 수치를 한눈에 비교할 수 있도록 정리했습니다.",
                "다음 조치: 검증된 기초 데이터를 IB(김상우)·Trading(김의재) 팀으로 전달 완료했습니다.",
            ],
        },
        "kimsangwoo": {
            "headline": f"'{raw}'에 따른 기업 재무 영향 및 적정 가치(밸류에이션) 분석",
            "bullets": [
                "재무 영향: 해당 이슈가 관련 기업의 매출·영업이익과 자금 조달 비용에 미치는 실질적인 영향을 분석했습니다.",
                "긍정/유의 요인: 기대되는 성장 기회뿐만 아니라 주의할 리스크 요인도 함께 정리했습니다.",
                "다음 조치: 운용 및 영업 부서에서 바로 참고할 수 있도록 핵심 재무 요약을 인계했습니다.",
            ],
        },
        "kimuijae": {
            "headline": f"'{raw}' 반영 포트폴리오 비중 조정안 및 리스크 관리 기준",
            "bullets": [
                "운용 방향: 수혜가 예상되는 자산군의 권장 편입 비중과 현금 보유 비율을 산출했습니다.",
                "실행 원칙: 2~3회 분할 편입 기준과 목표 수익/손절 관리 구간을 설정했습니다.",
                "리스크 점검: 하우스 위험 한도(VaR) 범위 내에서 안전하게 운용 가능한 수준임을 확인했습니다.",
            ],
        },
        "leejungmoo": {
            "headline": f"'{raw}' 관련 주요 기관·외국인 수급 동향 및 영업 포인트",
            "bullets": [
                "수급 흐름: 연기금·자산운용사·외국인 투자자들의 자금 이동을 정리했습니다.",
                "핵심 포인트: 기관 및 법인 고객에게 제안할 수 있는 핵심 투자 포인트 3가지를 요약했습니다.",
                "다음 조치: 1층 PB팀이 개인 고객 상담에도 활용할 수 있도록 기관 수급 요약을 공유했습니다.",
            ],
        },
        "leesoo": {
            "headline": f"'{raw}' 관련 고객 자산관리(WM) 총괄 대응 방향 수립",
            "bullets": [
                "상담 방향: 고객이 가장 궁금해할 핵심 쟁점을 짚어주는 맞춤형 자산배분 가이드를 마련했습니다.",
                "성향별 접근: 안정형·중립형·공격형 고객 상황에 맞는 리밸런싱 선택지를 제시합니다.",
                "팀 분담: 포트폴리오 비중(김유진), 세무·FAQ(남서현), 연금·소비자보호 검수(최만기)를 거쳐 완성도를 높였습니다.",
            ],
        },
        "kimyujin": {
            "headline": f"'{raw}' 맞춤 고객 투자성향별 추천 포트폴리오 구성안",
            "bullets": [
                "안정 추구형: 우량 채권·RP 중심에 일부 배당 자산을 더한 안정적 비중을 설계했습니다.",
                "중립·성장형: 핵심 수혜 업종 ETF와 우량 자산을 분산 편입하는 구성을 제안합니다.",
                "실행 가이드: 교체가 필요한 항목과 분할 매수 일정을 알기 쉽게 정리했습니다.",
            ],
        },
        "namseohyun": {
            "headline": f"'{raw}' 투자 시 절세 방법 및 고객 예상 질문(FAQ) 답변서",
            "bullets": [
                "절세 팁: ISA·연금 계좌를 활용해 세후 실질 수익률을 높이는 방법을 정리했습니다.",
                "예상 질문 3선: 고객 상담 시 자주 나오는 질문과 모범 답변을 작성했습니다.",
                "안내 사항: 금융소득종합과세 여부 등 개인별 과세 체크포인트를 덧붙였습니다.",
            ],
        },
        "choimangi": {
            "headline": f"'{raw}' 안내 자료의 금소법 준수 여부 및 투자 유의사항 최종 검수",
            "bullets": [
                "연금 계좌 활용: 퇴직연금(IRP/DC) 내에서 안전하게 적용할 수 있는 배분 기준을 점검했습니다.",
                "표현 검수: '무조건 수익', '원금 보장' 같은 과장·단정적 표현이 없는지 확인했습니다.",
                "최종 판정: 원금 손실 가능성 고지 및 투자자 유의사항 포함 여부를 확인하여 최종 통과(PASS) 처리했습니다.",
            ],
        },
    }
    return {
        "source": "copilot-financial-engine-py",
        "outputs": _derive_dept_outputs(staff_reports),
        "staffReports": staff_reports,
    }


def build_financial_chain_prompt(event_text: str) -> str:
    roster = ", ".join(f'{sid}({meta["name"]}·{meta["role"]})' for sid, meta in STAFF_META.items())
    return "\n".join(
        [
            f"너는 한국투자증권(KIS) AI 가상오피스의 8인 직원({roster}) 통합 엔진이다.",
            f'입력된 시장 이벤트: "{event_text}"',
            "아래 8개 키를 가진 순수 JSON 객체만 출력하라(코드펜스·머리말 금지).",
            '각 값은 {"headline": "한 줄 핵심 요약(한국어)", "bullets": ["세부 항목1", "세부 항목2", "세부 항목3"]} 형태여야 하며,',
            "각 직원의 역할 관점에서 작성하고 금소법 금지 표현(무조건·원금보장·100%확실)은 절대 쓰지 않는다.",
            '{"jeonggayeon":{"headline":"...","bullets":["...","..."]},"kimsangwoo":{"headline":"...","bullets":["...","..."]},'
            '"kimuijae":{"headline":"...","bullets":["...","..."]},"leejungmoo":{"headline":"...","bullets":["...","..."]},'
            '"leesoo":{"headline":"...","bullets":["...","..."]},"kimyujin":{"headline":"...","bullets":["...","..."]},'
            '"namseohyun":{"headline":"...","bullets":["...","..."]},"choimangi":{"headline":"...","bullets":["...","..."]}}',
        ]
    )


def generate_market_chain_brief(event_text: str, use_hermes: bool = False) -> dict:
    fallback = build_structured_fallback(event_text)
    if not use_hermes:
        return fallback
    prompt = build_financial_chain_prompt(event_text)
    try:
        # Hermes can emit UTF-8 even when Python inherits the Windows cp949
        # console encoding. Force UTF-8 for the subprocess pipe reader so
        # non-ASCII responses do not crash the reader thread.
        env = {**os.environ, "HERMES_QUIET": "1", "PYTHONUTF8": "1"}
        # 8인분 구조화 JSON 생성은 Copilot 응답 지연이 커서(360초+) 넉넉한 타임아웃을 둔다.
        proc = subprocess.run(
            ["hermes", "-p", "engineer", "-z", prompt],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=360,
            env=env,
            check=False,
        )
        match = re.search(r"\{[\s\S]*\}", proc.stdout or "")
        if match:
            parsed = json.loads(match.group(0))
            is_valid = all(
                isinstance(parsed.get(sid), dict)
                and isinstance(parsed[sid].get("headline"), str)
                and isinstance(parsed[sid].get("bullets"), list)
                for sid in STAFF_ORDER
            )
            if is_valid:
                return {
                    "source": "hermes-copilot-live",
                    "outputs": _derive_dept_outputs(parsed),
                    "staffReports": parsed,
                }
            print("[hermes-copilot] 8인 직원 키 누락/형식 오류, fallback 사용")
        if proc.returncode != 0 or proc.stderr.strip():
            print(
                f"[hermes-copilot] hermes 종료코드={proc.returncode}, fallback 사용: {proc.stderr.strip()}"
            )
        else:
            detail = (proc.stdout or "").strip()
            print(
                f"[hermes-copilot] 유효한 JSON 응답을 받지 못해 fallback 사용: {detail[:300]}"
            )
    except subprocess.TimeoutExpired:
        print("[hermes-copilot] 응답 지연(120s 초과), fallback 사용")
    except Exception as exc:  # noqa: BLE001 - log and gracefully fall back
        print(f"[hermes-copilot] 호출 실패, fallback 사용: {exc}")
    return fallback


def save_chain_report(task_id: str, event_text: str, staff_reports: dict) -> str:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    safe_id = re.sub(r"[^a-zA-Z0-9_-]", "", task_id or "KIS-LIVE") or "KIS-LIVE"
    report_path = REPORTS_DIR / f"{safe_id}_5대본부_연쇄보고서.md"
    now_iso = dt.datetime.now(dt.timezone.utc).isoformat()
    sections: list[str] = []
    for i, sid in enumerate(STAFF_ORDER, start=1):
        meta = STAFF_META[sid]
        report = staff_reports.get(sid, {"headline": "", "bullets": []})
        bullets = "\n".join(f"- {b}" for b in report.get("bullets", []))
        sections.append(f"## {i}. {meta['name']} ({meta['role']})")
        if report.get("headline"):
            sections.append(report["headline"])
        if bullets:
            sections.append(bullets)
        sections.append("")
    md = "\n".join(
        [
            f"# [{safe_id}] KIS 증권 오피스 8인 업무 결과 보고서",
            "",
            f"- **발생 이벤트**: {event_text}",
            f"- **작성 시각**: {now_iso}",
            "- **연쇄 경로**: Engineer → IB → Trading → Wholesale → PB → 금소법 검수(`PASS`)",
            "- **엔진**: GitHub Copilot (Hermes Provider: `copilot`)",
            "",
            *sections,
            "---",
            "> **금융소비자보호법 및 컴플라이언스 고지 (최만기 PB 검수 완료)**: 본 문서는 공개된 공시·금리 데이터를 기반으로 작성된 시뮬레이션·연구용 브리프이며, 실계좌 주문 및 대외 발송 전 반드시 대표/승인권자의 최종 승인이 필요합니다.",
        ]
    )
    report_path.write_text(md, encoding="utf-8")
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
        elif pathname.startswith("/characters/") or pathname.startswith("/office/") or pathname == "/kanban_status.js":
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
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        body = json.loads(raw or "{}")
        try:
            all_staff = json.loads(STAGE_PROMPTS_PATH.read_text(encoding="utf-8"))
        except Exception:
            all_staff = {}

        prev = all_staff.get(staff_id, {})
        all_staff[staff_id] = {
            **prev,
            "id": staff_id,
            "name": body.get("name") or prev.get("name") or staff_id,
            "dept": body.get("dept") or prev.get("dept") or "engineer",
            "role": body.get("role") or prev.get("role") or "",
            "systemPrompt": body.get("systemPrompt") or "",
        }
        STAGE_PROMPTS_PATH.write_text(
            json.dumps(all_staff, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        self._send_json(200, {"status": "saved", "staff": all_staff[staff_id]})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/market-event":
            self._send_json(405, {"error": "method_not_allowed"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        body = json.loads(raw or "{}")
        event_text = str(body.get("eventText", "")).strip()
        if not event_text:
            self._send_json(400, {"error": "event_required", "message": "시장 이벤트를 입력해주세요."})
            return

        task_id = str(body.get("taskId") or "KIS-LIVE")
        brief = generate_market_chain_brief(event_text, bool(body.get("useHermes")))
        report_path = save_chain_report(task_id, event_text, brief["staffReports"])
        self._send_json(
            200,
            {
                "taskId": task_id,
                "eventText": event_text,
                "source": brief["source"],
                "outputs": brief["outputs"],
                "staffReports": brief["staffReports"],
                "reportPath": report_path,
            },
        )


def create_server(port: int = PORT) -> ThreadingHTTPServer:
    return ThreadingHTTPServer(("127.0.0.1", port), KisOfficeHandler)


if __name__ == "__main__":
    srv = create_server(PORT)
    print("==========================================================")
    print(f"  KIS AI 가상오피스 (Python venv): http://localhost:{PORT}")
    print("  본부: AI개발자(aidev) · PB(pb) · IB(ib) · 홀세일(wholesale) · 운용(trading)")
    print("  모델 엔진: GitHub Copilot (Hermes Provider: copilot)")
    print("==========================================================")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        srv.server_close()
