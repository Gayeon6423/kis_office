const finitePositive = (value) => Number.isFinite(value) && value > 0;
const finiteNonnegative = (value) => Number.isFinite(value) && value >= 0;
const formatKrw = (value) => `${Math.round(value).toLocaleString("ko-KR")}원`;

export function calculateFinance(inputs = {}) {
  const results = [];
  const push = (item) => results.push({ ...item, value: String(item.value) });

  if ("rateDifferenceBps" in inputs || "fundingAmountKrw" in inputs || "periodDays" in inputs) {
    const { rateDifferenceBps, fundingAmountKrw, periodDays, basisDays = 365 } = inputs;
    if ([rateDifferenceBps, fundingAmountKrw, periodDays].every(Number.isFinite) &&
        finiteNonnegative(rateDifferenceBps) && finitePositive(fundingAmountKrw) &&
        finitePositive(periodDays) && finitePositive(basisDays)) {
      const value = fundingAmountKrw * rateDifferenceBps / 10_000 * periodDays / basisDays;
      push({ key: "funding_cost_increase", label: "조달비용 증가분", value: formatKrw(value),
        formula: `${formatKrw(fundingAmountKrw)} × ${rateDifferenceBps}bp ÷ 10,000 × ${periodDays}일 ÷ ${basisDays}일`,
        assumptions: "단리, 연 환산 일수 기준. 세금·수수료 제외." });
    }
  }

  if ("operatingYieldBps" in inputs || "fundingRateBps" in inputs) {
    const { operatingYieldBps, fundingRateBps } = inputs;
    if (Number.isFinite(operatingYieldBps) && Number.isFinite(fundingRateBps)) {
      const spreadBps = operatingYieldBps - fundingRateBps;
      push({ key: "operating_spread", label: "운용 스프레드",
        value: `${(spreadBps / 100).toFixed(2)}% (${spreadBps.toFixed(2)}bp)`,
        formula: `${operatingYieldBps}bp − ${fundingRateBps}bp`,
        assumptions: "입력된 명목 수익률과 조달금리의 차이. 신용손실·헤지·운영비 제외." });
    }
  }

  if ("netCapitalKrw" in inputs || "existingRiskKrw" in inputs || "additionalRiskKrw" in inputs) {
    const { netCapitalKrw, existingRiskKrw, additionalRiskKrw } = inputs;
    if ([netCapitalKrw, existingRiskKrw, additionalRiskKrw].every(Number.isFinite) &&
        finitePositive(netCapitalKrw) && finitePositive(existingRiskKrw) && finiteNonnegative(additionalRiskKrw)) {
      const before = netCapitalKrw / existingRiskKrw * 100;
      const after = netCapitalKrw / (existingRiskKrw + additionalRiskKrw) * 100;
      push({ key: "ncr_impact_estimate", label: "NCR 영향 추정",
        value: `${before.toFixed(2)}% → ${after.toFixed(2)}% (${(after - before).toFixed(2)}%p)`,
        formula: `순자본 ÷ (기존 위험액 + 추가 위험액) × 100`,
        assumptions: "추가 위험액을 단순 가산한 예시 추정. 규제 NCR 공식 산출값을 대체하지 않음." });
    }
  }

  if ("loanAmountKrw" in inputs || "propertyValueKrw" in inputs) {
    const { loanAmountKrw, propertyValueKrw } = inputs;
    if (finiteNonnegative(loanAmountKrw) && finitePositive(propertyValueKrw)) {
      push({ key: "ltv", label: "LTV", value: `${(loanAmountKrw / propertyValueKrw * 100).toFixed(2)}%`,
        formula: `${formatKrw(loanAmountKrw)} ÷ ${formatKrw(propertyValueKrw)} × 100`,
        assumptions: "입력된 대출액·담보가 기준. 선순위 채권·평가할인 미반영." });
    }
  }

  if ("netOperatingIncomeKrw" in inputs || "debtServiceKrw" in inputs) {
    const { netOperatingIncomeKrw, debtServiceKrw } = inputs;
    if (finiteNonnegative(netOperatingIncomeKrw) && finitePositive(debtServiceKrw)) {
      push({ key: "dscr", label: "DSCR", value: `${(netOperatingIncomeKrw / debtServiceKrw).toFixed(2)}x`,
        formula: `${formatKrw(netOperatingIncomeKrw)} ÷ ${formatKrw(debtServiceKrw)}`,
        assumptions: "동일 기간의 NOI·원리금 상환액 기준. 일회성 조정 제외." });
    }
  }

  if ("salePriceKrw" in inputs || "bookValueKrw" in inputs) {
    const { salePriceKrw, bookValueKrw } = inputs;
    if (Number.isFinite(salePriceKrw) && Number.isFinite(bookValueKrw)) {
      push({ key: "selldown_pnl", label: "셀다운 손익", value: formatKrw(salePriceKrw - bookValueKrw),
        formula: `${formatKrw(salePriceKrw)} − ${formatKrw(bookValueKrw)}`,
        assumptions: "거래 비용·세금 제외, 매각가와 장부가의 단순 차이." });
    }
  }

  return results;
}

export function validateFinanceInputs(inputs) {
  if (!inputs || typeof inputs !== "object" || Array.isArray(inputs)) return {};
  const keys = new Set(["rateDifferenceBps", "fundingAmountKrw", "periodDays", "basisDays",
    "operatingYieldBps", "fundingRateBps", "netCapitalKrw", "existingRiskKrw",
    "additionalRiskKrw", "loanAmountKrw", "propertyValueKrw", "netOperatingIncomeKrw",
    "debtServiceKrw", "salePriceKrw", "bookValueKrw"]);
  const out = {};
  for (const [key, value] of Object.entries(inputs)) {
    if (!keys.has(key) || !Number.isFinite(value) || Math.abs(value) > 1e15) continue;
    out[key] = value;
  }
  return out;
}
