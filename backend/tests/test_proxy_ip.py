"""客户端 IP：只在信任代理时采信 X-Real-IP。"""

from fastapi import Request

from app.config import settings
from app.services.infra.auth_session import client_ip


def _request(header: str | None = None, host: str = "10.0.0.5") -> Request:
    headers = [(b"x-real-ip", header.encode())] if header is not None else []
    return Request({
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": headers,
        "client": (host, 12345),
        "server": ("testserver", 80),
        "scheme": "http",
        "query_string": b"",
    })


def test_proxy_header_ignored_when_trust_disabled(monkeypatch):
    monkeypatch.setattr(settings, "trust_proxy_headers", False)
    assert client_ip(_request("1.2.3.4")) == "10.0.0.5"


def test_proxy_header_used_when_trust_enabled(monkeypatch):
    monkeypatch.setattr(settings, "trust_proxy_headers", True)
    assert client_ip(_request("1.2.3.4")) == "1.2.3.4"


def test_invalid_proxy_header_falls_back(monkeypatch):
    monkeypatch.setattr(settings, "trust_proxy_headers", True)
    assert client_ip(_request("not-an-ip")) == "10.0.0.5"


def test_ipv4_mapped_ipv6_is_normalized(monkeypatch):
    monkeypatch.setattr(settings, "trust_proxy_headers", False)
    assert client_ip(_request(host="::ffff:192.0.2.10")) == "192.0.2.10"
