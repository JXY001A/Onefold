"""独立 sandbox-runner 进程入口。"""

import os

import uvicorn

uvicorn.run(
    "app.sandbox_runner.server:app",
    host="0.0.0.0",
    port=int(os.environ.get("SANDBOX_PORT", "8010")),
    log_level="info",
)
