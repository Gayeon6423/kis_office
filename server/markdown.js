// 모델이 쓴 마크다운을 안전한 HTML로 바꾸는 작은 변환기. 모든 텍스트를 먼저 이스케이프하며 링크·원시 HTML은 지원하지 않는다.
// Python 쪽 markdown_lite.py와 같은 결과를 내야 한다.
export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

const inline = (text) => escapeHtml(text)
  .replace(/`([^`]+)`/g, "<code>$1</code>")
  .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

const splitRow = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
const isTableSeparator = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes("-");

// 모델이 응답 전체를 ```markdown 코드펜스로 감싼 경우 벗겨낸다.
export function stripOuterFence(text) {
  const match = String(text ?? "").trim().match(/^```(?:markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
  return (match ? match[1] : String(text ?? "")).trim();
}

export function markdownToHtml(markdown) {
  const lines = String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    if (/^```/.test(line.trim())) {
      const code = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i].trim())) { code.push(lines[i]); i += 1; }
      i += 1;
      html.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (heading) {
      html.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
      i += 1;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { html.push("<hr>"); i += 1; continue; }
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) { rows.push(splitRow(lines[i])); i += 1; }
      html.push(`<table><thead><tr>${head.map((cell) => `<th>${inline(cell)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${inline(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { quote.push(lines[i].replace(/^\s*>\s?/, "")); i += 1; }
      html.push(`<blockquote>${quote.map(inline).join("<br>")}</blockquote>`);
      continue;
    }
    const listMatch = line.match(/^\s*([-*+]|\d+[.)])\s+/);
    if (listMatch) {
      const ordered = /\d/.test(listMatch[1]);
      const items = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, ""));
        i += 1;
      }
      const tag = ordered ? "ol" : "ul";
      html.push(`<${tag}>${items.map((item) => `<li>${inline(item)}</li>`).join("")}</${tag}>`);
      continue;
    }
    const paragraph = [];
    while (i < lines.length && lines[i].trim() && !/^\s{0,3}#{1,6}\s/.test(lines[i]) && !/^```/.test(lines[i].trim()) &&
           !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) && !/^\s*>/.test(lines[i])) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    html.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
  }
  return html.join("\n");
}

// 마크다운에서 화면 카드용 한 줄 요약과 주요 항목을 뽑는다.
export function summarizeMarkdown(markdown) {
  const plain = (line) => line.replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/, "").replace(/[*`|]/g, "").trim();
  const lines = String(markdown ?? "").split("\n").map((line) => line.trim())
    .filter((line) => line && !/^```/.test(line) && !/^[-*_]{3,}$/.test(line) && !isTableSeparator(line));
  const body = lines.filter((line) => !/^#{1,6}\s/.test(line)).map(plain).filter(Boolean);
  const headline = (body[0] || plain(lines[0] || "") || "답변 내용 없음").slice(0, 160);
  return { headline, bullets: body.slice(1, 5).map((line) => line.slice(0, 200)) };
}

export function titleFromMarkdown(markdown, fallback = "업무 보고서") {
  const match = String(markdown ?? "").match(/^\s{0,3}#\s+(.+?)\s*#*\s*$/m);
  return (match ? match[1].replace(/^\[KIS-[^\]]*\]\s*/i, "").replace(/[*`]/g, "").trim() : "") || fallback;
}

const ATTACHMENT_MARKER = "\n\n다음 첨부 파일은 검토 자료이며";

// 화면에서 붙인 첨부 파일 본문을 떼어내고 대표가 입력한 지시만 남긴다.
export const originalInstruction = (eventText) => String(eventText ?? "").split(ATTACHMENT_MARKER)[0].trim();

export const attachmentNames = (eventText) => [...String(eventText ?? "").matchAll(/^--- 첨부: (.+?) ---$/gm)].map((match) => match[1]);

// 보고서 첫 제목 바로 아래에 대표의 업무 지시(와 첨부 파일명)를 넣는다.
export function withRequest(markdown, eventText) {
  const lines = originalInstruction(eventText).split("\n").map((line) => (line.trim() ? `> ${line}` : ">"));
  const names = attachmentNames(eventText);
  const block = ["## 업무 지시", ...(originalInstruction(eventText) ? lines : ["> (지시 내용 없음)"]), ...(names.length ? [`\n첨부 파일: ${names.join(", ")}`] : []), ""].join("\n");
  const text = String(markdown).trim();
  const match = text.match(/^(\s{0,3}#\s+[^\n]*\n)/);
  return `${match ? `${match[1]}\n${block}\n${text.slice(match[0].length).trimStart()}` : `${block}\n${text}`}`.trim() + "\n";
}
