"""모델이 쓴 마크다운을 안전한 HTML로 바꾸는 작은 변환기 (server/markdown.js의 Python 쌍둥이).

모든 텍스트를 먼저 이스케이프하며 링크·원시 HTML은 지원하지 않는다.
"""
from __future__ import annotations

import re

_ESCAPES = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}
_LIST_ITEM = re.compile(r"^\s*([-*+]|\d+[.)])\s+")
_TABLE_SEPARATOR = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")


def escape_html(value) -> str:
    return re.sub(r"[&<>\"']", lambda m: _ESCAPES[m.group(0)], "" if value is None else str(value))


def _inline(text: str) -> str:
    escaped = escape_html(text)
    escaped = re.sub(r"`([^`]+)`", r"<code>\1</code>", escaped)
    return re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", escaped)


def _split_row(line: str) -> list[str]:
    return [cell.strip() for cell in re.sub(r"\|$", "", re.sub(r"^\|", "", line.strip())).split("|")]


def _is_table_separator(line: str) -> bool:
    return bool(_TABLE_SEPARATOR.match(line)) and "-" in line


def strip_outer_fence(text) -> str:
    raw = "" if text is None else str(text)
    match = re.match(r"^```(?:markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```\Z", raw.strip(), re.I)
    return (match.group(1) if match else raw).strip()


def markdown_to_html(markdown) -> str:
    lines = re.sub(r"\r\n?", "\n", "" if markdown is None else str(markdown)).split("\n")
    html: list[str] = []
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        if line.strip().startswith("```"):
            code = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code.append(lines[i])
                i += 1
            i += 1
            html.append(f"<pre><code>{escape_html(chr(10).join(code))}</code></pre>")
            continue
        heading = re.match(r"^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$", line)
        if heading:
            level = len(heading.group(1))
            html.append(f"<h{level}>{_inline(heading.group(2))}</h{level}>")
            i += 1
            continue
        if re.match(r"^\s*([-*_])(\s*\1){2,}\s*$", line):
            html.append("<hr>")
            i += 1
            continue
        if "|" in line and i + 1 < len(lines) and _is_table_separator(lines[i + 1]):
            head = _split_row(line)
            i += 2
            rows = []
            while i < len(lines) and lines[i].strip() and "|" in lines[i]:
                rows.append(_split_row(lines[i]))
                i += 1
            head_html = "".join(f"<th>{_inline(cell)}</th>" for cell in head)
            body_html = "".join("<tr>" + "".join(f"<td>{_inline(cell)}</td>" for cell in row) + "</tr>" for row in rows)
            html.append(f"<table><thead><tr>{head_html}</tr></thead><tbody>{body_html}</tbody></table>")
            continue
        if re.match(r"^\s*>", line):
            quote = []
            while i < len(lines) and re.match(r"^\s*>", lines[i]):
                quote.append(re.sub(r"^\s*>\s?", "", lines[i]))
                i += 1
            html.append("<blockquote>" + "<br>".join(_inline(item) for item in quote) + "</blockquote>")
            continue
        list_match = _LIST_ITEM.match(line)
        if list_match:
            ordered = bool(re.search(r"\d", list_match.group(1)))
            items = []
            while i < len(lines) and _LIST_ITEM.match(lines[i]):
                items.append(_LIST_ITEM.sub("", lines[i], count=1))
                i += 1
            tag = "ol" if ordered else "ul"
            html.append(f"<{tag}>" + "".join(f"<li>{_inline(item)}</li>" for item in items) + f"</{tag}>")
            continue
        paragraph = []
        while (i < len(lines) and lines[i].strip() and not re.match(r"^\s{0,3}#{1,6}\s", lines[i])
               and not lines[i].strip().startswith("```") and not _LIST_ITEM.match(lines[i]) and not re.match(r"^\s*>", lines[i])):
            paragraph.append(lines[i].strip())
            i += 1
        html.append("<p>" + "<br>".join(_inline(item) for item in paragraph) + "</p>")
    return "\n".join(html)


def summarize_markdown(markdown) -> dict:
    def plain(line: str) -> str:
        line = re.sub(r"^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)", "", line, count=1)
        return re.sub(r"[*`|]", "", line).strip()

    lines = [line.strip() for line in ("" if markdown is None else str(markdown)).split("\n")]
    lines = [line for line in lines if line and not line.startswith("```") and not re.match(r"^[-*_]{3,}$", line)
             and not _is_table_separator(line)]
    body = [text for text in (plain(line) for line in lines if not re.match(r"^#{1,6}\s", line)) if text]
    headline = (body[0] if body else plain(lines[0] if lines else "") or "답변 내용 없음")[:160]
    return {"headline": headline, "bullets": [line[:200] for line in body[1:5]]}


def title_from_markdown(markdown, fallback: str = "업무 보고서") -> str:
    match = re.search(r"^\s{0,3}#\s+(.+?)\s*#*\s*$", "" if markdown is None else str(markdown), re.M)
    title = ""
    if match:
        title = re.sub(r"[*`]", "", re.sub(r"^\[KIS-[^\]]*\]\s*", "", match.group(1), flags=re.I)).strip()
    return title or fallback


ATTACHMENT_MARKER = "\n\n다음 첨부 파일은 검토 자료이며"


def original_instruction(event_text) -> str:
    """화면에서 붙인 첨부 파일 본문을 떼어내고 대표가 입력한 지시만 남긴다."""
    return str(event_text or "").split(ATTACHMENT_MARKER)[0].strip()


def attachment_names(event_text) -> list[str]:
    return re.findall(r"^--- 첨부: (.+?) ---$", str(event_text or ""), re.M)


def with_request(markdown: str, event_text) -> str:
    """보고서 첫 제목 바로 아래에 대표의 업무 지시(와 첨부 파일명)를 넣는다."""
    lines = [f"> {line}" if line.strip() else ">" for line in original_instruction(event_text).splitlines()] or ["> (지시 내용 없음)"]
    names = attachment_names(event_text)
    block = "\n".join(["## 업무 지시", *lines, *([f"\n첨부 파일: {', '.join(names)}"] if names else []), ""])
    text = str(markdown).strip()
    match = re.match(r"^(\s{0,3}#\s+[^\n]*\n)", text)
    if match:
        return f"{match.group(1)}\n{block}\n{text[match.end():].lstrip()}".strip() + "\n"
    return f"{block}\n{text}".strip() + "\n"
