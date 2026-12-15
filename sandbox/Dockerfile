# Onefold 沙箱基础镜像：仅放轻量通用离线能力。
# OCR / 视觉理解 / embedding 等重能力不放进沙箱，由宿主 analyze_image、read_attachment 等工具提供。
# 多阶段复用官方 node:20-slim 的 Node.js 20 运行时，让 bash / python / node 共用同一镜像，
# 避免 bash 内没有 node，或额外 node 镜像未预拉取导致 Node 执行失败。
FROM node:20-slim AS node-runtime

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

# 复用 node:20-slim 的 node / npm / npx，放在 Python 依赖层之后以复用构建缓存
COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=node-runtime /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/bin/node /usr/local/bin/nodejs \
    && ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && node --version \
    && npm --version

WORKDIR /workspace
