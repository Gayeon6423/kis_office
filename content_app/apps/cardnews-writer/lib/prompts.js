import { CARD_COUNTS, flowForCardCount } from "./cardSchema.js";

export const TONES = Object.freeze(["정보형", "스토리형", "세일즈형"]);

export function buildCardnewsPrompt({ topic, cardCount = 7, tone = "정보형", brandName = "", ctaText = "" } = {}) {
  const count = CARD_COUNTS.includes(Number(cardCount)) ? Number(cardCount) : 7;
  const selectedTone = TONES.includes(tone) ? tone : "정보형";
  const flow = flowForCardCount(count);
  const brand = String(brandName || "").trim();
  const cta = String(ctaText || "").trim() || "저장해두세요";
  const lines = [
    "당신은 한국어 카드뉴스 기획자이자 카피라이터입니다.",
    `주제 하나를 ${count}장의 카드뉴스로 구성합니다.`,
    "",
    "기획 기준:",
    `- 카드 흐름은 ${flow.join(" → ")}입니다.`,
    "- Hook은 멈춰 보게 만드는 한 문장으로 시작하고 본문은 0~1줄만 둡니다.",
    "- Pain은 독자가 막히는 지점을 짧게 말하고, Step은 카드 한 장에 행동 또는 판단 기준 하나만 담습니다.",
    "- Result는 변화나 결과를 분명하게 보여주고, CTA는 저장·댓글·공유·신청·다운로드 중 행동 요구 1개만 명령형으로 넣습니다. CTA 카드의 topline·제목·본문·meta 전체에서 행동 동사(저장, 댓글, 공유, 신청, 다운로드, 문의, 확인, 구독, 예약, 참여)는 정확히 1종만 사용합니다.",
    "- 제목은 8~18자 권장, 최대 24자이며 1~3줄입니다. 조사·어미·숫자만 한 줄에 남기지 마세요.",
    "- 본문은 2~5줄 권장이고 한 줄은 17~24자 권장, 최대 28자입니다. Hook만 본문 0~1줄을 허용합니다.",
    "- 모든 카드에는 메시지 하나만 남기고 제목의 강조 단어는 1개만 고릅니다.",
    "- 시각 요소는 사진이나 외부 이미지 없이 CSS로 만들 수 있어야 합니다. 이모지 문자를 쓰지 마세요.",
    "",
    "출력 규칙:",
    "- 마크다운, 코드 펜스, 설명 문장 없이 JSONL만 출력하세요.",
    "- 첫 줄은 정확히 type=plan 객체입니다. flow는 역할 문자열 배열로 출력합니다.",
    `- 그 다음 ${count}줄은 카드 순서대로 type=card 객체입니다.`,
    "- card의 role은 hook, pain, step, result, cta 중 하나입니다.",
    "- title_lines는 문자열 배열 1~3개, accent_word는 title_lines 안의 단어 1개 또는 null, body_lines는 문자열 배열입니다.",
    "- visual.kind는 number, list, chat, chart, badge, plain 중 하나입니다.",
    "- number payload는 {\"value\":\"큰 숫자\",\"caption\":\"짧은 캡션\"}, list는 {\"items\":[\"항목1\",\"항목2\"]}, chat은 {\"messages\":[{\"speaker\":\"나\",\"text\":\"문장\"},{\"speaker\":\"상대\",\"text\":\"문장\"}]}, chart는 {\"bars\":[{\"label\":\"항목\",\"value\":60}]}, badge는 {\"text\":\"짧은 강조 문구\"}, plain은 null을 사용합니다.",
    "",
    `주제: ${String(topic || "").trim()}`,
    `톤: ${selectedTone}`,
    brand ? `브랜드명: ${brand} — topline 앞부분에 브랜드명을 사용합니다.` : "브랜드명: 없음 — topline에는 브랜드명 대신 주제를 압축한 2~6자 태그를 사용합니다.",
    `CTA 요청: ${cta}`,
    "예시 형식:",
    `{\"type\":\"plan\",\"topic\":\"주제\",\"flow\":[\"hook\",\"pain\",\"step\",\"step\",\"step\",\"result\",\"cta\"]}`,
    `{\"type\":\"card\",\"index\":1,\"role\":\"hook\",\"topline\":\"브랜드 · 1/${count}\",\"title_lines\":[\"제목 첫 줄\",\"제목 둘째 줄\"],\"accent_word\":\"제목\",\"body_lines\":[],\"visual\":{\"kind\":\"badge\",\"payload\":{\"text\":\"핵심\"}},\"meta\":\"보조 문구\"}`
  ];
  return lines.join("\n");
}
