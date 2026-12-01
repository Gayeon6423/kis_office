import { spawn } from "node:child_process";

// Codex 대신 GitHub Copilot 기반(Hermes provider: copilot)으로 KIS 오피스
// 8인 직원(Engineer·IB·Trading·Wholesale·PB 4인) 개별 업무 보고를 생성한다.
// 8인분 구조화 JSON 생성은 Copilot 응답 지연이 커서(실측 5~40초+) 충분히 넉넉한 타임아웃을 둔다.
export const COPILOT_TIMEOUT_MS = 120_000;

// office/core/events.js의 CANONICAL_STAFF_ORDER와 동일한 8인 체계
export const STAFF_META = {
  jeonggayeon: { name: "정가연", dept: "engineer", role: "Engineer · 데이터/퀀트" },
  kimsangwoo: { name: "김상우", dept: "ib", role: "IB · 기업금융 분석" },
  kimuijae: { name: "김의재", dept: "trading", role: "Trading · 자산운용" },
  leejungmoo: { name: "이정무", dept: "wholesale", role: "Wholesale · 기관영업" },
  leesoo: { name: "이수", dept: "pb", role: "PB · 자산관리 총괄" },
  kimyujin: { name: "김유진", dept: "pb", role: "PB · 포트폴리오 설계" },
  namseohyun: { name: "남서현", dept: "pb", role: "PB · 절세·인컴 자문" },
  choimangi: { name: "최만기", dept: "pb", role: "PB · 연금·금소법 검수" }
};
export const STAFF_ORDER = Object.keys(STAFF_META);
// 부서별 요약(outputs)에 대표로 쓰이는 리드 직원 (하위 호환용 5개 키)
const DEPT_LEAD = { engineer: "jeonggayeon", ib: "kimsangwoo", trading: "kimuijae", wholesale: "leejungmoo", pb: "leesoo" };

export function buildFinancialChainPrompt(eventText) {
  const roster = STAFF_ORDER.map((id) => `${id}(${STAFF_META[id].name}·${STAFF_META[id].role})`).join(", ");
  return [
    `너는 한국투자증권(KIS) AI 가상오피스의 8인 직원(${roster}) 통합 엔진이다.`,
    `입력된 시장 이벤트: "${eventText}"`,
    "아래 8개 키를 가진 순수 JSON 객체만 출력하라(코드펜스·머리말 금지).",
    '각 값은 {"headline": "한 줄 핵심 요약(한국어)", "bullets": ["세부 항목1", "세부 항목2", "세부 항목3"]} 형태여야 하며,',
    "각 직원의 역할 관점에서 작성하고 금소법 금지 표현(무조건·원금보장·100%확실)은 절대 쓰지 않는다.",
    `{"jeonggayeon":{"headline":"...","bullets":["...","..."]},"kimsangwoo":{"headline":"...","bullets":["...","..."]},"kimuijae":{"headline":"...","bullets":["...","..."]},"leejungmoo":{"headline":"...","bullets":["...","..."]},"leesoo":{"headline":"...","bullets":["...","..."]},"kimyujin":{"headline":"...","bullets":["...","..."]},"namseohyun":{"headline":"...","bullets":["...","..."]},"choimangi":{"headline":"...","bullets":["...","..."]}}`
  ].join("\n");
}

function buildStaffFallback(raw) {
  return {
    jeonggayeon: {
      headline: `'${raw}' 관련 기초 데이터 수집 및 핵심 수치 검증 완료`,
      bullets: [
        `확인 내용: '${raw}' 관련 공식 공시·지표 원문과 시장 데이터를 수집하여 이상 여부를 점검했습니다.`,
        `핵심 요약: 관련 업종 및 시장 지표의 과거 평균 변동 폭과 핵심 수치를 한눈에 비교할 수 있도록 정리했습니다.`,
        `다음 조치: 검증된 기초 데이터를 IB(김상우)·Trading(김의재) 팀으로 전달 완료했습니다.`
      ]
    },
    kimsangwoo: {
      headline: `'${raw}'에 따른 기업 재무 영향 및 적정 가치(밸류에이션) 분석`,
      bullets: [
        `재무 영향: 해당 이슈가 관련 기업의 매출·영업이익과 자금 조달 비용에 미치는 실질적인 영향을 분석했습니다.`,
        `긍정/유의 요인: 기대되는 성장 기회뿐만 아니라 주의할 리스크 요인도 함께 정리했습니다.`,
        `다음 조치: 운용 및 영업 부서에서 바로 참고할 수 있도록 핵심 재무 요약을 인계했습니다.`
      ]
    },
    kimuijae: {
      headline: `'${raw}' 반영 포트폴리오 비중 조정안 및 리스크 관리 기준`,
      bullets: [
        `운용 방향: 수혜가 예상되는 자산군의 권장 편입 비중과 현금 보유 비율을 산출했습니다.`,
        `실행 원칙: 2~3회 분할 편입 기준과 목표 수익/손절 관리 구간을 설정했습니다.`,
        `리스크 점검: 하우스 위험 한도(VaR) 범위 내에서 안전하게 운용 가능한 수준임을 확인했습니다.`
      ]
    },
    leejungmoo: {
      headline: `'${raw}' 관련 주요 기관·외국인 수급 동향 및 영업 포인트`,
      bullets: [
        `수급 흐름: 연기금·자산운용사·외국인 투자자들의 자금 이동을 정리했습니다.`,
        `핵심 포인트: 기관 및 법인 고객에게 제안할 수 있는 핵심 투자 포인트 3가지를 요약했습니다.`,
        `다음 조치: 1층 PB팀이 개인 고객 상담에도 활용할 수 있도록 기관 수급 요약을 공유했습니다.`
      ]
    },
    leesoo: {
      headline: `'${raw}' 관련 고객 자산관리(WM) 총괄 대응 방향 수립`,
      bullets: [
        `상담 방향: 고객이 가장 궁금해할 핵심 쟁점을 짚어주는 맞춤형 자산배분 가이드를 마련했습니다.`,
        `성향별 접근: 안정형·중립형·공격형 고객 상황에 맞는 리밸런싱 선택지를 제시합니다.`,
        `팀 분담: 포트폴리오 비중(김유진), 세무·FAQ(남서현), 연금·소비자보호 검수(최만기)를 거쳐 완성도를 높였습니다.`
      ]
    },
    kimyujin: {
      headline: `'${raw}' 맞춤 고객 투자성향별 추천 포트폴리오 구성안`,
      bullets: [
        `안정 추구형: 우량 채권·RP 중심에 일부 배당 자산을 더한 안정적 비중을 설계했습니다.`,
        `중립·성장형: 핵심 수혜 업종 ETF와 우량 자산을 분산 편입하는 구성을 제안합니다.`,
        `실행 가이드: 교체가 필요한 항목과 분할 매수 일정을 알기 쉽게 정리했습니다.`
      ]
    },
    namseohyun: {
      headline: `'${raw}' 투자 시 절세 방법 및 고객 예상 질문(FAQ) 답변서`,
      bullets: [
        `절세 팁: ISA·연금 계좌를 활용해 세후 실질 수익률을 높이는 방법을 정리했습니다.`,
        `예상 질문 3선: 고객 상담 시 자주 나오는 질문과 모범 답변을 작성했습니다.`,
        `안내 사항: 금융소득종합과세 여부 등 개인별 과세 체크포인트를 덧붙였습니다.`
      ]
    },
    choimangi: {
      headline: `'${raw}' 안내 자료의 금소법 준수 여부 및 투자 유의사항 최종 검수`,
      bullets: [
        `연금 계좌 활용: 퇴직연금(IRP/DC) 내에서 안전하게 적용할 수 있는 배분 기준을 점검했습니다.`,
        `표현 검수: '무조건 수익', '원금 보장' 같은 과장·단정적 표현이 없는지 확인했습니다.`,
        `최종 판정: 원금 손실 가능성 고지 및 투자자 유의사항 포함 여부를 확인하여 최종 통과(PASS) 처리했습니다.`
      ]
    }
  };
}

function deriveDeptOutputs(staffReports) {
  const outputs = {};
  for (const [dept, leadId] of Object.entries(DEPT_LEAD)) {
    outputs[dept] = staffReports[leadId]?.headline || "";
  }
  return outputs;
}

export function buildStructuredFallback(eventText) {
  const raw = String(eventText || "").trim() || "시장 이벤트";
  const staffReports = buildStaffFallback(raw);
  return { source: "copilot-financial-engine", outputs: deriveDeptOutputs(staffReports), staffReports };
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
          const isValid = STAFF_ORDER.every(
            (id) => parsed[id] && typeof parsed[id].headline === "string" && Array.isArray(parsed[id].bullets)
          );
          if (isValid) {
            finish({ source: "hermes-copilot-live", outputs: deriveDeptOutputs(parsed), staffReports: parsed });
            return;
          }
          console.error("[hermes-copilot] 8인 직원 키 누락/형식 오류, fallback 사용");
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
