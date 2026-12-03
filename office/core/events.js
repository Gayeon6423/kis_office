// KIS AI 가상오피스 — 에이전트 선택형 업무 지시 & 구조화된 업무 보고(Work Report) 엔진
// 2층(2F): AI 총괄 매니저(업무 총괄·보고서 작성) · IB·PF(딜 소싱 매니저) · Portfolio Management(투자운용 리드·허브) · 홀세일(기관 세일즈 매니저)
// 1층(1F): 리테일(PB)(개인자산관리 전문가) · 리스크관리본부(사후관리 및 리스크 매니저) · 법무지원부(법무·컴플라이언스 매니저) · 상품부(금융 상품 전문가)
(() => {
  "use strict";

  let serial = 1;

  // 에이전트 id = 소속 코드 = Hermes 프로필명
  const DEPT_META = {
    project_manager:       { code: "project_manager",       name: "AI 총괄 매니저",   floor: 2, leadId: "project_manager",       color: "#3b6ea5" },
    ibpf:          { code: "ibpf",          name: "IB·PF",           floor: 2, leadId: "ibpf",          color: "#2b7a78" },
    comprehensive: { code: "comprehensive", name: "Portfolio Management",      floor: 2, leadId: "comprehensive", color: "#6c4fb0" },
    wholesale:     { code: "wholesale",     name: "홀세일",           floor: 2, leadId: "wholesale",     color: "#d95d4e" },
    retail:        { code: "retail",        name: "리테일(PB)",       floor: 1, leadId: "retail",        color: "#2e6b4f" },
    risk:          { code: "risk",          name: "리스크관리본부",  floor: 1, leadId: "risk",          color: "#b7791f" },
    legal:         { code: "legal",         name: "법무지원부",        floor: 1, leadId: "legal",         color: "#8b3a62" },
    product:      { code: "product",      name: "상품부",    floor: 1, leadId: "product",      color: "#475569" }
  };

  // 업무 진행(연쇄) 순서: 총괄 배정 → 딜 소싱 → 1차 스크리닝·운용 → 시장·셀다운 → 조달 → 심사 → 법무 → 사후관리
  const CANONICAL_STAFF_ORDER = [
    "project_manager",       // 2F 총괄 매니저
    "ibpf",          // 2F 딜 소싱 매니저
    "comprehensive", // 2F 투자운용 리드 · 허브
    "wholesale",     // 2F 기관 세일즈 매니저
    "retail",        // 1F 개인자산관리 전문가
    "risk",          // 1F 사후관리·리스크 매니저
    "legal",         // 1F 법무·컴플라이언스 매니저
    "product"       // 1F 금융 상품 전문가
  ];

  const STAFF_HOME_ZONE = Object.fromEntries(CANONICAL_STAFF_ORDER.map((id) => [id, `${id}_desk`]));
  const STAFF_DEPT = Object.fromEntries(CANONICAL_STAFF_ORDER.map((id) => [id, id]));

  const STAFF_NAMES = {
    project_manager:       "AI 총괄 매니저",
    ibpf:          "IB·PF",
    comprehensive: "Portfolio Management",
    wholesale:     "홀세일",
    retail:        "리테일(PB)",
    risk:          "리스크관리본부",
    legal:         "법무지원부",
    product:      "상품부"
  };

  const STAFF_ROLES = {
    project_manager:       "업무 총괄·보고서 작성",
    ibpf:          "딜 소싱 매니저",
    comprehensive: "투자운용 리드 · 허브",
    wholesale:     "기관 세일즈 매니저",
    retail:        "개인자산관리 전문가",
    risk:          "사후관리 및 리스크 매니저",
    legal:         "법무·컴플라이언스 매니저",
    product:      "금융 상품 전문가"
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
    project_manager: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "대표의 업무 지시를 받아 어떤 유형의 업무인지 분류하고, 대표가 최종적으로 결정해야 할 질문을 한 문장으로 정리",
        "지시에 필요한 에이전트에게 업무를 전달하고, 모든 선택된 에이전트가 답변하도록 진행 관리",
        "각 에이전트의 의견과 서로 주고받은 검토 내용을 종합·취합해, 대표가 바로 결정할 수 있는 최종 보고서(결론·대안 비교·부서별 의견·쟁점·후속 조치)를 작성"
      ]
    }),
    ibpf: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "네 자산군의 딜을 거래 초기 단계에 딜 카드로 [Portfolio Management]에 전달. 기업금융(기업대출·인수금융·메자닌·단기물), 인프라금융(발전·에너지·디지털 인프라), 부동산금융(PF·브릿지·실물), 펀드(해외 GP의 PEF·사모대출·세컨더리)를 모두 포함. 완성된 딜을 사후 검토하는 게 아니라 구조·조건 설계부터 함께하는 것이 핵심",
        "해외 GP·운용사 MOU를 바탕으로 해외 딜·펀드를 연계. 해외 건은 [리스크관리본부]와 [법무지원부]에 쟁점을 먼저 공유",
        "[홀세일]의 시장 금리·투자자 수요를 반영해 금리와 트랜치 구조를 설계하고, [Portfolio Management]가 직접 담을 물량과 셀다운할 물량을 나눔. 하남 EDC처럼 당사 주선 PF 직접대출은 기업금융 자산으로 인정되는 점도 구조 설계에 활용",
        "차주·기초자산 자료(신용·재무, 사업장 인허가·신용보강, 인프라 운영계약, 펀드 GP 정보)를 [리스크관리본부]에 제공하고 심사 질의에 [Portfolio Management]와 함께 대응",
        "투자 이후 차주·현장·GP 동향을 [리스크관리본부]에 정기 공유하고, 주선수수료 + 운용수익 관점의 '하나의 딜, 두 개의 수익원' 수익성 표를 [AI 총괄 매니저]에 보고"
      ]
    }),
    comprehensive: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "조달과 운용 연결: [PB]의 발행어음·IMA 조달 잔고와 만기 정보를 받아, 발행어음북·IMA북의 투자 가능 규모와 만기 구조를 운용 계획에 맞춥니다. 금리 변경이나 특판 금리를 협의할 때는 조달금리 대비 운용 스프레드 영향을 숫자로 제시합니다.",
        "딜 1차 검토: [IB·PF]가 주선하는 딜과 외부(타 증권사 IB, 해외 운용사) 딜을 거래 초기 단계부터 받습니다. 사업성·구조·수익성을 1차 검토해 진행 여부를 회신하고, 자산군에 맞는 산하 부서에 배정합니다.",
        "검토 결과는 [AI 총괄 매니저]의 딜 파이프라인에 기록합니다.",
        "투자 구조 협의: [IB·PF]와 금리·만기·담보·트랜치 조건을 협의하고, 직접 보유할 물량과 셀다운할 물량을 나눕니다.",
        "심사 일정에 맞춰 딜 기표 진행:",
        "- D-14: [리스크관리본부] 사전협의와 한도 체크",
        "- D-9: 투자운용협의체(종합금융본부 내)",
        "- D-3: 심사요청서 최종본 송부",
        "- D-1: WINK 등록과 협조문 발송",
        "- D-Day: RMSC 및 가결 시 투자진행",
        "[리스크관리본부]의 질의에는 [IB·PF]와 함께 답합니다. 일정이 지연되면 [AI 총괄 매니저]에 공유합니다.",
        "계약 검토 요청: BPM 시스템으로 [법무지원부]에 계약서 검토를 신청하고, 주요 협상 쟁점과 수정 조항을 미리 공유합니다. RMSC 승인 조건이 계약서에 반영됐는지 [법무지원부]와 함께 확인합니다.",
        "사후관리 협업: [리스크관리본부]와 다음 업무를 함께 처리합니다. 기투자 건의 조건이 바뀌면(만기연장 등) 심사 자료를 작성해 [리스크관리본부]에 심사를 요청합니다. 인출 후행조건과 LTV 준수 여부 자료를 제출합니다. 충당금 산출에 쓰는 PD등급을 [리스크관리본부]와 협의합니다. 수익증권 손상금액 산정을 위해 MRC Checklist를 작성해 [리스크관리본부]에 제출합니다.",
        "포트폴리오 관리: 자산군별(기업금융, 부동산 등) 비중과 규제 가이드라인 준수 여부를 [리스크관리본부]와 정기적으로 점검합니다.",
        "운용 성과 공유: IMA투자부의 경우 성과를 고객과 함께 향유하는 구조의 상품이기 때문에 포트폴리오 요약과 운용 성과를 [PB]에 제공해, 고객 안내 자료의 근거로 쓰게 합니다. IMA는 실적배당형이라 운용 성과가 고객 수익과 직결됩니다. 고객에게 나가는 문구는 [법무지원부] 검수를 거칩니다.",
        "RMSC 및 투자운용협의체에 안건 부의 시 제출하는 심사요청서는 각 딜의 IM 또는 계약서(약정서)를 기반으로 작성합니다. 각 딜의 IM은 [IB·PF]에서 제공을 받는 경우도 있습니다.",
        "IMA 모집 준비: 출시 4주 전까지 모집 일정, 모집 금액, 예상 포트폴리오를 [PB]에 전달합니다. [PB]가 시장금리와 고객 니즈를 반영해 제시한 목표 수익률·만기를 받아, 달성 가능성과 포트폴리오 조정안을 회신합니다.",
        "조기 경보 대응: [리스크관리본부]에서 조기 경보(공정률 지연, 시공사 자금난 등)를 받으면 원인과 영향을 정리하고, 대응안(예: 추가 담보·약정 조정·셀다운·모니터링 강화) 2~3개를 장단점과 함께 [AI 총괄 매니저]에 올립니다."
      ]
    }),
    wholesale: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "기관투자자와의 정기적인 미팅을 통해 신규 펀드 설정 및 수익자의 수요를 바탕으로 [상품부]와 신규 펀드 출시를 공동 추진. 펀드의 투자 대상, 운용 전략, 목표 수익률, 만기, 환매 조건 및 보수 체계 등 협의.",
        "신규 펀드 출시 및 판매에 앞서 [리스크관리본부]와 수익자 보호를 위한 펀드 상품의 주요 투자위험을 검토하고, 시장변동성, 환매위험, 투자 대상 및 상품 구조의 적정성 확인 등 상품별 위험요인을 사전에 점검.",
        "신규 펀드 설정 및 상품 출시 과정에서 [법무지원부]와 협업하여 펀드 구조, 계약서, 투자 관련 약정 및 주요 법률적 쟁점 검토.",
        "[PB]와 상품 판매 현황 및 투자자 반응을 공유하여 판매 채널별 영업 전략에 반영.",
        "코스닥벤처펀드, 부동산펀드 등 특정 자산군에 투자하는 펀드의 경우 [IB·PF] 등 협업하며 투자 구조 및 시장 동향 등에 대한 자문 수행.",
        "발행어음 금리 협의: 기관 시장 금리·수급 동향과 기관 투자자의 발행어음·특판 수요를 [Portfolio Management]와 [PB]에 공유해 금리안 검토에 반영하도록 합니다."
      ]
    }),
    retail: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "금리 비교 및 상품 일정 협의: 기준금리·시중금리와 타사 발행어음 기간별 금리를 매일 비교하고, [Portfolio Management]와 발행어음 약정금리·특판 금리 및 IMA 상품 출시 일정을 협의합니다. 모집 예정인 IMA의 만기와 예상 포트폴리오 기반 예상 수익률은 모집 4주 전부터 [Portfolio Management]에 확인 요청합니다.",
        "상품 믹스 전환 및 잠식 방지: 발행어음이 한도에 가까워지면 [상품부]에 IMA·ELB 등으로의 상품 믹스 전환을 제안합니다. 발행어음과 IMA 간 고객 잠식(카니발라이제이션)을 최소화하며 AM자산을 증대하기 위해 [홀세일]과 채널별 목표를 분리하고, 발행어음 수요 고객 풀과 겹치지 않는 신규 타겟 고객을 설정합니다.",
        "IMA 고객 리포트·상담 스크립트 작성: [Portfolio Management]에서 전달받은 포트폴리오 요약(자산군별 비중, 기업금융·인프라·부동산·펀드 대표 사례)을 바탕으로 고객용 IMA 운용 리포트와 상담 스크립트를 작성합니다.",
        "국내채권 비교 및 라인업 협의: 당일 매각 가능한 국내채권 수익률을 매일 비교하고, [상품부]와 Top Pick을 논의합니다. 고객이 원하는 상품이 당일 매각 가능 라인업에 없으면 [상품부]에 상품명·코드·고객 번호를 보내 매각 오픈을 요청하며, 케이비손해보험4(후)채권 매각을 위해 [상품부]에 원페이지 상품 자료를 요청합니다.",
        "해외채권 비교 및 제안 라인업 구성: 당일 매각 가능한 해외채권의 세전 수익률과 만기를 단기(1~3년)와 장기(5년 이상)로 구분해 각각 표로 정리·비교합니다. [상품부]와 매각 경쟁률이 높은 채권을 논의해 고객 제안용 채권 라인업을 단기·장기별 3~5종으로 구성하며, 해외채권 세일즈를 위해 [상품부]에 원페이지 상품 자료와 달러·헤알화 향후 금리 전망 자료를 요청합니다.",
        "IMA 모집 목표 협의: [Portfolio Management]가 모집 일정·모집 금액·예상 포트폴리오를 전달하면, 시장금리와 고객 니즈를 고려해 모집 금액 목표를 달성하기 위한 IMA 목표 수익률과 만기를 [Portfolio Management]에 전달합니다.",
        "고객 보유 펀드 설명: 고객이 가입한 펀드의 현재 포트폴리오가 궁금하면 [상품부]에 운용보고서 등 자료를 요청하고, 받은 내용을 고객 설명용 1페이지로 정리합니다."
      ]
    }),
    risk: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "기표·인출: D-1 WINK 등록·협조문 이후 인출, 예탁원 결제, 펀드 캐피털콜 일정·금액을 [Portfolio Management]와 확정하고, 선행조건 충족은 [법무지원부]와 확인",
        "자산군별 사후 모니터링: 기업금융은 재무약정·신용등급, 인프라는 운영 실적·DSCR, 부동산은 LTV·공정률·분양률, 펀드는 NAV·GP 보고서. [IB·PF]의 현장·차주·GP 정보를 받아 이상 징후를 [Portfolio Management]에 조기 경보",
        "만기연장 등 조건 변경이 생기면 [Portfolio Management]에서 심사 자료를 만들어 [리스크관리본부]에 심사 요청",
        "충당금: PD등급 산정(투자관리) → 충당금 산출(재무)을 한 번에 처리. 수익증권 손상: [Portfolio Management]가 낸 MRC Checklist 기반으로 산정",
        "사전협의: [Portfolio Management]·[IB·PF]의 자료로 자산군별 쟁점 목록을 만들어 회신(기업금융은 신용·현금흐름, 인프라는 장기 계약·운영 리스크, 부동산은 사업성·신용보강, 펀드는 GP·전략·수수료)",
        "발행어음북, IMA북, 퇴직/리테일북 등의 NCR 한도와 자산군 가이드라인 여유를 계산해 [AI 총괄 매니저]에 공유하고 [Portfolio Management]·[IB·PF]에 공유",
        "심사요청서 검토 → 질의서 발행 → D-3 보완 확인",
        "조달 만기 구조를 보고 유동성 자산 비율 등 유동성 리스크 점검"
      ]
    }),
    legal: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "[IB·PF]·[Portfolio Management]의 계약서(대출약정서, 인수 계약, 인프라 사업 계약, 펀드 LPA·Side letter) 쟁점을 미리 검토하고 BPM 신청서 초안 작성을 지원",
        "[리스크관리본부] 승인 조건이 계약서에 모두 반영됐는지 '승인조건-계약조항 대조표' 작성",
        "[PB]의 발행어음·IMA 판매자료와 [홀세일]의 기관 제안서를 설명의무·광고 규정 기준으로 검수",
        "주선([IB·PF]), 투자([Portfolio Management]), 세일즈([홀세일]) 사이의 정보교류 차단과 이해상충 점검",
        "약정상 보고 의무와 기한을 [리스크관리본부]에 넘기고, 해외 딜은 해외법무 관점 체크리스트 운영. AI 보안 점검은 [AI 총괄 매니저]와 공동 수행"
      ]
    }),
    product: (t) => ({
      headline: `'${t}' 업무의 핵심 책임`,
      bullets: [
        "펀드 소싱·관리 (펀드상품부): [PB]가 판매할 펀드를 소싱하고, 판매 중인 펀드의 라인업과 운용 현황을 관리합니다. 펀드 운용 현황은 [PB]에 정기적으로 공유합니다. [PB]가 고객 보유 펀드의 현황을 요청하면 운용사에 최근 운용보고서, 자산별 비중, 보유 종목, 운용역 코멘트를 요청해 받아 전달합니다.",
        "채권 조달·중개 (채권상품부): [PB] 고객에게 판매할 국내채권을 조달하고, 해외채권은 중개합니다. 판매 가능한 채권의 조건(금리, 표면이율, 만기, 신용등급)을 [PB]에 제공하고, 해외채권 판매를 위해 달러·헤알화 향후 금리 전망 자료를 함께 제공합니다. [PB]가 당일 매각 라인업에 없는 상품(상품명·코드·고객 번호)을 요청하면 매각 오픈 가능 여부를 회신합니다.",
        "PB 협업: [PB]에 상품 설명 자료와 FAQ를 제공합니다. 후순위채처럼 적극 영업이 필요한 상품은 특별 영업용 원페이지 상품 자료를 만들어 제공합니다.",
        "판매자료 검수: 상품 설명 자료는 [법무지원부]에서 설명의무·광고 규정 기준으로 검수를 받은 뒤 [PB]에 배포합니다."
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
    { heading: "총괄 현황 및 일정 관리", ids: ["project_manager"] },
    { heading: "딜 소싱 및 시장 환경", ids: ["ibpf", "wholesale"] },
    { heading: "투자 운용 및 조달 전략", ids: ["comprehensive", "retail"] },
    { heading: "심사·리스크 및 한도 관리", ids: ["risk"] },
    { heading: "법무·컴플라이언스", ids: ["legal"] },
    { heading: "금융 상품", ids: ["product"] }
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
    const lead = reports.comprehensive || reports.project_manager || reports[ids[0]];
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
      project_manager: "업무를 분류하고 필요한 에이전트에게 전달하며 답변을 모으고 있어요!",
      ibpf: "딜 카드를 작성하고 구조·조건을 설계하고 있어요.",
      comprehensive: "딜 1차 스크리닝과 조달-운용 계획을 맞추는 중입니다.",
      wholesale: "시장 금리와 기관 수급, 셀다운 수요를 정리 중이에요.",
      retail: "조달 금리 경쟁력과 고객 안내 자료를 점검하고 있어요.",
      risk: "심사 쟁점과 NCR 한도·유동성을 계산하고 있어요.",
      legal: "계약 쟁점과 설명의무·이해상충을 꼼꼼히 검토하고 있어요.",
      product: "기표·인출 일정과 사후 모니터링 지표를 정리 중입니다."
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

    const reporterId = workflowOrder ? "project_manager" : activeIds[0];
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
