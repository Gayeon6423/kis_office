import { Editor, Node, mergeAttributes } from "https://esm.sh/@tiptap/core@2.11.7";
import StarterKit from "https://esm.sh/@tiptap/starter-kit@2.11.7";
import { parseMarkdown, parsedMarkdownToHtml } from "/lib/markdownParser.js";

const storageKey = "blog-writer-settings";
const state = {
  keyword: "",
  report: null,
  selectedRelated: new Set(),
  markdown: "",
  rendering: false
};

const el = {
  chatThread: document.querySelector("#chatThread"),
  keywordForm: document.querySelector("#keywordForm"),
  keywordInput: document.querySelector("#keywordInput"),
  researchButton: document.querySelector("#researchButton"),
  styleSelect: document.querySelector("#styleSelect"),
  modelSelect: document.querySelector("#modelSelect"),
  wordCountSelect: document.querySelector("#wordCountSelect"),
  ctaLinkInput: document.querySelector("#ctaLinkInput"),
  ctaTextInput: document.querySelector("#ctaTextInput"),
  generateButton: document.querySelector("#generateButton"),
  copyHtmlButton: document.querySelector("#copyHtmlButton"),
  copyMarkdownButton: document.querySelector("#copyMarkdownButton"),
  settingsButton: document.querySelector("#settingsButton"),
  settingsDialog: document.querySelector("#settingsDialog"),
  saveSettingsButton: document.querySelector("#saveSettingsButton"),
  statusDot: document.querySelector("#statusDot"),
  statusText: document.querySelector("#statusText")
};

const settingInputs = {
  claudeApiKey: document.querySelector("#claudeKeyInput"),
  geminiApiKey: document.querySelector("#geminiKeyInput"),
  naverSearchAdApiKey: document.querySelector("#naverSearchAdApiKeyInput"),
  naverSearchAdSecret: document.querySelector("#naverSearchAdSecretInput"),
  naverSearchAdCustomerId: document.querySelector("#naverSearchAdCustomerIdInput"),
  naverClientId: document.querySelector("#naverClientIdInput"),
  naverClientSecret: document.querySelector("#naverClientSecretInput")
};

const ImagePrompt = Node.create({
  name: "imagePrompt",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      prompt: { default: "" }
    };
  },
  parseHTML() {
    return [{
      tag: "image-prompt",
      getAttrs: (node) => ({ prompt: node.getAttribute("data-prompt") || "" })
    }];
  },
  renderHTML({ HTMLAttributes }) {
    const prompt = HTMLAttributes.prompt || HTMLAttributes["data-prompt"] || "";
    return ["div", mergeAttributes({ class: "image-prompt", "data-prompt": prompt }, HTMLAttributes), `이미지 프롬프트: ${prompt}`];
  }
});

const editor = new Editor({
  element: document.querySelector("#editor"),
  extensions: [StarterKit, ImagePrompt],
  content: "<p></p>",
  editorProps: {
    attributes: {
      spellcheck: "false"
    }
  }
});

loadSettings();
addMessage("assistant", "키워드를 입력하면 리서치 카드와 초안 작성 컨트롤이 준비됩니다.");
setStep("research");
updateButtonTooltips();

el.keywordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await researchKeyword();
});

el.generateButton.addEventListener("click", generateDraft);
el.copyHtmlButton.addEventListener("click", copyRichText);
el.copyMarkdownButton.addEventListener("click", copyMarkdown);
el.settingsButton.addEventListener("click", () => el.settingsDialog.showModal());
el.saveSettingsButton.addEventListener("click", () => {
  saveSettings();
  updateButtonTooltips();
  el.settingsDialog.close();
});
el.modelSelect.addEventListener("change", updateButtonTooltips);

async function researchKeyword() {
  const keyword = el.keywordInput.value.trim();
  if (!keyword) return;
  state.keyword = keyword;
  state.selectedRelated.clear();
  setStep("research");
  setBusy("리서치 중");
  addMessage("user", keyword);

  try {
    const response = await fetch("/api/seo/keyword", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ keyword, ...naverSettings() })
    });
    const report = await response.json();
    state.report = report;
    addReportCard(report);
    setReady("리서치 완료");
  } catch {
    addMessage("assistant", "SEO 리서치 요청에 실패했습니다.");
    setReady("대기 중");
  }
}

async function generateDraft() {
  const keyword = state.keyword || el.keywordInput.value.trim();
  if (!keyword) return;
  state.keyword = keyword;
  state.markdown = "";
  editor.commands.setContent("<p></p>");
  setStep("draft");
  setBusy("초안 생성 중");
  el.generateButton.disabled = true;
  el.copyHtmlButton.disabled = true;
  el.copyMarkdownButton.disabled = true;
  addMessage("assistant", "초안을 작성하고 있습니다.");

  const model = el.modelSelect.value;
  const settings = getSettings();
  const body = {
    keyword,
    styleId: el.styleSelect.value,
    model,
    wordCount: Number(el.wordCountSelect.value),
    ctaLink: el.ctaLinkInput.value.trim(),
    ctaText: el.ctaTextInput.value.trim(),
    relatedKeywords: [...state.selectedRelated],
    apiKey: model === "codex" ? "" : model === "gemini" ? settings.geminiApiKey : settings.claudeApiKey
  };

  try {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    await readSse(response, {
      token(text) {
        state.markdown += text;
        scheduleRender();
      },
      done() {
        renderMarkdownNow();
        el.generateButton.disabled = false;
        el.copyHtmlButton.disabled = false;
        el.copyMarkdownButton.disabled = false;
        setStep("review");
        setReady("초안 완료");
        runReview();
      },
      error(message) {
        addMessage("assistant", message);
        el.generateButton.disabled = false;
        setReady("대기 중");
      }
    });
  } catch {
    addMessage("assistant", "생성 요청을 처리하지 못했습니다.");
    el.generateButton.disabled = false;
    setReady("대기 중");
  }
}

async function runReview() {
  const response = await fetch("/api/review", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ markdown: state.markdown, keyword: state.keyword })
  });
  const data = await response.json();
  addReviewCard(data.checks || []);
  setStep("publish");
}

async function readSse(response, handlers) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() || "";
    for (const chunk of chunks) {
      const dataLine = chunk.split("\n").find((line) => line.startsWith("data: "));
      if (!dataLine) continue;
      const payload = JSON.parse(dataLine.slice(6));
      if (payload.type === "token") handlers.token(payload.text || "");
      if (payload.type === "done") handlers.done(payload.usage || {});
      if (payload.type === "error") handlers.error(payload.message || "오류가 발생했습니다.");
    }
  }
}

function scheduleRender() {
  if (state.rendering) return;
  state.rendering = true;
  setTimeout(() => {
    renderMarkdownNow();
    state.rendering = false;
  }, 200);
}

function renderMarkdownNow() {
  const html = parsedMarkdownToHtml(parseMarkdown(state.markdown));
  editor.commands.setContent(html || "<p></p>", false);
}

function addReportCard(report) {
  const node = messageNode("assistant");
  node.innerHTML = `
    <strong>SEO 리포트</strong>
    <div class="report-grid">
      <div class="metric"><span>월 검색량</span><b>${formatNumber(report.totalMonthly)}</b></div>
      <div class="metric"><span>경쟁도</span><b>${formatValue(report.compIdx)}</b></div>
      <div class="metric"><span>블로그 문서수</span><b>${formatNumber(report.blogDocCount)}</b></div>
      <div class="metric"><span>기회점수</span><b>${formatOpportunity(report.opportunity)}</b></div>
    </div>
    <div class="chips"></div>
    <p>${report.opportunity?.reason || "데이터 소스 미연결"}</p>
    <p>검색광고: ${sourceLabel(report.sources?.searchAd)} / 오픈API: ${sourceLabel(report.sources?.openApi)}</p>
  `;
  const chips = node.querySelector(".chips");
  for (const related of report.relatedKeywords || []) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.textContent = related.keyword;
    button.addEventListener("click", () => {
      if (state.selectedRelated.has(related.keyword)) {
        state.selectedRelated.delete(related.keyword);
        button.classList.remove("selected");
      } else {
        state.selectedRelated.add(related.keyword);
        button.classList.add("selected");
      }
    });
    chips.append(button);
  }
  if (!chips.children.length) {
    chips.textContent = "연관 키워드 없음";
  }
  appendMessage(node);
}

function addReviewCard(checks) {
  const node = messageNode("assistant");
  node.innerHTML = `<strong>SEO 검수</strong>`;
  for (const check of checks) {
    const item = document.createElement("div");
    item.className = `check ${check.pass ? "pass" : "fail"}`;
    item.innerHTML = `<b>${check.pass ? "통과" : "확인"}</b><span>${check.label}: ${check.comment}</span>`;
    node.append(item);
  }
  appendMessage(node);
}

function addMessage(role, text) {
  const node = messageNode(role);
  node.innerHTML = `<strong>${role === "user" ? "요청" : "라이터"}</strong>${escapeHtml(text)}`;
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

async function copyRichText() {
  try {
    const html = editor.getHTML();
    const plain = editor.getText("\n");
    if (window.ClipboardItem) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" })
        })
      ]);
    } else {
      await navigator.clipboard.writeText(plain);
    }
    setStep("publish");
    setReady("서식 복사 완료");
  } catch {
    setReady("복사 실패 — 브라우저 창을 클릭한 뒤 다시 시도해주세요.");
  }
}

async function copyMarkdown() {
  try {
    await navigator.clipboard.writeText(state.markdown);
    setStep("publish");
    setReady("마크다운 복사 완료");
  } catch {
    setReady("복사 실패 — 브라우저 창을 클릭한 뒤 다시 시도해주세요.");
  }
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
  el.statusDot.className = text.includes("완료") ? "status-dot done" : "status-dot";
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
  for (const [key, input] of Object.entries(settingInputs)) {
    input.value = settings[key] || "";
  }
}

function saveSettings() {
  const settings = {};
  for (const [key, input] of Object.entries(settingInputs)) {
    settings[key] = input.value.trim();
  }
  localStorage.setItem(storageKey, JSON.stringify(settings));
}

function naverSettings() {
  const settings = getSettings();
  return {
    naverSearchAdApiKey: settings.naverSearchAdApiKey || "",
    naverSearchAdSecret: settings.naverSearchAdSecret || "",
    naverSearchAdCustomerId: settings.naverSearchAdCustomerId || "",
    naverClientId: settings.naverClientId || "",
    naverClientSecret: settings.naverClientSecret || ""
  };
}

function updateButtonTooltips() {
  const settings = getSettings();
  const model = el.modelSelect.value;
  const modelKey = model === "codex" ? "codex" : model === "gemini" ? settings.geminiApiKey : settings.claudeApiKey;
  el.generateButton.title = model === "codex"
    ? "이 컴퓨터에 로그인된 Codex(ChatGPT 구독)로 생성합니다. API 키 불필요."
    : modelKey ? "" : `${model === "gemini" ? "Gemini" : "Claude"} API 키가 없으면 서버 환경변수를 사용하고, 둘 다 없으면 생성이 중단됩니다.`;
  const naver = naverSettings();
  const hasNaverSearchAd = naver.naverSearchAdApiKey && naver.naverSearchAdSecret && naver.naverSearchAdCustomerId;
  const hasNaverOpenApi = naver.naverClientId && naver.naverClientSecret;
  el.researchButton.title = hasNaverSearchAd && hasNaverOpenApi ? "" : "네이버 키가 없으면 데이터 소스 미연결 리포트를 표시합니다.";
}

function formatNumber(value) {
  return typeof value === "number" ? value.toLocaleString("ko-KR") : "데이터 소스 미연결";
}

function formatValue(value) {
  return value || "데이터 소스 미연결";
}

function formatOpportunity(value) {
  if (!value || value.score === null || value.score === undefined) return "데이터 소스 미연결";
  return `${value.score}점 · ${value.label}`;
}

function sourceLabel(value) {
  if (value === "ok") return "연결";
  if (value === "error") return "오류";
  return "데이터 소스 미연결";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
