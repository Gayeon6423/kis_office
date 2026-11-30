import { isCtaLabel, normalizeScene } from "./sceneSchema.js";

const prohibitedTerms = ["최고", "완벽", "무조건", "혁명", "압도", "충격", "반드시", "100%", String.fromCodePoint(0xb9c8, 0xbc95)];

export function reviewStoryboard({ hook = {}, scenes = [], durationSec = 30 } = {}) {
  const sourceScenes = Array.isArray(scenes) ? scenes : [];
  const normalizedScenes = sourceScenes.map((scene) => normalizeScene(scene));
  const hookText = String(hook?.text || "").trim();
  const duration = Number(durationSec);
  const timing = validateTiming(normalizedScenes, duration);
  const dialogue = validateDialogueLength(normalizedScenes);
  const missingFields = normalizedScenes.filter((scene) => !scene.caption || !scene.shot);
  const lastScene = normalizedScenes.at(-1);
  const forbidden = findForbiddenExpression(hookText, normalizedScenes);

  return [
    {
      id: "hook-length",
      label: "훅 20자 이내",
      pass: hookText.length > 0 && hookText.length <= 20,
      comment: hookText ? `현재 훅은 ${hookText.length}자입니다.` : "선택한 훅이 없습니다."
    },
    {
      id: "scene-count",
      label: "장면 수 6~10개",
      pass: normalizedScenes.length >= 6 && normalizedScenes.length <= 10,
      comment: `현재 장면 수는 ${normalizedScenes.length}개입니다.`
    },
    {
      id: "continuous-duration",
      label: "시간 구간 연속 및 총 길이 일치",
      pass: timing.pass,
      comment: timing.comment
    },
    {
      id: "dialogue-speed",
      label: "대사 초당 5자 이하",
      pass: dialogue.pass,
      comment: dialogue.comment
    },
    {
      id: "caption-and-shot",
      label: "자막과 촬영 지시 채움",
      pass: missingFields.length === 0 && normalizedScenes.length > 0,
      comment: missingFields.length ? `${missingFields.length}개 장면에 자막 또는 촬영 지시가 비어 있습니다.` : "모든 장면에 자막과 촬영 지시가 있습니다."
    },
    {
      id: "last-scene-cta",
      label: "마지막 장면 행동 요구",
      pass: Boolean(lastScene) && isCtaLabel(lastScene.label),
      comment: lastScene ? `마지막 장면 라벨은 "${lastScene.label || "미입력"}"입니다.` : "마지막 장면이 없습니다."
    },
    {
      id: "banned-expression",
      label: "금지 표현 및 과장어 없음",
      pass: !forbidden,
      comment: forbidden ? `확인이 필요한 표현: ${forbidden}` : "금지 표현과 과장어를 찾지 못했습니다."
    }
  ];
}

function validateTiming(scenes, durationSec) {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return { pass: false, comment: "총 길이가 올바르지 않습니다." };
  }
  if (!scenes.length) return { pass: false, comment: "시간을 확인할 장면이 없습니다." };

  let previousEnd = 0;
  for (const scene of scenes) {
    if (scene.startSec !== previousEnd || scene.endSec <= scene.startSec) {
      return { pass: false, comment: `${scene.index}번 장면의 시간 구간이 이어지지 않습니다.` };
    }
    previousEnd = scene.endSec;
  }

  if (previousEnd !== durationSec) {
    return { pass: false, comment: `마지막 장면은 ${previousEnd}초에 끝나며 목표는 ${durationSec}초입니다.` };
  }
  return { pass: true, comment: `0초부터 ${durationSec}초까지 시간 구간이 연속됩니다.` };
}

function validateDialogueLength(scenes) {
  for (const scene of scenes) {
    const span = scene.endSec - scene.startSec;
    const length = scene.dialogue.length;
    if (span <= 0 || length > span * 5) {
      return { pass: false, comment: `${scene.index}번 장면 대사는 ${length}자이며 허용 길이를 넘습니다.` };
    }
  }
  return { pass: scenes.length > 0, comment: scenes.length ? "모든 대사가 장면 길이에 맞습니다." : "확인할 대사가 없습니다." };
}

function findForbiddenExpression(hookText, scenes) {
  const text = [
    hookText,
    ...scenes.flatMap((scene) => [scene.label, scene.dialogue, scene.caption, scene.shot, scene.imagePrompt])
  ].join("\n");
  if (/\p{Extended_Pictographic}/u.test(text)) return "그림문자";
  return prohibitedTerms.find((term) => text.includes(term)) || "";
}
