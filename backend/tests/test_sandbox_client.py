"""沙箱内部 HTTP 客户端：必须绕过系统/环境代理直连 runner。"""

import pytest

from app.services.sandbox import client as sandbox_client


class _Response:
    status_code = 200

    def json(self):
        return {"ok": True}


class _Client:
    def __init__(self, **kwargs):
        self.kwargs = kwargs

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return None

    async def post(self, *_args, **_kwargs):
        return _Response()


@pytest.mark.asyncio
async def test_sandbox_client_disables_proxy(monkeypatch):
    captured: dict = {}

    def factory(**kwargs):
        captured.update(kwargs)
        return _Client(**kwargs)

    monkeypatch.setattr(sandbox_client.httpx, "AsyncClient", factory)
    result = await sandbox_client.execute({"timeout_s": 5})
    assert result == {"ok": True}
    assert captured["trust_env"] is False
