// KIS AI 가상오피스 — 직원 선택형 업무 지시 & 구조화된 업무 보고(Work Report) 엔진
// 2층(2F): 정가연(Engineer) · 김상우(IB) · 김의재(Trading) · 이정무(Wholesale)
// 1층(1F): 이수(PB) · 김유진(PB) · 남서현(PB) · 최만기(PB)
(() => {
  "use strict";

  let serial = 1;

  const DEPT_META = {
    engineer:  { code: "engineer",  name: "Engineer",  floor: 2, leadId: "jeonggayeon", color: "#3b6ea5" },
    ib:        { code: "ib",        name: "IB",        floor: 2, leadId: "kimsangwoo",  color: "#2b7a78" },
    trading:   { code: "trading",   name: "Trading",   floor: 2, leadId: "kimuijae",    color: "#6c4fb0" },
    wholesale: { code: "wholesale", name: "Wholesale", floor: 2, leadId: "leejungmoo",  color: "#d95d4e" },
    pb:        { code: "pb",        name: "PB",        floor: 1, leadId: "leesoo",      color: "#2e6b4f" }
  };

  const CANONICAL_STAFF_ORDER = [
    "jeonggayeon", // 2F Engineer
    "kimsangwoo",  // 2F IB
    "kimuijae",    // 2F Trading
    "leejungmoo",  // 2F Wholesale
    "leesoo",      // 1F PB (수석 총괄)
    "kimyujin",    // 1F PB (포트폴리오)
    "namseohyun",  // 1F PB (절세·인컴)
    "choimangi"    // 1F PB (연금·금소법 검수)
  ];

  const STAFF_HOME_ZONE = {
    jeonggayeon: "eng_desk",
    kimsangwoo:  "ib_desk",
    kimuijae:    "trading_desk",
    leejungmoo:  "wholesale_desk",
    leesoo:      "pb_desk_1",
    kimyujin:    "pb_desk_2",
    namseohyun:  "pb_desk_3",
    choimangi:   "pb_desk_4"
  };

  const STAFF_DEPT = {
    jeonggayeon: "engineer",
    kimsangwoo:  "ib",
    kimuijae:    "trading",
    leejungmoo:  "wholesale",
    leesoo:      "pb",
    kimyujin:    "pb",
    namseohyun:  "pb",
    choimangi:   "pb"
  };

  const STAFF_NAMES = {
    jeonggayeon: "정가연",
    kimsangwoo:  "김상우",
    kimuijae:    "김의재",
    leejungmoo:  "이정무",
    leesoo:      "이수",
    kimyujin:    "김유진",
    namseohyun:  "남서현",
    choimangi:   "최만기"
  };

  const STAFF_ROLES = {
    jeonggayeon: "Engineer · 데이터/퀀트",
    kimsangwoo:  "IB · 기업금융 분석",
    kimuijae:    "Trading · 자산운용",
    leejungmoo:  "Wholesale · 기관영업",
    leesoo:      "PB · 자산관리 총괄",
    kimyujin:    "PB · 포트폴리오 설계",
    namseohyun:  "PB · 절세/인컴 자문",
    choimangi:   "PB · 연금/금소법 검수"
  };

  const MARKET_EVENT_PRESETS = [
    {
      id: "rate_cut",
      category: "금리 변동 분석",
      badge: "기준금리 인하",
      title: "한국은행 기준금리 0.25%p 인하에 따른 투자 전략 수립",
      instruction: "한국은행 기준금리 25bp(0.25%p) 인하 결정에 따른 채권·주식 영향 분석 및 고객 안내 자료 준비",
      summary: "금리 인하로 채권 가격 상승 및 배당·성장주 투자 매력도 증가",
      staffReports: {
        jeonggayeon: {
          headline: "기준금리 0.25%p 인하 데이터 수집 및 수혜 업종 분류 완료",
          bullets: [
                "확인 내용: 한국은행 기준금리 3.00% → 2.75% 인하 발표 원문 및 시장 금리(국고채 3년물 -0.18%p 하락) 데이터 정리",
                "핵심 영향: 금리 하락 시 이자 부담이 줄어드는 성장주·리츠·배당주의 과거 평균 수익률이 시장 대비 우수함",
                "다음 조치: 정리된 금리 민감도 데이터를 IB(김상우)·Trading(김의재) 팀으로 전달 완료"
          ]
        },
        kimsangwoo: {
          headline: "기업들의 자금조달 이자 비용 절감 및 기업가치 상승 요인 분석",
          bullets: [
            "확인 내용: 우량 기업이 회사채를 발행할 때 부담하는 금리가 약 0.15~0.20%p 낮아져 이자 비용 절감 기대",
            "핵심 영향: 미래 현금흐름을 계산하는 할인율(WACC)이 낮아져 설비투자가 많은 반도체·바이오 기업의 적정 가치 상승",
            "다음 조치: 재무 구조 개선이 큰 핵심 기업 리스트를 운용·홀세일 팀에 공유"
          ]
        },
        kimuijae: {
          headline: "채권 만기(듀레이션) 확대 및 배당·성장주 비중 상향 조정안",
          bullets: [
            "운용 방향: 금리 추가 하락 시 가격 상승 폭이 큰 중장기 국채·우량 회사채 비중을 기존 대비 확대(만기 3.2년 → 4.6년)",
            "주식 비중: 고배당주 및 금리 인하 수혜 성장주 비중을 +5%p 늘리고 단기 현금성 자산 비중을 소폭 축소",
            "리스크 관리: 일간 최대 손실 한도(VaR) 범위 내에서 3회 분할 매수로 변동성 관리"
          ]
        },
        leejungmoo: {
          headline: "연기금·보험사 등 기관투자가 자금 유입 전망 및 영업 포인트",
          bullets: [
            "기관 동향: 연기금과 보험사는 예금·단기채 만기 자금을 장기 우량채와 배당주로 이동하려는 수요가 증가 중",
            "제안 포인트: 안정적인 배당 수익과 금리 인하 수혜를 동시에 볼 수 있는 기관용 바스켓 전략 3가지 정리",
            "다음 조치: 기관 수급 방향성을 1층 PB팀에 전달해 개인 고객 상담에도 참고하도록 공유"
          ]
        },
        leesoo: {
          headline: "예금 만기 고객을 위한 금리 인하 시기 맞춤 자산배분 방향",
          bullets: [
            "고객 상황: 정기예금 금리가 내려가면서 만기 자금을 어디에 굴릴지 고민하는 고객 문의가 가장 많음",
            "총괄 방향: 고객 성향을 '안정형·중립형·공격형' 3단계로 나누어 예금 대체용 채권과 배당 상품 조합을 제안",
            "업무 배분: 김유진(비중 설계), 남서현(절세 효과), 최만기(연금·유의사항 검수) 순으로 고객 안내문 작성 지시"
          ]
        },
        kimyujin: {
          headline: "고객 투자성향별(안정·중립·공격) 추천 포트폴리오 비중표",
          bullets: [
            "안정형 고객: 국고채·우량 회사채 60% + 단기 파킹형 RP 30% + 배당 ETF 10%로 예금 플러스 알파 추구",
            "중립/공격형 고객: 중장기 채권 40% + 고배당·밸류업 펀드 30% + 금리 인하 수혜 성장주 30% 분할 편입",
            "실행 방법: 한 번에 전액 매수하지 않고 2~3주에 걸쳐 나누어 리밸런싱하도록 안내"
          ]
        },
        namseohyun: {
          headline: "채권 투자 시 절세 혜택 및 고객 단골 질문(FAQ) 3가지 정리",
          bullets: [
            "절세 포인트: 금리 하락으로 발생하는 '채권 매매차익'은 비과세 대상이어서 금융소득종합과세 대상 고객에게 유리함",
            "핵심 FAQ: ① 지금 채권을 사도 늦지 않았는지 ② 예금과 무엇이 다른지 ③ 중도 매도가 가능한지 쉬운 문답으로 정리",
            "주의 안내: 개인별 과세 구간에 따라 세후 수익률이 달라질 수 있음을 함께 명시"
          ]
        },
        choimangi: {
          headline: "퇴직연금(IRP) 적용 가이드 및 소비자보호 필수 안내 문구 검수 완료",
          bullets: [
            "연금 계좌 활용: 퇴직연금(IRP/DC) 내 만기 도래 예금을 채권 혼합형 ETF와 배당 펀드로 교체하는 방안 제시",
            "검수 결과: 고객 안내문 내 '확정 수익'이나 '무조건 상승' 같은 과장 표현이 없는지 전수 점검하여 수정 완료",
            "필수 고지: 시장 금리 변동에 따라 원금 손실(0~100%)이 발생할 수 있다는 안내 문구 포함 확인(PASS)"
          ]
        }
      }
    },
    {
      id: "corp_disclosure",
      category: "기업 수주·실적 공시",
      badge: "대규모 공급계약",
      title: "반도체 HBM3E 2.8조원 공급계약 공시에 따른 기업·포트폴리오 분석",
      instruction: "삼성전자 차세대 HBM3E 2.8조원 규모 공급계약 공시 발표에 따른 실적 영향 및 고객 포트폴리오 대응안 작성",
      summary: "최근 매출액 대비 9.4% 규모의 대형 확정 수주로 반도체 및 부품·장비 업종 전반에 긍정적 영향",
      staffReports: {
        jeonggayeon: {
          headline: "공시 원문 핵심 수치(계약 금액·기간·조건) 추출 및 정합성 확인 완료",
          bullets: [
            "공시 핵심: 계약 규모 2조 8,400억원(최근 매출액 대비 9.4%), 계약 기간 약 1년, 선급금 15% 수령 조건 확인",
            "데이터 검증: 단순 양해각서(MOU)가 아닌 확정 공급계약임을 확인하고 함께 수혜를 받는 부품·장비 기업 목록 추출",
            "다음 조치: 검증된 공시 요약표를 IB(김상우)와 Trading(김의재) 팀으로 전송 완료"
          ]
        },
        kimsangwoo: {
          headline: "반도체 부문 영업이익 개선 효과 및 협력사(소부장) 파급 영향 분석",
          bullets: [
            "실적 기여도: 고부가가치 제품 비중이 늘어나면서 반도체 부문 영업이익률이 약 +2.3%p 개선될 것으로 추정",
            "협력사 효과: 생산 라인 증설에 따라 후공정 장비·부품 협력사들의 추가 수주 및 자금 조달 수요가 이어질 전망",
            "체크할 리스크: 고객사 납품 일정 변동 가능성과 차세대 제품 전환기 단가 협상 변수를 함께 명시"
          ]
        },
        kimuijae: {
          headline: "주식 포트폴리오 내 AI·반도체 업종 비중 확대 및 변동성 관리안",
          bullets: [
            "포트폴리오 조정: 하우스 모델 포트폴리오(MP) 내 반도체 및 AI 하드웨어 업종 비중을 기존 대비 +6%p 확대",
            "매매 전략: 공시 직후 단기 급등 시 추격 매수하기보다 3회 분할 편입으로 평균 매수가 관리",
            "리스크 관리: 주가지수 선물 헤지를 병행해 단기 차익실현 매물에 따른 흔들림 방어"
          ]
        },
        leejungmoo: {
          headline: "외국인·기관 수급 유입 전망 및 기관투자가 브리핑 자료 작성",
          bullets: [
            "수급 전망: 그동안 반도체 비중을 비워두었던 외국인 및 국내 기관 자금의 순매수 유입 가능성 높음",
            "브리핑 핵심: 확정 수주 금액이 시장 예상치를 상회했다는 점과 협력사까지 온기가 퍼진다는 3가지 근거 정리",
            "다음 조치: 기관 수급 동향 요약을 1층 PB팀에 전달"
          ]
        },
        leesoo: {
          headline: "개인·고액자산가 고객 대상 반도체 공시 안내 및 상담 총괄 방향",
          bullets: [
            "상담 포인트: 뉴스 헤드라인만 보고 추격 매수하려는 고객에게 정확한 계약 규모와 분할 접근 원칙을 안내",
            "맞춤 제안: 한 종목에 집중하기보다 대형 반도체주와 소부장 ETF를 적절히 나누어 담는 전략 권장",
            "업무 배분: 성향별 비중표(김유진), 세무·FAQ(남서현), 리스크 고지 검수(최만기) 순으로 보고서 완성"
          ]
        },
        kimyujin: {
          headline: "고객 성향별 반도체 대형주·소부장 ETF 분할 편입 가이드",
          bullets: [
            "중립형 고객: 전체 자산의 15~20% 이내에서 반도체 핵심 대형주와 배당주를 균형 있게 편입",
            "공격형 고객: 대형주 60% + 핵심 장비·소재 ETF 40% 조합으로 업종 전반의 성장 수혜 추구",
            "유의 사항: 이미 보유 비중이 높은 고객은 추가 매수 대신 목표 수익 구간별 분할 관리 권고"
          ]
        },
        namseohyun: {
          headline: "해외·국내 반도체 투자 시 세금 비교 및 고객 예상 질문 3선",
          bullets: [
            "세금 비교: 국내 상장 주식 매매차익은 비과세(대주주 제외)인 반면, 국내 상장 해외 ETF는 배당소득세 대상임을 안내",
            "예상 질문 FAQ: ① 이번 수주가 실제 이익에 언제 반영되는지 ② 협력사 ETF와 개별주 중 무엇이 나은지 정리",
            "상담 팁: 절세 계좌(ISA·연금저축)를 활용하면 ETF 과세 이연 효과를 누릴 수 있음을 안내"
          ]
        },
        choimangi: {
          headline: "단일 업종 편중 위험 안내 및 소비자보호 문구 최종 검수 완료",
          bullets: [
            "연금 계좌 안내: 퇴직연금 계좌에서는 위험자산 한도(70%) 내에서 반도체 ETF와 채권형 자산을 함께 운용하도록 가이드",
            "검수 결과: '목표주가 100% 달성 확정' 같은 단정적 문구를 제거하고 조건부 전망 표현으로 수정 완료",
            "필수 고지: 업황 및 환율 변동에 따라 원금 손실이 발생할 수 있다는 투자 유의사항 표기 확인(PASS)"
          ]
        }
      }
    },
    {
      id: "valueup_buyback",
      category: "주주환원·밸류업 공시",
      badge: "자사주 소각·배당",
      title: "금융지주 1조원 자사주 매입·소각 및 주주환원율 50% 공시 분석",
      instruction: "대형 금융지주의 1조원 규모 자사주 매입·소각 및 중장기 주주환원율 50% 달성 계획 공시에 따른 투자 분석 및 고객 안내",
      summary: "유통 주식 수 감소로 주당 가치가 높아지고 분기 배당 매력도가 크게 상승",
      staffReports: {
        jeonggayeon: {
          headline: "자사주 소각 규모(발행주식의 4.8%) 및 주당순이익(EPS) 증가율 계산 완료",
          bullets: [
            "공시 핵심: 1조원 규모 자사주 매입 후 전량 소각 결정, 중장기 주주환원율 50% 달성 로드맵 발표",
            "자동 계산: 전체 주식 수가 약 4.8% 줄어들면서 당기순이익이 같아도 주당순이익(EPS)이 약 +4.9% 상승하는 효과 확인",
            "다음 조치: 주주환원 지표 데이터를 IB·Trading 팀에 전달"
          ]
        },
        kimsangwoo: {
          headline: "자본비율(CET1) 건전성 점검 및 기업가치 재평가(Re-rating) 분석",
          bullets: [
            "재무 건전성: 보통주자본비율(CET1)이 13.35%로 관리 기준(13%)을 안정적으로 웃돌아 추가 주주환원 여력이 충분함",
            "기업가치 영향: 현재 주가순자산비율(PBR) 0.55배 수준에서 주주환원 확대로 0.75배 수준까지 가치 재평가 기대",
            "체크할 리스크: 환율 급등 시 외화 위험가중자산이 늘어날 수 있는 점을 모니터링 항목으로 명시"
          ]
        },
        kimuijae: {
          headline: "고배당·밸류업 바스켓 비중 +4%p 확대 및 분할 편입 전략",
          bullets: [
            "운용 전략: 하우스 포트폴리오 내 금융·밸류업 우량주 바스켓 비중을 +4%p 상향 조정",
            "수급 활용: 회사의 자사주 매입이 꾸준히 진행되는 기간 동안 하방 지지력이 강하므로 조정 시 분할 매수",
            "리스크 관리: 배당락 전후 변동성과 금리 변동을 함께 고려해 포지션 한도 관리"
          ]
        },
        leejungmoo: {
          headline: "연기금·배당 펀드 자금 유입 추산 및 기관 세일즈 포인트 정리",
          bullets: [
            "기관 수급: 밸류업 지수 및 고배당 패시브 펀드들의 리밸런싱 자금 유입이 이어질 것으로 전망",
            "핵심 포인트: 단순 일회성 배당이 아니라 자사주 소각을 통한 지속적인 주당 가치 상승이라는 점을 기관에 강조",
            "다음 조치: 기관 배당주 선호 흐름을 1층 PB팀에 공유"
          ]
        },
        leesoo: {
          headline: "은퇴·배당 선호 고객을 위한 분기배당 & 밸류업 자산배분 전략",
          bullets: [
            "고객 니즈: 매월 또는 매 분기 꾸준한 현금흐름(배당)을 원하면서도 주가 안정을 바라는 고객에게 최적의 대안",
            "총괄 방향: 예금 이자만으로는 부족한 은퇴 생활자 및 법인 고객에게 밸류업 배당주·ETF 포트폴리오 제안",
            "업무 배분: 비중 설계(김유진), 배당소득세 절세 안내(남서현), 연금·금소법 검수(최만기) 순으로 진행"
          ]
        },
        kimyujin: {
          headline: "현금흐름 추구형 고객을 위한 분기배당주 + 채권 혼합 포트폴리오",
          bullets: [
            "추천 구성: 우량 채권 50% + 금융·통신·자동차 등 분기배당/밸류업 ETF 35% + 현금성 RP 15%",
            "기대 효과: 연 4~5%대 예상 배당수익률과 자사주 소각에 따른 주가 하방 경직성을 동시에 확보",
            "운용 팁: 분기 배당금을 재투자하거나 생활비 현금흐름으로 활용하도록 맞춤 설계"
          ]
        },
        namseohyun: {
          headline: "금융소득종합과세(2,000만원 기준) 점검 및 절세 계좌 활용법 안내",
          bullets: [
            "세무 체크: 연간 이자·배당 소득이 2,000만원을 넘으면 종합과세 대상이 되므로 사전 한도 점검 필수",
            "절세 솔루션: 중개형 ISA 계좌나 연금저축·IRP 계좌에서 배당 ETF에 투자해 비과세·저율과세 혜택을 받는 방법 안내",
            "고객 FAQ: 배당 기준일 변경(선배당금 확정·후투자) 제도를 쉽게 설명한 안내문 작성"
          ]
        },
        choimangi: {
          headline: "연금 계좌 배당금 재투자 가이드 및 소비자보호 문구 최종 검수",
          bullets: [
            "연금 활용: IRP·연금저축에서 배당금을 세금 공제 없이 100% 재투자해 복리 효과를 높이는 전략 안내",
            "검수 결과: '배당금 평생 보장' 같은 오해 소지 문구를 '경영 실적 및 이사회 결의에 따라 변동 가능'으로 명확히 수정",
            "필수 고지: 주식형·배당형 상품 역시 주가 변동에 따른 원금 손실 가능성이 있음을 명시(PASS)"
          ]
        }
      }
    }
  ];

  let presetCursor = 0;

  function classifyMarketEvent(text) {
    const raw = String(text || "").trim();
    if (/자사주|소각|밸류업|배당|주주환원|CET1|지주/i.test(raw)) return MARKET_EVENT_PRESETS[2];
    if (/공시|수주|공급계약|실적|삼성|하이닉스|HBM|반도체|M&A|유상증자|DART/i.test(raw)) return MARKET_EVENT_PRESETS[1];
    return MARKET_EVENT_PRESETS[0];
  }

  // 사용자의 자유 지시문(customInstruction)에 맞춰 각 직원의 업무 보고서를 이해하기 쉬운 구조(핵심 요약 + 상세 항목 3줄)로 생성
  // aiReports가 주어지면(Hermes/Copilot이 실제로 생성한 결과) 템플릿 대신 그 내용을 그대로 사용한다.
  function buildStructuredStaffReport(staffId, eventSpec, customInstruction, aiReports) {
    const aiReport = aiReports && aiReports[staffId];
    if (aiReport && aiReport.headline) {
      return {
        staffId,
        name: STAFF_NAMES[staffId],
        role: STAFF_ROLES[staffId],
        dept: STAFF_DEPT[staffId],
        headline: aiReport.headline,
        bullets: Array.isArray(aiReport.bullets) ? aiReport.bullets.slice() : [],
        isAiGenerated: true
      };
    }

    const base = eventSpec.staffReports?.[staffId] || MARKET_EVENT_PRESETS[0].staffReports[staffId];
    const topic = customInstruction || eventSpec.title;
    const isCustom =
      customInstruction &&
      !MARKET_EVENT_PRESETS.some((p) => p.instruction === customInstruction || p.title === customInstruction);

    if (!isCustom) {
      return {
        staffId,
        name: STAFF_NAMES[staffId],
        role: STAFF_ROLES[staffId],
        dept: STAFF_DEPT[staffId],
        headline: base.headline,
        bullets: base.bullets.slice()
      };
    }

    // 사용자가 직접 입력한 주제일 때, 그 주제를 반영해 친절하고 정돈된 보고서 생성
    const customTemplates = {
      jeonggayeon: {
        headline: `'${topic}' 관련 기초 데이터 수집 및 핵심 수치 검증 완료`,
        bullets: [
          `확인 내용: 요청하신 '${topic}' 관련 공식 공시·지표 원문과 시장 데이터를 수집하여 이상 여부를 점검했습니다.`,
          `핵심 요약: 관련 업종 및 시장 지표의 과거 평균 변동 폭과 핵심 수치를 한눈에 비교할 수 있도록 표로 정리했습니다.`,
          `다음 조치: 검증된 기초 데이터를 다음 담당 직원에게 전달하여 심층 분석을 이어가도록 조치했습니다.`
        ]
      },
      kimsangwoo: {
        headline: `'${topic}'에 따른 기업 재무 영향 및 적정 가치(밸류에이션) 분석`,
        bullets: [
          `재무 영향: 해당 이슈가 관련 기업의 매출·영업이익과 자금 조달 비용에 미치는 실질적인 영향을 분석했습니다.`,
          `긍정/유의 요인: 기대되는 성장 기회뿐만 아니라 일정 지연이나 비용 증가 같은 주의할 리스크 요인도 함께 정리했습니다.`,
          `다음 조치: 운용 및 영업 부서에서 바로 참고할 수 있도록 핵심 재무 요약을 인계했습니다.`
        ]
      },
      kimuijae: {
        headline: `'${topic}' 반영 포트폴리오 비중 조정안 및 리스크 관리 기준`,
        bullets: [
          `운용 방향: 수혜가 예상되는 자산군(채권·배당·핵심 성장주)의 권장 편입 비중과 현금 보유 비율을 산출했습니다.`,
          `실행 원칙: 단기 변동성에 흔들리지 않도록 2~3회 분할 편입 기준과 목표 수익/손절 관리 구간을 설정했습니다.`,
          `리스크 점검: 하우스 위험 한도(VaR) 범위 내에서 안전하게 운용 가능한 수준임을 확인했습니다.`
        ]
      },
      leejungmoo: {
        headline: `'${topic}' 관련 주요 기관·외국인 수급 동향 및 영업 포인트`,
        bullets: [
          `수급 흐름: 연기금·자산운용사·외국인 투자자들이 이번 이슈에 어떻게 반응하고 자금을 이동하는지 정리했습니다.`,
          `핵심 포인트: 기관 및 법인 고객에게 제안할 수 있는 핵심 투자 포인트 3가지를 요약했습니다.`,
          `다음 조치: 1층 PB팀이 개인 고객 상담에도 활용할 수 있도록 기관 수급 요약을 공유했습니다.`
        ]
      },
      leesoo: {
        headline: `'${topic}' 관련 고객 자산관리(WM) 총괄 대응 방향 수립`,
        bullets: [
          `상담 방향: 고객분들이 가장 궁금해할 핵심 쟁점을 짚어주고 불안감을 덜어주는 맞춤형 자산배분 가이드를 마련했습니다.`,
          `성향별 접근: 안정형·중립형·공격형 고객의 상황에 맞게 무리 없는 리밸런싱 선택지를 제시합니다.`,
          `팀 분담: 포트폴리오 비중(김유진), 세무·FAQ(남서현), 연금·소비자보호 검수(최만기)를 거쳐 완성도를 높였습니다.`
        ]
      },
      kimyujin: {
        headline: `'${topic}' 맞춤 고객 투자성향별 추천 포트폴리오 구성안`,
        bullets: [
          `안정 추구형: 원금 변동성을 낮추는 우량 채권·RP 중심에 일부 배당 자산을 더한 안정적 비중을 설계했습니다.`,
          `중립·성장형: 핵심 수혜 업종 ETF와 우량 자산을 분산 편입하여 중장기 수익을 추구하는 구성을 제안합니다.`,
          `실행 가이드: 보유 자산 중 교체가 필요한 항목과 분할 매수 일정을 알기 쉽게 정리했습니다.`
        ]
      },
      namseohyun: {
        headline: `'${topic}' 투자 시 절세 방법 및 고객 예상 질문(FAQ) 답변서`,
        bullets: [
          `절세 팁: 비과세·분리과세 혜택이나 ISA·연금 계좌를 활용해 세후 실질 수익률을 높이는 방법을 정리했습니다.`,
          `예상 질문 3선: 고객이 상담 시 가장 먼저 물어볼 질문 3가지와 이해하기 쉬운 모범 답변을 작성했습니다.`,
          `안내 사항: 금융소득종합과세 여부 등 개인별 과세 상황에 따른 체크포인트를 덧붙였습니다.`
        ]
      },
      choimangi: {
        headline: `'${topic}' 안내 자료의 금소법 준수 여부 및 투자 유의사항 최종 검수`,
        bullets: [
          `연금 계좌 활용: 퇴직연금(IRP/DC) 및 개인연금 계좌 내에서 안전하게 적용할 수 있는 자산 배분 기준을 점검했습니다.`,
          `표현 검수: '무조건 수익', '원금 보장' 같은 과장·단정적 표현이 없는지 확인하고 객관적인 설명으로 다듬었습니다.`,
          `최종 판정: 원금 손실 가능성 고지 및 투자자 유의사항 포함 여부를 확인하여 최종 통과(PASS) 처리했습니다.`
        ]
      }
    };

    const spec = customTemplates[staffId] || customTemplates.jeonggayeon;
    return {
      staffId,
      name: STAFF_NAMES[staffId],
      role: STAFF_ROLES[staffId],
      dept: STAFF_DEPT[staffId],
      headline: spec.headline,
      bullets: spec.bullets
    };
  }

  function buildStaffWorkSpec(staffId, eventSpec, customInstruction, aiReports) {
    const report = buildStructuredStaffReport(staffId, eventSpec, customInstruction, aiReports);
    const shortBubbles = {
      jeonggayeon: "공시·시장 데이터를 확인해서 보기 쉽게 정리하고 있어요!",
      kimsangwoo: "기업 실적과 재무에 어떤 영향이 있는지 분석 중입니다.",
      kimuijae: "포트폴리오 비중과 리스크 관리 기준을 계산하고 있어요.",
      leejungmoo: "연기금·외국인 수급 흐름과 기관 동향을 정리 중입니다.",
      leesoo: "고객 성향별 자산관리 총괄 방향을 잡고 있어요.",
      kimyujin: "안정형·중립형·공격형 추천 포트폴리오 표를 만들고 있어요.",
      namseohyun: "절세 포인트와 고객 예상 질문(FAQ) 답변을 정리 중입니다.",
      choimangi: "과장된 표현은 없는지 금소법 기준으로 꼼꼼히 검수하고 있어요."
    };

    return {
      staffId,
      dept: STAFF_DEPT[staffId],
      zoneId: STAFF_HOME_ZONE[staffId],
      state: staffId === "choimangi" ? "review" : "working",
      message: report.headline,
      durationMs: 2200,
      line: shortBubbles[staffId] || report.headline,
      report
    };
  }

  function buildChainSteps(eventSpec, selectedStaffIds, customInstruction, aiReports) {
    const requested =
      Array.isArray(selectedStaffIds) && selectedStaffIds.length
        ? selectedStaffIds.filter((id) => CANONICAL_STAFF_ORDER.includes(id))
        : CANONICAL_STAFF_ORDER.slice();

    const ordered = CANONICAL_STAFF_ORDER.filter((id) => requested.includes(id));
    const activeIds = ordered.length ? ordered : CANONICAL_STAFF_ORDER.slice();

    const steps = [];
    for (let i = 0; i < activeIds.length; i += 1) {
      const currentId = activeIds[i];
      const workSpec = buildStaffWorkSpec(currentId, eventSpec, customInstruction, aiReports);
      if (!workSpec) continue;

      if (i > 0) {
        const prevId = activeIds[i - 1];
        const prevDept = STAFF_DEPT[prevId];
        const currDept = STAFF_DEPT[currentId];
        if (prevDept !== currDept || i === 1) {
          steps.push({
            staffId: prevId,
            dept: prevDept,
            zoneId: STAFF_HOME_ZONE[currentId],
            state: "working",
            isHandoff: true,
            message: `${STAFF_NAMES[currentId]}님에게 분석 내용 전달`,
            durationMs: 1300,
            line: `${STAFF_NAMES[currentId]}님, 방금 정리한 분석 자료 전달드려요. 이어서 부탁드립니다!`
          });
        }
      }

      steps.push(workSpec);
    }

    const reporterId = activeIds[0];
    steps.push({
      staffId: reporterId,
      dept: STAFF_DEPT[reporterId],
      zoneId: STAFF_HOME_ZONE[reporterId],
      state: "done",
      message: "업무 보고서 제출 완료",
      durationMs: 1600,
      line: `지시하신 업무 분석을 마치고 '업무 보고' 창에 정리해 올렸습니다!`
    });

    return steps;
  }

  function makeEventTask(input, options = {}) {
    let preset;
    let customInstruction = "";
    if (typeof input === "string") {
      customInstruction = input.trim();
      preset = classifyMarketEvent(customInstruction);
    } else if (input && input.id && MARKET_EVENT_PRESETS.some((p) => p.id === input.id)) {
      preset = MARKET_EVENT_PRESETS.find((p) => p.id === input.id);
      customInstruction = input.instruction || preset.instruction;
    } else if (input && input.instruction) {
      customInstruction = String(input.instruction).trim();
      preset = classifyMarketEvent(customInstruction);
    } else {
      preset = MARKET_EVENT_PRESETS[0];
      customInstruction = preset.instruction;
    }

    const selectedStaffIds =
      Array.isArray(options.selectedStaffIds) && options.selectedStaffIds.length
        ? options.selectedStaffIds.slice()
        : input && Array.isArray(input.selectedStaffIds) && input.selectedStaffIds.length
        ? input.selectedStaffIds.slice()
        : CANONICAL_STAFF_ORDER.slice();

    const aiReports = options.aiReports || null;

    const effectiveTitle =
      options.title ||
      (customInstruction && customInstruction !== preset.instruction
        ? customInstruction
        : preset.title);

    const steps = buildChainSteps(preset, selectedStaffIds, customInstruction, aiReports);
    const participantNames = selectedStaffIds.map((id) => STAFF_NAMES[id] || id).join(", ");

    // 하위 호환용 부서별 요약 텍스트
    const outputs = {
      engineer: buildStructuredStaffReport("jeonggayeon", preset, customInstruction, aiReports).headline,
      ib: buildStructuredStaffReport("kimsangwoo", preset, customInstruction, aiReports).headline,
      trading: buildStructuredStaffReport("kimuijae", preset, customInstruction, aiReports).headline,
      wholesale: buildStructuredStaffReport("leejungmoo", preset, customInstruction, aiReports).headline,
      pb: buildStructuredStaffReport("leesoo", preset, customInstruction, aiReports).headline
    };

    return {
      id: `KIS-${String(serial++).padStart(4, "0")}`,
      presetId: preset.id,
      category: preset.category,
      badge: preset.badge,
      selectedStaffIds,
      dept: `담당: ${participantNames}`,
      title: effectiveTitle,
      instruction: customInstruction || preset.instruction,
      summary: preset.summary,
      isAiGenerated: Boolean(aiReports),
      outputs,
      completedDepts: [],
      result: `${selectedStaffIds.length}명 업무 보고 완료`,
      steps,
      stepIndex: -1,
      reworked: false,
      status: "queued",
      createdAt: new Date().toISOString()
    };
  }

  function nextPresetEvent(selectedStaffIds) {
    const preset = MARKET_EVENT_PRESETS[presetCursor % MARKET_EVENT_PRESETS.length];
    presetCursor += 1;
    return makeEventTask(preset, { selectedStaffIds });
  }

  function getPresetById(id, selectedStaffIds) {
    const found = MARKET_EVENT_PRESETS.find((p) => p.id === id) || MARKET_EVENT_PRESETS[0];
    return makeEventTask(found, { selectedStaffIds });
  }

  window.KIS_EVENTS = {
    DEPT_META,
    CANONICAL_STAFF_ORDER,
    STAFF_NAMES,
    STAFF_ROLES,
    STAFF_DEPT,
    MARKET_EVENT_PRESETS,
    classifyMarketEvent,
    buildStructuredStaffReport,
    buildChainSteps,
    makeTask: makeEventTask,
    nextSample: nextPresetEvent,
    getPresetById
  };
  window.MC_EVENTS = window.KIS_EVENTS;
})();
