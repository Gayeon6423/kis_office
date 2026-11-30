// 더미 이벤트 모델 — 대표 지시를 본부 파이프라인(접수→배정→작업→검수→완료)으로 변환.
// 실연동 시 이 파일만 SSE/JSONL 감시 브리지로 교체하면 된다.
(() => {
  let serial = 1;

  // 파이프라인 스텝: { staffId, zoneId, state, message, durationMs }
  const PIPELINES = {
    blog: {
      dept: "블로그 본부",
      steps: [
        { staffId: "handoyun", zoneId: "lobby_desk", state: "working", message: "업무 접수, 상태판 작성", durationMs: 2600, line: "좋아, 오늘 블로그 건 하나 들어왔다. 바로 쪼개서 배정하자." },
        { staffId: "handoyun", zoneId: "blog_lead", state: "working", message: "블로그 본부에 업무 브리핑", durationMs: 2600, line: "세연님, 이번 건 방향 잡아서 바로 진행해주세요." },
        { staffId: "parkseyeon", zoneId: "blog_research", state: "working", message: "조사원에게 방향 지시", durationMs: 2400, line: "도현님, 키워드랑 검색 의도부터 훑어주실래요?" },
        { staffId: "leedohyun", zoneId: "blog_research", state: "working", message: "키워드와 검색 의도 조사", durationMs: 4200, line: "음... 이 키워드 생각보다 경쟁이 세네. 의도부터 다시 봐야겠다." },
        { staffId: "kimminjae", zoneId: "blog_writer", state: "working", message: "본문 초안 작성", durationMs: 4800, line: "초안 잡는 중입니다. 사례 하나 녹여서 몰입감 살릴게요." },
        { staffId: "choiyujin", zoneId: "blog_seo", state: "review", message: "제목·가독성 검수", durationMs: 3200, line: "제목 후보 세 개로 좁혔고, 목차 순서만 조금 손볼게요." },
        { staffId: "parkseyeon", zoneId: "qa_desk", state: "working", message: "원고 들고 검수 게이트로", durationMs: 2000, line: "원고 나왔습니다, 강판정님 최종 검수 부탁드려요." },
        { staffId: "gangpanjeong", zoneId: "qa_desk", state: "review", message: "과장 표현 최종 게이트", durationMs: 3000, line: "여기 '무조건'이라는 표현, 근거 없이 과장이에요. 반려합니다.", rework: { staffId: "kimminjae", zoneId: "blog_writer", message: "검수 의견 반영 재작업", durationMs: 3400, line: "네, '무조건' 빼고 데이터 기반 문장으로 다시 쓰겠습니다.", recheckLine: "수정 반영했습니다, 다시 봐주세요." } },
        { staffId: "handoyun", zoneId: "lobby_desk", state: "done", message: "대표님께 완료 보고", durationMs: 2200, line: "대표님, 블로그 본문이랑 제목 후보 3개 완성됐습니다." }
      ],
      result: "블로그 본문과 제목 후보 3개 완성"
    },
    card: {
      dept: "카드뉴스 본부",
      steps: [
        { staffId: "handoyun", zoneId: "lobby_desk", state: "working", message: "업무 접수, 상태판 작성", durationMs: 2600, line: "카드뉴스 건 들어왔다. 카드뉴스 본부로 바로 넘긴다." },
        { staffId: "handoyun", zoneId: "card_lead", state: "working", message: "카드뉴스 본부에 업무 브리핑", durationMs: 2600, line: "수아님, 이번 건도 부탁드려요." },
        { staffId: "jeongsua", zoneId: "card_lead", state: "working", message: "7장 구성 방향 확정", durationMs: 2600, line: "좋아, 7장으로 가고 마지막 장은 반전으로 가자." },
        { staffId: "imchaewon", zoneId: "card_plan", state: "working", message: "장별 흐름 설계", durationMs: 3800, line: "장면 전환 자연스럽게 흐름 짜보고 있어요." },
        { staffId: "otaeyang", zoneId: "card_copy", state: "working", message: "훅과 장별 카피 작성", durationMs: 4200, line: "첫 장 훅 세 개 뽑았는데, 오길비라면 이렇게 안 썼을 것 같은데." },
        { staffId: "seojiwoo", zoneId: "card_design", state: "working", message: "디자인 지시서 작성", durationMs: 3400, line: "장별 레이아웃 지시서 정리 중입니다." },
        { staffId: "seojiwoo", zoneId: "qa_desk", state: "working", message: "구성표 들고 검수 게이트로", durationMs: 1800, line: "구성표 나왔습니다, 검수 부탁드려요." },
        { staffId: "gangpanjeong", zoneId: "qa_desk", state: "review", message: "금지 표현 검수", durationMs: 2800, line: "이번엔 깔끔하네요, 통과입니다." },
        { staffId: "handoyun", zoneId: "lobby_desk", state: "done", message: "대표님께 완료 보고", durationMs: 2200, line: "대표님, 카드뉴스 7장 구성표랑 디자인 지시서 나왔습니다." }
      ],
      result: "카드뉴스 7장 구성표와 디자인 지시서 완성"
    },
    short: {
      dept: "숏폼 본부",
      steps: [
        { staffId: "handoyun", zoneId: "lobby_desk", state: "working", message: "업무 접수, 상태판 작성", durationMs: 2600, line: "숏폼 건이다. 숏폼 본부로 바로 넘긴다." },
        { staffId: "handoyun", zoneId: "short_lead", state: "working", message: "숏폼 본부에 업무 브리핑", durationMs: 2600, line: "민혁님, 이번 숏츠 건 부탁드려요." },
        { staffId: "chaminhyuk", zoneId: "short_lead", state: "working", message: "플랫폼과 길이 확정", durationMs: 2400, line: "릴스로 가고 30초로 딱 끊자. 훅 승부다." },
        { staffId: "hansoyul", zoneId: "short_hook", state: "working", message: "첫 3초 훅 5안 작성", durationMs: 3600, line: "훅 다섯 개 뽑았어요, 3초 안에 승부 봐야죠!" },
        { staffId: "noeungyeol", zoneId: "short_story", state: "working", message: "장면별 스토리보드 작성", durationMs: 4600, line: "장면 하나하나 감정선 따라가면서 그려보고 있어요." },
        { staffId: "baeksian", zoneId: "short_edit", state: "working", message: "컷 길이·자막 편집 지시", durationMs: 3200, line: "컷 길이랑 자막 타이밍 지시서 정리 중입니다." },
        { staffId: "baeksian", zoneId: "qa_desk", state: "working", message: "스토리보드 들고 검수 게이트로", durationMs: 1800, line: "스토리보드 나왔습니다, 검수 부탁드려요." },
        { staffId: "gangpanjeong", zoneId: "qa_desk", state: "review", message: "메시지 일치 검수", durationMs: 2800, line: "메시지 핵심이랑 훅이 잘 맞네요, 통과입니다." },
        { staffId: "handoyun", zoneId: "lobby_desk", state: "done", message: "대표님께 완료 보고", durationMs: 2200, line: "대표님, 30초 스토리보드랑 편집 지시 완성됐습니다." }
      ],
      result: "30초 스토리보드와 편집 지시 완성"
    },
    ops: {
      dept: "총괄본부",
      steps: [
        { staffId: "handoyun", zoneId: "lobby_desk", state: "working", message: "업무 접수", durationMs: 2200, line: "이번 주 정리 건이네, 하린님한테 바로 넘길게." },
        { staffId: "songharin", zoneId: "ops_desk", state: "working", message: "일정·산출물 정리", durationMs: 3600, line: "이번 주 산출물이랑 일정 표로 정리하고 있어요." },
        { staffId: "handoyun", zoneId: "lobby_desk", state: "done", message: "대표님께 완료 보고", durationMs: 2000, line: "대표님, 이번 주 운영 정리 끝났습니다." }
      ],
      result: "운영 정리 완료"
    }
  };

  const SAMPLES = [
    { kind: "blog", instruction: "1인 대표 타깃 블로그 글 — 내 지식이 기준서가 된다는 메시지로" },
    { kind: "card", instruction: "AI 직원 사무실 카드뉴스 7장 문구 뽑아줘" },
    { kind: "short", instruction: "30초 숏츠 스토리보드 — 첫 3초 훅 승부" },
    { kind: "ops", instruction: "이번 주 산출물 정리하고 일정 잡아줘" }
  ];
  let cursor = 0;

  // 채팅 패널 녹화용 대표 지시 변형. 캡처 refill 때 같은 문구가 반복되지 않도록 kind별로 순환한다.
  const CHAT_INSTRUCTION_VARIANTS = {
    blog: [
      "1인 대표의 도메인 지식을 기준서로 만드는 블로그 글 작성해줘",
      "AI 직원이 대표의 업무 기준을 배우는 과정을 블로그 본문으로 정리해줘",
      "작은 팀의 콘텐츠 운영 기준을 설명하는 블로그 초안 만들어줘"
    ],
    card: [
      "AI 직원 사무실이 일하는 흐름을 카드뉴스 7장으로 구성해줘",
      "대표 지시부터 검수까지 과정을 카드뉴스 문구로 정리해줘",
      "15명 AI 직원의 협업 구조를 카드뉴스 7장으로 보여줘"
    ],
    short: [
      "AI 직원이 업무를 나눠 처리하는 30초 숏츠 스토리보드 만들어줘",
      "대표 한마디가 결과물로 이어지는 과정을 30초 릴스로 기획해줘",
      "검수 반려와 재작업까지 담은 숏폼 장면 구성을 짜줘"
    ],
    ops: [
      "이번 주 세 본부 산출물과 다음 일정을 정리해줘",
      "오늘 진행 중인 업무를 본부별로 묶어 운영 보고해줘",
      "완료·검수·재작업 현황을 한눈에 정리해줘"
    ]
  };
  const chatInstructionCursor = { blog: 0, card: 0, short: 0, ops: 0 };

  function infer(text) {
    if (/카드뉴스|카드|7장|장표/.test(text)) return "card";
    if (/숏츠|숏폼|릴스|스토리보드|영상/.test(text)) return "short";
    if (/블로그|글|본문|초안|목차|키워드/.test(text)) return "blog";
    if (/일정|정리|아카이브|운영/.test(text)) return "ops";
    return "blog";
  }

  function makeTask(input) {
    const kind = typeof input === "string" ? infer(input) : input.kind;
    const instruction = typeof input === "string" ? input.trim() : input.instruction;
    const pipe = PIPELINES[kind];
    return {
      id: `MC-${String(serial++).padStart(4, "0")}`,
      kind,
      dept: pipe.dept,
      instruction,
      result: pipe.result,
      steps: pipe.steps.map((s) => ({ ...s })),
      stepIndex: -1,
      reworked: false,
      status: "queued",
      createdAt: new Date().toISOString()
    };
  }

  function nextSample() {
    const task = makeTask(SAMPLES[cursor % SAMPLES.length]);
    cursor += 1;
    return task;
  }

  // 녹화용: 블로그·카드뉴스·숏폼 3본부 업무를 동시에 투입 (병렬 위임 연출)
  function sampleParallelThree() {
    return ["blog", "card", "short"].map((kind) => makeTask(SAMPLES.find((s) => s.kind === kind)));
  }

  // 시네마 캡처용: 3본부 + 총괄 정리까지 4건 동시 투입 (오피스가 항상 붐비게)
  function sampleFloorFull() {
    return ["blog", "card", "short", "ops"].map((kind) => makeTask(SAMPLES.find((s) => s.kind === kind)));
  }

  function sampleFloorFullChat() {
    return ["blog", "card", "short", "ops"].map((kind) => {
      const variants = CHAT_INSTRUCTION_VARIANTS[kind];
      const i = chatInstructionCursor[kind]++ % variants.length;
      return makeTask({ kind, instruction: variants[i] });
    });
  }

  // 앰비언트 잡담: 업무 중이 아닌 직원이 자리에서 툭 던지는 짧은 대사 풀.
  // 부서별 톤 차이 + 이모지는 연출 한정 1개 이내(rebaseline 3층 합의). 말풍선을 "다양하게" 활성화하는 소스.
  const AMBIENT_LINES = {
    hq: [
      "오늘 세 본부 다 잘 돌아가네.", "리소스 배분은 이 정도면 괜찮다.",
      "대표님 오시면 바로 브리핑 가능해요.", "지표부터 한 번 훑고 갈게요.",
      "다들 페이스 좋습니다 👍", "이번 주 산출물 정리 거의 끝났어요."
    ],
    blog: [
      "이 키워드 요즘 검색량 올라왔어요.", "도입부 한 문장만 더 조이면 되겠다.",
      "경쟁 글 제목이 다 비슷하네, 우리는 비틀자.", "가독성 위해 문단 좀 쪼갤게요.",
      "사례 하나 넣으니 확 사네요.", "SEO 체크리스트 통과했습니다."
    ],
    card: [
      "표지 훅은 질문형으로 갈까요?", "마지막 장 반전 살리자 🎯",
      "장별 색 톤 통일하는 중이에요.", "카피 세 개 중 이게 제일 붙네.",
      "여백 좀만 더 주면 시원하겠다.", "8장까진 가지 말고 7장으로 딱."
    ],
    short: [
      "첫 3초 훅이 전부죠.", "이 컷은 0.8초로 확 넘기자.",
      "자막 타이밍만 맞추면 완성이에요.", "릴스 비율로 다시 잡을게요 📱",
      "스토리보드 감정선 좋다.", "훅 다섯 개 뽑아놨어요, 골라주세요."
    ]
  };

  window.MC_EVENTS = { makeTask, nextSample, sampleParallelThree, sampleFloorFull, AMBIENT_LINES, sampleFloorFullChat, CHAT_INSTRUCTION_VARIANTS };
})();
