"""KIS AI 가상오피스 — pytest 기반 통합 테스트 (.venv 환경, 8개 AI 에이전트 체제)."""
from __future__ import annotations

import json
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import run_office
from run_office import DEPARTMENTS, ROOT_DIR, STAFF_ORDER, create_server

AGENT_IDS = ["digital", "ibpf", "comprehensive", "wholesale", "retail", "risk", "legal", "postmgmt"]
REQUIRED_SECTIONS = ["- 소속:", "## 핵심 책임", "## 판단 기준"]


def agent_reports(ids):
    return {i: {"headline": f"{i} 요약", "bullets": [f"{i} 항목 1", f"{i} 항목 2"]} for i in ids}


def post_json(port: int, path: str, payload: dict) -> dict:
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode("utf-8"))


@pytest.fixture()
def server_port():
    server = create_server(0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server.server_address[1]
    finally:
        server.shutdown()
        server.server_close()


def test_eight_agent_profiles_and_staff_images() -> None:
    assert DEPARTMENTS == AGENT_IDS == STAFF_ORDER
    for agent in AGENT_IDS:
        soul_path = ROOT_DIR / "profiles" / agent / "SOUL.md"
        assert soul_path.is_file(), f"Missing SOUL.md for {agent}"
        text = soul_path.read_text(encoding="utf-8")
        for sec in REQUIRED_SECTIONS:
            assert sec in text, f"{agent} SOUL.md missing {sec}"

    for i in range(1, 9):
        no = f"{i:02d}"
        assert (ROOT_DIR / "characters" / "singles_cut" / f"staff_{no}.png").is_file()
        assert (ROOT_DIR / "office" / "characters" / "singles_cut" / f"staff_{no}.png").is_file()


@pytest.fixture()
def fake_hermes_home(tmp_path, monkeypatch):
    """가상 HERMES_HOME: 에이전트 프로필 디렉터리만 있으면 되고, 실제 ~/.hermes는 건드리지 않는다."""
    for agent in AGENT_IDS:
        (tmp_path / "profiles" / agent).mkdir(parents=True)
    monkeypatch.setattr(run_office, "HERMES_HOME", tmp_path)
    return tmp_path


def test_prompts_and_final_report_materials() -> None:
    roster = run_office.load_roster()
    risk = next(s for s in roster if s["id"] == "risk")
    prompt = run_office.build_staff_report_prompt("하남 EDC 인프라 PF 신규 딜 접수", risk, roster)
    assert "하남 EDC 인프라 PF 신규 딜 접수" in prompt and "심사·리스크관리부 (심사·한도 매니저)" in prompt
    assert "디지털 (총괄 매니저)" in prompt, "teammates must be listed"
    assert "D-22 사전협의" not in prompt, "role definition lives in the Hermes profile (SOUL.md), not in the prompt"

    reports = agent_reports(["digital", "risk"])
    final_prompt = run_office.build_final_report_prompt("x", reports, roster)
    assert "디지털 (총괄 매니저)" in final_prompt and "risk 항목 2" in final_prompt
    assert "에이전트별로 나열하지 말고" in final_prompt


def test_each_agent_runs_in_its_own_hermes_profile(monkeypatch, fake_hermes_home) -> None:
    calls = []

    def fake_run_hermes(prompt, normalize, label, profile):
        calls.append(profile)
        return normalize({"headline": f"{profile} 요약", "bullets": [f"{profile} 항목"]})

    monkeypatch.setattr(run_office, "run_hermes", fake_run_hermes)
    result = run_office.generate_staff_reports("업무", ["digital", "risk"], True)
    assert result["source"] == "hermes-copilot-live"
    assert sorted(result["staffReports"]) == ["digital", "risk"]
    assert sorted(calls) == ["digital", "risk"]
    assert "engineer" not in calls, "the removed 'engineer' profile must never be called"

    # 대시보드에서 수정한 시스템 프롬프트는 호출 전에 Hermes 프로필의 SOUL.md로 동기화된다.
    digital = next(s for s in run_office.load_roster() if s["id"] == "digital")
    assert (fake_hermes_home / "profiles" / "digital" / "SOUL.md").read_text(encoding="utf-8") == digital["systemPrompt"].strip() + "\n"


def test_staff_reports_partial_failure_and_fallback(monkeypatch, fake_hermes_home) -> None:
    def flaky(prompt, normalize, label, profile):
        return None if profile == "risk" else normalize({"headline": "요약", "bullets": ["항목"]})

    monkeypatch.setattr(run_office, "run_hermes", flaky)
    partial = run_office.generate_staff_reports("업무", ["digital", "risk"], True)
    assert partial["source"] == "hermes-copilot-live" and list(partial["staffReports"]) == ["digital"]

    monkeypatch.setattr(run_office, "run_hermes", lambda p, n, l, profile: None)
    assert run_office.generate_staff_reports("업무", ["digital"], True) == {"source": "template-fallback", "staffReports": None}
    assert run_office.generate_staff_reports("업무", None, False)["staffReports"] is None


def test_missing_profile_is_reported_not_called(monkeypatch, tmp_path, capsys) -> None:
    monkeypatch.setattr(run_office, "HERMES_HOME", tmp_path)
    monkeypatch.setattr(run_office, "run_hermes", lambda *a: pytest.fail("must not call hermes without a profile"))
    result = run_office.generate_staff_reports("업무", ["digital"], True)
    assert result["source"] == "template-fallback"
    assert "sync_hermes_profiles.py" in capsys.readouterr().out


def test_profile_sync_script_matches_dashboard_roster() -> None:
    """데스크탑 BOTS 동기화 스크립트가 대시보드 에이전트와 어긋나지 않는지 확인한다."""
    import importlib.util

    spec = importlib.util.spec_from_file_location("sync_hermes_profiles", ROOT_DIR / "scripts" / "sync_hermes_profiles.py")
    sync = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sync)

    assert sync.AGENT_IDS == STAFF_ORDER
    assert set(sync.AGENT_COLOR) == set(AGENT_IDS)
    assert not set(sync.LEGACY_PROFILES) & set(AGENT_IDS), "a current agent must never be deleted as legacy"
    agents = sync.load_agents()
    for agent_id, entry in agents.items():
        assert entry["name"] and entry["role"] and (ROOT_DIR / "characters" / "singles_cut" / f"staff_{entry['no']}.png").is_file()
        assert sync.soul_text(agent_id, entry).strip()


def test_final_report_normalization() -> None:
    ok = run_office.normalize_final_report(
        {
            "title": "통합 보고서",
            "executiveSummary": "요약",
            "sections": [{"heading": "개요", "paragraphs": ["문단"], "bullets": ["항목"]}, {"heading": "리스크", "paragraphs": ["문단"]}],
            "actionItems": [{"owner": "법무지원부", "task": "대조표 작성", "due": "D-1"}],
        }
    )
    assert ok and len(ok["sections"]) == 2 and ok["sections"][1]["bullets"] == []
    assert ok["actionItems"][0]["due"] == "D-1"
    assert run_office.normalize_final_report({"title": "x", "executiveSummary": "y", "sections": [{"heading": "하나", "paragraphs": ["a"]}]}) is None


def test_server_staff_prompt_and_two_stage_api(server_port, monkeypatch, fake_hermes_home) -> None:
    port = server_port
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health") as resp:
        health = json.loads(resp.read().decode("utf-8"))
    assert health["status"] == "ok"
    assert health["departments"] == AGENT_IDS

    with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/staff") as resp:
        staff_payload = json.loads(resp.read().decode("utf-8"))
    assert sorted(staff_payload["staff"]) == sorted(AGENT_IDS)
    assert staff_payload["staff"]["digital"]["name"] == "디지털"
    assert staff_payload["staff"]["retail"]["role"] == "리테일 조달 매니저"

    with urllib.request.urlopen(f"http://127.0.0.1:{port}/profiles/digital/SOUL.md") as resp:
        assert "## 핵심 책임" in resp.read().decode("utf-8")

    # 프롬프트 수정 PUT API 검증
    digital = staff_payload["staff"]["digital"]
    put_req = urllib.request.Request(
        f"http://127.0.0.1:{port}/api/staff/digital/prompt",
        data=json.dumps(
            {"name": digital["name"], "dept": "digital", "role": digital["role"], "systemPrompt": digital["systemPrompt"]}
        ).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="PUT",
    )
    with urllib.request.urlopen(put_req) as resp:
        assert json.loads(resp.read().decode("utf-8"))["status"] == "saved"

    # Copilot을 호출하지 않는 요청은 템플릿 fallback 신호를 돌려준다.
    result = post_json(port, "/api/market-event", {"taskId": "KIS-PYTEST-01", "eventText": "기준금리 25bp 인하"})
    assert result["source"] == "template-fallback" and result["staffReports"] is None

    with pytest.raises(urllib.error.HTTPError) as err:
        post_json(port, "/api/final-report", {"eventText": "x"})
    assert err.value.code == 400

    # 통합 보고서: 에이전트 산출물을 자료로 받아 reports/ 폴더에 Markdown으로 저장
    report = {
        "title": "통합 보고서",
        "executiveSummary": "요약",
        "sections": [{"heading": "개요", "paragraphs": ["문단"], "bullets": ["항목"]}, {"heading": "리스크", "paragraphs": ["문단"], "bullets": []}],
        "actionItems": [{"owner": "법무지원부", "task": "대조표 작성", "due": "D-1"}],
    }
    monkeypatch.setattr(run_office, "run_hermes", lambda p, n, l, profile: n(report))
    final = post_json(
        port,
        "/api/final-report",
        {"taskId": "KIS-PYTEST-02", "eventText": "신규 딜", "useHermes": True, "staffReports": agent_reports(["digital", "risk"])},
    )
    assert final["source"] == "hermes-copilot-live"
    report_file = Path(final["reportPath"])
    try:
        text = report_file.read_text(encoding="utf-8")
        assert "# [KIS-PYTEST-02] 통합 보고서" in text
        assert "## 1. 개요" in text and "| 법무지원부 | 대조표 작성 | D-1 |" in text
        assert "디지털 (총괄 매니저)" in text and "심사·리스크관리부 (심사·한도 매니저)" in text
    finally:
        report_file.unlink(missing_ok=True)
