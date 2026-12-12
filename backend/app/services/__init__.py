"""业务能力层：供 api / agent / workers 复用，不感知 HTTP 与 SSE。

按域分子包：memory（长期记忆）、history（会话历史）、documents（文档与知识库）、
runs（对话运行）、infra（配额/账号/邮件/链路等跨域基础设施）、tools（联网工具）。
memory / history 子包的 __init__.py 就是对外门面，外部只需 import 包名；
根目录只留跨域复用的 llm.py 与 concurrency.py。
"""