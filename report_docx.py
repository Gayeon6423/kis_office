"""마크다운 보고서를 Word(.docx) 파일로 만든다. Python 서버가 직접 호출하고, Node 서버는 이 스크립트를 실행한다.

CLI: stdin으로 {"markdown": "...", "path": "출력경로", "notice": "상단 안내(선택)"} JSON을 받는다.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

FONT = "맑은 고딕"
_LIST_ITEM = re.compile(r"^\s*([-*+]|\d+[.)])\s+")
_SEPARATOR = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")
_INLINE = re.compile(r"(\*\*[^*]+\*\*|`[^`]+`)")


def _style_font(style) -> None:
    style.font.name = FONT
    style.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)


def _add_runs(paragraph, text: str) -> None:
    for part in _INLINE.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            run = paragraph.add_run(part[2:-2])
            run.bold = True
        elif part.startswith("`") and part.endswith("`") and len(part) > 2:
            run = paragraph.add_run(part[1:-1])
            run.font.name = "Consolas"
        else:
            run = paragraph.add_run(part)
        if run.font.name is None:
            run.font.name = FONT
        run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), FONT)


def _split_row(line: str) -> list[str]:
    return [cell.strip() for cell in re.sub(r"\|$", "", re.sub(r"^\|", "", line.strip())).split("|")]


def build_docx(markdown: str, path: str | Path, notice: str = "") -> Path:
    document = Document()
    for name in ("Normal", "Heading 1", "Heading 2", "Heading 3", "Heading 4", "List Bullet", "List Number", "Table Grid"):
        try:
            _style_font(document.styles[name])
        except KeyError:
            pass
    document.styles["Normal"].font.size = Pt(10.5)
    if notice:
        paragraph = document.add_paragraph()
        run = paragraph.add_run(notice)
        run.bold = True
        run.font.color.rgb = RGBColor(0xB4, 0x53, 0x09)

    lines = markdown.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    i = 0
    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        if not stripped:
            i += 1
        elif stripped.startswith("```"):
            code = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code.append(lines[i])
                i += 1
            i += 1
            paragraph = document.add_paragraph()
            run = paragraph.add_run("\n".join(code))
            run.font.name = "Consolas"
            run.font.size = Pt(9)
        elif re.match(r"^\s{0,3}#{1,6}\s", line):
            match = re.match(r"^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$", line)
            level = min(len(match.group(1)), 4)
            heading = document.add_heading(level=level)
            _add_runs(heading, match.group(2))
            i += 1
        elif re.match(r"^\s*([-*_])(\s*\1){2,}\s*$", line):
            i += 1
        elif "|" in line and i + 1 < len(lines) and _SEPARATOR.match(lines[i + 1]) and "-" in lines[i + 1]:
            header = _split_row(line)
            i += 2
            rows = []
            while i < len(lines) and lines[i].strip() and "|" in lines[i]:
                rows.append(_split_row(lines[i]))
                i += 1
            table = document.add_table(rows=1, cols=len(header))
            table.style = "Table Grid"
            for index, cell in enumerate(header):
                paragraph = table.rows[0].cells[index].paragraphs[0]
                _add_runs(paragraph, cell)
                for run in paragraph.runs:
                    run.bold = True
            for row in rows:
                cells = table.add_row().cells
                for index in range(len(header)):
                    _add_runs(cells[index].paragraphs[0], row[index] if index < len(row) else "")
            document.add_paragraph()
        elif stripped.startswith(">"):
            while i < len(lines) and lines[i].strip().startswith(">"):
                paragraph = document.add_paragraph()
                paragraph.paragraph_format.left_indent = Pt(18)
                _add_runs(paragraph, re.sub(r"^\s*>\s?", "", lines[i]))
                for run in paragraph.runs:
                    run.italic = True
                i += 1
        elif _LIST_ITEM.match(line):
            while i < len(lines) and _LIST_ITEM.match(lines[i]):
                ordered = bool(re.match(r"^\s*\d", lines[i]))
                paragraph = document.add_paragraph(style="List Number" if ordered else "List Bullet")
                _add_runs(paragraph, _LIST_ITEM.sub("", lines[i], count=1))
                i += 1
        else:
            parts = []
            while i < len(lines) and lines[i].strip() and not re.match(r"^\s{0,3}#{1,6}\s", lines[i]) \
                    and not lines[i].strip().startswith(("```", ">")) and not _LIST_ITEM.match(lines[i]):
                parts.append(lines[i].strip())
                i += 1
            _add_runs(document.add_paragraph(), " ".join(parts))

    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    document.save(str(target))
    return target


if __name__ == "__main__":
    request = json.loads(sys.stdin.read())
    build_docx(request["markdown"], request["path"], request.get("notice", ""))
