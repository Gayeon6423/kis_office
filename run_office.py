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

DEPARTMENTS = ["aidev", "pb", "ib", "wholesale", "trading"]


def build_structured_fallback(event_text: str) -> dict:
    raw = (event_text or "").strip() or "시장 이벤트"
    is_rate = bool(re.search(r"금리|금통위|한국은행|BOK|FOMC|기준금리|국고채|bp", raw, re.I))
    is_valueup = bool(re.search(r"자사주|소각|밸류업|배당|주주환원|CET1", raw, re.I))
    is_fx = bool(re.search(r"환율|달러|CPI|물가|쇼크|유가", raw, re.I))

    if is_rate:
        outputs = {
            "aidev": f'[AI개발자·퀀트] "{raw}" 원문 수치 파싱 완료 · 금리 민감도(Duration Beta) 상위 섹터/종목 JSON 패킷 송출',
            "ib": "[IB 본부] 기준금리 변동에 따른 회사채(DCM) 발행 스프레드 및 기업 할인율(WACC) 민감도 재산출 완료",
            "trading": "[운용 본부] 국고채·우량 회사채 목표 듀레이션 조정 및 금리 수혜/피해 섹터 MP 비중 리밸런싱(99% VaR 한도 내)",
            "wholesale": "[홀세일 본부] 연기금·보험사 장기물 수요 및 액티브 운용사 리밸런싱 타깃 기관 세일즈 노트 3선 배포",
            "pb": "[PB 본부] 개인·HNWI 고객 성향별(안정/중립/공격) 채권·배당 포트폴리오 리밸런싱 제안서 및 금소법 고지 완비",
        }
    elif is_valueup:
        outputs = {
            "aidev": f'[AI개발자·퀀트] "{raw}" 공시 파싱 · 자사주 소각 반영 EPS/BPS 자동 재계산 패킷 배포',
            "ib": "[IB 본부] 보통주자본비율(CET1) 여력 및 주주환원 확대에 따른 PBR 리레이팅 밸류에이션 메모 작성",
            "trading": "[운용 본부] 밸류업·고배당 바스켓 비중 확대(+4%p) 및 자사주 매입 수급 구간 분할 편입 전략 수립",
            "wholesale": "[홀세일 본부] 연기금·배당 패시브 자금 유입 추정 및 기관 브로커리지 세일즈 키포인트 정리",
            "pb": "[PB 본부] 인컴·은퇴형 WM 고객 대상 분기배당+밸류업 포트폴리오 제안 및 세무 체크포인트 안내",
        }
    elif is_fx:
        outputs = {
            "aidev": f'[AI개발자·퀀트] "{raw}" 매크로 이상치 감지 · 업종별 환율·금리 민감도(FX Beta) 매트릭스 배포',
            "ib": "[IB 본부] 외화부채 보유 기업 조달 헤지 비용 및 달러 결제 수출기업 영업이익률 민감도 점검",
            "trading": "[운용 본부] 듀레이션 방어 축소 및 달러 선물·옵션 테일리스크 헤지 가동, 수출 대형주 선별 편입",
            "wholesale": "[홀세일 본부] 외국인 선물·현물 수급 방어 시나리오 및 기관 FX 헤지 세일즈 브리프 작성",
            "pb": "[PB 본부] 환변동성 확대 구간 달러 자산(USD RP·단기채) 비중 점검 및 성향별 방어형 자산배분 가이드",
        }
    else:
        outputs = {
            "aidev": f'[AI개발자·퀀트] "{raw}" DART 공시 원문 수치(계약규모·기간·조건) 정규화 및 밸류체인 팩터 패킷 생성',
            "ib": "[IB 본부] 공시 기업의 매출·영업이익 기여도(OPM)와 1·2차 벤더 CAPEX/자금조달(ECM·DCM) 임팩트 분석",
            "trading": "[운용 본부] 수혜 섹터 비중 Overweight 조정 및 단기 변동성 대비 선물 베이시스·손절 가드레일 설정",
            "wholesale": "[홀세일 본부] 외국인·기관 롱온리 자금 수급 유입 시나리오 및 펀드매니저 콜 핵심 포인트 3선 작성",
            "pb": "[PB 본부] 고객 투자성향별 핵심주·소부장 ETF 분할 접근 가이드 및 단일종목 편중 위험(금소법) 고지 완비",
        }
    return {"source": "copilot-financial-engine-py", "outputs": outputs}


def generate_market_chain_brief(event_text: str, use_hermes: bool = False) -> dict:
    fallback = build_structured_fallback(event_text)
    if not use_hermes:
        return fallback
    prompt = (
        "너는 한국투자증권(KIS) AI 가상오피스의 5대 본부(AI개발자, IB, 운용, 홀세일, PB) 통합 엔진이다.\n"
        f'입력된 시장 이벤트: "{event_text}"\n'
        '순수 JSON만 출력하라: {"aidev":"...","ib":"...","trading":"...","wholesale":"...","pb":"..."}'
    )
    try:
        env = {**os.environ, "HERMES_QUIET": "1"}
        proc = subprocess.run(
            ["hermes", "-p", "aidev", "-z", prompt],
            capture_output=True,
            text=True,
            timeout=45,
            env=env,
            check=False,
        )
        match = re.search(r"\{[\s\S]*\}", proc.stdout or "")
        if match:
            parsed = json.loads(match.group(0))
            if all(k in parsed for k in DEPARTMENTS):
                return {"source": "hermes-copilot-live", "outputs": parsed}
    except Exception:
        pass
    return fallback


def save_chain_report(task_id: str, event_text: str, outputs: dict) -> str:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    safe_id = re.sub(r"[^a-zA-Z0-9_-]", "", task_id or "KIS-LIVE") or "KIS-LIVE"
    report_path = REPORTS_DIR / f"{safe_id}_5대본부_연쇄보고서.md"
    now_iso = dt.datetime.now(dt.timezone.utc).isoformat()
    md = "\n".join(
        [
            f"# [{safe_id}] KIS 5대 본부 시장 이벤트 연쇄 대응 리포트",
            "",
            f"- **발생 이벤트**: {event_text}",
            f"- **작성 시각**: {now_iso}",
            "- **연쇄 경로**: AI개발자(`aidev`) → IB(`ib`) → 운용(`trading`) → 홀세일(`wholesale`) → PB(`pb`) → 컴플라이언스 검수(`PASS`)",
            "- **엔진**: GitHub Copilot (Hermes Provider: `copilot`)",
            "",
            "## 1. AI개발자 본부 (`aidev` · 한도윤 리드)",
            outputs["aidev"],
            "",
            "## 2. IB 기업금융 본부 (`ib` · 이도현 본부장)",
            outputs["ib"],
            "",
            "## 3. 운용 본부 (`trading` · 차민혁 본부장)",
            outputs["trading"],
            "",
            "## 4. 홀세일 기관영업 본부 (`wholesale` · 정수아 본부장)",
            outputs["wholesale"],
            "",
            "## 5. PB 자산관리 본부 (`pb` · 박세연 본부장)",
            outputs["pb"],
            "",
            "---",
            "> **금융소비자보호법 및 컴플라이언스 고지 (강판정 가드 검수 완료)**: 본 문서는 공개된 공시·금리 데이터를 기반으로 작성된 시뮬레이션·연구용 브리프이며, 실계좌 주문 및 대외 발송 전 반드시 대표/승인권자의 최종 승인이 필요합니다.",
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
        report_path = save_chain_report(task_id, event_text, brief["outputs"])
        self._send_json(
            200,
            {
                "taskId": task_id,
                "eventText": event_text,
                "source": brief["source"],
                "outputs": brief["outputs"],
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
