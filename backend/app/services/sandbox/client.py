"""app → sandbox-runner 的内部 HTTP 客户端。"""

from __future__ import annotations

import httpx

from ...config import settings


class SandboxUnavailable(RuntimeError):
    pass


async def execute(payload: dict) -> dict:
    url = settings.sandbox_runner_url
    token = settings.sandbox_runner_token
    if not url and settings.env == "dev":
        # 本地开发默认 runner；生产必须显式配置。
        url = "http://127.0.0.1:8010"
        token = token or "dev-sandbox"
    if not url or not token:
        raise SandboxUnavailable("代码沙箱未配置")
    timeout = max(30, int(payload.get("timeout_s") or settings.sandbox_timeout_s) + 15)
    try:
        # 内部 runner 直连，绕过 HTTP(S)_PROXY，避免本地请求被代理返回 502。
        async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
            res = await client.post(
                f"{url.rstrip('/')}/run",
                json=payload,
                headers={"X-Sandbox-Token": token},
            )
    except httpx.HTTPError as exc:
        raise SandboxUnavailable(f"代码沙箱不可用：{exc}") from exc
    if res.status_code >= 400:
        try:
            detail = res.json().get("detail")
        except Exception:
            detail = res.text[:200]
        raise SandboxUnavailable(str(detail or f"沙箱返回 {res.status_code}"))
    try:
        return res.json()
    except ValueError as exc:
        raise SandboxUnavailable("沙箱返回了非法结果") from exc
