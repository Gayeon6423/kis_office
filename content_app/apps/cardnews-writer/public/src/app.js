import { parseJsonlStream, parsePlanJsonl } from "/lib/cardSchema.js";
import { cardSizeClass, cardSizeDimensions, DEFAULT_CARD_SIZE, normalizeCardSize } from "./cardSize.js";

const storageKey = "cardnews-writer-settings";
const state = {
  topic: "",
  cardCount: 7,
  cardSize: DEFAULT_CARD_SIZE,
  cards: [],
  buffer: "",
  rawJsonl: "",
  planShown: false,
  selectedIndex: null,
  hadError: false,
  generating: false
};

const el = {
  topicForm: document.querySelector("#topicForm"),
  topicInput: document.querySelector("#topicInput"),
  cardCountSelect: document.querySelector("#cardCountSelect"),
  cardSizeSelect: document.querySelector("#cardSizeSelect"),
  toneSelect: document.querySelector("#toneSelect"),
  modelSelect: document.querySelector("#modelSelect"),
  brandNameInput: document.querySelector("#brandNameInput"),
  ctaTextInput: document.querySelector("#ctaTextInput"),
  chatThread: document.querySelector("#chatThread"),
  cardGrid: document.querySelector("#cardGrid"),
  statusDot: document.querySelector("#statusDot"),
  statusText: document.querySelector("#statusText"),
  reviewButton: document.querySelector("#reviewButton"),
  copyJsonButton: document.querySelector("#copyJsonButton"),
  downloadCardButton: document.querySelector("#downloadCardButton"),
  downloadZipButton: document.querySelector("#downloadZipButton"),
  settingsButton: document.querySelector("#settingsButton"),
  settingsDialog: document.querySelector("#settingsDialog"),
  saveSettingsButton: document.querySelector("#saveSettingsButton"),
  editDrawer: document.querySelector("#editDrawer"),
  closeDrawerButton: document.querySelector("#closeDrawerButton"),
  drawerRole: document.querySelector("#drawerRole"),
  drawerTitle: document.querySelector("#drawerTitle"),
  toplineEditor: document.querySelector("#toplineEditor"),
  titleEditor: document.querySelector("#titleEditor"),
  accentEditor: document.querySelector("#accentEditor"),
  bodyEditor: document.querySelector("#bodyEditor"),
  metaEditor: document.querySelector("#metaEditor"),
  claudeKeyInput: document.querySelector("#claudeKeyInput"),
  geminiKeyInput: document.querySelector("#geminiKeyInput")
};

loadSettings();
setStep("plan");
renderGrid();
addMessage("assistant", "주제를 입력하면 구성 설계와 카드 문구를 순서대로 준비합니다.");
updateOutputButtons();

el.topicForm.addEventListener("submit", (event) => {
  event.preventDefault();
  generateCards();
});
el.cardSizeSelect.addEventListener("change", () => {
  state.cardSize = normalizeCardSize(el.cardSizeSelect.value);
  el.cardSizeSelect.value = state.cardSize;
  renderGrid();
});
el.reviewButton.addEventListener("click", runReview);
el.copyJsonButton.addEventListener("click", copyJson);
el.downloadCardButton.addEventListener("click", () => downloadSingleCard(state.selectedIndex || state.cards[0]?.index));
el.downloadZipButton.addEventListener("click", downloadZip);
el.settingsButton.addEventListener("click", () => el.settingsDialog.showModal());
el.saveSettingsButton.addEventListener("click", () => {
  saveSettings();
  el.settingsDialog.close();
  setReady("설정을 저장했습니다.");
});
el.closeDrawerButton.addEventListener("click", closeDrawer);
el.toplineEditor.addEventListener("input", () => updateSelectedCard("topline", el.toplineEditor.value));
el.titleEditor.addEventListener("input", () => updateTitleLines());
el.accentEditor.addEventListener("change", () => updateSelectedCard("accent_word", el.accentEditor.value || null));
el.bodyEditor.addEventListener("input", () => updateSelectedCard("body_lines", splitLines(el.bodyEditor.value)));
el.metaEditor.addEventListener("input", () => updateSelectedCard("meta", el.metaEditor.value));

async function generateCards() {
  const topic = el.topicInput.value.trim();
  if (!topic || state.generating) return;

  state.topic = topic;
  state.cardCount = Number(el.cardCountSelect.value);
  state.cards = [];
  state.buffer = "";
  state.rawJsonl = "";
  state.planShown = false;
  state.selectedIndex = null;
  state.hadError = false;
  state.generating = true;
  closeDrawer();
  renderGrid();
  updateOutputButtons();
  setStep("copy");
  setBusy("구성과 카피를 준비하고 있습니다.");
  addMessage("user", topic);
  addMessage("assistant", "카드 흐름을 설계하고 있습니다.");

  const settings = getSettings();
  const model = el.modelSelect.value;
  const body = {
    topic,
    cardCount: state.cardCount,
    tone: el.toneSelect.value,
    model,
    brandName: el.brandNameInput.value.trim(),
    ctaText: el.ctaTextInput.value.trim(),
    apiKey: model === "codex" ? "" : model === "gemini" ? settings.geminiApiKey : settings.claudeApiKey
  };

  try {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!response.ok || !response.body) throw new Error("생성 요청을 처리하지 못했습니다.");
    await readSse(response, {
      token(text) {
        receiveToken(text);
      },
      done() {
        flushFinalCard();
      },
      error(message) {
        state.hadError = true;
        addMessage("assistant", message);
        setReady("생성이 중단되었습니다.");
      }
    });

    if (state.cards.length) {
      state.cards.sort((left, right) => left.index - right.index);
      renderGrid();
      setStep("design");
      setReady(`${state.cards.length}/${state.cardCount} 카드가 준비되었습니다.`);
      await runReview();
    } else if (!state.hadError) {
      addMessage("assistant", "규격에 맞는 카드 데이터를 받지 못했습니다. 다시 생성해주세요.");
      setReady("대기 중");
    }
  } catch (error) {
    addMessage("assistant", error.message || "생성 요청을 처리하지 못했습니다.");
    setReady("대기 중");
  } finally {
    state.generating = false;
    updateOutputButtons();
  }
}

function receiveToken(text) {
  state.rawJsonl += text;
  state.buffer += text;
  const plan = parsePlanJsonl(state.rawJsonl);
  if (plan && !state.planShown) {
    state.planShown = true;
    addPlanCard(plan.flow);
    setStep("copy");
  }
  const parsed = parseJsonlStream(state.buffer, { cardCount: state.cardCount });
  state.buffer = parsed.rest;
  addStreamCards(parsed.cards);
}

function flushFinalCard() {
  if (!state.buffer.trim()) return;
  const parsed = parseJsonlStream(`${state.buffer}\n`, { cardCount: state.cardCount });
  state.buffer = parsed.rest;
  addStreamCards(parsed.cards);
}

function addStreamCards(cards) {
  let changed = false;
  for (const card of cards) {
    if (state.cards.some((item) => item.index === card.index)) continue;
    state.cards.push(card);
    addProgressCard(card);
    changed = true;
  }
  if (changed) {
    setStep("design");
    renderGrid();
    updateOutputButtons();
  }
}

async function runReview() {
  if (!state.cards.length) return;
  try {
    const response = await fetch("/api/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cards: state.cards })
    });
    if (!response.ok) throw new Error("검수 요청을 처리하지 못했습니다.");
    const data = await response.json();
    addReviewCard(data.checks || []);
    setStep("review");
    setReady("검수와 발행 준비가 완료되었습니다.");
  } catch (error) {
    addMessage("assistant", error.message || "검수 요청을 처리하지 못했습니다.");
  }
}

async function readSse(response, handlers) {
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
      if (payload.type === "token") handlers.token(payload.text || "");
      if (payload.type === "done") handlers.done(payload.usage || {});
      if (payload.type === "error") handlers.error(payload.message || "오류가 발생했습니다.");
    }
  }
}

function renderGrid() {
  el.cardGrid.replaceChildren();
  for (let index = 1; index <= state.cardCount; index += 1) {
    const card = state.cards.find((item) => item.index === index);
    el.cardGrid.append(card ? createCardPreview(card) : createPlaceholder(index));
  }
}

function createPlaceholder(index) {
  const placeholder = document.createElement("div");
  placeholder.className = `card-placeholder ${cardSizeClass(state.cardSize)}`;
  placeholder.textContent = `${index}번 카드 대기`;
  return placeholder;
}

function createCardPreview(card) {
  const preview = document.createElement("article");
  preview.className = `card-preview ${cardSizeClass(state.cardSize)}${state.selectedIndex === card.index ? " selected" : ""}`;
  preview.tabIndex = 0;
  preview.addEventListener("click", () => openDrawer(card.index));
  preview.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") openDrawer(card.index);
  });

  const canvasFrame = document.createElement("div");
  canvasFrame.className = "card-preview-canvas";
  canvasFrame.append(renderCardCanvas(card));
  preview.append(canvasFrame);

  const footer = document.createElement("footer");
  footer.className = "card-preview-footer";
  const label = document.createElement("span");
  label.textContent = `${card.index}/${state.cardCount} · ${roleName(card.role)}`;
  const pngButton = document.createElement("button");
  pngButton.type = "button";
  pngButton.textContent = "PNG";
  pngButton.addEventListener("click", (event) => {
    event.stopPropagation();
    downloadSingleCard(card.index);
  });
  footer.append(label, pngButton);
  preview.append(footer);
  return preview;
}

function renderCardCanvas(card) {
  const canvas = document.createElement("article");
  canvas.className = `card-canvas ${cardSizeClass(state.cardSize)} role-${card.role}`;
  canvas.dataset.cardIndex = String(card.index);

  const visual = document.createElement("div");
  visual.className = "card-visual";
  visual.append(renderVisual(card.visual));

  const topline = document.createElement("div");
  topline.className = "card-topline";
  const tag = document.createElement("span");
  tag.className = "card-tag";
  tag.textContent = card.topline || `${el.brandNameInput.value.trim() || "카드뉴스"} · ${roleName(card.role)}`;
  const number = document.createElement("span");
  number.textContent = `${String(card.index).padStart(2, "0")} / ${String(state.cardCount).padStart(2, "0")}`;
  topline.append(tag, number);

  const copy = document.createElement("div");
  copy.className = "card-copy";
  if (card.role !== "hook") {
    const label = document.createElement("p");
    label.className = "card-label";
    label.textContent = roleLabel(card.role);
    copy.append(label);
  }
  copy.append(renderTitle(card));
  if (Array.isArray(card.body_lines) && card.body_lines.length) {
    const body = document.createElement("p");
    body.className = `card-body lines-${Math.min(card.body_lines.length, 6)}`;
    for (const line of card.body_lines) {
      const span = document.createElement("span");
      span.className = "body-line";
      span.textContent = line;
      body.append(span);
    }
    copy.append(body);
  }

  const meta = document.createElement("div");
  meta.className = "card-meta";
  const progress = document.createElement("span");
  progress.className = "card-progress";
  progress.textContent = "···";
  const text = document.createElement("span");
  text.textContent = card.meta || roleLabel(card.role);
  meta.append(progress, text);
  canvas.append(visual, topline, copy, meta);
  return canvas;
}

function renderTitle(card) {
  const title = document.createElement("h2");
  title.className = "card-title";
  const lines = Array.isArray(card.title_lines) && card.title_lines.length ? card.title_lines : ["제목을 입력하세요"];
  for (const line of lines) {
    const row = document.createElement("span");
    row.className = "title-line";
    appendAccentText(row, line, card.accent_word);
    title.append(row);
  }
  return title;
}

function appendAccentText(node, value, accent) {
  const text = String(value || "");
  if (!accent || !text.includes(accent)) {
    node.textContent = text;
    return;
  }
  const start = text.indexOf(accent);
  node.append(document.createTextNode(text.slice(0, start)));
  const highlighted = document.createElement("span");
  highlighted.className = "title-accent";
  highlighted.textContent = accent;
  node.append(highlighted, document.createTextNode(text.slice(start + accent.length)));
}

function renderVisual(visual = { kind: "plain", payload: null }) {
  const kind = visual?.kind || "plain";
  const root = document.createElement("div");
  if (kind === "number" && visual.payload) {
    root.className = "visual-number";
    const value = document.createElement("strong");
    value.textContent = visual.payload.value || "";
    const caption = document.createElement("span");
    caption.textContent = visual.payload.caption || "";
    root.append(value, caption);
    return root;
  }
  if (kind === "list" && visual.payload?.items) {
    root.className = "visual-list";
    for (const item of visual.payload.items) {
      const line = document.createElement("span");
      line.textContent = item;
      root.append(line);
    }
    return root;
  }
  if (kind === "chat" && visual.payload?.messages) {
    root.className = "visual-chat";
    for (const message of visual.payload.messages) {
      const bubble = document.createElement("div");
      bubble.className = "chat-bubble";
      const speaker = document.createElement("span");
      speaker.className = "chat-speaker";
      speaker.textContent = message.speaker;
      bubble.append(speaker, document.createTextNode(message.text));
      root.append(bubble);
    }
    return root;
  }
  if (kind === "chart" && visual.payload?.bars) {
    root.className = "visual-chart";
    for (const bar of visual.payload.bars) {
      const item = document.createElement("div");
      item.className = "chart-bar";
      const column = document.createElement("i");
      column.style.height = `${Math.max(12, Math.min(100, Number(bar.value) || 0))}%`;
      const label = document.createElement("b");
      label.textContent = bar.label;
      item.append(column, label);
      root.append(item);
    }
    return root;
  }
  if (kind === "badge" && visual.payload?.text) {
    root.className = "visual-badge";
    const badge = document.createElement("span");
    badge.textContent = visual.payload.text;
    root.append(badge);
    return root;
  }
  root.className = "visual-plain";
  return root;
}

function openDrawer(index) {
  const card = state.cards.find((item) => item.index === index);
  if (!card) return;
  state.selectedIndex = index;
  el.drawerRole.textContent = roleName(card.role);
  el.drawerTitle.textContent = `${card.index}번 카드 편집`;
  el.toplineEditor.value = card.topline || "";
  el.titleEditor.value = (card.title_lines || []).join("\n");
  el.bodyEditor.value = (card.body_lines || []).join("\n");
  el.metaEditor.value = card.meta || "";
  refreshAccentOptions(card);
  el.editDrawer.classList.add("open");
  el.editDrawer.setAttribute("aria-hidden", "false");
  renderGrid();
  updateOutputButtons();
}

function closeDrawer() {
  state.selectedIndex = null;
  el.editDrawer.classList.remove("open");
  el.editDrawer.setAttribute("aria-hidden", "true");
  renderGrid();
  updateOutputButtons();
}

function refreshAccentOptions(card) {
  const words = [...new Set((card.title_lines || []).join(" ").split(/\s+/u).map(cleanWord).filter(Boolean))];
  el.accentEditor.replaceChildren();
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "강조 없음";
  el.accentEditor.append(none);
  for (const word of words) {
    const option = document.createElement("option");
    option.value = word;
    option.textContent = word;
    el.accentEditor.append(option);
  }
  el.accentEditor.value = words.includes(card.accent_word) ? card.accent_word : "";
}

function updateTitleLines() {
  const card = selectedCard();
  if (!card) return;
  card.title_lines = splitLines(el.titleEditor.value);
  if (!card.title_lines.some((line) => line.includes(card.accent_word || ""))) card.accent_word = null;
  refreshAccentOptions(card);
  renderGrid();
}

function updateSelectedCard(key, value) {
  const card = selectedCard();
  if (!card) return;
  card[key] = value;
  renderGrid();
}

function selectedCard() {
  return state.cards.find((item) => item.index === state.selectedIndex) || null;
}

async function copyJson() {
  const content = JSON.stringify({ topic: state.topic, cardCount: state.cardCount, cards: state.cards }, null, 2);
  try {
    await navigator.clipboard.writeText(content);
    setReady("구성 JSON을 복사했습니다.");
  } catch {
    setReady("복사에 실패했습니다. 브라우저 권한을 확인해주세요.");
  }
}

async function downloadSingleCard(index) {
  const card = state.cards.find((item) => item.index === index);
  if (!card) return;
  try {
    setBusy(`${card.index}번 PNG를 준비하고 있습니다.`);
    const dataUrl = await cardToPng(card.index);
    downloadDataUrl(dataUrl, cardFileName(card.index));
    setReady(`${card.index}번 PNG를 저장했습니다.`);
  } catch {
    setReady("PNG 준비에 실패했습니다. 잠시 후 다시 시도해주세요.");
  }
}

async function downloadZip() {
  if (!state.cards.length || !window.JSZip) return;
  try {
    setBusy("PNG 묶음을 준비하고 있습니다.");
    const zip = new window.JSZip();
    for (const card of [...state.cards].sort((left, right) => left.index - right.index)) {
      const dataUrl = await cardToPng(card.index);
      zip.file(cardFileName(card.index), dataUrl.split(",")[1], { base64: true });
    }
    downloadBlob(await zip.generateAsync({ type: "blob" }), "cardnews-png.zip");
    setReady("PNG 묶음을 저장했습니다.");
  } catch {
    setReady("PNG 묶음 준비에 실패했습니다. 잠시 후 다시 시도해주세요.");
  }
}

async function cardToPng(index) {
  if (!window.htmlToImage) throw new Error("export_unavailable");
  if (document.fonts?.ready) await document.fonts.ready;
  const card = state.cards.find((item) => item.index === index);
  if (!card) throw new Error("card_missing");
  const { width, height } = cardSizeDimensions(state.cardSize);
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-${width + 120}px;top:0;width:${width}px;height:${height}px;pointer-events:none;`;
  const canvas = renderCardCanvas(card);
  host.append(canvas);
  document.body.append(host);
  try {
    return await window.htmlToImage.toPng(canvas, {
      backgroundColor: "#151715",
      pixelRatio: 1,
      width,
      height,
      canvasWidth: width,
      canvasHeight: height,
      cacheBust: true
    });
  } finally {
    host.remove();
  }
}

function downloadDataUrl(dataUrl, filename) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.click();
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function addPlanCard(flow) {
  const node = messageNode("assistant");
  const title = document.createElement("strong");
  title.textContent = `구성 설계 완료: ${compactFlow(flow)}`;
  const list = document.createElement("div");
  list.className = "plan-flow";
  for (const role of flow) {
    const item = document.createElement("span");
    item.textContent = role;
    list.append(item);
  }
  node.append(title, list);
  appendMessage(node);
}

function addProgressCard(card) {
  const node = messageNode("assistant");
  node.classList.add("message-progress");
  node.textContent = `${state.cards.length}/${state.cardCount} 카드 완성 — ${roleLabel(card.role)}`;
  appendMessage(node);
}

function addReviewCard(checks) {
  const node = messageNode("assistant");
  const title = document.createElement("strong");
  title.textContent = "검수 체크리스트";
  node.append(title);
  for (const check of checks) {
    const item = document.createElement("div");
    item.className = `check ${check.pass ? (check.warn ? "warn" : "pass") : "fail"}`;
    const result = document.createElement("b");
    result.textContent = check.pass ? (check.warn ? "권장" : "통과") : "확인";
    const text = document.createElement("span");
    text.textContent = `${check.label}: ${check.comment}`;
    item.append(result, text);
    node.append(item);
  }
  appendMessage(node);
}

function addMessage(role, text) {
  const node = messageNode(role);
  const title = document.createElement("strong");
  title.textContent = role === "user" ? "요청" : "메이커";
  node.append(title, document.createTextNode(text));
  appendMessage(node);
}

function messageNode(role) {
  const node = document.createElement("article");
  node.className = `message ${role}`;
  return node;
}

function appendMessage(node) {
  el.chatThread.append(node);
  el.chatThread.scrollTop = el.chatThread.scrollHeight;
}

function setStep(step) {
  document.querySelectorAll(".step").forEach((node) => {
    node.classList.toggle("active", node.dataset.step === step);
  });
}

function setBusy(text) {
  el.statusText.textContent = text;
  el.statusDot.className = "status-dot active";
}

function setReady(text) {
  el.statusText.textContent = text;
  el.statusDot.className = text.includes("완료") || text.includes("저장") ? "status-dot done" : "status-dot";
}

function updateOutputButtons() {
  const hasCards = state.cards.length > 0;
  el.reviewButton.disabled = !hasCards || state.generating;
  el.copyJsonButton.disabled = !hasCards;
  el.downloadZipButton.disabled = !hasCards;
  el.downloadCardButton.disabled = !hasCards || !state.selectedIndex;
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

function splitLines(value) {
  return String(value || "").split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
}

function cleanWord(value) {
  return String(value || "").replace(/[^\p{L}\p{N}]/gu, "").trim();
}

function cardFileName(index) {
  return `card-${String(index).padStart(2, "0")}.png`;
}

function compactFlow(flow) {
  const stepCount = flow.filter((role) => role === "step").length;
  return ["hook", "pain", stepCount ? `step×${stepCount}` : "", "result", "cta"].filter(Boolean).join("-");
}

function roleName(role) {
  return { hook: "Hook", pain: "Pain", step: "Step", result: "Result", cta: "CTA" }[role] || "Card";
}

function roleLabel(role) {
  return { hook: "첫 장", pain: "문제 지점", step: "해결 단계", result: "기대 결과", cta: "다음 행동" }[role] || "카드";
}
