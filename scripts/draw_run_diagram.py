"""生成 Run 证据链示意图（PNG）。

一次性脚本，不入库：用于把 v8 的 Run/Diff 模型画成图，便于评审与展示。
"""

from PIL import Image, ImageDraw, ImageFont

FONT_PATH = "/System/Library/Fonts/STHeiti Medium.ttc"
W, H = 1800, 1120

BG = "#F7F8F6"
SURFACE = "#FFFFFF"
BORDER = "#DCE3D8"
TEXT = "#101315"
MUTED = "#5B6B72"
ACCENT = "#668FFF"
ACCENT_SOFT = "#E8EEFF"
ARROW = "#94A3A0"


def font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_PATH, size)


F_TITLE = font(34)
F_BOX = font(27)
F_BODY = font(20)
F_SMALL = font(18)
F_LABEL = font(22)


def box(d, x, y, w, h, fill=SURFACE, outline=BORDER, radius=14, width=2):
    d.rounded_rectangle([x, y, x + w, y + h], radius=radius, fill=fill, outline=outline, width=width)


def arrow(d, x1, y1, x2, y2, color=ARROW, width=3):
    d.line([x1, y1, x2, y2], fill=color, width=width)
    # 向下箭头
    tip = 9
    d.polygon([(x2, y2), (x2 - tip, y2 - tip - 4), (x2 + tip, y2 - tip - 4)], fill=color)


def center(d, x, y, text, f, fill=TEXT):
    d.text((x, y), text, font=f, fill=fill, anchor="mm")


def make(path: str) -> None:
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)

    # ── 左侧：一次 Run 的证据链 ──
    d.text((64, 56), "一次 Run：证据链", font=F_TITLE, fill=TEXT)
    d.text((64, 100), "问题 → 配置 → 上下文 → 循环 → 引用 → 结果", font=F_BODY, fill=MUTED)

    steps = [
        ("① 问题", "用户提问，归一化后得到 task_hash"),
        ("② Spec 快照", "模型 · 温度 · 工具 · 预算 · prompt 版本"),
        ("③ 上下文组装", "system · history · RAG[c1..cN] · memory"),
        ("④ ReAct 循环", "模型 ↔ 工具，最多 max_steps 步"),
        ("⑤ 引用校验", "只留真实检索块；无效编号标记不改写"),
        ("⑥ 回答 Outcome", "正文 + 引用角标 + 用量与成本"),
    ]
    bx, bw, bh, gap = 100, 560, 92, 40
    y0 = 148
    for i, (title, sub) in enumerate(steps):
        y = y0 + i * (bh + gap)
        box(d, bx, y, bw, bh)
        d.text((bx + 28, y + 26), title, font=F_BOX, fill=TEXT)
        d.text((bx + 28, y + 60), sub, font=F_BODY, fill=MUTED)
        if i < len(steps) - 1:
            arrow(d, bx + bw // 2, y + bh + 4, bx + bw // 2, y + bh + gap - 6)

    # 右侧注记：Trace 与 Citations 各自覆盖哪些步骤
    def note(y_top, y_bottom, label, detail, color):
        d.line([(700, y_top), (700, y_bottom)], fill=color, width=3)
        d.line([(700, y_top), (716, y_top)], fill=color, width=3)
        d.line([(700, y_bottom), (716, y_bottom)], fill=color, width=3)
        d.text((732, (y_top + y_bottom) // 2 - 16), label, font=F_LABEL, fill=color)
        d.text((732, (y_top + y_bottom) // 2 + 14), detail, font=F_SMALL, fill=MUTED)

    y_ctx = y0 + 2 * (bh + gap)
    y_cite = y0 + 4 * (bh + gap)
    note(y_ctx + 10, y_cite + bh - 10, "Trace｜过程证据", "上下文 / 检索 / 工具 / 模型 / 降级", "#2F8F6B")
    note(y_cite + 10, y_cite + bh + gap + bh - 10, "Citations｜结果证据", "文件 · 页码 · 章节 · 有效性", ACCENT)

    # ── 右侧：两次 Run 的 Diff ──
    d.text((1060, 56), "两次 Run：Run Diff", font=F_TITLE, fill=TEXT)
    d.text((1060, 100), "同一任务，换一份配置，差在哪里", font=F_BODY, fill=MUTED)

    box(d, 1060, 148, 330, 118, fill=ACCENT_SOFT, outline=ACCENT)
    center(d, 1225, 186, "Run A", F_BOX, TEXT)
    center(d, 1225, 222, "Spec A 快照", F_BODY, MUTED)

    box(d, 1420, 148, 330, 118, fill=ACCENT_SOFT, outline=ACCENT)
    center(d, 1585, 186, "Run B", F_BOX, TEXT)
    center(d, 1585, 222, "Spec B 快照", F_BODY, MUTED)

    d.line([(1225, 268), (1225, 316)], fill=ARROW, width=3)
    d.line([(1585, 268), (1585, 316)], fill=ARROW, width=3)
    d.line([(1225, 316), (1585, 316)], fill=ARROW, width=3)
    arrow(d, 1405, 316, 1405, 344)

    box(d, 1060, 352, 690, 470)
    d.text((1090, 384), "Run Diff（以 spec 为自变量）", font=F_LABEL, fill=TEXT)

    pills = ["spec", "context", "retrieval", "tools", "citations", "cost"]
    pw, ph, px, py = 300, 58, 1090, 432
    for i, name in enumerate(pills):
        col, row = i % 2, i // 2
        x = px + col * (pw + 30)
        y = py + row * (ph + 22)
        d.rounded_rectangle([x, y, x + pw, y + ph], radius=10, fill=BG, outline=BORDER, width=2)
        center(d, x + pw // 2, y + ph // 2, name, F_BODY, TEXT)

    notes = [
        "· task_hash 不同 → comparable=false，只作参照",
        "· 只比真实记录到的字段，缺失显示「未记录」",
        "· 数值给 A / B / Δ，估算成本标 estimated",
    ]
    for i, line in enumerate(notes):
        d.text((1090, 640 + i * 34), line, font=F_SMALL, fill=MUTED)

    # ── 页脚 ──
    d.line([(64, 1000), (1736, 1000)], fill=BORDER, width=2)
    d.text(
        (64, 1024),
        "一次 Run = 问题 + 生效配置 + 轨迹 + 引用 + 结果 + 成本；Diff 比较的是两次 Spec 引发的差异。",
        font=F_BODY,
        fill=MUTED,
    )

    img.save(path, "PNG")


if __name__ == "__main__":
    make("docs/lab/diagrams/run-evidence-chain.png")
