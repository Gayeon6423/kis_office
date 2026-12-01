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

  // AI(Copilot) 응답을 쓰지 못할 때 사용하는 에이전트별 업무 산출물 템플릿 (마지막 항목은 '다음 조치')
  const TEMPLATES = {
    digital: (t) => ({
      headline: `'${t}' 업무 단위 분해·담당 배정 및 심사 일정 등록 완료`,
      bullets: [
        "업무 분해: 요청을 딜 카드 정리, 조달 점검, 심사, 계약 검토, 사후관리 단위로 나누고 담당자·마감·다음 수신자를 정해 배정했습니다.",
        "일정 관리: D-22 사전협의 → D-15 심사요청서 → D-3 최종본 → D-2 투자운용협의체 → D-1 WINK·협조문 → D-Day RMSC 일정을 등록하고, 지연 시 종합금융본부·심사·리스크관리부·법무지원부에 알림이 가도록 했습니다.",
        "다음 조치: 각 담당 에이전트의 산출물을 조달-운용 대시보드로 취합해 통합 보고서를 작성합니다. AI 산출물은 초안이며 대표 승인 전에는 외부 발송이나 시스템 등록을 하지 않습니다."
      ]
    }),
    ibpf: (t) => ({
      headline: `'${t}' 관련 딜 카드 작성 및 종합금융본부 전달`,
      bullets: [
        "딜 카드: 자산군, 차주·기초자산, 구조, 금액, 금리·기대수익률, 만기, 담보·신용보강, 주선수수료를 표준 딜 카드로 정리했습니다.",
        "구조 설계: 홀세일의 시장 금리·투자자 수요를 반영해 트랜치 구조를 잡고, 종합금융본부가 직접 담을 물량과 셀다운 물량을 나눴습니다.",
        "다음 조치: D-22 전에 차주·기초자산 자료를 심사·리스크관리부에 제공하고, 심사 질의에 종합금융본부와 함께 대응합니다."
      ]
    }),
    comprehensive: (t) => ({
      headline: `'${t}' 1차 스크리닝 결과 및 조달 연계 운용 계획`,
      bullets: [
        "1차 스크리닝: 초기 사업성·구조·수익성을 검토해 진행 여부를 당일 회신하고, 자산군에 맞는 산하 운용부에 배정해 디지털 파이프라인에 기록했습니다.",
        "기대수익: 기대수익(조달금리 + 스프레드)과 손실 한도·회수 방안을 한 쌍으로 제시하고, 발행어음북·IMA북의 만기와 Duration 계획을 맞췄습니다.",
        "다음 조치: 심사·리스크관리부의 NCR 한도·자산군 가이드라인 확인 후 D-15 심사요청서를 송부하고 D-2 투자운용협의체를 준비합니다."
      ]
    }),
    wholesale: (t) => ({
      headline: `'${t}' 관련 시장 금리·기관 수급 및 셀다운 수요 점검`,
      bullets: [
        "시장 정보: 회사채 스프레드, CP·전단채 금리, 기관 수급, 해외 금리를 출처·시점과 함께 정리해 관련 부서에 배포했습니다.",
        "셀다운: 셀다운·세컨더리 매각이 필요한 자산에 대한 기관 투자자의 사전 수요를 확인해 딜 구조 설계에 반영했습니다.",
        "다음 조치: 셀다운 가격 제안 전에 투자·재무관리부와 장부가 대비 손익 영향을 확인하고, 계약 사항은 법무지원부와 협의합니다."
      ]
    }),
    retail: (t) => ({
      headline: `'${t}' 관련 발행어음·IMA 조달 금리 경쟁력 및 고객 안내 준비`,
      bullets: [
        "금리 비교: 기준금리·시중금리와 타사 발행어음 기간별 금리를 비교하고, 조달비용 증가분과 운용 스프레드 영향을 종합금융본부 숫자로 함께 제시했습니다.",
        "고객 안내: 포트폴리오 요약을 고객용 IMA 운용 리포트·상담 스크립트로 정리하고, 원금·수익 구조 설명은 법무지원부 사전 검수를 요청했습니다.",
        "다음 조치: 고객 VOC(선호 만기·금리 민감도·재예치 의향)와 만기 도래 물량을 디지털 대시보드와 투자·재무관리부에 공유합니다."
      ]
    }),
    risk: (t) => ({
      headline: `'${t}' 관련 심사 쟁점 및 NCR 한도·유동성 점검 결과`,
      bullets: [
        "쟁점 목록: D-22 사전협의 자료로 자산군별 쟁점(신용·현금흐름, 운영 리스크, 사업성·신용보강, GP·전략·수수료)을 정리해 회신했습니다.",
        "한도 점검: 발행어음북·IMA북 NCR 한도와 자산군 가이드라인 여유를 계산하고, 금리 상승·실적 악화 스트레스 시나리오 결과와 함께 제시했습니다.",
        "다음 조치: 한도 초과가 예상되면 셀다운 비율 조정 등 대안을 종합금융본부·홀세일과 함께 마련하고, 승인 조건은 법무지원부와 투자·재무관리부로 넘깁니다."
      ]
    }),
    legal: (t) => ({
      headline: `'${t}' 관련 계약 쟁점·설명의무·이해상충 점검 결과`,
      bullets: [
        "계약 검토: 대출약정서·인수 계약·펀드 LPA 등 계약 쟁점을 사전 검토하고 '승인조건-계약조항 대조표'를 작성했습니다.",
        "판매자료 검수: 발행어음·IMA 판매자료와 기관 제안서를 설명의무·광고 규정 기준으로 검수하고, 주선·투자·세일즈 간 정보교류 차단과 이해상충을 점검했습니다.",
        "다음 조치: 승인 조건 중 계약서에 빠진 항목이 있으면 D-1 이전에 종합금융본부에 반려하고, 약정상 보고 의무와 기한을 투자·재무관리부에 넘깁니다."
      ]
    }),
    postmgmt: (t) => ({
      headline: `'${t}' 관련 기표·인출 일정 및 사후 모니터링 체계 수립`,
      bullets: [
        "기표·인출: D-1 WINK 등록·협조문 이후 인출과 예탁원 결제 일정을 확정하고, 선행조건 충족 여부는 법무지원부와 확인합니다.",
        "사후관리: 자산군별 모니터링 지표(재무약정·DSCR·LTV·공정률·NAV)와 조기 경보 기준을 정하고, 기준 초과 시 24시간 안에 공유하는 체계를 마련했습니다.",
        "다음 조치: 상환·분배금·이자 유입과 충당금 산정 결과를 회계 원장과 대사해 조달-운용 대시보드에 반영합니다."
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
      executiveSummary: `'${title}' 업무에 대해 ${ids.length}개 에이전트의 작업 산출물을 주제별로 종합했습니다. ${lead ? lead.headline : ""}`.trim(),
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

    const reporterId = activeIds[0];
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

    const steps = buildChainSteps(preset, selectedStaffIds, customInstruction, aiReports);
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
