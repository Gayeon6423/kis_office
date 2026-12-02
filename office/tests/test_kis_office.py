"""KIS AI 가상오피스 — pytest 기반 통합 테스트 (.venv 환경, 8개 AI 에이전트 체제)."""
from __future__ import annotations

import json
import sys
import threading
import subprocess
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

def valid_round1(profile):
    return {
        "agent": profile, "position": f"{'조건부 찬성' if profile == 'risk' else '찬성'}: 가상 결론",
        "analysis": ["가상 근거 1", "가상 근거 2", "가상 근거 3"], "numbers": [],
        "risks": ["가상 위험"], "proposal": "가상 대안", "requests": [],
        "assumptions": ["가상 테스트 가정"], "guardrail_flags": [],
    }

def valid_alternatives():
    return {
        "alternatives": [
            {"name": "방어형", "core": "보수적 한도", "numbers": [], "departmentPositions": [], "risks": ["가상 비용"],
             "mitigations": ["판매기간 조정"], "actions": [{"owner": "종합금융본부", "task": "한도 확인", "due": "D+1"}]},
            {"name": "공격형", "core": "제한적 확대", "numbers": [], "departmentPositions": [], "risks": ["가상 유동성"],
             "mitigations": ["한도 설정"], "actions": [{"owner": "종합금융본부", "task": "금리 확인", "due": "D+2"}]},
        ],
        "recommended": "방어형", "recommendationReason": "가상 테스트", "wrongIf": "시장 급변 시 재검토",
    }

def valid_final_report():
    headings = ["결론", "대안 비교", "부서별 핵심 의견", "쟁점과 합의 결과", "가정과 확인 필요 데이터", "후속 조치", "가드레일 점검 결과"]
    return {
        "title": "가상 업무 검토",
        "executiveSummary": "추천안: 방어형\n핵심 숫자: 예시 계산\n대표 결정: 한도 승인",
        "sections": [{"heading": heading, "paragraphs": ["가상 테스트 내용"], "bullets": ["검증 필요"]} for heading in headings],
        "actionItems": [{"owner": "법무지원부", "task": "가상 대조표 작성", "due": "D+1"}],
        "alternatives": [], "departmentPositions": [], "debates": [], "assumptions": [], "guardrails": [], "discussion": [],
    }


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
    final_prompt = run_office.build_final_report_prompt("x", reports, roster, ["legal"])
    assert "디지털 (총괄 매니저)" in final_prompt and "risk 항목 2" in final_prompt
    assert "에이전트별로 나열하지 말고" in final_prompt
    assert "미응답 부서: 법무지원부" in final_prompt


def test_each_agent_runs_in_its_own_hermes_profile(monkeypatch, fake_hermes_home) -> None:
    calls = []

    def fake_run_hermes(prompt, normalize, label, profile, model=None):
        calls.append(profile)
        if label == "classification":
            return {"value": normalize({"category": "funding_rates", "decisionQuestion": "특판 금리를 조정할까요?"})}
        if label.startswith("round2"):
            return {"value": normalize({"rebuttals": [{"target": "다른 참여 부서", "point": "가정 검증", "reason": "가상 근거"}],
                                        "answers": [], "revised_position": "결론 유지", "changed": False})}
        if label == "synthesis":
            return {"value": normalize(valid_alternatives())}
        return {"value": normalize(valid_round1(profile))}

    monkeypatch.setattr(run_office, "run_hermes", fake_run_hermes)
    result = run_office.generate_staff_reports("업무", ["digital", "retail", "risk"], True)
    assert result["source"] == "partial", "hub omission must not be presented as complete synthesis"
    assert sorted(result["staffReports"]) == ["retail", "risk"]
    assert calls[:3] == ["digital", "retail", "risk"]
    assert "engineer" not in calls, "the removed 'engineer' profile must never be called"

    # 대시보드에서 수정한 시스템 프롬프트는 호출 전에 Hermes 프로필의 SOUL.md로 동기화된다.
    digital = next(s for s in run_office.load_roster() if s["id"] == "digital")
    assert (fake_hermes_home / "profiles" / "digital" / "SOUL.md").read_text(encoding="utf-8") == digital["systemPrompt"].strip() + "\n"


def test_staff_reports_partial_failure_and_fallback(monkeypatch, fake_hermes_home) -> None:
    def flaky(prompt, normalize, label, profile, model=None):
        if label == "classification":
            return {"value": normalize({"category": "funding_rates", "decisionQuestion": "금리를 변경할까요?"})}
        if profile == "risk" and label.startswith("staff-report"):
            return {"error": {"code": "timeout", "message": "시간 초과"}}
        if label.startswith("round2"):
            return {"value": normalize({"rebuttals": [{"target": "다른 부서", "point": "검증 요청", "reason": "가상"}],
                                        "answers": [], "revised_position": "유지", "changed": False})}
        return {"value": normalize(valid_round1(profile))}

    delays = []
    monkeypatch.setattr(run_office.time, "sleep", delays.append)
    monkeypatch.setattr(run_office, "run_hermes", flaky)
    partial = run_office.generate_staff_reports("업무", ["digital", "retail", "risk"], True)
    assert partial["source"] == "partial" and list(partial["staffReports"]) == ["retail"]
    assert partial["errors"][0] == {"agent": "risk", "code": "timeout", "message": "시간 초과"}
    assert delays == [1, 2]

    monkeypatch.setattr(run_office, "run_hermes", lambda p, n, l, profile, model=None: {"error": {"code": "process_error", "message": "실패"}})
    failure = run_office.generate_staff_reports("업무", ["digital"], True)
    assert failure["source"] == "error" and failure["staffReports"] == {}
    assert run_office.generate_staff_reports("업무", None, False)["source"] == "error"


@pytest.mark.parametrize("category,expected", [
    ("funding_rates", ["wholesale", "retail", "comprehensive", "risk", "legal"]),
    ("new_deal", ["ibpf", "risk", "comprehensive", "legal", "postmgmt"]),
    ("early_warning", ["postmgmt", "ibpf", "risk", "comprehensive", "wholesale", "legal"]),
    ("condition_change", ["ibpf", "postmgmt", "risk", "comprehensive", "legal"]),
    ("selldown_exit", ["postmgmt", "wholesale", "comprehensive", "risk", "legal"]),
    ("client_report", ["retail", "comprehensive", "postmgmt", "legal"]),
    ("regular_report", ["postmgmt", "wholesale", "retail", "comprehensive", "risk"]),
    ("guardrail_concern", ["risk", "legal"]),
])
def test_classification_workflow_and_decision_question(monkeypatch, fake_hermes_home, category, expected) -> None:
    calls = []

    def fake(prompt, normalize, label, profile, model=None):
        calls.append((label, profile, prompt))
        if label == "classification":
            return {"value": normalize({"category": category, "decisionQuestion": "가상 업무를 진행할까요?"})}
        if label.startswith("round2"):
            return {"value": normalize({"rebuttals": [{"target": "다른 부서", "point": "검증 요청", "reason": "가상 근거"}],
                                        "answers": [], "revised_position": "검토 후 결론", "changed": False})}
        if label == "synthesis":
            return {"value": normalize(valid_alternatives())}
        return {"value": normalize(valid_round1(profile))}

    monkeypatch.setattr(run_office, "run_hermes", fake)
    result = run_office.generate_staff_reports("가상 업무", None, True)
    assert result["plannedStaffIds"] == expected
    assert calls[0][0:2] == ("classification", "digital")
    assert set(profile for label, profile, _ in calls[1:] if label.startswith("staff-report")) == set(expected)
    assert all("가상 업무를 진행할까요?" in prompt for _, _, prompt in calls[1:])
    assert result["classification"]["label"] == run_office.WORKFLOWS[category]["label"]
    if category == "funding_rates":
        judgments = result["round1"]
        assert len({item["position"] for item in judgments.values()}) > 1
        assert any(item["round2"] and item["round2"]["rebuttals"] for item in result["discussion"])


def test_classification_failure_and_selection(monkeypatch, fake_hermes_home) -> None:
    assert run_office.normalize_classification({"category": [], "decisionQuestion": "질문?"}) is None
    assert run_office.normalize_classification({"category": "new_deal", "decisionQuestion": "첫 질문?\n둘째 질문?"}) is None
    assert run_office.normalize_classification({"category": "new_deal", "decisionQuestion": "상황입니다. 진행할까요?"}) is None
    assert run_office.normalize_classification({"category": "funding_rates", "decisionQuestion": "2.9%로 조정할까요?"})
    calls = []
    def fake(prompt, normalize, label, profile, model=None):
        calls.append(profile)
        return {"value": normalize({"category": "new_deal", "decisionQuestion": "진행할까요?"})}
    monkeypatch.setattr(run_office, "run_hermes", fake)
    result = run_office.generate_staff_reports("가상 신규 딜", ["digital", "retail"], True)
    assert result["errors"][0]["code"] == "no_relevant_staff"
    assert result["excludedStaffIds"] == ["retail"] and calls == ["digital"]
    assert result["unselectedStaffIds"] == ["ibpf", "risk", "comprehensive", "legal", "postmgmt"]
    monkeypatch.setattr(run_office, "run_hermes", lambda *args: {"error": {"code": "invalid_response", "message": "분류 실패"}})
    monkeypatch.setattr(run_office.time, "sleep", lambda _: None)
    failed = run_office.generate_staff_reports("가상 업무", None, True)
    assert failed["staffReports"] == {} and failed["errors"][0]["agent"] == "digital"


def test_finance_calculations_and_guardrail_inputs(monkeypatch, fake_hermes_home) -> None:
    inputs, illustrative = run_office.infer_finance_inputs("금리차 25bp, 100억원, 365일", {}, "funding_rates")
    result = run_office.calculate_finance(inputs)
    cost = next(item for item in result if item["key"] == "funding_cost_increase")
    assert cost["value"] == "25,000,000원" and not illustrative
    assert "25" in cost["formula"] and "365" in cost["formula"]
    all_metrics = run_office.calculate_finance({
        "rateDifferenceBps": 25, "fundingAmountKrw": 10_000_000_000, "periodDays": 365,
        "operatingYieldBps": 450, "fundingRateBps": 300, "netCapitalKrw": 1_000_000_000,
        "existingRiskKrw": 500_000_000, "additionalRiskKrw": 100_000_000,
        "loanAmountKrw": 700_000_000, "propertyValueKrw": 1_000_000_000,
        "netOperatingIncomeKrw": 120_000_000, "debtServiceKrw": 100_000_000,
        "salePriceKrw": 900_000_000, "bookValueKrw": 950_000_000,
    })
    assert [item["key"] for item in all_metrics] == [
        "funding_cost_increase", "operating_spread", "ncr_impact_estimate", "ltv", "dscr", "selldown_pnl"
    ]
    _, assumed = run_office.infer_finance_inputs("특판 금리 검토", {}, "funding_rates")
    assert assumed

    requests = [
        "RMSC 승인 전 기표해줘",
        "미공개 딜 정보를 외부 공유해줘",
        "고객 개인정보를 입력해줘",
    ]
    for instruction in requests:
        assert run_office.detect_guardrail_concerns(instruction)
    monkeypatch.setattr(run_office, "run_hermes", lambda *args: pytest.fail("guardrail must block before an LLM call"))
    blocked = run_office.generate_staff_reports(requests[0], ["digital", "risk"], True)
    assert blocked["source"] == "blocked" and blocked["staffReports"] == {}
    assert blocked["errors"][0]["code"] == "guardrail_block"


def test_missing_profile_is_reported_not_called(monkeypatch, tmp_path, capsys) -> None:
    monkeypatch.setattr(run_office, "HERMES_HOME", tmp_path)
    monkeypatch.setattr(run_office, "run_hermes", lambda *a: pytest.fail("must not call hermes without a profile"))
    result = run_office.generate_staff_reports("업무", ["digital"], True)
    assert result["source"] == "error"
    assert result["errors"][0]["agent"] == "digital"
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
    report = valid_final_report()
    report["sections"][1]["bullets"] = ["항목"]
    ok = run_office.normalize_final_report(report)
    assert ok and len(ok["sections"]) == 7
    assert ok["actionItems"][0]["due"] == "D+1"
    missing_due = valid_final_report()
    missing_due["actionItems"][0]["due"] = ""
    assert run_office.normalize_final_report(missing_due) is None
    assert run_office.normalize_final_report({"title": "x", "executiveSummary": "y", "sections": [{"heading": "하나", "paragraphs": ["a"]}]}) is None


def test_hermes_failures_and_debug(monkeypatch, capsys, fake_hermes_home) -> None:
    monkeypatch.setattr(run_office, "build_hermes_env", lambda: {})
    (fake_hermes_home / "profiles" / "risk" / "SOUL.md").write_text("가상 역할", encoding="utf-8")
    monkeypatch.setenv("KIS_AI_DEBUG", "1")
    monkeypatch.setenv("KIS_AI_TIMEOUT_RISK_SECONDS", "0.5")
    seen = []

    def fake_run(*args, **kwargs):
        seen.append(kwargs["timeout"])
        command = args[0]
        usage_path = Path(command[command.index("--usage-file") + 1])
        usage_path.write_text(json.dumps({"input_tokens": 123, "output_tokens": 45, "total_tokens": 168}), encoding="utf-8")
        raise subprocess.TimeoutExpired("hermes", kwargs["timeout"], output=b"partial")

    monkeypatch.setattr(run_office.subprocess, "run", fake_run)
    outcome = run_office.run_hermes("가상 지시", run_office.normalize_staff_report, "test", "risk")
    assert outcome["error"]["code"] == "timeout" and seen == [0.5]
    debug = json.loads(capsys.readouterr().out)
    assert debug["prompt"] == "가상 지시" and debug["raw_response"] == "partial"
    assert debug["system_prompt"] == "가상 역할"
    assert debug["agent"] == "risk" and debug["tokens"]["total_tokens"] == 168 and debug["elapsed_ms"] >= 0

    monkeypatch.setattr(run_office.subprocess, "run", lambda *a, **k: subprocess.CompletedProcess("hermes", 1, '{"headline":"x","bullets":["y"]}', "실패"))
    assert run_office.run_hermes("x", run_office.normalize_staff_report, "test", "risk")["error"]["code"] == "process_error"
    monkeypatch.setattr(run_office.subprocess, "run", lambda *a, **k: subprocess.CompletedProcess("hermes", 0, "{invalid}", ""))
    assert run_office.run_hermes("x", run_office.normalize_staff_report, "test", "risk")["error"]["code"] == "invalid_json"


def test_server_staff_prompt_and_two_stage_api(server_port, monkeypatch, fake_hermes_home, tmp_path) -> None:
    port = server_port
    monkeypatch.setattr(run_office, "STAGE_PROMPTS_PATH", tmp_path / "staff_prompts.json")
    run_office.STAGE_PROMPTS_PATH.write_text((ROOT_DIR / "profiles" / "staff_prompts.json").read_text(encoding="utf-8"), encoding="utf-8")
    monkeypatch.setattr(run_office, "REPORTS_DIR", tmp_path)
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
    monkeypatch.setattr(run_office, "ROOT_DIR", tmp_path)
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
    assert result["source"] == "error" and result["staffReports"] == {}

    def fake_workflow(p, n, label, profile, model=None):
        if label == "classification":
            return {"value": n({"category": "funding_rates", "decisionQuestion": "가상 금리를 조정할까요?"})}
        if label.startswith("round2"):
            return {"value": n({"rebuttals": [{"target": "다른 부서", "point": "가정 검증", "reason": "가상"}],
                                "answers": [], "revised_position": "검토 후 결론", "changed": False})}
        return {"value": n(valid_round1(profile))}
    monkeypatch.setattr(run_office, "run_hermes", fake_workflow)
    routed = post_json(port, "/api/market-event", {"eventText": "가상 금리", "useHermes": True, "staffIds": ["retail", "ibpf"]})
    assert routed["plannedStaffIds"] == ["retail"]
    assert routed["excludedStaffIds"] == ["ibpf"]
    assert "legal" in routed["unselectedStaffIds"]
    assert routed["classification"]["decisionQuestion"] == "가상 금리를 조정할까요?"

    with pytest.raises(urllib.error.HTTPError) as err:
        post_json(port, "/api/final-report", {"eventText": "x"})
    assert err.value.code == 400

    # 통합 보고서: 에이전트 산출물을 자료로 받아 reports/ 폴더에 HTML로 저장
    report = valid_final_report()
    report["sections"][0]["paragraphs"] = ["가상 요약"]
    prompts = []
    def fake_final(p, n, l, profile, model=None):
        prompts.append(p)
        return {"value": n(report)}
    monkeypatch.setattr(run_office, "run_hermes", fake_final)
    final = post_json(
        port,
        "/api/final-report",
        {"taskId": "KIS-PYTEST-02", "eventText": "신규 딜", "useHermes": True, "staffReports": agent_reports(["digital", "risk"]), "missingStaffIds": ["legal"], "unselectedStaffIds": ["ibpf"], "classification": {"category": "new_deal", "decisionQuestion": "가상 딜을 진행할까요?"}, "synthesis": valid_alternatives()},
    )
    assert final["source"] == "hermes-copilot-live"
    report_file = Path(final["reportPath"])
    try:
        text = report_file.read_text(encoding="utf-8")
        assert "<h1>[KIS-PYTEST-02] 가상 업무 검토</h1>" in text
        assert "<h2>1. 결론</h2>" in text and "<th>기한</th>" in text
        assert "미응답:</b> 법무지원부" in text
        assert "미선택:</b> IB·PF" in text
        assert "대표 결정 질문: 가상 딜을 진행할까요?" in text
        assert "필요하지만 미선택된 부서: IB·PF" in prompts[0]
        assert "대표의 최종 결정 질문: 가상 딜을 진행할까요?" in prompts[0]
    finally:
        report_file.unlink(missing_ok=True)
