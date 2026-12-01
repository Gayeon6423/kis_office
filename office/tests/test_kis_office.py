"""KIS AI 가상오피스 — pytest 기반 통합 테스트 (.venv 환경, 8인 2층 체제)."""
from __future__ import annotations

import json
import sys
import threading
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from run_office import DEPARTMENTS, ROOT_DIR, create_server

REQUIRED_SECTIONS = ["## 역할", "## 일하는 순서", "## 금지사항"]


def test_five_financial_profiles_and_eight_staff_images() -> None:
    assert DEPARTMENTS == ["engineer", "pb", "ib", "wholesale", "trading"]
    for dept in DEPARTMENTS:
        soul_path = ROOT_DIR / "profiles" / dept / "SOUL.md"
        assert soul_path.is_file(), f"Missing SOUL.md for {dept}"
        text = soul_path.read_text(encoding="utf-8")
        for sec in REQUIRED_SECTIONS:
            assert sec in text, f"{dept} SOUL.md missing {sec}"

    for i in range(1, 9):
        no = f"{i:02d}"
        assert (ROOT_DIR / "characters" / "singles_cut" / f"staff_{no}.png").is_file()
        assert (ROOT_DIR / "office" / "characters" / "singles_cut" / f"staff_{no}.png").is_file()


def test_python_venv_server_staff_prompt_and_market_event() -> None:
    server = create_server(0)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health") as resp:
            health = json.loads(resp.read().decode("utf-8"))
        assert health["status"] == "ok"
        assert health["departments"] == ["engineer", "pb", "ib", "wholesale", "trading"]

        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/staff") as resp:
            staff_payload = json.loads(resp.read().decode("utf-8"))
        assert len(staff_payload["staff"]) == 8
        assert staff_payload["staff"]["jeonggayeon"]["name"] == "정가연"
        assert staff_payload["staff"]["leesoo"]["name"] == "이수"

        # 프롬프트 수정 PUT API 검증
        orig_prompt = staff_payload["staff"]["jeonggayeon"]["systemPrompt"]
        put_req = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/staff/jeonggayeon/prompt",
            data=json.dumps(
                {
                    "name": "정가연",
                    "dept": "engineer",
                    "role": "AI·퀀트 플랫폼 엔지니어",
                    "systemPrompt": orig_prompt,
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="PUT",
        )
        with urllib.request.urlopen(put_req) as resp:
            put_res = json.loads(resp.read().decode("utf-8"))
        assert put_res["status"] == "saved"

        # 시장 이벤트 연쇄 API 검증
        payload = json.dumps(
            {
                "taskId": "KIS-PYTEST-01",
                "eventText": "한국은행 금융통화위원회 기준금리 25bp 인하 결정",
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/market-event",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req) as resp:
            result = json.loads(resp.read().decode("utf-8"))

        for dept in DEPARTMENTS:
            assert dept in result["outputs"]
            assert len(result["outputs"][dept]) > 10

        report_file = Path(result["reportPath"])
        assert report_file.is_file()
        report_file.unlink(missing_ok=True)
    finally:
        server.shutdown()
        server.server_close()
