"""Extract locally uploaded documents into bounded text for the office workflow."""
from __future__ import annotations

import base64
import binascii
import io
import json
import subprocess
import sys
import tempfile
import zipfile
from html.parser import HTMLParser
from pathlib import Path

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph
from openpyxl import load_workbook
from pypdf import PdfReader

MAX_FILE_BYTES = 3 * 1024 * 1024
MAX_TOTAL_BYTES = 6 * 1024 * 1024
MAX_TEXT_CHARS = 20000
MAX_FILES = 5
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp"}
EXTENSIONS = IMAGE_EXTENSIONS | {".pdf", ".xlsx", ".csv", ".html", ".htm", ".txt", ".docx"}


class AttachmentError(ValueError):
    pass


class TextHTMLParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.hidden = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"script", "style", "template"}:
            self.hidden += 1
        elif tag in {"p", "div", "br", "tr", "li", "h1", "h2", "h3"}:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style", "template"} and self.hidden:
            self.hidden -= 1

    def handle_data(self, data: str) -> None:
        if not self.hidden:
            self.parts.append(data)


def decode_text(data: bytes) -> str:
    for encoding in ("utf-8-sig", "cp949"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise AttachmentError("UTF-8 또는 CP949 텍스트 파일이 아닙니다.")


def check_zip(data: bytes) -> None:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if sum(item.file_size for item in archive.infolist()) > 20 * 1024 * 1024:
            raise AttachmentError("압축 해제 크기가 20MB를 초과합니다.")


def extract_image(data: bytes, suffix: str) -> str:
    if sys.platform != "darwin":
        raise AttachmentError("이미지 문자 인식은 현재 macOS에서만 지원합니다.")
    with tempfile.TemporaryDirectory(prefix="kis-attachment-") as directory:
        image = Path(directory) / f"image{suffix}"
        image.write_bytes(data)
        try:
            result = subprocess.run(
                ["swift", str(Path(__file__).with_name("attachment_ocr.swift")), str(image)],
                capture_output=True, text=True, timeout=90, check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise AttachmentError(f"이미지 문자 인식 실행 실패: {exc}") from exc
        if result.returncode:
            raise AttachmentError(f"이미지 문자 인식 실패: {result.stderr.strip()[:500]}")
        return result.stdout


def extract_one(name: str, data: bytes) -> str:
    suffix = Path(name).suffix.lower()
    if suffix not in EXTENSIONS:
        raise AttachmentError("지원하지 않는 형식입니다. PDF, XLSX, CSV, HTML, 이미지, TXT, DOCX만 지원합니다.")
    if suffix in IMAGE_EXTENSIONS:
        return extract_image(data, suffix)
    if suffix in {".txt", ".csv"}:
        return decode_text(data)
    if suffix in {".html", ".htm"}:
        parser = TextHTMLParser()
        parser.feed(decode_text(data))
        return "".join(parser.parts)
    if suffix == ".pdf":
        pdf = PdfReader(io.BytesIO(data))
        if pdf.is_encrypted:
            raise AttachmentError("암호화된 PDF는 지원하지 않습니다.")
        if len(pdf.pages) > 100:
            raise AttachmentError("PDF는 100페이지까지 지원합니다.")
        pages = [page.extract_text() or "" for page in pdf.pages]
        if any(not page.strip() for page in pages):
            raise AttachmentError("텍스트가 없는 PDF 페이지가 있습니다. 스캔 페이지를 이미지로 첨부하거나 텍스트로 변환해 주세요.")
        return "\n".join(pages)
    check_zip(data)
    if suffix == ".docx":
        document = Document(io.BytesIO(data))
        parts = []
        for item in document.iter_inner_content():
            if isinstance(item, Paragraph):
                parts.append(item.text)
            elif isinstance(item, Table):
                parts.extend("\t".join(cell.text for cell in row.cells) for row in item.rows)
        return "\n".join(parts)
    workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=False)
    try:
        parts = []
        size = 0
        for sheet in workbook.worksheets:
            if (sheet.max_row or 0) > 10000 or (sheet.max_column or 0) > 100:
                raise AttachmentError("엑셀 시트는 최대 10,000행, 100열까지 지원합니다.")
            parts.append(f"[시트: {sheet.title}]")
            for row in sheet.iter_rows(values_only=True):
                line = "\t".join("" if value is None else str(value) for value in row)
                parts.append(line)
                size += len(line)
                if size > MAX_TEXT_CHARS:
                    raise AttachmentError("추출 텍스트가 20,000자를 초과합니다.")
        return "\n".join(parts)
    finally:
        workbook.close()


def extract_attachments(payload: object) -> list[dict[str, str]]:
    if not isinstance(payload, list) or not 1 <= len(payload) <= MAX_FILES:
        raise AttachmentError("첨부 파일은 1~5개여야 합니다.")
    results = []
    total_bytes = 0
    total_chars = 0
    for item in payload:
        if not isinstance(item, dict) or not isinstance(item.get("name"), str) or not isinstance(item.get("data"), str):
            raise AttachmentError("첨부 파일 형식이 올바르지 않습니다.")
        name = item["name"].replace("\\", "/").split("/")[-1][:200]
        if len(item["data"]) > (MAX_FILE_BYTES + 2) // 3 * 4:
            raise AttachmentError(f"{name}: 파일당 최대 3MB까지 지원합니다.")
        try:
            data = base64.b64decode(item["data"], validate=True)
        except (ValueError, binascii.Error) as exc:
            raise AttachmentError(f"{name}: 파일 인코딩이 올바르지 않습니다.") from exc
        total_bytes += len(data)
        if not data or len(data) > MAX_FILE_BYTES or total_bytes > MAX_TOTAL_BYTES:
            raise AttachmentError(f"{name}: 빈 파일이거나 크기 제한(파일당 3MB, 전체 6MB)을 초과했습니다.")
        try:
            text = extract_one(name, data).strip()
        except AttachmentError as exc:
            raise AttachmentError(f"{name}: {exc}") from exc
        except Exception as exc:
            raise AttachmentError(f"{name}: 파일을 읽을 수 없습니다 ({type(exc).__name__}).") from exc
        if not text:
            raise AttachmentError(f"{name}: 텍스트를 추출하지 못했습니다. 스캔 PDF는 이미지를 첨부하거나 텍스트로 변환해 주세요.")
        total_chars += len(text)
        if total_chars > MAX_TEXT_CHARS:
            raise AttachmentError("첨부 파일의 추출 텍스트 합계가 20,000자를 초과합니다.")
        results.append({"name": name, "text": text})
    return results


if __name__ == "__main__":
    try:
        print(json.dumps({"attachments": extract_attachments(json.load(sys.stdin))}, ensure_ascii=False))
    except (AttachmentError, json.JSONDecodeError) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        sys.exit(1)
