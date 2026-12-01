// KIS AI 가상오피스 — 금융 시장 이벤트 연쇄 작동(Chain Reaction) & 다중 직원 선택 엔진
// 2층(2F): 정가연(Engineer) · 김상우(IB) · 김의재(Trading) · 이정무(Wholesale)
// 1층(1F): 이수(PB) · 김유진(PB) · 남서현(PB) · 최만기(PB)
(() => {
  "use strict";

  let serial = 1;

  const DEPT_META = {
    engineer:  { code: "engineer",  name: "Engineer",  floor: 2, leadId: "jeonggayeon", color: "#2563EB" },
    ib:        { code: "ib",        name: "IB",        floor: 2, leadId: "kimsangwoo",  color: "#0891B2" },
    trading:   { code: "trading",   name: "Trading",   floor: 2, leadId: "kimuijae",    color: "#7C3AED" },
    wholesale: { code: "wholesale", name: "Wholesale", floor: 2, leadId: "leejungmoo",  color: "#E11D48" },
    pb:        { code: "pb",        name: "PB",        floor: 1, leadId: "leesoo",      color: "#059669" }
  };

  // 표준 연쇄 순서 (2F -> 1F)
  const CANONICAL_STAFF_ORDER = [
    "jeonggayeon", // 2F Engineer
    "kimsangwoo",  // 2F IB
    "kimuijae",    // 2F Trading
    "leejungmoo",  // 2F Wholesale
    "leesoo",      // 1F PB (HNWI 총괄)
    "kimyujin",    // 1F PB (WM 포트폴리오)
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

  const MARKET_EVENT_PRESETS = [
    {
      id: "rate_cut",
      category: "금리 변동",
      badge: "BOK 금통위",
      title: "한국은행 기준금리 25bp 전격 인하 (3.00% → 2.75%)",
      instruction: "[금리 변동] 한국은행 금융통화위원회 기준금리 25bp 인하(3.00%→2.75%) 결정 및 국고채 3년물 -18bp 급락",
      summary: "기준금리 -25bp 인하 · 국고채 강세(Bull Steepening) · 회사채 AA- 스프레드 축소",
      metrics: {
        policyRate: "3.00% → 2.75% (-25bp)",
        ktb3y: "2.62% (-18bp)",
        ktb10y: "2.78% (-12bp)",
        creditSpread: "AA- 회사채 스프레드 -6bp 축소 전망"
      },
      outputs: {
        engineer: "[Engineer · 정가연] BOK 금통위 결정문 파싱 완료 · 금리 민감도(Duration Beta) 상위 섹터/종목 JSON 패킷 배포",
        ib: "[IB · 김상우] AA급 회사채(DCM) 발행금리 -15~20bp 절감 · WACC -22bp 하락에 따른 성장주 DCF 밸류에이션 상향",
        trading: "[Trading · 김의재] 채권 포트폴리오 듀레이션 3.2년 → 4.6년(+1.4년) 확대 · 성장/배당주 비중 +5%p (VaR 99% 한도 내)",
        wholesale: "[Wholesale · 이정무] 연기금·보험사 장기채 교차 매수 및 배당·성장 바스켓 리밸런싱 기관 세일즈 노트 3선 배포",
        pb: "[PB 본부 · 이수/김유진/남서현/최만기] 예금 만기 HNWI·리테일 고객용 '중장기 국채+배당주+절세채권' 포트폴리오 제안서 및 금소법 고지 완비"
      }
    },
    {
      id: "corp_disclosure",
      category: "주요 기업 공시",
      badge: "DART 단일판매·공급계약",
      title: "삼성전자 차세대 HBM3E 12단 2.8조원 공급계약 공시",
      instruction: "[주요 기업 공시] DART 단일판매·공급계약체결: 글로벌 AI 가속기향 HBM3E 12단 2.8조원 규모 공급계약 및 라인 증설 공시",
      summary: "HBM3E 12단 2.8조원 확정 수주 · 반도체 소부장 CAPEX 연쇄 발주 · 영업이익 컨센서스 +11% 상향",
      metrics: {
        contractSize: "2조 8,400억원 (매출액 대비 9.4%)",
        contractPeriod: "2026.12 ~ 2027.11 (선급금 15%)",
        opmImpact: "DS부문 영업이익률 +2.3%p 개선 추정"
      },
      outputs: {
        engineer: "[Engineer · 정가연] DART 전자공시 원문 수치 추출(계약규모 2.84조, 해지조건 유무) 및 반도체 밸류체인 상관계수 패킷 생성",
        ib: "[IB · 김상우] 메모리 CAPEX 증설에 따른 1차 소부장 벤더 ECM/메자닌 조달 수요 분석 및 목표 EV/EBITDA 멀티플 리레이팅 메모",
        trading: "[Trading · 김의재] 에쿼티 MP 내 반도체·AI 하드웨어 비중 Neutral → Overweight(+6%p) 상향 · 선물 베이시스 헤지 병행",
        wholesale: "[Wholesale · 이정무] 외국인 패시브/롱온리 자금 반도체 바스켓 순매수 전환 시나리오 및 기관 세일즈 콜 키포인트 3선",
        pb: "[PB 본부 · 이수/김유진/남서현/최만기] 고객 성향별 AI 반도체 핵심주+소부장 ETF 분할매수 가이드 및 단일종목 편중 리스크(금소법) 안내문"
      }
    },
    {
      id: "valueup_buyback",
      category: "기업가치 제고 공시",
      badge: "KRX 밸류업 공시",
      title: "대형 금융지주 1조원 자사주 매입·소각 및 주주환원율 50% 공시",
      instruction: "[기업가치 제고 공시] 주요 금융지주 자사주 1조원 매입·전량 소각 및 중장기 총주주환원율 50% 달성 기업가치 제고 계획 공시",
      summary: "자사주 1조원 소각 결정 · CET1 비율 13.3% 상회 · 배당+소각 총주주환원율 50% 로드맵",
      metrics: {
        buybackScale: "1조원 (발행주식총수의 4.8% 소각)",
        cet1Ratio: "보통주자본비율(CET1) 13.35%"
      },
      outputs: {
        engineer: "[Engineer · 정가연] KRX 기업가치제고 공시 파싱 · 유통주식수 감소에 따른 EPS +4.9% 자동 재계산 패킷 송출",
        ib: "[IB · 김상우] 신종자본증권(AT1) 발행 여력 및 자본적정성(CET1) 민감도 점검 · 밸류업 지수 리밸런싱 영향 분석",
        trading: "[Trading · 김의재] 고배당·밸류업 바스켓 비중 +4%p 확대 · 자사주 매입 수급 구간 VWAP 분할 편입 전략 수립",
        wholesale: "[Wholesale · 이정무] 연기금·배당 인덱스 펀드 밸류업 리밸런싱 수급 유입 추산 및 기관 브로커리지 세일즈 노트",
        pb: "[PB 본부 · 이수/김유진/남서현/최만기] 은퇴·인컴형 WM 고객 대상 분기배당+밸류업 포트폴리오 제안 및 금융소득종합과세 체크포인트"
      }
    },
    {
      id: "fx_macro_shock",
      category: "매크로·환율 이벤트",
      badge: "글로벌 매크로",
      title: "미 CPI 상회 및 원/달러 환율 1,430원 돌파 변동성 확대",
      instruction: "[매크로·환율 이벤트] 미국 근원 CPI 컨센서스 상회로 미 국채 10년물 +14bp 급등, 원/달러 환율 1,430원 돌파에 따른 긴급 리스크 대응",
      summary: "미 10년물 금리 급등 · 원/달러 1,430원대 진입 · 수출 대형주 환차익 vs 외화부채 기업 헤지 비용 증가",
      metrics: {
        us10y: "4.48% (+14bp)",
        usdkrw: "1,432.5원 (+18.5원 급등)"
      },
      outputs: {
        engineer: "[Engineer · 정가연] 글로벌 금리·환율 실시간 이상치(3-Sigma) 감지 · 업종별 환율 민감도(FX Beta) 매트릭스 산출",
        ib: "[IB · 김상우] 외화표시 채권(KP물) 발행 기업 헤지 비용 및 조선·방산 수출 계약 환율 효과 밸류에이션 업데이트",
        trading: "[Trading · 김의재] 채권 듀레이션 -0.8년 축소 방어 · 달러 선물/풋옵션 테일 리스크 헤지 가동 및 수출주 선별 편입",
        wholesale: "[Wholesale · 이정무] 외국인 선물 롤오버·현물 바스켓 방어 전략 및 기관 FX 헤지 수요 대응 세일즈 브리프",
        pb: "[PB 본부 · 이수/김유진/남서현/최만기] 달러 자산(USD RP·미국 단기채) 보유 비중 점검 및 환변동성 구간의 방어형 자산배분 가이드"
      }
    }
  ];

  let presetCursor = 0;

  function classifyMarketEvent(text) {
    const raw = String(text || "").trim();
    if (/금리|금통위|한국은행|BOK|FOMC|기준금리|국고채|듀레이션|bp/i.test(raw)) return MARKET_EVENT_PRESETS[0];
    if (/자사주|소각|밸류업|배당|주주환원|CET1|지주/i.test(raw)) return MARKET_EVENT_PRESETS[2];
    if (/환율|달러|CPI|인플레|물가|급락|급등|쇼크|전쟁|유가/i.test(raw)) return MARKET_EVENT_PRESETS[3];
    if (/공시|수주|공급계약|실적|삼성|하이닉스|HBM|반도체|M&A|유상증자|DART/i.test(raw)) return MARKET_EVENT_PRESETS[1];
    return MARKET_EVENT_PRESETS[0];
  }

  // 직원별 기본 작업 정의
  function buildStaffWorkSpec(staffId, eventSpec) {
    const label = eventSpec.title;
    const specs = {
      jeonggayeon: {
        staffId: "jeonggayeon",
        dept: "engineer",
        zoneId: "eng_desk",
        state: "working",
        message: "시장 이벤트 데이터 파싱 및 퀀트 시그널 생성",
        durationMs: 2500,
        line: `[Engineer 정가연] '${label}' 원문 수치 파싱 및 퀀트 팩터 시그널 산출 완료! PC 터미널로 패킷 송출합니다.`,
        artifactKey: "engineer",
        artifactText: eventSpec.outputs.engineer
      },
      kimsangwoo: {
        staffId: "kimsangwoo",
        dept: "ib",
        zoneId: "ib_desk",
        state: "working",
        message: "IB 기업가치(DCF/WACC) 및 ECM/DCM 조달 임팩트 분석",
        durationMs: 2600,
        line: `[IB 김상우] 기업 현금흐름·할인율(WACC) 민감도와 회사채(DCM) 발행 스프레드 영향 모델링 완료했습니다.`,
        artifactKey: "ib",
        artifactText: eventSpec.outputs.ib
      },
      kimuijae: {
        staffId: "kimuijae",
        dept: "trading",
        zoneId: "trading_desk",
        state: "working",
        message: "채권 듀레이션·에쿼티 MP 비중 조정 및 VaR 한도 설정",
        durationMs: 2700,
        line: `[Trading 김의재] 국고채 듀레이션 및 섹터별 Overweight/Underweight 비중표 확정! 99% VaR 손절선 설정 완료.`,
        artifactKey: "trading",
        artifactText: eventSpec.outputs.trading
      },
      leejungmoo: {
        staffId: "leejungmoo",
        dept: "wholesale",
        zoneId: "wholesale_desk",
        state: "working",
        message: "연기금·운용사·외국인 수급 시나리오 및 기관 세일즈노트 작성",
        durationMs: 2600,
        line: `[Wholesale 이정무] 연기금·외국인 수급 이동 추산 및 기관 CIO 브리핑용 세일즈 노트 3선 작성 완료!`,
        artifactKey: "wholesale",
        artifactText: eventSpec.outputs.wholesale
      },
      leesoo: {
        staffId: "leesoo",
        dept: "pb",
        zoneId: "pb_desk_1",
        state: "working",
        message: "1F PB 자산관리 총괄 전략 및 HNWI 리밸런싱 방향 수립",
        durationMs: 2400,
        line: `[PB 수석 이수] 2층 본부 분석 인계 완료! 고액자산가·일반 고객 성향별 3단계 WM 자산배분 방향 확정합니다.`,
        artifactKey: "pb",
        artifactText: eventSpec.outputs.pb
      },
      kimyujin: {
        staffId: "kimyujin",
        dept: "pb",
        zoneId: "pb_desk_2",
        state: "working",
        message: "성향별(안정·중립·공격) WM 포트폴리오 비중표 설계",
        durationMs: 2500,
        line: `[PB 김유진] 안정형(채권·RP), 중립형(배당·인컴), 공격형(수혜주·ETF) 목표 비중표와 분할매수 플랜 작성했습니다.`,
        artifactKey: "pb",
        artifactText: eventSpec.outputs.pb
      },
      namseohyun: {
        staffId: "namseohyun",
        dept: "pb",
        zoneId: "pb_desk_3",
        state: "working",
        message: "절세채권·금융소득종합과세 시뮬레이션 및 고객 FAQ 작성",
        durationMs: 2400,
        line: `[PB 남서현] 세후 실질수익률 비교표와 고객 예상 질문 FAQ 3문 3답 상담 스크립트 정리 완료했습니다.`,
        artifactKey: "pb",
        artifactText: eventSpec.outputs.pb
      },
      choimangi: {
        staffId: "choimangi",
        dept: "pb",
        zoneId: "pb_desk_4",
        state: "review",
        message: "퇴직연금(IRP) 가이드 및 금소법 적합성·원금손실 고지 최종 검수",
        durationMs: 2600,
        line: `[PB 최만기] 연금 계좌 리밸런싱안 점검 및 금소법 단정 표현·원금손실(0~100%) 필수 고지 검수 중입니다.`,
        artifactKey: "pb",
        artifactText: eventSpec.outputs.pb
      }
    };
    return specs[staffId];
  }

  // 선택된 직원 목록(selectedStaffIds)에 맞춰 동적으로 연쇄 이동(Handoff) + 착석 PC 작업 스텝을 생성한다.
  function buildChainSteps(eventSpec, selectedStaffIds) {
    const requested = Array.isArray(selectedStaffIds) && selectedStaffIds.length
      ? selectedStaffIds.filter((id) => CANONICAL_STAFF_ORDER.includes(id))
      : CANONICAL_STAFF_ORDER.slice();

    const ordered = CANONICAL_STAFF_ORDER.filter((id) => requested.includes(id));
    const activeIds = ordered.length ? ordered : CANONICAL_STAFF_ORDER.slice();

    const steps = [];
    for (let i = 0; i < activeIds.length; i += 1) {
      const currentId = activeIds[i];
      const workSpec = buildStaffWorkSpec(currentId, eventSpec);
      if (!workSpec) continue;

      // 이전 직원이 다른 부서이거나 층이 다르면(또는 2F->1F 인계 시) 이전 직원이 현재 직원 자리로 걸어가 브리핑 인계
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
            message: `${STAFF_NAMES[currentId]}님에게 분석 결과 인계 브리핑`,
            durationMs: 1500,
            line: `${STAFF_NAMES[currentId]}님, ${DEPT_META[prevDept].name} 분석 데이터 패킷 넘깁니다. 다음 단계 진행해주세요!`
          });
        }
      }

      // 최만기(금소법 검수 담당)가 포함되어 있고 김유진 또는 이수가 함께 선택된 경우 금소법 반려->재작업 루프 포함
      const pbWriterId = activeIds.includes("kimyujin")
        ? "kimyujin"
        : activeIds.includes("leesoo")
        ? "leesoo"
        : null;

      if (currentId === "choimangi" && pbWriterId) {
        workSpec.rework = {
          staffId: pbWriterId,
          dept: "pb",
          zoneId: STAFF_HOME_ZONE[pbWriterId],
          message: "금소법 검수 의견 반영 — 단정 표현 삭제 및 시나리오·원금손실 고지 명시",
          durationMs: 2200,
          line: `[PB ${STAFF_NAMES[pbWriterId]}] 단정적 표현 즉시 삭제하고 Base/Bear 시나리오 조건과 원금손실 고지문으로 수정 완료했습니다!`,
          recheckLine: "[PB 최만기] 수정본 재검수 완료 — 금소법 적합성·원금손실 고지 전 항목 PASS입니다!"
        };
      }

      steps.push(workSpec);
    }

    // 마지막 완료 보고 스텝 (첫 번째 선택 직원 또는 정가연/이수가 대표 완료 보고)
    const reporterId = activeIds[0];
    steps.push({
      staffId: reporterId,
      dept: STAFF_DEPT[reporterId],
      zoneId: STAFF_HOME_ZONE[reporterId],
      state: "done",
      message: "선택된 본부 연쇄 분석 및 리포트 완료 보고",
      durationMs: 1900,
      line: `대표님, [${eventSpec.category}] 지시하신 ${activeIds.length}명 에이전트 연쇄 작업 및 검수가 모두 완료되었습니다!`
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
        : (input && Array.isArray(input.selectedStaffIds) && input.selectedStaffIds.length
            ? input.selectedStaffIds.slice()
            : CANONICAL_STAFF_ORDER.slice());

    const effectiveSpec = {
      ...preset,
      title:
        options.title ||
        (customInstruction && customInstruction !== preset.instruction
          ? customInstruction
          : preset.title),
      instruction: customInstruction || preset.instruction,
      outputs: { ...(preset.outputs || {}), ...(options.outputs || {}) }
    };

    const steps = buildChainSteps(effectiveSpec, selectedStaffIds);
    const participantNames = selectedStaffIds.map((id) => STAFF_NAMES[id] || id).join(" → ");

    return {
      id: `KIS-${String(serial++).padStart(4, "0")}`,
      presetId: preset.id,
      category: effectiveSpec.category,
      badge: effectiveSpec.badge,
      selectedStaffIds,
      dept: `참여 직원 (${selectedStaffIds.length}명): ${participantNames}`,
      title: effectiveSpec.title,
      instruction: effectiveSpec.instruction,
      summary: effectiveSpec.summary,
      metrics: { ...(effectiveSpec.metrics || {}) },
      outputs: { ...(effectiveSpec.outputs || {}) },
      completedDepts: [],
      result: `${effectiveSpec.category} — ${selectedStaffIds.length}명 연쇄 대응 패키지 완성`,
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

  const AMBIENT_LINES = {
    engineer: [
      "DART/한은 실시간 파이프라인 지연 0.2초로 정상입니다.",
      "KIS OpenAPI 시세 스트림 이상치 필터링 가동 중.",
      "퀀트 팩터 시그널 패킷 스키마 검증 완료했습니다."
    ],
    ib: [
      "이번 공급계약 공시, 매출 대비 9.4%라 밸류에이션 임팩트 큽니다.",
      "AA- 회사채 발행 스프레드랑 WACC 민감도 업데이트했어요.",
      "1차 소부장 벤더 CAPEX 조달 수요 점검 중입니다."
    ],
    trading: [
      "국고채 3년/10년 커브 포지션 듀레이션 손익비 양호합니다.",
      "99% 일간 VaR 한도 60% 이내로 안정적입니다.",
      "반도체 바스켓 비중 +6%p 리밸런싱 시뮬레이션 완료."
    ],
    wholesale: [
      "연기금 장기물 매수 문의가 들어오고 있습니다.",
      "외국인 패시브 자금 유입 추정치 세일즈 노트에 반영했어요.",
      "기관 CIO 모닝 콜 핵심 포인트 3선 준비됐습니다."
    ],
    pb: [
      "고액자산가분들 금리 인하 후 채권·배당 비중 문의가 많네요.",
      "성향별(안정/중립/공격) 포트폴리오 리밸런싱 표 점검 중입니다.",
      "절세채권 세후 실질수익률 비교 시뮬레이션 준비했어요.",
      "금소법 원금손실 고지 문구와 적합성 체크 완료했습니다."
    ]
  };

  window.KIS_EVENTS = {
    DEPT_META,
    CANONICAL_STAFF_ORDER,
    MARKET_EVENT_PRESETS,
    AMBIENT_LINES,
    classifyMarketEvent,
    buildChainSteps,
    makeTask: makeEventTask,
    nextSample: nextPresetEvent,
    getPresetById
  };
  window.MC_EVENTS = window.KIS_EVENTS;
})();
