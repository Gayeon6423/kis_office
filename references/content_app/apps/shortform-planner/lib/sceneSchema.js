export const PLATFORMS = ["릴스", "쇼츠", "틱톡"];
export const DURATIONS = [30, 45, 60];
export const HOOK_STYLES = ["질문", "반전", "숫자", "공감", "경고"];
export const MOODS = ["긴장", "호기심", "해소", "신뢰", "행동"];
export const HOOK_JSONL_CONTRACT = Object.freeze({
  type: "hook",
  index: 1,
  text: "...",
  style: "질문|반전|숫자|공감|경고",
  rationale: "..."
});
export const OUTLINE_JSONL_CONTRACT = Object.freeze({
  type: "outline",
  sceneCount: 6,
  arc: "훅→문제→전개→반전→행동요구"
});
export const SCENE_JSONL_CONTRACT = Object.freeze({
  type: "scene",
  index: 1,
  startSec: 0,
  endSec: 3,
  label: "훅",
  dialogue: "말로 하는 대사",
  caption: "화면 자막",
  shot: "촬영·편집 지시",
  imagePrompt: "장면 이미지 생성용 프롬프트(한국어)",
  mood: "긴장|호기심|해소|신뢰|행동"
});

export function normalizeHook(value = {}) {
  return {
    type: "hook",
    index: normalizeIndex(value.index),
    text: normalizeText(value.text),
    style: HOOK_STYLES.includes(normalizeText(value.style)) ? normalizeText(value.style) : "공감",
    rationale: normalizeText(value.rationale)
  };
}

export function normalizeOutline(value = {}) {
  return {
    type: "outline",
    sceneCount: normalizeSceneCount(value.sceneCount),
    arc: normalizeText(value.arc)
  };
}

export function normalizeScene(value = {}) {
  return {
    type: "scene",
    index: normalizeIndex(value.index),
    startSec: normalizeSecond(value.startSec),
    endSec: normalizeSecond(value.endSec),
    label: normalizeText(value.label),
    dialogue: normalizeText(value.dialogue),
    caption: normalizeText(value.caption),
    shot: normalizeText(value.shot),
    imagePrompt: normalizeText(value.imagePrompt),
    mood: MOODS.includes(normalizeText(value.mood)) ? normalizeText(value.mood) : "호기심"
  };
}

export function normalizeJsonlItem(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (value.type === "hook") return normalizeHook(value);
  if (value.type === "outline") return normalizeOutline(value);
  if (value.type === "scene") return normalizeScene(value);
  return null;
}

export function parseJsonlStream(input = "") {
  const source = String(input ?? "");
  const lines = source.split(/\r?\n/u);
  const hasTrailingNewline = /\r?\n$/u.test(source);
  const completeLines = lines.slice(0, -1);
  const items = [];
  let rest = hasTrailingNewline ? "" : lines.at(-1) || "";

  for (let index = 0; index < completeLines.length; index += 1) {
    const line = completeLines[index].trim();
    if (!line) continue;
    try {
      const item = normalizeJsonlItem(JSON.parse(line));
      if (item) items.push(item);
    } catch {
      const unparsed = completeLines.slice(index).join("\n");
      rest = [unparsed, rest].filter(Boolean).join("\n");
      break;
    }
  }

  return { items, rest };
}

export function redistributeTimings(scenes = [], durationSec = 30) {
  const list = Array.isArray(scenes) ? scenes : [];
  const duration = normalizeDuration(durationSec);
  if (!list.length) return [];

  const baseLength = Math.floor(duration / list.length);
  const remainder = duration % list.length;
  let cursor = 0;

  return list.map((scene, position) => {
    const span = baseLength + (position < remainder ? 1 : 0);
    const normalized = normalizeScene(scene);
    const next = {
      ...scene,
      ...normalized,
      index: position + 1,
      startSec: cursor,
      endSec: cursor + span
    };
    cursor += span;
    return next;
  });
}

export function normalizePlatform(value) {
  return PLATFORMS.includes(value) ? value : PLATFORMS[0];
}

export function jsonlContractExamples() {
  return {
    hook: JSON.stringify(HOOK_JSONL_CONTRACT),
    outline: JSON.stringify(OUTLINE_JSONL_CONTRACT),
    scene: JSON.stringify(SCENE_JSONL_CONTRACT)
  };
}

export function normalizeDuration(value) {
  const numeric = Math.round(Number(value));
  return DURATIONS.includes(numeric) ? numeric : DURATIONS[0];
}

export function isCtaLabel(label) {
  return /(cta|행동\s*요구|행동\s*유도|다음\s*행동)/iu.test(normalizeText(label));
}

function normalizeIndex(value) {
  const numeric = Math.trunc(Number(value));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
}

function normalizeSceneCount(value) {
  const numeric = Math.trunc(Number(value));
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
}

function normalizeSecond(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function normalizeText(value) {
  return String(value ?? "").trim();
}
