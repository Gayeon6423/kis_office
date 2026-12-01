import { spawn } from "node:child_process";

// Codex 대신 GitHub Copilot 기반(Hermes provider: copilot 또는 copilot CLI)으로
// 5대 금융 본부(AI개발자·IB·운용·홀세일·PB) 연쇄 브리핑을 생성한다.
export const COPILOT_TIMEOUT_MS = 45_000;

export function buildFinancialChainPrompt(eventText) {
  return [
    "너는 한국투자증권(KIS) AI 가상오피스의 5대 본부(Engineer 정가연, IB 김상우, Trading 김의재, Wholesale 이정무, PB 이수·김유진·남서현·최만기) 통합 엔진이다.",
    `입력된 시장 이벤트: "${eventText}"`,
    "아래 5개 키를 가진 순수 JSON 객체만 출력하라(코드펜스·머리말 금지). 각 값은 1~2문장 한국어 요약이며 금소법 금지 표현(무조건·원금보장·100%확실)은 절대 쓰지 않는다.",
    '{"engineer":"...","ib":"...","trading":"...","wholesale":"...","pb":"..."}'
  ].join("\n");
}

export function buildStructuredFallback(eventText) {
  const raw = String(eventText || "").trim() || "시장 이벤트";
  const isRate = /금리|금통위|한국은행|BOK|FOMC|기준금리|국고채|bp/i.test(raw);
  const isValueup = /자사주|소각|밸류업|배당|주주환원|CET1/i.test(raw);
  const isFx = /환율|달러|CPI|물가|쇼크|유가/i.test(raw);

  if (isRate) {
    return {
      source: "copilot-financial-engine",
      outputs: {
        engineer: `[Engineer · 정가연] "${raw}" 원문 수치 파싱 완료 · 금리 민감도(Duration Beta) 상위 섹터/종목 JSON 패킷 송출`,
        ib: `[IB · 김상우] 기준금리 변동에 따른 회사채(DCM) 발행 스프레드 및 기업 할인율(WACC) 민감도 재산출 완료`,
        trading: `[Trading · 김의재] 국고채·우량 회사채 목표 듀레이션 조정 및 금리 수혜/피해 섹터 MP 비중 리밸런싱(99% VaR 한도 내)`,
        wholesale: `[Wholesale · 이정무] 연기금·보험사 장기물 수요 및 액티브 운용사 리밸런싱 타깃 기관 세일즈 노트 3선 배포`,
        pb: `[PB · 이수/김유진/남서현/최만기] 개인·HNWI 고객 성향별(안정/중립/공격) 채권·배당 포트폴리오 리밸런싱 제안서 및 금소법 고지 완비`
      }
    };
  }
  if (isValueup) {
    return {
      source: "copilot-financial-engine",
      outputs: {
        engineer: `[Engineer · 정가연] "${raw}" 공시 파싱 · 자사주 소각 반영 EPS/BPS 자동 재계산 패킷 배포`,
        ib: `[IB · 김상우] 보통주자본비율(CET1) 여력 및 주주환원 확대에 따른 PBR 리레이팅 밸류에이션 메모 작성`,
        trading: `[Trading · 김의재] 밸류업·고배당 바스켓 비중 확대(+4%p) 및 자사주 매입 수급 구간 분할 편입 전략 수립`,
        wholesale: `[Wholesale · 이정무] 연기금·배당 패시브 자금 유입 추정 및 기관 브로커리지 세일즈 키포인트 정리`,
        pb: `[PB · 이수/김유진/남서현/최만기] 인컴·은퇴형 WM 고객 대상 분기배당+밸류업 포트폴리오 제안 및 세무 체크포인트 안내`
      }
    };
  }
  if (isFx) {
    return {
      source: "copilot-financial-engine",
      outputs: {
        engineer: `[Engineer · 정가연] "${raw}" 매크로 이상치 감지 · 업종별 환율·금리 민감도(FX Beta) 매트릭스 배포`,
        ib: `[IB · 김상우] 외화부채 보유 기업 조달 헤지 비용 및 달러 결제 수출기업 영업이익률 민감도 점검`,
        trading: `[Trading · 김의재] 듀레이션 방어 축소 및 달러 선물·옵션 테일리스크 헤지 가동, 수출 대형주 선별 편입`,
        wholesale: `[Wholesale · 이정무] 외국인 선물·현물 수급 방어 시나리오 및 기관 FX 헤지 세일즈 브리프 작성`,
        pb: `[PB · 이수/김유진/남서현/최만기] 환변동성 확대 구간 달러 자산(USD RP·단기채) 비중 점검 및 성향별 방어형 자산배분 가이드`
      }
    };
  }
  return {
    source: "copilot-financial-engine",
    outputs: {
      engineer: `[Engineer · 정가연] "${raw}" DART 공시 원문 수치(계약규모·기간·조건) 정규화 및 밸류체인 팩터 패킷 생성`,
      ib: `[IB · 김상우] 공시 기업의 매출·영업이익 기여도(OPM)와 1·2차 벤더 CAPEX/자금조달(ECM·DCM) 임팩트 분석`,
      trading: `[Trading · 김의재] 수혜 섹터 비중 Overweight 조정 및 단기 변동성 대비 선물 베이시스·손절 가드레일 설정`,
      wholesale: `[Wholesale · 이정무] 외국인·기관 롱온리 자금 수급 유입 시나리오 및 펀드매니저 콜 핵심 포인트 3선 작성`,
      pb: `[PB · 이수/김유진/남서현/최만기] 고객 투자성향별 핵심주·소부장 ETF 분할 접근 가이드 및 단일종목 편중 위험(금소법) 고지 완비`
    }
  };
}

export async function generateMarketChainBrief({
  eventText,
  useHermes = false,
  spawnImpl = spawn,
  timeoutMs = COPILOT_TIMEOUT_MS
}) {
  const fallback = buildStructuredFallback(eventText);
  if (!useHermes) return fallback;

  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const prompt = buildFinancialChainPrompt(eventText);
    let child;
    try {
      child = spawnImpl("hermes", ["-p", "engineer", "-z", prompt], {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, HERMES_QUIET: "1" }
      });
    } catch (error) {
      console.error("[hermes-copilot] spawn 실패, fallback 사용:", error.message);
      finish(fallback);
      return;
    }
    const timer = setTimeout(() => {
      console.error(`[hermes-copilot] 응답 지연(${timeoutMs}ms 초과), fallback 사용`);
      try { child.kill("SIGTERM"); } catch (_) {}
      finish(fallback);
    }, timeoutMs);

    child.stdout?.setEncoding?.("utf8");
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk ?? "");
    });
    child.stderr?.setEncoding?.("utf8");
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk ?? "");
    });
    child.once("error", (error) => {
      console.error("[hermes-copilot] 프로세스 오류, fallback 사용:", error.message);
      finish(fallback);
    });
    child.once("close", (code) => {
      const match = stdout.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          const parsed = JSON.parse(match[0]);
          if (parsed.engineer && parsed.ib && parsed.trading && parsed.wholesale && parsed.pb) {
            finish({ source: "hermes-copilot-live", outputs: parsed });
            return;
          }
        } catch (error) {
          console.error("[hermes-copilot] JSON 파싱 실패, fallback 사용:", error.message);
        }
      }
      const detail = stderr.trim() || stdout.trim();
      console.error(
        `[hermes-copilot] 유효한 JSON 응답을 받지 못해 fallback 사용 (종료코드=${code})${detail ? `: ${detail.slice(0, 300)}` : ""}`
      );
      finish(fallback);
    });
  });
}
