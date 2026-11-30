export function parseMarkdown(content = "") {
  const lines = String(content).split("\n");

  let title = "";
  let startIdx = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const stripped = lines[i].trim();
    if (stripped.startsWith("# ") && !stripped.startsWith("## ")) {
      title = stripped.replace(/^[#\s]+/u, "").trim();
      startIdx = i + 1;
      break;
    }
  }

  if (!title && lines.length) {
    title = lines[0].replace(/^[#\s]+|[\n\s]+$/gu, "");
    startIdx = 1;
  }

  const contentList = [];
  let currentSection = [];

  for (const line of lines.slice(startIdx)) {
    const stripped = line.trim();

    if (stripped.startsWith("##")) {
      if (currentSection.length) {
        contentList.push(["text", currentSection]);
        currentSection = [];
      }
      const quoteText = stripped.replace(/^[#\s]+/u, "").trim();
      contentList.push(["quote", quoteText]);
      continue;
    }

    if (stripped.startsWith("[이미지]")) {
      if (currentSection.length) {
        contentList.push(["text", currentSection]);
        currentSection = [];
      }
      let prompt = stripped.replace("[이미지]", "").trim();
      if (prompt.includes("프롬프트:")) {
        prompt = prompt.split("프롬프트:")[1].trim().replace(/^"|"$/gu, "");
      }
      contentList.push(["image", prompt]);
      continue;
    }

    if (!stripped) {
      if (currentSection.length && !partEquals(currentSection[currentSection.length - 1], ["text", "\n\n"])) {
        currentSection.push(["text", "\n\n"]);
      }
      continue;
    }

    const cleaned = stripListMarker(stripped);
    const parts = parseLinks(parseBold(cleaned));
    currentSection.push(...parts);
    currentSection.push(["text", "\n"]);
  }

  if (currentSection.length) {
    while (
      currentSection.length &&
      (partEquals(currentSection[currentSection.length - 1], ["text", "\n"]) ||
        partEquals(currentSection[currentSection.length - 1], ["text", "\n\n"]))
    ) {
      currentSection.pop();
    }
    if (currentSection.length) {
      contentList.push(["text", currentSection]);
    }
  }

  return [title, contentList];
}

export function stripListMarker(line) {
  return String(line).replace(/^[\s]*[-*]\s+/u, "");
}

export function parseLinks(parts) {
  const urlPattern = /(https?:\/\/[^\s]+)/u;
  const result = [];
  for (const [partType, partText] of parts) {
    if (partType === "text" && partText.includes("http")) {
      const segments = partText.split(/(https?:\/\/[^\s]+)/u);
      for (const seg of segments) {
        if (!seg) continue;
        if (urlPattern.test(seg)) {
          result.push(["link", seg]);
        } else {
          result.push(["text", seg]);
        }
      }
    } else {
      result.push([partType, partText]);
    }
  }
  return result;
}

export function parseBold(line) {
  const parts = [];
  let i = 0;
  let isBold = false;
  let currentText = "";
  const text = String(line);

  while (i < text.length) {
    if (i < text.length - 1 && text.slice(i, i + 2) === "**") {
      if (currentText) {
        parts.push([isBold ? "bold" : "text", currentText]);
        currentText = "";
      }
      isBold = !isBold;
      i += 2;
    } else {
      currentText += text[i];
      i += 1;
    }
  }

  if (currentText) {
    parts.push([isBold ? "bold" : "text", currentText.replace(/\s+$/u, "")]);
  }

  return parts;
}

function partEquals(left, right) {
  return left?.[0] === right[0] && left?.[1] === right[1];
}

export function parsedMarkdownToHtml(parsed) {
  const [title, contentList] = parsed;
  const chunks = [];
  if (title) chunks.push(`<h1>${escapeHtml(stripBoldMarkers(title))}</h1>`);
  for (const [type, payload] of contentList) {
    if (type === "quote") {
      chunks.push(`<blockquote>${escapeHtml(stripBoldMarkers(payload))}</blockquote>`);
    } else if (type === "image") {
      chunks.push(`<image-prompt data-prompt="${escapeHtml(payload)}"></image-prompt>`);
    } else if (type === "text") {
      chunks.push(textPartsToHtml(payload));
    }
  }
  return chunks.join("");
}

function textPartsToHtml(parts) {
  const paragraphs = [];
  let paragraph = "";
  for (const [partType, value] of parts) {
    if (partType === "text" && value === "\n\n") {
      if (paragraph) {
        paragraphs.push(`<p>${paragraph}</p>`);
        paragraph = "";
      }
      continue;
    }
    if (partType === "text" && value === "\n") {
      if (paragraph && !paragraph.endsWith("<br>")) paragraph += "<br>";
      continue;
    }
    if (partType === "bold") paragraph += `<strong>${escapeHtml(value)}</strong>`;
    if (partType === "link") {
      const safe = escapeHtml(value);
      paragraph += `<a href="${safe}">${safe}</a>`;
    }
    if (partType === "text" && value !== "\n" && value !== "\n\n") paragraph += escapeHtml(value);
  }
  if (paragraph) paragraphs.push(`<p>${paragraph.replace(/<br>$/u, "")}</p>`);
  return paragraphs.join("");
}

// 제목·소제목은 자체가 굵은 스타일이라 볼드 마커만 제거한다 (parseMarkdown 파스 결과는 예리 패리티 유지)
function stripBoldMarkers(value) {
  return String(value).replace(/\*\*(.+?)\*\*/gu, "$1");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
