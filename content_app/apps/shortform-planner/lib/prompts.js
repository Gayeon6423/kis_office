import { jsonlContractExamples, normalizeDuration, normalizeHook, normalizePlatform } from "./sceneSchema.js";

export function buildHooksPrompt({ topic = "", platform = "릴스", durationSec = 30 } = {}) {
  const safePlatform = normalizePlatform(platform);
  const safeDuration = normalizeDuration(durationSec);
  const contracts = jsonlContractExamples();
  return `당신은 ${safePlatform} 숏폼 콘텐츠 기획자입니다.

주제: ${String(topic).trim()}
플랫폼: ${safePlatform}
총 길이: ${safeDuration}초

첫 3초에 사용할 훅을 정확히 5안 작성하세요. 각 훅 텍스트는 20자 이내이며, 질문·반전·숫자·공감·경고 스타일을 한 번씩 사용하세요. 과장어, 금지 표현, 그림문자는 사용하지 마세요.

출력 규칙:
- 설명, 코드 펜스, 번호 목록 없이 JSONL만 출력합니다.
- 한 줄에는 훅 하나만 출력합니다.
- 정확히 아래 계약을 따릅니다.
${contracts.hook}`;
}

export function buildStoryboardPrompt({ topic = "", platform = "릴스", durationSec = 30, hook = {} } = {}) {
  const safePlatform = normalizePlatform(platform);
  const safeDuration = normalizeDuration(durationSec);
  const selectedHook = normalizeHook(hook);
  const sceneGuide = safeDuration === 30 ? 6 : safeDuration === 45 ? 8 : 10;
  const contracts = jsonlContractExamples();

  return `당신은 ${safePlatform} 숏폼 콘텐츠의 스토리보드 감독입니다.

주제: ${String(topic).trim()}
플랫폼: ${safePlatform}
총 길이: ${safeDuration}초
선택한 훅: ${JSON.stringify(selectedHook)}

${safeDuration}초 안에 훅→문제→전개→반전→행동요구 구조로 스토리보드를 만드세요. 장면 수는 반드시 6개 이상 10개 이하로 만들고, ${sceneGuide}개를 권장합니다. 5개 이하는 규격 미달로 거부됩니다. 첫 장면은 0초부터 3초까지 선택한 훅을 사용합니다. 모든 장면은 시간 구간이 끊기지 않게 이어지고 마지막 endSec은 정확히 ${safeDuration}이어야 합니다. 대사는 장면 길이 1초당 5자 이하로 짧게 쓰세요. 모든 장면에 caption, shot, imagePrompt, mood를 채우고 마지막 장면 label은 CTA 또는 행동 요구로 작성하세요. 과장어, 금지 표현, 그림문자는 사용하지 마세요.

출력 규칙:
- 설명, 코드 펜스, 번호 목록 없이 JSONL만 출력합니다.
- 첫 줄은 outline 한 줄입니다.
- 그 다음부터 장면 하나당 scene 한 줄을 출력합니다.
- 정확히 아래 계약을 따릅니다.
${contracts.outline}
${contracts.scene}`;
}
