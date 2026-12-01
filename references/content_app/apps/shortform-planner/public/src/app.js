import {
  MOODS,
  normalizeScene,
  parseJsonlStream,
  redistributeTimings
} from "/lib/sceneSchema.js";

const storageKey = "shortform-planner-settings";
let sceneSequence = 0;

const state = {
  topic: "",
  platform: "릴스",
  durationSec: 30,
  hooks: [],
  selectedHook: null,
  scenes: [],
  selectedSceneId: "",
  outline: null,
  hookRest: "",
  storyboardRest: "",
  busy: false,
  storyboardComplete: false
};

const el = {
  topicForm: document.querySelector("#topicForm"),
  topicInput: document.querySelector("#topicInput"),
  platformSelect: document.querySelector("#platformSelect"),
  durationSelect: document.querySelector("#durationSelect"),
  modelSelect: document.querySelector("#modelSelect"),
  hooksButton: document.querySelector("#hooksButton"),
  chatThread: document.querySelector("#chatThread"),
  hookList: document.querySelector("#hookList"),
  hookCount: document.querySelector("#hookCount"),
  boardContent: document.querySelector("#boardContent"),
  boardSubtitle: document.querySelector("#boardSubtitle"),
  sceneDetail: document.querySelector("#sceneDetail"),
  detailStatus: document.querySelector("#detailStatus"),
  statusDot: document.querySelector("#statusDot"),
  sceneImagesButton: document.querySelector("#sceneImagesButton"),
  copyScriptButton: document.querySelector("#copyScriptButton"),
  downloadJsonButton: document.querySelector("#downloadJsonButton"),
  downloadPngButton: document.querySelector("#downloadPngButton"),
  boardCapture: document.querySelector("#boardCapture"),
  settingsButton: document.querySelector("#settingsButton"),
  settingsDialog: document.querySelector("#settingsDialog"),
  saveSettingsButton: document.querySelector("#saveSettingsButton"),
  apiKeyDescription: document.querySelector("#apiKeyDescription"),
  apiKeyFields: document.querySelector("#apiKeyFields"),
  codexCliHint: document.querySelector("#codexCliHint"),
  claudeKeyInput: document.querySelector("#claudeKeyInput"),
  geminiKeyInput: document.querySelector("#geminiKeyInput")
};

initialize();

function initialize() {
  loadSettings();
  updateModelSettings();
  addMessage("assistant", "주제를 입력하면 첫 3초 훅 5안을 준비합니다. 훅을 선택하면 장면 카드가 순서대로 생성됩니다.");
  renderHooks();
  renderBoard();
  renderSceneDetail();
  setStep("research");
  setStatus("대기 중", "idle");
  updateActionState();

  el.topicForm.addEventListener("submit", (event) => {
    event.preventDefault();
    generateHooks();
  });
  el.modelSelect.addEventListener("change", updateModelSettings);
  el.settingsButton.addEventListener("click", () => {
    updateModelSettings();
    el.settingsDialog.showModal();
  });
  el.saveSettingsButton.addEventListener("click", () => {
    saveSettings();
    el.settingsDialog.close();
    addMessage("assistant", "설정을 저장했습니다.");
  });
  el.copyScriptButton.addEventListener("click", copyScript);
  el.downloadJsonButton.addEventListener("click", downloadJson);
  el.downloadPngButton.addEventListener("click", downloadPng);
  el.sceneImagesButton.addEventListener("click", generateSceneImages);
}

async function generateHooks() {
  if (state.busy) return;
  const topic = el.topicInput.value.trim();
  if (!topic) {
    setStatus("주제를 입력해주세요.", "idle");
    el.topicInput.focus();
    return;
  }

  state.topic = topic;
  state.platform = el.platformSelect.value;
  state.durationSec = Number(el.durationSelect.value);
  state.hooks = [];
  state.selectedHook = null;
  state.scenes = [];
  state.selectedSceneId = "";
  state.outline = null;
  state.hookRest = "";
  state.storyboardRest = "";
  state.storyboardComplete = false;
  renderHooks();
  renderBoard();
  renderSceneDetail();
  addMessage("user", `${state.platform} · ${state.durationSec}초 · ${topic}`);
  setStep("hooks");
  setBusy("훅 5안을 생성 중입니다.");

  const settings = getSettings();
  const model = el.modelSelect.value;
  try {
    const response = await fetch("/api/hooks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topic: state.topic,
        platform: state.platform,
        durationSec: state.durationSec,
        model,
        apiKey: apiKeyForModel(model, settings)
      })
    });
    await readSse(response, {
      token(text) {
        consumeHookJsonl(text);
      },
      done() {
        consumeHookJsonl("", true);
        setReady(state.hooks.length ? "훅을 선택해 장면 구성을 시작하세요." : "훅 생성 결과를 읽지 못했습니다.");
      },
      error(message) {
        addMessage("assistant", message);
        setReady("대기 중");
      }
    });
  } catch {
    addMessage("assistant", "훅 생성 요청을 처리하지 못했습니다.");
    setReady("대기 중");
  }
}

function consumeHookJsonl(chunk, flush = false) {
  const parsed = parseJsonlStream(flush ? `${state.hookRest}\n` : state.hookRest + chunk);
  state.hookRest = parsed.rest;
  for (const item of parsed.items) {
    if (item.type !== "hook" || state.hooks.some((hook) => hook.index === item.index)) continue;
    state.hooks.push(item);
    addMessage("assistant", `${item.index}안 훅을 준비했습니다.`);
  }
  state.hooks.sort((left, right) => left.index - right.index);
  renderHooks();
}

async function selectHook(hook) {
  if (state.busy) return;
  state.selectedHook = hook;
  renderHooks();
  await generateStoryboard();
}

async function generateStoryboard() {
  if (!state.selectedHook || state.busy) return;
  state.scenes = [];
  state.selectedSceneId = "";
  state.outline = null;
  state.storyboardRest = "";
  state.storyboardComplete = false;
  renderBoard();
  renderSceneDetail();
  setStep("scenes");
  setBusy("선택한 훅으로 장면을 구성 중입니다.");
  addMessage("assistant", `선택한 훅으로 ${state.durationSec}초 스토리보드를 구성합니다.`);

  const settings = getSettings();
  const model = el.modelSelect.value;
  try {
    const response = await fetch("/api/storyboard", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topic: state.topic,
        platform: state.platform,
        durationSec: state.durationSec,
        hook: state.selectedHook,
        model,
        apiKey: apiKeyForModel(model, settings)
      })
    });
    await readSse(response, {
      token(text) {
        consumeStoryboardJsonl(text);
      },
      async done() {
        consumeStoryboardJsonl("", true);
        await requestReview();
        state.storyboardComplete = state.scenes.length > 0;
        setStep("complete");
        setReady(state.scenes.length ? "스토리보드가 준비되었습니다." : "장면 생성 결과를 읽지 못했습니다.");
      },
      error(message) {
        addMessage("assistant", message);
        setReady("대기 중");
      }
    });
  } catch {
    addMessage("assistant", "스토리보드 생성 요청을 처리하지 못했습니다.");
    setReady("대기 중");
  }
}

function consumeStoryboardJsonl(chunk, flush = false) {
  const parsed = parseJsonlStream(flush ? `${state.storyboardRest}\n` : state.storyboardRest + chunk);
  state.storyboardRest = parsed.rest;
  for (const item of parsed.items) {
    if (item.type === "outline") {
      state.outline = item;
      addMessage("assistant", `${item.sceneCount || "여러"}개 장면의 흐름을 정리했습니다.`);
    }
    if (item.type === "scene") {
      const scene = { ...normalizeScene(item), localId: createSceneId() };
      if (state.scenes.some((current) => current.index === scene.index)) continue;
      state.scenes.push(scene);
      if (!state.selectedSceneId) state.selectedSceneId = scene.localId;
      renderBoard();
      renderSceneDetail();
    }
  }
  state.scenes.sort((left, right) => left.index - right.index);
  renderBoard();
  renderSceneDetail();
  updateActionState();
}

async function requestReview() {
  if (!state.scenes.length) return;
  try {
    const response = await fetch("/api/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        hook: state.selectedHook,
        scenes: state.scenes,
        durationSec: state.durationSec
      })
    });
    const data = await response.json();
    addReviewCard(data.checks || []);
  } catch {
    addMessage("assistant", "검수 결과를 불러오지 못했습니다.");
  }
}

async function generateSceneImages() {
  if (state.busy || !state.storyboardComplete || !state.scenes.length) return;
  const total = state.scenes.length;
  let ok = 0;
  let failed = 0;
  let processed = 0;
  let streamFinished = false;
  for (const scene of state.scenes) {
    scene.imageStatus = "loading";
    delete scene.imageUrl;
  }
  renderBoard();
  renderSceneDetail();
  setBusy("장면 이미지를 생성 중입니다.");
  const progress = addProgressMessage(`장면 이미지 0/${total} 생성 중입니다.`);

  try {
    const response = await fetch("/api/scene-images", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        scenes: state.scenes.map((scene) => ({ index: scene.index, imagePrompt: scene.imagePrompt }))
      })
    });
    await readSse(response, {
      scene_image(payload) {
        const scene = sceneByIndex(payload.index);
        if (!scene) return;
        scene.imageStatus = "ready";
        scene.imageUrl = payload.url;
        ok += 1;
        processed += 1;
        updateImageProgress(progress, { ok, failed, processed, total });
        renderBoard();
        renderSceneDetail();
      },
      scene_image_error(payload) {
        const scene = sceneByIndex(payload.index);
        if (!scene) return;
        scene.imageStatus = "error";
        scene.imageError = payload.message || "이미지 생성에 실패했습니다.";
        failed += 1;
        processed += 1;
        updateImageProgress(progress, { ok, failed, processed, total });
        renderBoard();
        renderSceneDetail();
      },
      done(payload) {
        streamFinished = true;
        ok = Number(payload.ok) || ok;
        failed = Number(payload.failed) || failed;
        markPendingImagesAsFailed();
        updateImageProgress(progress, { ok, failed, processed: total, total, done: true });
        setReady(failed ? `장면 이미지 ${ok}개 완성, ${failed}개 실패` : `장면 이미지 ${ok}개를 완성했습니다.`);
        renderBoard();
        renderSceneDetail();
      },
      error(message) {
        streamFinished = true;
        markPendingImagesAsFailed(message);
        progress.textContent = message;
        setReady("장면 이미지 생성에 실패했습니다.");
        renderBoard();
        renderSceneDetail();
      }
    });
    if (!streamFinished) throw new Error("scene_image_stream_incomplete");
  } catch {
    markPendingImagesAsFailed("장면 이미지 생성 요청을 처리하지 못했습니다.");
    progress.textContent = "장면 이미지 생성 요청을 처리하지 못했습니다.";
    setReady("장면 이미지 생성에 실패했습니다.");
    renderBoard();
    renderSceneDetail();
  }
}

function renderHooks() {
  el.hookCount.textContent = `${state.hooks.length} / 5`;
  el.hookList.replaceChildren();
  if (!state.hooks.length) {
    el.hookList.append(createEmptyState("훅 생성 후 이곳에 5안이 순서대로 표시됩니다."));
    return;
  }
  for (const hook of state.hooks) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `hook-card${state.selectedHook?.index === hook.index ? " selected" : ""}`;
    button.disabled = state.busy;
    button.addEventListener("click", () => selectHook(hook));

    const meta = document.createElement("div");
    meta.className = "hook-meta";
    meta.append(createText("span", "hook-index", `${hook.index}안`));
    meta.append(createText("span", "style-badge", hook.style));
    const text = createText("strong", "hook-text", hook.text);
    const rationale = createText("span", "hook-rationale", hook.rationale);
    button.append(meta, text, rationale);
    el.hookList.append(button);
  }
}

function renderBoard() {
  el.boardContent.replaceChildren();
  const subtitle = state.scenes.length
    ? `${state.platform} · ${state.durationSec}초 · ${state.scenes.length}개 장면${state.outline?.arc ? ` · ${state.outline.arc}` : ""}`
    : "장면을 생성하면 가로 타임라인이 준비됩니다.";
  el.boardSubtitle.textContent = subtitle;

  if (!state.scenes.length) {
    el.boardContent.append(createEmptyState("선택한 훅을 바탕으로 장면 카드가 이곳에 순서대로 나타납니다."));
    return;
  }

  const row = document.createElement("div");
  row.className = "timeline-row";
  row.style.setProperty("--scene-count", String(state.scenes.length));
  for (const scene of state.scenes) {
    row.append(createSceneCard(scene));
  }
  const axis = createTimeAxis();
  el.boardContent.append(row, axis);
}

function createSceneCard(scene) {
  const card = document.createElement("article");
  card.className = `scene-card${state.selectedSceneId === scene.localId ? " selected" : ""}`;
  card.draggable = true;
  card.dataset.sceneId = scene.localId;
  card.addEventListener("click", () => {
    state.selectedSceneId = scene.localId;
    renderBoard();
    renderSceneDetail();
  });
  card.addEventListener("dragstart", (event) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", scene.localId);
    card.classList.add("dragging");
  });
  card.addEventListener("dragend", () => card.classList.remove("dragging"));
  card.addEventListener("dragover", (event) => {
    event.preventDefault();
    card.classList.add("drag-over");
  });
  card.addEventListener("dragleave", () => card.classList.remove("drag-over"));
  card.addEventListener("drop", (event) => {
    event.preventDefault();
    card.classList.remove("drag-over");
    reorderScenes(event.dataTransfer.getData("text/plain"), scene.localId);
  });

  const visual = document.createElement("div");
  visual.className = "scene-visual";
  visual.dataset.mood = scene.mood;
  const imageSource = sceneImageSource(scene);
  if (scene.imageStatus === "loading") {
    visual.classList.add("loading");
    visual.append(createText("span", "scene-image-status", "생성 중"));
  } else if (scene.imageStatus === "error") {
    visual.classList.add("error");
    visual.append(createText("span", "scene-image-status", "이미지 생성 실패"));
  } else if (imageSource) {
    const image = document.createElement("img");
    image.src = imageSource;
    image.alt = `${scene.index}번 장면 이미지`;
    visual.append(image);
  } else {
    visual.append(createText("span", "scene-number", `장면 ${scene.index}`));
    visual.append(createText("span", "scene-mood", scene.mood));
  }

  const head = document.createElement("div");
  head.className = "scene-card-head";
  head.append(createText("span", "time-range", `${scene.startSec}–${scene.endSec}초`));
  head.append(createText("strong", "scene-label", scene.label || "장면 라벨"));

  const copy = document.createElement("div");
  copy.className = "scene-copy";
  copy.append(createLabeledText("대사", scene.dialogue || "대사 미입력"));
  copy.append(createLabeledText("자막", scene.caption || "자막 미입력"));
  copy.append(createLabeledText("이미지 프롬프트", scene.imagePrompt || "프롬프트 미입력", "image-prompt-text"));

  card.append(visual, head, copy);
  return card;
}

function createTimeAxis() {
  const axis = document.createElement("div");
  axis.className = "time-axis";
  axis.style.width = `${Math.max(214, state.scenes.length * 266 - 52)}px`;
  const steps = 6;
  for (let index = 0; index <= steps; index += 1) {
    const marker = document.createElement("span");
    marker.className = "time-marker";
    marker.style.left = `${(index / steps) * 100}%`;
    marker.textContent = `${Math.round((state.durationSec / steps) * index)}초`;
    axis.append(marker);
  }
  return axis;
}

function renderSceneDetail() {
  const scene = selectedScene();
  el.sceneDetail.replaceChildren();
  if (!scene) {
    el.detailStatus.textContent = "장면을 선택하세요.";
    el.sceneDetail.append(createEmptyState("가운데 보드의 장면 카드를 선택하면 대사, 자막, 촬영 지시를 편집할 수 있습니다."));
    return;
  }

  el.detailStatus.textContent = `${scene.index}번 장면 · ${scene.startSec}–${scene.endSec}초`;
  const title = document.createElement("div");
  title.className = "scene-detail-title";
  title.append(createText("strong", "", scene.label || "장면 라벨"));
  title.append(createText("span", "", "수정 내용은 보드에 즉시 반영됩니다."));

  const thumbnail = createDetailThumbnail(scene);

  const form = document.createElement("div");
  form.className = "detail-form";
  form.append(createTextField("대사", "dialogue", scene.dialogue));
  form.append(createTextField("자막", "caption", scene.caption));
  form.append(createTextField("촬영 지시", "shot", scene.shot));
  form.append(createTextField("이미지 프롬프트", "imagePrompt", scene.imagePrompt));
  form.append(createMoodField(scene));
  form.append(createImageField(scene));
  el.sceneDetail.append(title);
  if (thumbnail) el.sceneDetail.append(thumbnail);
  el.sceneDetail.append(form);
}

function createDetailThumbnail(scene) {
  const source = sceneImageSource(scene);
  if (!source) return null;
  const figure = document.createElement("figure");
  figure.className = "detail-thumbnail";
  const image = document.createElement("img");
  image.src = source;
  image.alt = `${scene.index}번 장면 썸네일`;
  figure.append(image);
  return figure;
}

function createTextField(label, field, value) {
  const wrapper = document.createElement("label");
  wrapper.className = "detail-field";
  wrapper.append(createText("span", "", label));
  const input = document.createElement("textarea");
  input.rows = field === "shot" || field === "imagePrompt" ? 4 : 3;
  input.value = value;
  input.addEventListener("input", () => {
    const scene = selectedScene();
    if (!scene) return;
    scene[field] = input.value;
    renderBoard();
  });
  wrapper.append(input);
  return wrapper;
}

function createMoodField(scene) {
  const wrapper = document.createElement("label");
  wrapper.className = "detail-field";
  wrapper.append(createText("span", "", "분위기"));
  const select = document.createElement("select");
  for (const mood of MOODS) {
    const option = document.createElement("option");
    option.value = mood;
    option.textContent = mood;
    option.selected = mood === scene.mood;
    select.append(option);
  }
  select.addEventListener("change", () => {
    const current = selectedScene();
    if (!current) return;
    current.mood = select.value;
    renderBoard();
  });
  wrapper.append(select);
  return wrapper;
}

function createImageField(scene) {
  const wrapper = document.createElement("div");
  wrapper.className = "image-field";
  wrapper.append(createText("strong", "", "장면 이미지 슬롯"));
  wrapper.append(createText("span", "", "직접 업로드한 이미지는 이 브라우저 안에서만 사용됩니다."));
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const current = selectedScene();
      if (!current || typeof reader.result !== "string") return;
      current.imageData = reader.result;
      current.imageStatus = "ready";
      renderBoard();
      renderSceneDetail();
    });
    reader.readAsDataURL(file);
  });
  wrapper.append(input);
  if (sceneImageSource(scene)) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "ghost-button small-button";
    remove.textContent = "장면 이미지 비우기";
    remove.addEventListener("click", () => {
      const current = selectedScene();
      if (!current) return;
      delete current.imageData;
      delete current.imageUrl;
      delete current.imageError;
      current.imageStatus = "idle";
      renderBoard();
      renderSceneDetail();
    });
    wrapper.append(remove);
  }
  return wrapper;
}

function reorderScenes(fromId, targetId) {
  if (!fromId || fromId === targetId) return;
  const fromIndex = state.scenes.findIndex((scene) => scene.localId === fromId);
  const targetIndex = state.scenes.findIndex((scene) => scene.localId === targetId);
  if (fromIndex < 0 || targetIndex < 0) return;
  const [moved] = state.scenes.splice(fromIndex, 1);
  state.scenes.splice(targetIndex, 0, moved);
  state.scenes = redistributeTimings(state.scenes, state.durationSec);
  renderBoard();
  renderSceneDetail();
  requestReview();
}

async function copyScript() {
  const script = buildScript();
  if (!script) return;
  try {
    await navigator.clipboard.writeText(script);
    setStatus("촬영 대본을 복사했습니다.", "done");
  } catch {
    setStatus("복사에 실패했습니다. 브라우저 권한을 확인해주세요.", "idle");
  }
}

function downloadJson() {
  const payload = {
    topic: state.topic,
    platform: state.platform,
    durationSec: state.durationSec,
    hook: state.selectedHook,
    scenes: state.scenes.map(({ localId, imageData, imageUrl, imageStatus, imageError, ...scene }) => scene)
  };
  downloadBlob("shortform-storyboard.json", JSON.stringify(payload, null, 2), "application/json");
  setStatus("JSON 파일을 준비했습니다.", "done");
}

async function downloadPng() {
  if (!window.htmlToImage || !state.scenes.length) return;
  setBusy("스토리보드 PNG를 준비 중입니다.");
  try {
    const width = Math.ceil(el.boardCapture.scrollWidth);
    const height = Math.ceil(el.boardCapture.scrollHeight);
    const dataUrl = await window.htmlToImage.toPng(el.boardCapture, {
      backgroundColor: "#f7f9fc",
      pixelRatio: 2,
      cacheBust: true,
      width,
      height
    });
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = "shortform-storyboard.png";
    link.click();
    setReady("스토리보드 PNG를 준비했습니다.");
  } catch {
    setReady("PNG 준비에 실패했습니다. 다시 시도해주세요.");
  }
}

function buildScript() {
  if (!state.scenes.length) return "";
  return state.scenes
    .map((scene) => `[${scene.startSec}–${scene.endSec}초] ${scene.label}\n대사: ${scene.dialogue}\n자막: ${scene.caption}\n촬영: ${scene.shot}`)
    .join("\n\n");
}

function addReviewCard(checks) {
  const node = document.createElement("article");
  node.className = "message assistant review-card";
  node.append(createText("strong", "", "스토리보드 검수"));
  for (const check of checks) {
    const row = document.createElement("div");
    row.className = `check ${check.pass ? "pass" : "fail"}`;
    row.append(createText("b", "", check.pass ? "통과" : "확인"));
    row.append(createText("span", "", `${check.label}: ${check.comment}`));
    node.append(row);
  }
  appendMessage(node);
}

function addMessage(role, text) {
  const node = document.createElement("article");
  node.className = `message ${role}`;
  node.append(createText("strong", "", role === "user" ? "요청" : "플래너"));
  node.append(createText("span", "", text));
  appendMessage(node);
}

function appendMessage(node) {
  el.chatThread.append(node);
  el.chatThread.scrollTop = el.chatThread.scrollHeight;
}

async function readSse(response, handlers) {
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok || !contentType.includes("text/event-stream") || !response.body) {
    throw new Error("sse_response_missing");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split(/\r?\n\r?\n/u);
    buffer = chunks.pop() || "";
    for (const chunk of chunks) {
      const dataLine = chunk.split(/\r?\n/u).find((line) => line.startsWith("data: "));
      if (!dataLine) continue;
      const payload = JSON.parse(dataLine.slice(6));
      if (payload.type === "token") handlers.token?.(payload.text || "", payload);
      else if (payload.type === "done") await handlers.done?.(payload);
      else if (payload.type === "error") handlers.error?.(payload.message || "오류가 발생했습니다.", payload);
      else await handlers[payload.type]?.(payload);
    }
  }
}

function selectedScene() {
  return state.scenes.find((scene) => scene.localId === state.selectedSceneId) || null;
}

function sceneByIndex(index) {
  const numeric = Math.trunc(Number(index));
  return state.scenes.find((scene) => scene.index === numeric) || null;
}

function sceneImageSource(scene) {
  return scene.imageUrl || scene.imageData || "";
}

function markPendingImagesAsFailed(message = "이미지 생성 실패") {
  for (const scene of state.scenes) {
    if (scene.imageStatus !== "loading") continue;
    scene.imageStatus = "error";
    scene.imageError = message;
  }
}

function addProgressMessage(text) {
  const node = document.createElement("article");
  node.className = "message assistant";
  node.append(createText("strong", "", "플래너"));
  const body = createText("span", "", text);
  node.append(body);
  appendMessage(node);
  return body;
}

function updateImageProgress(node, { ok, failed, processed, total, done = false }) {
  if (done) {
    node.textContent = failed ? `장면 이미지 ${ok}/${total} 완성 · 실패 ${failed}` : `장면 이미지 ${ok}/${total} 완성`;
    return;
  }
  node.textContent = failed
    ? `장면 이미지 ${ok}/${total} 완성 · 처리 ${processed}/${total} · 실패 ${failed}`
    : `장면 이미지 ${ok}/${total} 완성`;
}

function createSceneId() {
  sceneSequence += 1;
  return `scene-${Date.now()}-${sceneSequence}`;
}

function setStep(step) {
  document.querySelectorAll(".step").forEach((node) => {
    node.classList.toggle("active", node.dataset.step === step);
  });
}

function setBusy(message) {
  state.busy = true;
  setStatus(message, "busy");
  updateActionState();
  renderHooks();
}

function setReady(message) {
  state.busy = false;
  setStatus(message, message.includes("준비") || message.includes("복사") ? "done" : "idle");
  updateActionState();
  renderHooks();
}

function setStatus(message, type) {
  el.detailStatus.textContent = message;
  el.statusDot.className = `status-dot ${type}`;
}

function updateActionState() {
  const hasScenes = state.scenes.length > 0;
  el.sceneImagesButton.hidden = !hasScenes || !state.storyboardComplete;
  el.sceneImagesButton.disabled = !hasScenes || state.busy;
  el.sceneImagesButton.textContent = state.scenes.some((scene) => scene.imageUrl) ? "장면 이미지 다시 생성" : "장면 이미지 생성";
  el.hooksButton.disabled = state.busy;
  el.copyScriptButton.disabled = !hasScenes || state.busy;
  el.downloadJsonButton.disabled = !hasScenes || state.busy;
  el.downloadPngButton.disabled = !hasScenes || state.busy;
}

function getSettings() {
  try {
    return JSON.parse(localStorage.getItem(storageKey) || "{}");
  } catch {
    return {};
  }
}

function loadSettings() {
  const settings = getSettings();
  el.claudeKeyInput.value = settings.claudeApiKey || "";
  el.geminiKeyInput.value = settings.geminiApiKey || "";
}

function saveSettings() {
  localStorage.setItem(storageKey, JSON.stringify({
    claudeApiKey: el.claudeKeyInput.value.trim(),
    geminiApiKey: el.geminiKeyInput.value.trim()
  }));
}

function apiKeyForModel(model, settings) {
  if (model === "gemini") return settings.geminiApiKey;
  if (model === "claude") return settings.claudeApiKey;
  return "";
}

function updateModelSettings() {
  const usesCodexCli = el.modelSelect.value === "codex";
  el.apiKeyDescription.hidden = usesCodexCli;
  el.apiKeyFields.hidden = usesCodexCli;
  el.codexCliHint.hidden = !usesCodexCli;
}

function createEmptyState(text) {
  return createText("div", "empty-state", text);
}

function createText(tagName, className, text) {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

function createLabeledText(label, text, className = "") {
  const wrapper = document.createElement("div");
  wrapper.className = `labeled-text ${className}`.trim();
  wrapper.append(createText("span", "", label));
  wrapper.append(createText("p", "", text));
  return wrapper;
}

function downloadBlob(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
