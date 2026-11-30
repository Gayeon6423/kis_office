// KIS AI 가상오피스 — 금융 시장 이벤트 연쇄 작동(Chain Reaction) 엔진
// 시장 이벤트(금리 변동, 기업 공시, 매크로 쇼크 등) 입력 시
// AI개발자(aidev) → IB(ib) → 운용(trading) → 홀세일(wholesale) → PB(pb) → 컴플라이언스 검수(qa_desk)
// 5대 금융 본부 에이전트가 2D 3층 오피스 내에서 연쇄 이동·브리핑·산출물 생성까지 수행한다.
(() => {
  "use strict";

  let serial = 1;

  const DEPT_META = {
    aidev:     { code: "aidev",     name: "AI개발자 본부", floor: 1, leadId: "handoyun",  color: "#1F3A5F" },
    pb:        { code: "pb",        name: "PB 본부",       floor: 2, leadId: "parkseyeon", color: "#2E6B4F" },
    ib:        { code: "ib",        name: "IB 본부",       floor: 2, leadId: "leedohyun",  color: "#0E7490" },
    wholesale: { code: "wholesale", name: "홀세일 본부",   floor: 3, leadId: "jeongsua",   color: "#D95D4E" },
    trading:   { code: "trading",   name: "운용 본부",     floor: 3, leadId: "chaminhyuk", color: "#6C4FB0" }
  };

  // 대표 시장 이벤트 프리셋 (금리 변동 / 주요 기업 공시 / 자본시장·주주환원 / 매크로 쇼크)
  const MARKET_EVENT_PRESETS = [
    {
      id: "rate_cut",
      category: "금리 변동",
      badge: "BOK 금통위",
      title: "한국은행 기준금리 25bp 전격 인하 (3.00% → 2.75%)",
      instruction: "[금리 변동] 한국은행 금융통화위원회 기준금리 25bp 인하(3.00%→2.75%) 결정 및 국고채 3년물 -18bp 급락",
      summary: "기준금리 -25bp 인하 · 국고채 3년/10년 강세(Bull Steepening) · 회사채 AA- 스프레드 축소 기대",
      metrics: {
        policyRate: "3.00% → 2.75% (-25bp)",
        ktb3y: "2.62% (-18bp)",
        ktb10y: "2.78% (-12bp)",
        creditSpread: "AA- 회사채 스프레드 -6bp 축소 전망",
        keySectors: "수혜: 중장기 국채·리츠·바이오·건설/유틸리티 | 주의: 은행 NIM 둔화"
      },
      outputs: {
        aidev: "[AI개발자·퀀트] BOK 금통위 결정문 파싱 완료 · 금리 민감도(Duration Beta) 상위 섹터/종목 JSON 패킷 배포",
        ib: "[IB 기업금융] AA급 이상 DCM 회사채 발행금리 -15~20bp 절감 · WACC -22bp 하락에 따른 성장주 DCF 밸류에이션 상향",
        trading: "[운용 본부] 채권 포트폴리오 듀레이션 3.2년 → 4.6년(+1.4년) 확대 · 성장/배당주 비중 +5%p, 단기 RP 축소 (VaR 99% 한도 내)",
        wholesale: "[홀세일 본부] 연기금·보험사 장기채 교차 매수 및 배당·성장 바스켓 리밸런싱 피칭 노트 3선 배포 준비",
        pb: "[PB 본부] 예금 만기 도래 HNWI 고객용 '중장기 국채+배당절차개선주+절세채권' 3단 포트폴리오 제안서 및 금소법 고지 완비"
      }
    },
    {
      id: "corp_disclosure",
      category: "주요 기업 공시",
      badge: "DART 단일판매·공급계약",
      title: "삼성전자 차세대 HBM3E 12단 2.8조원 공급계약 공시",
      instruction: "[주요 기업 공시] DART 단일판매·공급계약체결: 글로벌 AI 가속기향 HBM3E 12단 2.8조원 규모 공급계약 및 라인 증설 공시",
      summary: "HBM3E 12단 2.8조원 확정 수주 · 반도체 소부장 CAPEX 연쇄 발주 · 영업이익 컨센서스 +11% 상향 요인",
      metrics: {
        contractSize: "2조 8,400억원 (최근 매출액 대비 9.4%)",
        contractPeriod: "2026.12 ~ 2027.11 (선급금 15% 조건)",
        opmImpact: "DS부문 영업이익률 +2.3%p 개선 추정",
        valueChain: "후공정 TC본더 · 실리콘관통전극(TSV) · 테스트 소켓 1차 벤더 수혜",
        downsideRisk: "고객사 퀄 테스트 일정 변수 및 HBM4 전환기 단가 협상 조건 확인 필요"
      },
      outputs: {
        aidev: "[AI개발자·퀀트] DART 전자공시 원문 수치 추출(계약금액 2.84조, 해지조건 유무) 및 반도체 밸류체인 상관계수 패킷 생성",
        ib: "[IB 기업금융] 메모리 CAPEX 증설에 따른 1차 소부장 벤더 ECM/메자닌 조달 수요 분석 및 목표 EV/EBITDA 멀티플 리레이팅 메모",
        trading: "[운용 본부] 에쿼티 MP 내 반도체·AI 하드웨어 비중 Neutral → Overweight(+6%p) 상향 · KOSPI200 선물 베이시스 헤지 병행",
        wholesale: "[홀세일 본부] 외국인 패시브/롱온리 자금 반도체 바스켓 순매수 전환 시나리오 및 기관 세일즈 콜 키포인트 3선",
        pb: "[PB 본부] 공격투자형/중립형 고객 대상 AI 반도체 핵심주+소부장 ETF 분할매수 가이드 및 단일종목 편중 리스크 안내문"
      }
    },
    {
      id: "valueup_buyback",
      category: "기업가치 제고 공시",
      badge: "KRX 밸류업 공시",
      title: "대형 금융지주 1조원 자사주 매입·소각 및 주주환원율 50% 공시",
      instruction: "[기업가치 제고 공시] 주요 금융지주 자사주 1조원 매입·전량 소각 및 중장기 총주주환원율 50% 달성 기업가치 제고 계획 공시",
      summary: "자사주 1조원 소각 결정 · CET1 비율 13.3% 상회 · 배당+소각 총주주환원율 50% 조기 달성 로드맵",
      metrics: {
        buybackScale: "1조원 (발행주식총수의 4.8% 소각)",
        cet1Ratio: "보통주자본비율(CET1) 13.35% (규제비율 13% 상회)",
        roeTarget: "목표 ROE 10.5% · PBR 0.55x → 0.75x 리레이팅 구간",
        dividendPolicy: "분기 균등배당 + 비과세 감액배당 검토 여부",
        downsideRisk: "원/달러 환율 급등 시 위험가중자산(RWA) 증가로 CET1 변동 가능성"
      },
      outputs: {
        aidev: "[AI개발자·퀀트] KRX 기업가치제고 공시 파싱 · 유통주식수 감소에 따른 EPS +4.9% 자동 재계산 패킷 송출",
        ib: "[IB 기업금융] 신종자본증권(AT1) 발행 여력 및 자본적정성(CET1) 민감도 점검 · 밸류업 지수 리밸런싱 영향 분석",
        trading: "[운용 본부] 고배당·밸류업 바스켓 비중 +4%p 확대 · 자사주 매입 수급 구간 VWAP 분할 편입 전략 수립",
        wholesale: "[홀세일 본부] 연기금·배당 인덱스 펀드 밸류업 리밸런싱 수급 유입 추산 및 기관 브로커리지 세일즈 노트",
        pb: "[PB 본부] 은퇴·인컴 추구형 WM 고객 대상 분기배당+밸류업 포트폴리오 제안 및 금융소득종합과세 분리과세 체크포인트"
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
        usdkrw: "1,432.5원 (+18.5원 급등)",
        vkospi: "VKOSPI 22.4 (+3.1p 상승)",
        sectorSplit: "방어/수혜: 자동차·조선·방산(달러 결제) | 부담: 항공·유틸리티·외화부채 과다 기업",
        downsideRisk: "외국인 선물 매도 확대 시 단기 지수 하방 변동성 확대"
      },
      outputs: {
        aidev: "[AI개발자·퀀트] 글로벌 금리·환율 실시간 이상치(3-Sigma) 감지 · 업종별 환율 민감도(FX Beta) 매트릭스 산출",
        ib: "[IB 기업금융] 외화표시 채권(KP물) 발행 기업 헤지 비용 및 조선·방산 수출 계약 환율 효과 밸류에이션 업데이트",
        trading: "[운용 본부] 채권 듀레이션 -0.8년 축소 방어 · 달러 선물/풋옵션 테일 리스크 헤지 가동 및 수출주 선별 편입",
        wholesale: "[홀세일 본부] 외국인 선물 롤오버·현물 바스켓 방어 전략 및 기관 FX 헤지 수요 대응 세일즈 브리프",
        pb: "[PB 본부] 달러 자산(USD RP·미국 단기채) 보유 비중 점검 및 환변동성 구간의 분할 환전·방어형 자산배분 가이드"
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

  // 시장 이벤트 하나가 들어오면 5개 본부(AI개발자 → IB → 운용 → 홀세일 → PB) + 컴플라이언스 검수가
  // 2D 오피스 안에서 연쇄 이동·인계·검수·재작업까지 수행하는 전체 파이프라인 스텝을 생성한다.
  function buildChainSteps(eventSpec) {
    const label = eventSpec.title;
    return [
      // Step 1: AI개발자 본부 (1F) — 이벤트 수집·파싱 및 연쇄 파이프라인 가동
      {
        staffId: "handoyun",
        dept: "aidev",
        zoneId: "aidev_lead",
        state: "working",
        message: "시장 이벤트 감지 및 연쇄 파이프라인 편성",
        durationMs: 2200,
        line: `시장 이벤트 수신! [${label}] — 5대 본부 연쇄 파이프라인 가동합니다.`,
        artifactKey: "aidev",
        artifactText: eventSpec.outputs.aidev
      },
      {
        staffId: "songharin",
        dept: "aidev",
        zoneId: "aidev_data",
        state: "working",
        message: "DART·한은·KRX 원문 수치 파싱 및 퀀트 팩터 계산",
        durationMs: 2600,
        line: `원문 수치 정규화 완료(${Object.values(eventSpec.metrics)[0]}). 이상치 0건, IB·운용 패킷 송출 준비됐습니다.`
      },

      // Step 2: AI개발자 → IB 본부 (2F 우측) 이동 브리핑 및 기업금융·밸류에이션 분석
      {
        staffId: "handoyun",
        dept: "aidev",
        zoneId: "ib_lead",
        state: "working",
        message: "2F IB 본부장에게 이벤트 데이터 패킷 인계",
        durationMs: 2000,
        line: "이도현 IB 본부장님, 정규화된 공시·금리 패킷입니다. 기업 밸류에이션과 조달 임팩트부터 산출해주세요."
      },
      {
        staffId: "leedohyun",
        dept: "ib",
        zoneId: "ib_lead",
        state: "working",
        message: "IB 딜·밸류에이션 영향 분석 착수",
        durationMs: 2200,
        line: "IB 본부 접수했습니다. 임채원·오태양 역, WACC 민감도랑 ECM/DCM 조달 구조 바로 돌립시다."
      },
      {
        staffId: "imchaewon",
        dept: "ib",
        zoneId: "ib_model",
        state: "working",
        message: "기업 현금흐름·WACC·목표 멀티플 산출",
        durationMs: 2800,
        line: "할인율(WACC)과 영업이익 기여도 재산출 완료했습니다. 하방 리스크 시나리오도 함께 넣었습니다."
      },
      {
        staffId: "otaeyang",
        dept: "ib",
        zoneId: "ib_ecm",
        state: "working",
        message: "ECM/DCM 자금조달 및 크레딧 스프레드 점검",
        durationMs: 2600,
        line: "회사채 발행 스프레드와 자본조달 여건 분석 끝났습니다. 3층 운용 본부로 바로 넘기겠습니다.",
        artifactKey: "ib",
        artifactText: eventSpec.outputs.ib
      },

      // Step 3: IB 본부 (2F) → 운용 본부 (3F 우측) 연쇄 인계 및 멀티에셋 리밸런싱
      {
        staffId: "leedohyun",
        dept: "ib",
        zoneId: "trading_lead",
        state: "working",
        message: "3F 운용 본부장에게 IB 펀더멘털 메모 인계",
        durationMs: 2000,
        line: "차민혁 운용 본부장님, IB 재무·크레딧 분석 메모입니다. 하우스 포트폴리오 비중 조정에 반영 부탁드립니다."
      },
      {
        staffId: "chaminhyuk",
        dept: "trading",
        zoneId: "trading_lead",
        state: "working",
        message: "멀티에셋 리밸런싱 및 듀레이션 전략 지시",
        durationMs: 2200,
        line: "운용 본부 인계 완료! 한소율 채권 듀레이션, 노은결 에쿼티 비중, 백시안 VaR 헤지 한도 동시에 뽑아주세요."
      },
      {
        staffId: "hansoyul",
        dept: "trading",
        zoneId: "trading_ficc",
        state: "working",
        message: "국고채·회사채 커브 및 목표 듀레이션 조정",
        durationMs: 2600,
        line: "수익률 곡선 변동 반영해 채권 듀레이션과 크레딧 캐리 포지션 조정안 계산했습니다."
      },
      {
        staffId: "noeungyeol",
        dept: "trading",
        zoneId: "trading_equity",
        state: "working",
        message: "수혜·피해 섹터 모델 포트폴리오(MP) 비중 산출",
        durationMs: 2600,
        line: "퀀트 시그널과 IB 추정치 결합해 섹터별 Overweight/Underweight 리밸런싱 비중표 확정했습니다."
      },
      {
        staffId: "baeksian",
        dept: "trading",
        zoneId: "trading_risk",
        state: "working",
        message: "파생 헤지 비율 및 VaR·손절(Stop-loss) 가드레일 설정",
        durationMs: 2400,
        line: "99% VaR 한도 점검 완료! 선물 헤지 비율과 손절 트리거까지 박아두었습니다.",
        artifactKey: "trading",
        artifactText: eventSpec.outputs.trading
      },

      // Step 4: 운용 본부 (3F 우측) → 홀세일 본부 (3F 좌측) 연쇄 인계 및 기관 세일즈 노트 작성
      {
        staffId: "chaminhyuk",
        dept: "trading",
        zoneId: "wholesale_lead",
        state: "working",
        message: "3F 홀세일 본부장에게 하우스 운용 뷰 인계",
        durationMs: 1900,
        line: "정수아 홀세일 본부장님, 운용 MP 리밸런싱 안 나왔습니다. 연기금·운용사 세일즈 노트로 바로 연결해주세요."
      },
      {
        staffId: "jeongsua",
        dept: "wholesale",
        zoneId: "wholesale_lead",
        state: "working",
        message: "기관투자가(연기금·운용사·보험) 세일즈 포인트 구조화",
        durationMs: 2400,
        line: "홀세일 본부 접수! 연기금은 장기 듀레이션·배당, 액티브 운용사는 실적 모멘텀 포인트로 세일즈 노트 짭니다."
      },
      {
        staffId: "seojiwoo",
        dept: "wholesale",
        zoneId: "wholesale_flow",
        state: "working",
        message: "외국인·기관 패시브/액티브 수급 시나리오 추산",
        durationMs: 2600,
        line: "기관·외국인 빈집 섹터와 패시브 자금 유입 추정표 완성했습니다. 2층 PB 본부에도 수급 뷰 공유할게요.",
        artifactKey: "wholesale",
        artifactText: eventSpec.outputs.wholesale
      },

      // Step 5: 홀세일 본부 (3F) → PB 본부 (2F 좌측) 연쇄 인계 및 WM 고객 자산배분 제안서 작성
      {
        staffId: "jeongsua",
        dept: "wholesale",
        zoneId: "pb_lead",
        state: "working",
        message: "2F PB 본부장에게 기관 수급 뷰 및 세일즈 인사이트 인계",
        durationMs: 2000,
        line: "박세연 PB 본부장님, IB·운용·홀세일 기관 뷰 종합본입니다. 개인·HNWI 고객용 WM 제안서로 풀어주세요."
      },
      {
        staffId: "parkseyeon",
        dept: "pb",
        zoneId: "pb_lead",
        state: "working",
        message: "고객 투자성향별(안정·중립·공격) WM 대응 전략 수립",
        durationMs: 2300,
        line: "PB 본부 인계받았습니다! 고객 성향 3단계로 나누고, 오늘 가장 많이 올 질문 FAQ 3선부터 정리합시다."
      },
      {
        staffId: "kimminjae",
        dept: "pb",
        zoneId: "pb_port",
        state: "working",
        message: "개인·HNWI 맞춤형 포트폴리오 리밸런싱 제안서 초안 작성",
        durationMs: 2800,
        line: "안정형(채권·RP), 중립형(배당·인컴), 공격형(핵심 수혜주) 비중 조정표와 상담 스크립트 초안 작성했습니다."
      },
      {
        staffId: "choiyujin",
        dept: "pb",
        zoneId: "pb_tax",
        state: "review",
        message: "세무 효과(채권 자본차익·분리과세) 및 금소법 문구 1차 점검",
        durationMs: 2300,
        line: "세후 실질수익률 비교표 넣었고, 1층 컴플라이언스 데스크로 최종 검수 올리겠습니다.",
        artifactKey: "pb",
        artifactText: eventSpec.outputs.pb
      },

      // Step 6: PB 본부 → 1F 컴플라이언스 검수 게이트 (강판정) + 금소법 반려/재작업 루프
      {
        staffId: "parkseyeon",
        dept: "pb",
        zoneId: "qa_desk",
        state: "working",
        message: "1F 컴플라이언스 게이트에 5대 본부 산출물 검수 요청",
        durationMs: 1900,
        line: "강판정 컴플라이언스 가드님, 5개 본부 연쇄 리포트와 PB 고객 안내문 초안입니다. 최종 검수 부탁드립니다."
      },
      {
        staffId: "gangpanjeong",
        dept: "aidev",
        zoneId: "qa_desk",
        state: "review",
        message: "금소법·Chinese Wall·리스크 고지 최종 게이트 검수",
        durationMs: 2600,
        line: "PB 안내문 2문단에 '확정적 수혜 보장' 단정 표현이 있습니다! 금소법 위반 소지로 반려합니다. 시나리오 조건부 표현과 원금손실 고지 보완하세요.",
        rework: {
          staffId: "kimminjae",
          dept: "pb",
          zoneId: "pb_port",
          message: "금소법 검수 반려 반영 — 단정 표현 삭제 및 시나리오·원금손실 고지 명시",
          durationMs: 2500,
          line: "네, 단정 표현 전수 삭제하고 Base/Bear 시나리오 조건과 원금손실(0~100%) 필수 고지문으로 즉시 수정했습니다!",
          recheckLine: "수정본 재검수 완료 — 금소법 적합성·Chinese Wall·VaR 한도 전 항목 PASS입니다."
        }
      },

      // Step 7: AI개발자 총괄 (1F) — 5대 본부 통합 패키지 완료 보고
      {
        staffId: "handoyun",
        dept: "aidev",
        zoneId: "aidev_lead",
        state: "done",
        message: "대표님께 5대 본부 시장 이벤트 연쇄 대응 리포트 최종 보고",
        durationMs: 2200,
        line: `대표님, [${eventSpec.category}] 연쇄 대응 완료! AI개발자→IB→운용→홀세일→PB 5개 본부 리포트 및 컴플라이언스 검수 PASS입니다.`
      }
    ];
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

    const effectiveSpec = {
      ...preset,
      title: options.title || (customInstruction && customInstruction !== preset.instruction ? customInstruction : preset.title),
      instruction: customInstruction || preset.instruction,
      outputs: { ...(preset.outputs || {}), ...(options.outputs || {}) }
    };

    const steps = buildChainSteps(effectiveSpec);
    return {
      id: `KIS-${String(serial++).padStart(4, "0")}`,
      presetId: preset.id,
      category: effectiveSpec.category,
      badge: effectiveSpec.badge,
      dept: "5대 본부 연쇄 (AI개발→IB→운용→홀세일→PB)",
      title: effectiveSpec.title,
      instruction: effectiveSpec.instruction,
      summary: effectiveSpec.summary,
      metrics: { ...effectiveSpec.metrics },
      outputs: { ...effectiveSpec.outputs },
      completedDepts: [],
      result: `${effectiveSpec.category} — 5대 본부 연쇄 대응 패키지 완성`,
      steps,
      stepIndex: -1,
      reworked: false,
      status: "queued",
      createdAt: new Date().toISOString()
    };
  }

  function nextPresetEvent() {
    const preset = MARKET_EVENT_PRESETS[presetCursor % MARKET_EVENT_PRESETS.length];
    presetCursor += 1;
    return makeEventTask(preset);
  }

  function getPresetById(id) {
    const found = MARKET_EVENT_PRESETS.find((p) => p.id === id) || MARKET_EVENT_PRESETS[0];
    return makeEventTask(found);
  }

  // 유휴 상태 금융 에이전트들의 부서별 앰비언트 대사
  const AMBIENT_LINES = {
    aidev: [
      "DART 웹훅 지연시간 0.4초로 안정적입니다.",
      "KIS OpenAPI 실시간 체결 스트림 정상 수신 중.",
      "오늘 금통위 의사록 텍스트 마이닝 스코어 업데이트했어요.",
      "컴플라이언스 금지어 필터 룰셋 v2.4 반영 완료.",
      "5개 본부 칸반 파이프라인 상태 모두 정상입니다 👍"
    ],
    pb: [
      "예금 만기 도래 고객군 절세채권 시뮬레이션 돌리는 중이에요.",
      "오늘 고액자산가분들은 환율과 금리 인하 시점을 제일 궁금해하시네요.",
      "금소법 투자위험 고지 문구 빠진 곳 없는지 다시 봤어요.",
      "안정형 고객께는 장기채보다 중기 우량채 분할이 맞겠어요.",
      "분기배당 ETF 세후 현금흐름 표 정리해두었습니다."
    ],
    ib: [
      "이번 공급계약 공시, 최근 매출 대비 9%가 넘어서 임팩트 크네요.",
      "AA- 회사채 발행 스프레드가先週 대비 5bp 타이튼됐어요.",
      "WACC 25bp 내려가면 성장주 DCF 밸류에이션이 확 달라집니다.",
      "유상증자 공시는 희석 비율이랑 자금 사용 목적부터 체크해야죠.",
      "1차 벤더 CAPEX 발주 타임라인 모델에 반영 중입니다."
    ],
    wholesale: [
      "연기금 쪽에서 장기물 듀레이션 매수 문의가 들어오고 있어요.",
      "외국인 선물 수급이 장 시작 30분 만에 순매수로 돌았습니다.",
      "자산운용사 CIO 모닝 브리핑용 3줄 포인트 정리 완료 🎯",
      "패시브 리밸런싱 자금 유입 추정치 서지우 역이 업데이트했어요.",
      "기관 세일즈 노트는 숫자랑 카탈리스트가 첫 줄에 보여야죠."
    ],
    trading: [
      "국고 3년/10년 스프레드 스티프닝 포지션 손익비 좋습니다.",
      "99% 일간 VaR 한도 현재 62% 사용 중으로 여유 있습니다.",
      "변동성 지수(VKOSPI) 올라와서 풋옵션 헤지 비중 15% 유지할게요.",
      "반도체 바스켓 비중 +5%p 확대 시뮬레이션 통과했습니다.",
      "손절 트리거 없는 포지션은 절대 안 잡습니다."
    ]
  };

  window.KIS_EVENTS = {
    DEPT_META,
    MARKET_EVENT_PRESETS,
    AMBIENT_LINES,
    classifyMarketEvent,
    buildChainSteps,
    makeTask: makeEventTask,
    nextSample: nextPresetEvent,
    getPresetById
  };
  // 하위 호환 별칭
  window.MC_EVENTS = window.KIS_EVENTS;
})();
