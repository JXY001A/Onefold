#!/usr/bin/env python3
"""UI 原语审计（P0.5 防遗漏闸门）。

规则：`frontend/src/components/ui/` 是唯一出口；其余源码中不得散写原生控件
（input / select / textarea / dialog、手写 role="switch" / role="tablist"）。
确有例外时登记到 ALLOWED_FILES 并写明原因——不允许静默放行。

用法：
    python3 scripts/check_ui_primitives.py          # 审计，存在违规时退出码 1
    python3 scripts/check_ui_primitives.py --list   # 仅列出违规（基线对账）
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "frontend" / "src"

# 唯一出口目录：ui/ 内部允许使用原生标签（封装所在处）
ALLOWED_PREFIXES = ("components/ui/",)

# 逐文件例外：路径（相对 frontend/src）-> 原因。新增例外必须写清理由。
ALLOWED_FILES: dict[str, str] = {}

RULES: list[tuple[str, re.Pattern[str], str]] = [
    ("input", re.compile(r"<input\b"), "原生 input：用 ui/form 的 TextInput 或 ui 专用件"),
    ("select", re.compile(r"<select\b"), "原生 select：用 ui/SelectField"),
    ("textarea", re.compile(r"<textarea\b"), "原生 textarea：用 ui/form 的 Textarea（或后续 bare 变体）"),
    ("dialog", re.compile(r"<dialog\b"), "原生 dialog：用 Radix Dialog / AlertDialog"),
    ("switch", re.compile(r'role="switch"'), "手写开关：用 ui/Switch（Radix Switch）"),
    ("tablist", re.compile(r'role="tablist"'), "手写 tablist：用 kit.Tabs（Radix Tabs）或 role=group + aria-pressed"),
    ("h-dialog", re.compile(r'role="dialog"|aria-modal='), "手写弹层语义：用 Radix Dialog / AlertDialog"),
    ("h-menu", re.compile(r'role="menu(new)?"|role="menuitem"'), "手写菜单：用 Radix DropdownMenu"),
    ("h-listbox", re.compile(r'role="listbox"|role="option"'), "手写列表框：用 Radix Select 或 ui 专用件"),
]


def iter_sources():
    for path in sorted(SRC.rglob("*")):
        if path.suffix not in {".tsx", ".ts"}:
            continue
        rel = path.relative_to(SRC).as_posix()
        if rel.startswith(ALLOWED_PREFIXES):
            continue
        if rel in ALLOWED_FILES:
            continue
        yield path, rel


def main() -> int:
    only_list = "--list" in sys.argv
    violations: list[tuple[str, int, str, str]] = []

    for path, rel in iter_sources():
        lines = path.read_text(encoding="utf-8").splitlines()
        for lineno, line in enumerate(lines, start=1):
            for _name, pattern, _hint in RULES:
                if pattern.search(line):
                    violations.append((rel, lineno, line.strip()[:110], _hint))

    if not violations:
        print("✅ UI 原语审计通过：ui/ 之外没有散写的原生控件。")
        return 0

    by_file: dict[str, int] = {}
    for rel, _lineno, _snippet, _hint in violations:
        by_file[rel] = by_file.get(rel, 0) + 1

    print(f"❌ UI 原语审计：发现 {len(violations)} 处散写控件（{len(by_file)} 个文件）\n")
    for rel, lineno, snippet, hint in violations:
        print(f"  {rel}:{lineno}  {snippet}")
        print(f"      → {hint}")
    print("\n按文件汇总：")
    for rel, count in by_file.items():
        print(f"  {count:>2}  {rel}")
    if only_list:
        print("\n（--list 模式：退出码 0，仅供基线对账）")
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
