"""DeepSeek OCR API 兜底：本地 RapidOCR 低置信度时识别图片文字。"""

from __future__ import annotations

import logging
import mimetypes
import re
import time
from pathlib import Path

import httpx

from ...config import settings

logger = logging.getLogger("onefold.attachments")

_BOX_RE = re.compile(r"<[｜|]box[｜|]>.*?<[｜|]/box[｜|]>", re.S)
_MARKER_RE = re.compile(r"<[｜|][^｜|<>]+[｜|]>")


class DeepSeekOcrError(RuntimeError):
    pass


def deepseek_ocr_enabled() -> bool:
    return bool(settings.deepseek_ocr_enabled and settings.api_key)


def clean_ocr_text(raw: str) -> str:
    """清理 DeepSeek OCR 输出中的 ref/box 坐标标记，只保留可读文本。"""
    text = _BOX_RE.sub("", raw or "")
    text = _MARKER_RE.sub("", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _ocr_url() -> str:
    base = (settings.base_url or "https://api.deepseek.com").rstrip("/")
    if base.endswith("/v1"):
        return f"{base}/tools/ocr"
    return f"{base}/v1/tools/ocr"


def _mime(filename: str, mime: str | None = None) -> str:
    return mime or mimetypes.guess_type(filename)[0] or "application/octet-stream"


def _error_message(response: httpx.Response) -> str:
    try:
        payload = response.json()
    except Exception:  # noqa: BLE001
        return (response.text or "")[:200]
    if isinstance(payload, dict):
        error = payload.get("error")
        if isinstance(error, dict) and error.get("message"):
            return str(error["message"])[:200]
        if error:
            return str(error)[:200]
    return (response.text or "")[:200]


def recognize_with_deepseek_ocr(
    path: Path, *, filename: str | None = None, mime: str | None = None
) -> dict:
    """调用 DeepSeek OCR（text_recognition），返回清理后的文字与用量元数据。"""
    if not settings.deepseek_ocr_enabled:
        raise DeepSeekOcrError("DeepSeek OCR 未开启")
    if not settings.api_key:
        raise DeepSeekOcrError("DeepSeek OCR 未配置 API Key")

    name = filename or path.name
    try:
        data = path.read_bytes()
    except OSError as exc:
        raise DeepSeekOcrError(f"读取图片失败：{exc}") from exc
    started = time.monotonic()
    try:
        with httpx.Client(timeout=float(settings.deepseek_ocr_timeout_s)) as client:
            response = client.post(
                _ocr_url(),
                headers={"Authorization": f"Bearer {settings.api_key}"},
                data={"purpose": "text_recognition"},
                files={"file": (name, data, _mime(name, mime))},
            )
    except httpx.HTTPError as exc:
        raise DeepSeekOcrError(f"DeepSeek OCR 请求失败：{exc}") from exc
    if response.status_code != 200:
        raise DeepSeekOcrError(
            f"DeepSeek OCR 返回 {response.status_code}：{_error_message(response)}"
        )
    try:
        payload = response.json()
    except Exception as exc:  # noqa: BLE001
        raise DeepSeekOcrError("DeepSeek OCR 响应不是有效 JSON") from exc
    if not isinstance(payload, dict):
        raise DeepSeekOcrError("DeepSeek OCR 响应格式错误")
    error = payload.get("error")
    if error:
        message = error.get("message") if isinstance(error, dict) else error
        raise DeepSeekOcrError(f"DeepSeek OCR 识别失败：{str(message)[:200]}")

    pages = payload.get("pages") or []
    raw_text = "\n".join(str(page.get("text") or "") for page in pages if isinstance(page, dict))
    text = clean_ocr_text(raw_text)
    duration_ms = int((time.monotonic() - started) * 1000)
    usage = payload.get("usage") if isinstance(payload.get("usage"), dict) else {}
    if not text:
        raise DeepSeekOcrError("DeepSeek OCR 未识别到文字")
    logger.info(
        "deepseek OCR ok: pages=%s chars=%d duration_ms=%d input_tokens=%s output_tokens=%s",
        payload.get("page_count", len(pages)),
        len(text),
        duration_ms,
        usage.get("input_tokens"),
        usage.get("output_tokens"),
    )
    return {
        "text": text,
        "page_count": int(payload.get("page_count") or len(pages)),
        "usage": usage,
        "duration_ms": duration_ms,
    }
