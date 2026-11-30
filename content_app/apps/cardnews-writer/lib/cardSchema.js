export const CARD_ROLES = Object.freeze(["hook", "pain", "step", "result", "cta"]);
export const VISUAL_KINDS = Object.freeze(["number", "list", "chat", "chart", "badge", "plain"]);
export const CARD_COUNTS = Object.freeze([5, 7, 9]);

export function flowForCardCount(cardCount = 7) {
  const count = CARD_COUNTS.includes(Number(cardCount)) ? Number(cardCount) : 7;
  return ["hook", "pain", ...Array.from({ length: count - 4 }, () => "step"), "result", "cta"];
}

export function coerceLines(value) {
  if (Array.isArray(value)) return value.map((item) => String(item ?? "").trim()).filter(Boolean);
  if (typeof value === "string" && value.trim()) return value.split(/\r?\n/u).map((item) => item.trim()).filter(Boolean);
  return [];
}

export function normalizeCard(input, { cardCount = 9 } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const role = String(input.role || "").trim();
  if (!CARD_ROLES.includes(role)) return null;
  const index = Number(input.index);
  if (!Number.isInteger(index) || index < 1 || index > Number(cardCount)) return null;

  const titleLines = coerceLines(input.title_lines).map((line) => truncate(line, 24)).slice(0, 3);
  if (!titleLines.length) return null;
  const bodyLimit = role === "hook" ? 1 : 5;
  const bodyLines = coerceLines(input.body_lines).map((line) => truncate(line, 28)).slice(0, bodyLimit);
  const accentCandidate = cleanText(input.accent_word, 24);
  const accentWord = accentCandidate && titleLines.some((line) => line.includes(accentCandidate)) ? accentCandidate : null;

  return {
    type: "card",
    index,
    role,
    topline: cleanText(input.topline, 80),
    title_lines: titleLines,
    accent_word: accentWord,
    body_lines: bodyLines,
    visual: normalizeVisual(input.visual),
    meta: cleanText(input.meta, 100)
  };
}

export function normalizeCards(cards, options) {
  if (!Array.isArray(cards)) return [];
  return cards.map((card) => normalizeCard(card, options)).filter(Boolean);
}

export function parseJsonlStream(text, options = {}) {
  try {
    const source = String(text ?? "");
    const lastNewline = source.lastIndexOf("\n");
    if (lastNewline < 0) return { cards: [], rest: source };
    const cards = [];
    for (const line of source.slice(0, lastNewline).split("\n")) {
      const parsed = safeParse(line.trim());
      if (parsed?.type !== "card") continue;
      const card = normalizeCard(parsed, options);
      if (card) cards.push(card);
    }
    return { cards, rest: source.slice(lastNewline + 1) };
  } catch {
    return { cards: [], rest: String(text ?? "") };
  }
}

export function parsePlanJsonl(text) {
  try {
    for (const line of String(text ?? "").split("\n")) {
      const parsed = safeParse(line.trim());
      if (parsed?.type !== "plan" || !Array.isArray(parsed.flow)) continue;
      const flow = parsed.flow.map((role) => String(role || "").trim()).filter((role) => CARD_ROLES.includes(role));
      if (flow.length) return { type: "plan", topic: cleanText(parsed.topic, 160), flow };
    }
  } catch {
    return null;
  }
  return null;
}

export function cardText(card) {
  if (!card || typeof card !== "object") return "";
  return [card.topline, ...coerceLines(card.title_lines), ...coerceLines(card.body_lines), card.meta]
    .map((item) => String(item || ""))
    .join("\n");
}

function normalizeVisual(input) {
  const kind = String(input?.kind || "plain").trim();
  if (!VISUAL_KINDS.includes(kind) || kind === "plain") return { kind: "plain", payload: null };
  const payload = input?.payload;
  if (kind === "number") {
    const value = cleanText(payload?.value ?? payload?.number ?? payload, 16);
    const caption = cleanText(payload?.caption, 34);
    return value ? { kind, payload: { value, caption } } : { kind: "plain", payload: null };
  }
  if (kind === "list") {
    const items = coerceLines(Array.isArray(payload) ? payload : payload?.items).map((item) => truncate(item, 32)).slice(0, 4);
    return items.length >= 2 ? { kind, payload: { items } } : { kind: "plain", payload: null };
  }
  if (kind === "chat") {
    const source = Array.isArray(payload) ? payload : payload?.messages;
    const messages = Array.isArray(source)
      ? source.map((item, index) => ({
        speaker: cleanText(item?.speaker, 18) || (index % 2 ? "상대" : "나"),
        text: cleanText(item?.text ?? item, 42)
      })).filter((item) => item.text).slice(0, 3)
      : [];
    return messages.length >= 2 ? { kind, payload: { messages } } : { kind: "plain", payload: null };
  }
  if (kind === "chart") {
    const source = Array.isArray(payload) ? payload : payload?.bars;
    const bars = Array.isArray(source)
      ? source.map((item) => ({ label: cleanText(item?.label, 14), value: clamp(Number(item?.value), 0, 100) }))
        .filter((item) => item.label && Number.isFinite(item.value)).slice(0, 5)
      : [];
    return bars.length >= 3 ? { kind, payload: { bars } } : { kind: "plain", payload: null };
  }
  const text = cleanText(payload?.text ?? payload, 34);
  return text ? { kind: "badge", payload: { text } } : { kind: "plain", payload: null };
}

function cleanText(value, maxLength) {
  return truncate(String(value ?? "").replace(/\s+/gu, " ").trim(), maxLength);
}

function truncate(value, maxLength) {
  return Array.from(String(value || "")).slice(0, maxLength).join("");
}

function safeParse(line) {
  if (!line || !line.startsWith("{")) return null;
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function clamp(value, min, max) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : Number.NaN;
}
