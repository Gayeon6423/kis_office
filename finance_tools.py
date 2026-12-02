"""Deterministic illustrative finance calculations; use provided inputs only."""
from __future__ import annotations

import math


def _money(value: float) -> str:
    return f"{round(value):,}원"


def calculate_finance(inputs: dict) -> list[dict]:
    results = []

    def add(key: str, label: str, value: str, formula: str, assumptions: str) -> None:
        results.append({"key": key, "label": label, "value": value,
                        "formula": formula, "assumptions": assumptions})

    bps, amount, days = (inputs.get(k) for k in ("rateDifferenceBps", "fundingAmountKrw", "periodDays"))
    basis = inputs.get("basisDays", 365)
    if all(isinstance(v, (int, float)) and math.isfinite(v) for v in (bps, amount, days, basis)) and bps >= 0 and amount > 0 and days > 0 and basis > 0:
        value = amount * bps / 10_000 * days / basis
        add("funding_cost_increase", "조달비용 증가분", _money(value),
            f"{_money(amount)} × {bps}bp ÷ 10,000 × {days}일 ÷ {basis}일",
            "단리, 연 환산 일수 기준. 세금·수수료 제외.")

    operating, funding = inputs.get("operatingYieldBps"), inputs.get("fundingRateBps")
    if all(isinstance(v, (int, float)) and math.isfinite(v) for v in (operating, funding)):
        spread = operating - funding
        add("operating_spread", "운용 스프레드", f"{spread / 100:.2f}% ({spread:.2f}bp)",
            f"{operating}bp − {funding}bp",
            "입력된 명목 수익률과 조달금리의 차이. 신용손실·헤지·운영비 제외.")

    capital, existing, additional = (inputs.get(k) for k in ("netCapitalKrw", "existingRiskKrw", "additionalRiskKrw"))
    if all(isinstance(v, (int, float)) and math.isfinite(v) for v in (capital, existing, additional)) and capital > 0 and existing > 0 and additional >= 0:
        before, after = capital / existing * 100, capital / (existing + additional) * 100
        add("ncr_impact_estimate", "NCR 영향 추정", f"{before:.2f}% → {after:.2f}% ({after - before:.2f}%p)",
            "순자본 ÷ (기존 위험액 + 추가 위험액) × 100",
            "추가 위험액을 단순 가산한 예시 추정. 규제 NCR 공식 산출값을 대체하지 않음.")

    loan, property_value = inputs.get("loanAmountKrw"), inputs.get("propertyValueKrw")
    if isinstance(loan, (int, float)) and isinstance(property_value, (int, float)) and all(math.isfinite(v) for v in (loan, property_value)) and loan >= 0 and property_value > 0:
        add("ltv", "LTV", f"{loan / property_value * 100:.2f}%",
            f"{_money(loan)} ÷ {_money(property_value)} × 100",
            "입력된 대출액·담보가 기준. 선순위 채권·평가할인 미반영.")

    noi, debt_service = inputs.get("netOperatingIncomeKrw"), inputs.get("debtServiceKrw")
    if isinstance(noi, (int, float)) and isinstance(debt_service, (int, float)) and all(math.isfinite(v) for v in (noi, debt_service)) and noi >= 0 and debt_service > 0:
        add("dscr", "DSCR", f"{noi / debt_service:.2f}x",
            f"{_money(noi)} ÷ {_money(debt_service)}",
            "동일 기간의 NOI·원리금 상환액 기준. 일회성 조정 제외.")

    sale, book = inputs.get("salePriceKrw"), inputs.get("bookValueKrw")
    if isinstance(sale, (int, float)) and isinstance(book, (int, float)) and all(math.isfinite(v) for v in (sale, book)):
        add("selldown_pnl", "셀다운 손익", _money(sale - book),
            f"{_money(sale)} − {_money(book)}",
            "거래 비용·세금 제외, 매각가와 장부가의 단순 차이.")
    return results


def validate_finance_inputs(inputs) -> dict:
    allowed = {"rateDifferenceBps", "fundingAmountKrw", "periodDays", "basisDays",
               "operatingYieldBps", "fundingRateBps", "netCapitalKrw", "existingRiskKrw",
               "additionalRiskKrw", "loanAmountKrw", "propertyValueKrw",
               "netOperatingIncomeKrw", "debtServiceKrw", "salePriceKrw", "bookValueKrw"}
    if not isinstance(inputs, dict):
        return {}
    return {key: value for key, value in inputs.items()
            if key in allowed and isinstance(value, (int, float)) and math.isfinite(value) and abs(value) <= 1e15}
