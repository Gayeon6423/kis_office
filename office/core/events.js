// KIS AI 가상오피스 — 에이전트 선택형 업무 지시 & 구조화된 업무 보고(Work Report) 엔진
// 2층(2F): 디지털(총괄 매니저) · IB·PF(딜 소싱 매니저) · 종합금융본부(투자운용 리드·허브) · 홀세일(기관 조달·세일즈 매니저)
// 1층(1F): 리테일(PB)(리테일 조달 매니저) · 심사·리스크관리부(심사·한도 매니저) · 법무지원부(법무·컴플라이언스 매니저) · 투자·재무관리부(사후관리·재무 매니저)
(() => {
  "use strict";

  let serial = 1;

  // 에이전트 id = 소속 코드 = Hermes 프로필명
  const DEPT_META = {
    digital:       { code: "digital",       name: "디지털",           floor: 2, leadId: "digital",       color: "#3b6ea5" },
    ibpf:          { code: "ibpf",          name: "IB·PF",           floor: 2, leadId: "ibpf",          color: "#2b7a78" },
    comprehensive: { code: "comprehensive", name: "종합금융본부",      floor: 2, leadId: "comprehensive", color: "#6c4fb0" },
    wholesale:     { code: "wholesale",     name: "홀세일",           floor: 2, leadId: "wholesale",     color: "#d95d4e" },
    retail:        { code: "retail",        name: "리테일(PB)",       floor: 1, leadId: "retail",        color: "#2e6b4f" },
    risk:          { code: "risk",          name: "심사·리스크관리부",  floor: 1, leadId: "risk",          color: "#b7791f" },
    legal:         { code: "legal",         name: "법무지원부",        floor: 1, leadId: "legal",         color: "#8b3a62" },
    postmgmt:      { code: "postmgmt",      name: "투자·재무관리부",    floor: 1, leadId: "postmgmt",      color: "#475569" }
  };

  // 업무 진행(연쇄) 순서: 총괄 배정 → 딜 소싱 → 1차 스크리닝·운용 → 시장·셀다운 → 조달 → 심사 → 법무 → 사후관리
  const CANONICAL_STAFF_ORDER = [
    "digital",       // 2F 총괄 매니저
    "ibpf",          // 2F 딜 소싱 매니저
    "comprehensive", // 2F 투자운용 리드 · 허브
    "wholesale",     // 2F 기관 조달·세일즈 매니저
    "retail",        // 1F 리테일 조달 매니저
    "risk",          // 1F 심사·한도 매니저
    "legal",         // 1F 법무·컴플라이언스 매니저
    "postmgmt"       // 1F 사후관리·재무 매니저
  ];

  const STAFF_HOME_ZONE = Object.fromEntries(CANONICAL_STAFF_ORDER.map((id) => [id, `${id}_desk`]));
  const STAFF_DEPT = Object.fromEntries(CANONICAL_STAFF_ORDER.map((id) => [id, id]));

  const STAFF_NAMES = {
    digital:       "디지털",
    ibpf:          "IB·PF",
    comprehensive: "종합금융본부",
    wholesale:     "홀세일",
    retail:        "리테일(PB)",
    risk:          "심사·리스크관리부",
    legal:         "법무지원부",
    postmgmt:      "투자·재무관리부"
  };

  const STAFF_ROLES = {
    digital:       "총괄 매니저",
    ibpf:          "딜 소싱 매니저",
    comprehensive: "투자운용 리드 · 허브",
    wholesale:     "기관 조달·세일즈 매니저",
    retail:        "리테일 조달 매니저",
    risk:          "심사·한도 매니저",
    legal:         "법무·컴플라이언스 매니저",
    postmgmt:      "사후관리·재무 매니저"
  };

  const agentLabel = (id) => `${STAFF_NAMES[id] || id} (${STAFF_ROLES[id] || ""})`;

  const MARKET_EVENT_PRESETS = [
    {
      id: "rate_cut",
      category: "금리·조달 점검",
      badge: "기준금리 인하",
      title: "기준금리 인하에 따른 발행어음·IMA 조달 금리 및 운용 스프레드 점검",
      instruction: "한국은행 기준금리 25bp 인하에 따른 발행어음·IMA 조달 금리 조정안과 자산군별 운용 스프레드 영향 점검",
      summary: "조달 금리 조정과 운용 스프레드 방어를 함께 점검"
    },
    {
      id: "new_deal",
      category: "딜 소싱·심사",
      badge: "신규 딜 접수",
      title: "신규 인프라·PF 딜 접수 — 딜 카드 작성부터 심사 일정 등록까지",
      instruction: "하남 EDC 인프라 PF 신규 딜 접수에 따른 딜 카드 작성, 1차 스크리닝, 심사 일정(D-22~D-Day) 등록 및 계약 쟁점 검토",
      summary: "딜 소싱부터 심사·계약·집행까지 일정 정렬"
    },
    {
      id: "limit_mix",
      category: "한도·상품 믹스",
      badge: "한도 소진 임박",
      title: "발행어음 한도 소진 임박 — IMA 상품 믹스 전환과 셀다운 계획",
      instruction: "발행어음 한도 소진 임박에 따른 IMA 상품 믹스 전환, 셀다운·세컨더리 매각 및 NCR 한도·유동성 점검",
      summary: "한도 여유 확보를 위한 상품 믹스 전환과 셀다운"
    }
  ];

  let presetCursor = 0;

  function classifyMarketEvent(text) {
    const raw = String(text || "").trim();
    if (/한도|NCR|셀다운|소진|믹스|IMA 전환/i.test(raw)) return MARKET_EVENT_PRESETS[2];
    if (/딜|PF|인프라|인수금융|부동산|브릿지|펀드|PEF|GP|세컨더리|메자닌|EDC|심사|계약/i.test(raw)) return MARKET_EVENT_PRESETS[1];
    return MARKET_EVENT_PRESETS[0];
  }

  const shortTopic = (text) => (text.length > 38 ? `${text.slice(0, 38)}…` : text);

  // AI(Copilot) 응답을 쓰지 못할 때 실제 수행을 주장하지 않고 역할의 핵심 책임을 보여준다.
  const TEMPLATES = {
    digital: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "대표(팀) 지시를 받아 업무 단위로 쪼개고 담당 직원에게 배정. 딜마다 심사 일정(D-22 사전협의 → D-15 심사요청서 → D-3 최종본 → D-2 투자운용협의체 → D-1 WINK·협조문 → D-Day RMSC)을 등록하고, 지연되면 [종합금융본부]·[심사·리스크관리부]·[법무지원부]에 알림",
        "[IB·PF]·[홀세일]이 올린 딜 정보를 표준 '딜 카드'(자산군, 차주·기초자산, 구조, 금액, 금리·기대수익률, 만기, 담보·신용보강, 주선수수료)로 정리해 [종합금융본부]에 전달하고, 자산군별 딜 파이프라인 보드 운영",
        "[리테일(PB)]·[홀세일]의 조달 잔고·만기, [종합금융본부]의 운용 계획, [투자·재무관리부]의 상환·분배 일정을 하나의 '조달-운용 대시보드'로 통합. [심사·리스크관리부]는 이 대시보드로 NCR 한도와 유동성을 확인",
        "주간 '오피스 브리핑' 1장 작성(자산군별 신규 딜, 심사 진행, 이슈 자산, 조달 현황) → 대표 보고",
        "직원별 판단 기준서(LLM Wiki), 프롬프트, 검수 체크리스트의 버전 관리. 산출물 품질 검수와 보안 점검(고객정보 비식별화, 미공개 딜 정보 관리)을 [법무지원부]와 함께 수행",
        "각 직원의 의견과 상호 소통 내용을 종합·취합해 대표가 지시한 업무에 대한 의사결정 보고서를 작성"
      ]
    }),
    ibpf: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "네 자산군의 딜을 거래 초기 단계에 딜 카드로 [종합금융본부]에 전달. 기업금융(기업대출·인수금융·메자닌·단기물), 인프라금융(발전·에너지·디지털 인프라), 부동산금융(PF·브릿지·실물), 펀드(해외 GP의 PEF·사모대출·세컨더리)를 모두 포함. 완성된 딜을 사후 검토하는 게 아니라 구조·조건 설계부터 함께하는 것이 핵심",
        "해외 GP·운용사 MOU를 바탕으로 해외 딜·펀드를 연계. 해외 건은 심사·리스크관리부와 법무지원부에 쟁점을 먼저 공유",
        "[홀세일]의 시장 금리·투자자 수요를 반영해 금리와 트랜치 구조를 설계하고, [종합금융본부]가 직접 담을 물량과 셀다운할 물량을 나눔. 하남 EDC처럼 당사 주선 PF 직접대출은 기업금융 자산으로 인정되는 점도 구조 설계에 활용",
        "D-22 전에 차주·기초자산 자료(신용·재무, 사업장 인허가·신용보강, 인프라 운영계약, 펀드 GP 정보)를 [심사·리스크관리부]에 제공하고 심사 질의에 [종합금융본부]와 함께 대응",
        "투자 이후 차주·현장·GP 동향을 [투자·재무관리부]에 정기 공유하고, 주선수수료 + 운용수익 관점의 '하나의 딜, 두 개의 수익원' 수익성 표를 [디지털]에 보고"
      ]
    }),
    comprehensive: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "기준금리·시중금리 변동을 바탕으로 [리테일(PB)]·[홀세일]과 발행어음·IMA 조달 금리와 상품 조건을 협의하고, 조달 규모·만기를 운용 계획과 맞춤",
        "[IB·PF]·[홀세일]의 딜 카드를 1차 스크리닝(초기 사업성, 구조, 수익성)해 검토 진행 여부를 당일 회신하고, 자산군에 맞는 산하 운용부에 배정해 [디지털] 파이프라인에 기록",
        "[심사·리스크관리부]와 D-22 사전협의·한도 체크, D-15 심사요청서 송부, D-2 투자운용협의체까지 주관. 계약 쟁점은 [법무지원부], 집행 일정은 [투자·재무관리부]와 맞춤",
        "포트폴리오 전략 수립: 발행어음북은 기업금융 중심으로, IMA북은 장기 만기를 활용해 PEF·인프라 Equity·세컨더리(J-curve 완화) 등 고수익 자산으로 Duration을 늘림. 자산군 가이드라인(기업금융·부동산·모험자본 비중) 준수 계획은 [심사·리스크관리부]와 공동 수립",
        "[투자·재무관리부]의 충당금·손상·상환 데이터와 [리테일(PB)]·[홀세일]의 조달 데이터를 결합해 조달금리 대비 운용 스프레드를 자산군별로 월간 점검. IMA 성과보수 산정 근거를 관리하고, 운용 성과 요약을 [리테일(PB)]에 전달",
        "수익증권 손상 산정을 위한 MRC Checklist를 작성해 [투자·재무관리부]에 제출하고, 회수·매각이 필요한 자산은 [홀세일]에 셀다운 요청"
      ]
    }),
    wholesale: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "법인·기관 고객의 발행어음·IMA 자금 유치. [리테일(PB)]와 개인/법인 조달 비중 목표를 나누고, [종합금융본부]와 기관용 금리·만기 조건을 협의",
        "회사채 스프레드, CP·전단채 금리, 기관 수급, 해외 금리를 매일 정리해 [종합금융본부](가격 결정), [IB·PF](딜 금리 제안), [리테일(PB)](금리 경쟁력), [심사·리스크관리부](시장 리스크)에 배포",
        "셀다운·Exit: [종합금융본부] 보유 자산(기업대출·인프라·부동산·펀드 지분) 중 셀다운이나 세컨더리 매각이 필요한 자산을 기관 투자자와 연결. 사전 수요 확인 결과를 [IB·PF]의 딜 구조 설계 단계에 반영",
        "외부 증권사 IB와 운용사 네트워크에서 들어오는 외부 딜 정보를 [디지털] 딜 카드로 등록",
        "셀다운 계약은 [법무지원부], 양수도 결제와 장부 반영은 [투자·재무관리부]와 연계"
      ]
    }),
    retail: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "기준금리·시중금리와 타사 발행어음 기간별 금리를 매일 비교하고, [종합금융본부]와 발행어음 약정금리·특판 금리, IMA 상품 출시 일정을 협의(종합금융기획부 협의는 [종합금융본부]를 통해 반영)",
        "발행어음이 한도에 가까워지면 IMA 등으로 상품 믹스 전환을 [종합금융본부]에 제안. 발행어음과 IMA가 서로 고객을 뺏는 잠식(카니벌라이제이션)은 [홀세일]과 채널별 목표를 나눠 방지",
        "[종합금융본부]에서 받은 포트폴리오 요약(자산군별 비중, 기업금융·인프라·부동산·펀드 대표 사례)을 고객용 IMA 운용 리포트와 상담 스크립트로 작성. IMA는 실적배당형이므로 원금·수익 구조 설명은 [법무지원부]의 사전 검수를 받음",
        "고객 VOC(선호 만기, 금리 민감도, 재예치 의향)를 집계해 [디지털] 대시보드에 입력 → [종합금융본부]의 Duration 결정과 [심사·리스크관리부]의 유동성 점검에 활용",
        "발행어음·IMA 만기 도래 예정 물량을 [투자·재무관리부]·[종합금융본부]에 미리 공유해 재예치와 상환 자금 계획을 함께 세움"
      ]
    }),
    risk: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "D-22 사전협의: [종합금융본부]·[IB·PF]의 자료로 자산군별 쟁점 목록을 만들어 회신(기업금융은 신용·현금흐름, 인프라는 장기 계약·운영 리스크, 부동산은 사업성·신용보강, 펀드는 GP·전략·수수료)",
        "발행어음북, IMA북, 퇴직/리테일북 등의 NCR 한도와 자산군 가이드라인 여유를 계산해 [디지털] 대시보드에 반영하고 [종합금융본부]·[IB·PF]에 공유",
        "D-15 심사요청서 검토 → 질의서 발행 → D-3 보완 확인. RMSC·RMWC 안건 자료 준비",
        "승인 조건(선행·후행조건, LTV·DSCR·재무약정 등)을 [법무지원부]의 계약서 대조표와 [투자·재무관리부]의 모니터링 체크리스트로 넘김",
        "[리테일(PB)]·[홀세일]의 조달 만기 구조를 보고 유동성 자산 비율 등 유동성 리스크 점검"
      ]
    }),
    legal: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "[IB·PF]·[종합금융본부]의 계약서(대출약정서, 인수 계약, 인프라 사업 계약, 펀드 LPA·Side letter) 쟁점을 미리 검토하고 BPM 신청서 초안 작성을 지원",
        "[심사·리스크관리부] 승인 조건이 계약서에 모두 반영됐는지 '승인조건-계약조항 대조표' 작성",
        "[리테일(PB)]의 발행어음·IMA 판매자료와 [홀세일]의 기관 제안서를 설명의무·광고 규정 기준으로 검수",
        "주선([IB·PF]), 투자([종합금융본부]), 세일즈([홀세일]) 사이의 정보교류 차단과 이해상충 점검",
        "약정상 보고 의무와 기한을 [투자·재무관리부]에 넘기고, 해외 딜은 해외법무 관점 체크리스트 운영. AI 보안 점검은 [디지털]과 공동 수행"
      ]
    }),
    postmgmt: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "기표·인출: D-1 WINK 등록·협조문 이후 인출, 예탁원 결제, 펀드 캐피털콜 일정·금액을 [종합금융본부]와 확정하고, 선행조건 충족은 [법무지원부]와 확인",
        "자산군별 사후 모니터링: 기업금융은 재무약정·신용등급, 인프라는 운영 실적·DSCR, 부동산은 LTV·공정률·분양률, 펀드는 NAV·GP 보고서. [IB·PF]의 현장·차주·GP 정보를 받아 이상 징후를 [심사·리스크관리부]·[종합금융본부]에 조기 경보",
        "만기연장 등 조건 변경이 생기면 [종합금융본부]와 심사 자료를 만들어 [심사·리스크관리부]에 요청",
        "충당금: PD등급 산정(투자관리) → 충당금 산출(재무)을 한 번에 처리. 수익증권 손상: [종합금융본부]가 낸 MRC Checklist로 산정",
        "상환·분배금·이자 유입 확인과 세금 관리. 만기 도래 자금은 [리테일(PB)]·[홀세일]에 공유해 재투자·상환 자금을 맞추고, 운용 성과 데이터는 [디지털] 대시보드로 보냄",
        "리파이낸싱·매각으로 회수할 때 [홀세일]과 투자자를 연결하고 [법무지원부]와 양수도 계약 확인"
      ]
    })
  };

  // 에이전트별 업무 산출물(headline + 세부 항목). aiReports가 있으면 Copilot이 실제로 생성한 내용을 그대로 사용한다.
  function buildStructuredStaffReport(staffId, eventSpec, customInstruction, aiReports) {
    const base = {
      staffId,
      name: STAFF_NAMES[staffId],
      role: STAFF_ROLES[staffId],
      dept: STAFF_DEPT[staffId]
    };
    const ai = aiReports && aiReports[staffId];
    if (ai && ai.headline) {
      return { ...base, headline: ai.headline, bullets: Array.isArray(ai.bullets) ? ai.bullets.slice() : [], isAiGenerated: true };
    }
    const isPreset =
      !customInstruction || MARKET_EVENT_PRESETS.some((p) => p.instruction === customInstruction || p.title === customInstruction);
    const topic = shortTopic(isPreset ? eventSpec.title : customInstruction);
    const spec = TEMPLATES[staffId](topic);
    return { ...base, headline: spec.headline, bullets: spec.bullets.slice() };
  }

  // 업무 결과물(통합 보고서) 구성 — Copilot 통합 보고서를 받지 못했을 때 에이전트 산출물을 주제별로 재구성한다.
  const REPORT_SECTIONS = [
    { heading: "총괄 현황 및 일정 관리", ids: ["digital"] },
    { heading: "딜 소싱 및 시장 환경", ids: ["ibpf", "wholesale"] },
    { heading: "투자 운용 및 조달 전략", ids: ["comprehensive", "retail"] },
    { heading: "심사·리스크 및 한도 관리", ids: ["risk"] },
    { heading: "법무·컴플라이언스", ids: ["legal"] },
    { heading: "사후관리 및 재무", ids: ["postmgmt"] }
  ];
  const NEXT_STEP = /^다음 조치\s*[:：]\s*/;

  function composeFinalReport({ title, reports }) {
    const ids = CANONICAL_STAFF_ORDER.filter((id) => reports && reports[id]);
    const sections = [];
    for (const def of REPORT_SECTIONS) {
      const present = def.ids.filter((id) => reports[id]);
      if (!present.length) continue;
      sections.push({
        heading: def.heading,
        paragraphs: present.map((id) => reports[id].headline.replace(/\.?$/, ".")),
        bullets: present.flatMap((id) => reports[id].bullets.filter((b) => !NEXT_STEP.test(b)))
      });
    }
    const actionItems = ids.flatMap((id) =>
      reports[id].bullets
        .filter((b) => NEXT_STEP.test(b))
        .map((b) => ({ owner: agentLabel(id), task: b.replace(NEXT_STEP, ""), due: "" }))
    );
    const lead = reports.comprehensive || reports.digital || reports[ids[0]];
    return {
      title: `${title} — 통합 업무 보고서`,
      executiveSummary: `'${title}' 업무 관련 응답 ${ids.length}건을 주제별로 정리했습니다. ${lead ? lead.headline : ""}`.trim(),
      sections,
      actionItems
    };
  }

  function buildStaffWorkSpec(staffId, eventSpec, customInstruction, aiReports) {
    const report = buildStructuredStaffReport(staffId, eventSpec, customInstruction, aiReports);
    const shortBubbles = {
      digital: "업무를 쪼개서 담당자·마감·다음 수신자를 배정하고 있어요!",
      ibpf: "딜 카드를 작성하고 구조·조건을 설계하고 있어요.",
      comprehensive: "딜 1차 스크리닝과 조달-운용 계획을 맞추는 중입니다.",
      wholesale: "시장 금리와 기관 수급, 셀다운 수요를 정리 중이에요.",
      retail: "조달 금리 경쟁력과 고객 안내 자료를 점검하고 있어요.",
      risk: "심사 쟁점과 NCR 한도·유동성을 계산하고 있어요.",
      legal: "계약 쟁점과 설명의무·이해상충을 꼼꼼히 검토하고 있어요.",
      postmgmt: "기표·인출 일정과 사후 모니터링 지표를 정리 중입니다."
    };

    return {
      staffId,
      dept: STAFF_DEPT[staffId],
      zoneId: STAFF_HOME_ZONE[staffId],
      state: staffId === "risk" || staffId === "legal" ? "review" : "working",
      message: report.headline,
      durationMs: 2200,
      line: shortBubbles[staffId] || report.headline,
      report
    };
  }

  function buildChainSteps(eventSpec, selectedStaffIds, customInstruction, aiReports, workflowOrder = false) {
    const requested =
      Array.isArray(selectedStaffIds) && selectedStaffIds.length
        ? selectedStaffIds.filter((id) => CANONICAL_STAFF_ORDER.includes(id))
        : CANONICAL_STAFF_ORDER.slice();

    const ordered = workflowOrder ? [...new Set(requested)] : CANONICAL_STAFF_ORDER.filter((id) => requested.includes(id));
    const activeIds = ordered.length ? ordered : CANONICAL_STAFF_ORDER.slice();

    const steps = [];
    for (let i = 0; i < activeIds.length; i += 1) {
      const currentId = activeIds[i];
      const workSpec = buildStaffWorkSpec(currentId, eventSpec, customInstruction, aiReports);
      if (!workSpec) continue;

      if (i > 0 && !workflowOrder) {
        const prevId = activeIds[i - 1];
        steps.push({
          staffId: prevId,
          dept: STAFF_DEPT[prevId],
          zoneId: STAFF_HOME_ZONE[currentId],
          state: "working",
          isHandoff: true,
          message: `${STAFF_NAMES[currentId]}에 산출물 전달`,
          durationMs: 1300,
          line: `${STAFF_NAMES[currentId]}, 방금 정리한 산출물 전달드립니다. 이어서 부탁드립니다!`
        });
      }

      steps.push(workSpec);
    }

    const reporterId = workflowOrder ? "digital" : activeIds[0];
    steps.push({
      staffId: reporterId,
      dept: STAFF_DEPT[reporterId],
      zoneId: STAFF_HOME_ZONE[reporterId],
      state: "done",
      message: "산출물 취합 및 통합 보고서 정리",
      durationMs: 1600,
      line: "각 부서 산출물을 취합해 '업무 결과물'에 통합 보고서로 정리합니다!"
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

    const steps = buildChainSteps(preset, selectedStaffIds, customInstruction, aiReports, Boolean(options.workflowOrder));
    const participantNames = selectedStaffIds.map((id) => STAFF_NAMES[id] || id).join(", ");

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
      completedDepts: [],
      result: `${selectedStaffIds.length}개 에이전트 업무 보고 완료`,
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
    agentLabel,
    classifyMarketEvent,
    buildStructuredStaffReport,
    buildChainSteps,
    composeFinalReport,
    makeTask: makeEventTask,
    nextSample: nextPresetEvent,
    getPresetById
  };
  window.MC_EVENTS = window.KIS_EVENTS;
})();
