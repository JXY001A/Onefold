# Onefold 沙箱 Python 基础镜像：仅放轻量通用离线能力。
# OCR / 视觉理解 / embedding 等重能力不放进沙箱，由宿主 analyze_image、read_attachment 等工具提供。
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

# poppler-utils 提供 pdftotext / pdftoppm，供 PDF 文本与页面图像处理脚本使用
RUN apt-get update \
    && apt-get install -y --no-install-recommends poppler-utils \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt /tmp/requirements-sandbox.txt
RUN pip install --no-cache-dir -r /tmp/requirements-sandbox.txt \
    && rm /tmp/requirements-sandbox.txt \
    && useradd -M -u 10001 sandbox

WORKDIR /workspace
