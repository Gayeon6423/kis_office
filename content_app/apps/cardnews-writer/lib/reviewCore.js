import { cardText, coerceLines } from "./cardSchema.js";

const ACTION_WORDS = ["저장", "댓글", "공유", "신청", "다운로드", "문의", "확인", "구독", "예약", "참여"];
const FORBIDDEN_WORD = String.fromCharCode(0xb9c8, 0xbc95);
const OVERSTATEMENTS = ["100% 보장", "무조건", "최고의", "1등"];
const PICTOGRAPH_PATTERN = /\p{Extended_Pictographic}/u;

export function reviewCards(inputCards) {
  const cards = Array.isArray(inputCards) ? inputCards.filter((card) => card && typeof card === "object") : [];
  const titleProblems = [];
  const bodyProblems = [];
  const bodyWarnings = [];
  const hookProblems = [];

  for (const card of cards) {
    const titleLines = coerceLines(card.title_lines);
    const bodyLines = coerceLines(card.body_lines);
    const label = cardLabel(card);
    if (titleLines.length < 1 || titleLines.length > 3 || titleLines.some((line) => Array.from(line).length > 24)) titleProblems.push(label);
    if (bodyLines.length > 5 || bodyLines.some((line) => Array.from(line).length > 28)) bodyProblems.push(label);
    if (bodyLines.some((line) => {
      const length = Array.from(line).length;
      return length > 0 && (length < 17 || length > 24);
    })) bodyWarnings.push(label);
    if (card.role === "hook" && bodyLines.length >= 2) hookProblems.push(label);
  }

  const ctaCards = cards.filter((card) => card.role === "cta");
  const actionWords = [...new Set(ctaCards.flatMap((card) => findActions(cardText(card))))];
  const forbidden = findForbidden(cards.map((card) => cardText(card)).join("\n"));
  const hookCount = cards.filter((card) => card.role === "hook").length;

  return [
    check("title-lines", "제목 1~3줄·줄당 24자 이하", titleProblems.length === 0 && cards.length > 0,
      cards.length === 0 ? "검수할 카드가 없습니다." : titleProblems.length ? `${titleProblems.join(", ")}의 제목 줄수 또는 길이를 줄이세요.` : "모든 카드의 제목 줄수와 길이가 기준 안입니다."),
    {
      ...check("body-lines", "본문 5줄 이하·줄당 28자 이하", bodyProblems.length === 0,
        bodyProblems.length ? `${bodyProblems.join(", ")}의 본문 줄수 또는 길이를 줄이세요.` : "본문의 최대 줄수와 줄 길이가 기준 안입니다."),
      warn: bodyProblems.length === 0 && bodyWarnings.length > 0,
      comment: bodyProblems.length
        ? `${bodyProblems.join(", ")}의 본문 줄수 또는 길이를 줄이세요.`
        : bodyWarnings.length
          ? `권장 17~24자 범위를 벗어난 줄이 있습니다: ${bodyWarnings.join(", ")}.`
          : "본문 줄 길이도 권장 범위 안입니다."
    },
    check("hook-body", "Hook 본문 0~1줄", hookProblems.length === 0,
      hookProblems.length ? `${hookProblems.join(", ")}에 본문이 2줄 이상입니다.` : "Hook 카드의 본문 길이가 기준 안입니다."),
    check("cta-action", "CTA 카드와 행동 요구 1개", ctaCards.length >= 1 && actionWords.length === 1,
      ctaCards.length < 1 ? "CTA 카드가 없습니다." : actionWords.length === 1 ? `행동 요구는 "${actionWords[0]}" 1개입니다.` : "CTA에는 저장, 댓글, 공유, 신청, 다운로드 등 행동 요구를 1개만 넣으세요."),
    check("forbidden-expression", "금지 표현 없음", forbidden.length === 0,
      forbidden.length ? `검출된 표현: ${forbidden.join(", ")}.` : "금지 표현이 검출되지 않았습니다."),
    check("flow-ends", "Hook·CTA가 각각 정확히 1장", hookCount === 1 && ctaCards.length === 1,
      `Hook ${hookCount}장, CTA ${ctaCards.length}장입니다.`)
  ];
}

function check(id, label, pass, comment) {
  return { id, label, pass, comment };
}

function cardLabel(card) {
  return `${Number(card.index) || "?"}번 카드`;
}

function findActions(text) {
  return ACTION_WORDS.filter((word) => text.includes(word));
}

function findForbidden(text) {
  const found = [];
  if (PICTOGRAPH_PATTERN.test(text)) found.push("이모지 문자");
  if (text.includes(FORBIDDEN_WORD)) found.push(FORBIDDEN_WORD);
  for (const phrase of OVERSTATEMENTS) {
    if (text.includes(phrase)) found.push(phrase);
  }
  return found;
}
