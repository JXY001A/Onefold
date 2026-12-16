"""附件解析：文本/文档复用解析器，图片走本地 RapidOCR，低置信度 DeepSeek OCR 兜底，必要时走视觉模型。"""

from __future__ import annotations

import base64
import logging
import mimetypes
import threading
import time
from pathlib import Path

from ...config import settings
from ...rag.parse import UnsupportedDocument, parse_document
from ..files.refs import preview_kind
from .deepseek_ocr import (
    DeepSeekOcrError,
    deepseek_ocr_enabled,
    recognize_with_deepseek_ocr,
)

logger = logging.getLogger("onefold.attachments")

DOCUMENT_SUFFIXES = {".pdf", ".docx", ".md", ".markdown", ".txt"}
TEXT_SUFFIXES = {
    ".csv", ".json", ".py", ".js", ".jsx", ".ts", ".tsx", ".html", ".htm",
    ".css", ".sh", ".yaml", ".yml", ".toml", ".xml",
}
_ocr_engine = None
_ocr_lock = threading.Lock()


class AttachmentParseError(RuntimeError):
    pass


class VisionUnavailable(AttachmentParseError):
    pass


def _mime(name: str, mime: str | None = None) -> str:
    return mime or mimetypes.guess_type(name)[0] or "application/octet-stream"


def _image_info(path: Path) -> dict:
    from PIL import Image, ImageOps

    with Image.open(path) as image:
        image = ImageOps.exif_transpose(image)
        return {"width": int(image.width), "height": int(image.height), "format": image.format}


def _local_ocr(path: Path) -> dict:
    """调用本地 RapidOCR；返回文字、平均置信度与文本块。"""
    if not settings.ocr_enabled:
        raise AttachmentParseError("本地 OCR 已关闭")
    try:
        from PIL import Image, ImageOps
        import numpy as np
        from rapidocr_onnxruntime import RapidOCR
    except Exception as exc:  # noqa: BLE001
        raise AttachmentParseError("本地 OCR 依赖未安装") from exc

    global _ocr_engine
    with _ocr_lock:
        if _ocr_engine is None:
            _ocr_engine = RapidOCR()
        engine = _ocr_engine
        with Image.open(path) as image:
            image = ImageOps.exif_transpose(image).convert("RGB")
            # 控制大图尺寸，避免 CPU OCR 占用过高；不影响常见截图/扫描件
            max_side = max(image.size)
            if max_side > 2048:
                scale = 2048 / max_side
                image = image.resize((int(image.width * scale), int(image.height * scale)))
            array = np.array(image)
        result, _ = engine(array)
    blocks = []
    for item in result or []:
        if len(item) < 3:
            continue
        box, text, score = item[0], str(item[1] or ""), float(item[2] or 0)
        if not text.strip():
            continue
        blocks.append({"text": text, "score": round(score, 4), "box": box})
        if len(blocks) >= 200:
            break
    text = "\n".join(block["text"] for block in blocks).strip()
    confidence = (
        sum(block["score"] for block in blocks) / len(blocks) if blocks else 0.0
    )
    return {"text": text, "confidence": round(confidence, 4), "blocks": blocks}


def vision_enabled() -> bool:
    return bool(
        settings.vision_enabled
        and (settings.vision_api_key or settings.openrouter_api_key)
    )


def _vision_reasoning_extra() -> dict | None:
    """OpenRouter 推理强度参数；非 OpenRouter 端点不发送，避免不兼容字段。"""
    effort = (settings.vision_reasoning_effort or "").strip().lower()
    if not effort or "openrouter.ai" not in settings.vision_base_url.lower():
        return None
    if effort in ("off", "none", "false", "disabled"):
        return {"reasoning": {"enabled": False}}
    return {"reasoning": {"effort": effort}}


def analyze_with_vision(path: Path, question: str | None = None) -> str:
    """调用 OpenRouter 视觉模型；默认模型 qwen/qwen3.7-flash。"""
    if not settings.vision_enabled:
        raise VisionUnavailable("视觉模型未开启")
    api_key = settings.vision_api_key or settings.openrouter_api_key
    if not api_key:
        raise VisionUnavailable("视觉模型未配置 API Key")
    from openai import OpenAI

    name = path.name
    mime = _mime(name)
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    prompt = question or (
        "请提取图片中的全部文字，并概括图片内容、版式和关键信息。"
        "中文输出，不要编造图片中不存在的内容。"
    )
    client = OpenAI(
        api_key=api_key,
        base_url=settings.vision_base_url,
        timeout=settings.vision_timeout_s,
    )
    budget = max(256, int(settings.vision_max_tokens))
    started = time.monotonic()
    for attempt in range(2):
        request = {
            "model": settings.vision_model,
            "messages": [{
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{encoded}"}},
                ],
            }],
            "temperature": 0.1,
            "max_tokens": budget,
        }
        reasoning = _vision_reasoning_extra()
        if reasoning:
            request["extra_body"] = reasoning
        try:
            response = client.chat.completions.create(**request)
        except Exception as exc:  # noqa: BLE001
            raise AttachmentParseError(f"视觉模型调用失败：{exc}") from exc
        if not response.choices:
            raise AttachmentParseError("视觉模型未返回结果")
        choice = response.choices[0]
        text = (choice.message.content or "").strip()
        if text:
            usage = getattr(response, "usage", None)
            logger.info(
                "vision analyze ok: model=%s chars=%d duration_ms=%d completion_tokens=%s",
                settings.vision_model,
                len(text),
                int((time.monotonic() - started) * 1000),
                getattr(usage, "completion_tokens", None),
            )
            return text
        # 推理模型可能把输出额度全部用于思考；仅对 length 截断自动加倍重试一次
        if getattr(choice, "finish_reason", None) != "length" or attempt == 1 or budget >= 16384:
            break
        budget = min(16384, budget * 2)
    # 空正文必须显式报错，便于调用方回退本地 OCR 或标记失败
    raise AttachmentParseError("视觉模型未返回正文（可能达到输出上限）")


def _try_deepseek_ocr(
    path: Path, filename: str, mime: str | None, meta: dict
) -> str | None:
    """本地 OCR 有文字但置信度低时，尝试 DeepSeek OCR 兜底；失败返回 None 继续后续链路。"""
    if not deepseek_ocr_enabled():
        return None
    started = time.monotonic()
    try:
        result = recognize_with_deepseek_ocr(path, filename=filename, mime=mime)
    except DeepSeekOcrError as exc:
        meta["deepseek_ocr_ms"] = int((time.monotonic() - started) * 1000)
        meta["deepseek_ocr_error"] = str(exc)[:300]
        logger.warning("deepseek OCR failed for %s: %s", filename, exc)
        return None
    text = str(result.get("text") or "").strip()
    meta["deepseek_ocr_ms"] = int(result.get("duration_ms") or (time.monotonic() - started) * 1000)
    meta["deepseek_ocr_pages"] = result.get("page_count")
    if result.get("usage"):
        meta["deepseek_ocr_usage"] = result["usage"]
    if not text:
        meta["deepseek_ocr_error"] = "未识别到文字"
        return None
    meta["deepseek_ocr_used"] = True
    return text


def _document_text(path: Path, filename: str) -> str:
    blocks = parse_document(str(path), filename)
    lines: list[str] = []
    for block in blocks:
        title = f"[p.{block.page}] " if block.page else ""
        heading = f"{block.heading_path}： " if block.heading_path else ""
        lines.append(title + heading + block.text)
    return "\n".join(lines).strip()


def parse_attachment_file(path: Path, filename: str, mime: str | None = None) -> dict:
    """解析一个附件文件；返回值会写入 Attachment 表。"""
    kind = preview_kind(filename, mime)
    suffix = path.suffix.lower()
    meta: dict = {}
    if kind == "image":
        try:
            meta.update(_image_info(path))
        except Exception as exc:  # noqa: BLE001
            raise AttachmentParseError(f"无法读取图片：{exc}") from exc
        ocr_text, confidence, blocks = "", 0.0, []
        ocr_error: str | None = None
        ocr_ms: int | None = None
        if settings.ocr_enabled:
            ocr_started = time.monotonic()
            try:
                ocr = _local_ocr(path)
                ocr_text, confidence, blocks = ocr["text"], ocr["confidence"], ocr["blocks"]
            except Exception as exc:  # noqa: BLE001
                ocr_error = str(exc)
                logger.warning("local OCR failed for %s: %s", filename, exc)
            ocr_ms = int((time.monotonic() - ocr_started) * 1000)
        meta.update({"ocr_confidence": confidence, "ocr_blocks": blocks})
        if ocr_ms is not None:
            meta["ocr_ms"] = ocr_ms
        if ocr_error:
            meta["ocr_error"] = ocr_error[:300]
        local_text = ocr_text.strip()
        meta["local_ocr_text_chars"] = len(local_text)
        # 本地 OCR 返回 0 个文本块时直接走视觉模型，避免无文字图片调用 DeepSeek OCR 产生幻觉
        if local_text and confidence < settings.ocr_min_confidence:
            deepseek_text = _try_deepseek_ocr(path, filename, mime, meta)
            if deepseek_text:
                return {
                    "parse_source": "deepseek_ocr",
                    "extracted_text": deepseek_text,
                    "vision_summary": None,
                    "meta_json": meta,
                }
        need_vision = (not local_text) or (confidence < settings.ocr_min_confidence)
        if need_vision and vision_enabled():
            vision_started = time.monotonic()
            try:
                summary = analyze_with_vision(path)
                meta["vision_used"] = True
                meta["vision_model"] = settings.vision_model
                meta["vision_ms"] = int((time.monotonic() - vision_started) * 1000)
                return {
                    "parse_source": "qwen_vision",
                    "extracted_text": local_text or summary,
                    "vision_summary": summary,
                    "meta_json": meta,
                }
            except Exception as exc:  # noqa: BLE001
                meta["vision_ms"] = int((time.monotonic() - vision_started) * 1000)
                meta["vision_error"] = str(exc)[:300]
                logger.warning("vision analyze failed: %s", exc)
        if local_text:
            return {
                "parse_source": "rapidocr",
                "extracted_text": local_text,
                "vision_summary": None,
                "meta_json": meta,
            }
        raise AttachmentParseError(ocr_error or "未能识别图片文字，且视觉模型不可用")

    if suffix in DOCUMENT_SUFFIXES:
        try:
            text = _document_text(path, filename)
        except UnsupportedDocument as exc:
            raise AttachmentParseError(str(exc)) from exc
        return {
            "parse_source": "document_parser",
            "extracted_text": text,
            "vision_summary": None,
            "meta_json": meta,
        }
    if suffix in TEXT_SUFFIXES or kind in ("code", "text", "markdown"):
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            raise AttachmentParseError(f"读取文本失败：{exc}") from exc
        return {
            "parse_source": "text",
            "extracted_text": text,
            "vision_summary": None,
            "meta_json": meta,
        }
    return {"parse_source": "none", "extracted_text": None, "vision_summary": None, "meta_json": meta}


def analyze_image_for_tool(path: Path, question: str | None = None) -> str:
    """模型工具 analyze_image：本地 OCR 优先，低置信度 DeepSeek OCR 兜底，精确问题走视觉模型。"""
    ocr_text, confidence, blocks = "", 0.0, []
    if settings.ocr_enabled:
        try:
            ocr = _local_ocr(path)
            ocr_text, confidence, blocks = ocr["text"], ocr["confidence"], ocr["blocks"]
        except Exception as exc:  # noqa: BLE001
            logger.warning("local OCR failed during analyze_image: %s", exc)
    # 有明确问题直接走视觉模型；无问题时本地低置信度文本先尝试 DeepSeek OCR 兜底
    if not question and ocr_text.strip() and confidence < settings.ocr_min_confidence:
        deepseek_text = _try_deepseek_ocr(path, path.name, None, {})
        if deepseek_text:
            return deepseek_text
    # 本地无文字、低置信度兜底失败或存在具体问题时，按需走视觉模型
    if question or not ocr_text.strip() or confidence < settings.ocr_min_confidence:
        if vision_enabled():
            return analyze_with_vision(path, question)
    if ocr_text.strip():
        return ocr_text
    if vision_enabled():
        return analyze_with_vision(path, question)
    raise AttachmentParseError("图片解析失败：本地 OCR 未识别到文字，且视觉模型不可用")
    raise AttachmentParseError("图片解析失败：本地 OCR 未识别到文字，且视觉模型不可用")
