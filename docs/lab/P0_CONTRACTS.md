# P0 契约冻结清单（v8）

- 版本：P0 ｜ 日期：2026-11-29 ｜ 状态：已冻结，按此实施。
- 边界：本文只冻结契约与 P1 改动清单，不改业务代码；P1 的实现必须逐项对应本文，不临时扩范围。

## 1. 已定产品决策
| 维度 | 决策 |
|---|---|
| 注册 | 保持开放；同一 IP 每日最多 3 个新账号；新账号首 24 小时最多 15 轮 |
| 额度 | guest 累计 20 轮；member 300 轮/日；全站 300 轮/日（全站先触发；member 上限保留为个人天花板） |
| 游客文档 | 2 篇/日、总量 10、单文件 ≤8MB；同 IP 6 篇/日 |
| 预设 | `default` → member/admin/superadmin；`demo` → guest；`experiment` → 仅评测/A-B，服务端解析，客户端不可选 |
| 可见性 | member 看自己的摘要+时间线，不看工具参数原文；admin 看自己的完整详情；superadmin 全部；guest 只看静态 Demo |
| 覆盖率 | P3 只显示引用条数/有效无效/来源数；覆盖率 P4 人工标注 |
| Trace | 保留 90 天；每 Run ≤50 行；`meta_json` ≤4KB；清理本期手动 |
| 错误码 | HTTP 403/429 的 `detail` 保持中文字符串，机器码放 `X-Onefold-Code` 响应头；SSE `error.code` 不变 |

## 2. RunSpec v1
```json
{
  "version": 1,
  "model": "deepseek-flash",
  "temperature": 0.7,
  "system_prompt_id": "default",
  "system_prompt_version": 1,
  "system_prompt_hash": "sha256:...",
  "tools": ["web_search", "fetch_url"],
  "retrieval": {"enabled": true, "top_k": 5, "rerank": false},
  "history": {"enabled": true, "turns": 40},
  "memory": {"enabled": true},
  "budgets": {"history": 8000, "rag": 4000, "memory": 1000, "tool_result": 6000, "full_runs": 2},
  "max_steps": 10,
  "tool_mode": "live",
  "excluded": [{"item": "fetch_url", "reason": "guest_demo"}]
}
```

- `spec_preset` 单独存列，不塞进 JSON；`spec_json` 是本轮实际生效值，不是用户请求值。
- P1 生效范围：model、temperature、tools、max_steps、history 开关与轮数、retrieval 开关与 top_k、memory 开关。token 预算先记录，P2 测量 trace 后再强制。
- `system_prompt_hash` 来自当前 `SYSTEM_PROMPT`；prompt 正文不入库。
- 旧 Run `spec_json IS NULL`，读取显示“早期运行未记录”。

## 3. task_hash
```text
normalized = NFKC(question).strip()，连续空白折叠为一个空格；不改大小写
task_set_version: 聊天="chat-v1"，评测=任务集版本
task_hash = sha256(normalized + "\n" + task_set_version).hexdigest()
```

- 不含 conversation_id、历史、时间、模型。
- 在创建 run 前计算并落库；不可变。
- `GET /api/lab/runs?task_hash=` 用于查同一任务历史；P3 才实现。

## 4. citation 事件
```json
{
  "items": [
    {
      "id": "c1",
      "kind": "document",
      "document_id": "...",
      "chunk_id": "...",
      "filename": "...",
      "page": 3,
      "heading_path": "...",
      "snippet": "≤200 字",
      "valid": true
    }
  ]
}
```

- `kind ∈ document|web|memory`；`web` 用 `url`，`memory` 暂不启用。
- 有引用时在 `done` 前发一次；无引用不发。无效编号 `valid=false`，不改写正文。
- `messages.citations_json` 是自包含快照，不 join `documents`/`chunks`；文档硬删后仍能显示“原文已删除”。

## 5. Run Diff API
```text
GET /api/lab/runs?task_hash=&limit=
GET /api/lab/runs/{id}
GET /api/lab/runs/{id}/trace
GET /api/lab/runs/diff?left=&right=
```

```json
{
  "comparable": true,
  "task_hash": "...",
  "controls": {"history": "fresh", "memory": "off", "corpus": "fixed"},
  "confounders": [],
  "left": {"run_id": "...", "spec": {}, "summary": {}},
  "right": {"run_id": "...", "spec": {}, "summary": {}},
  "sections": [
    {"section": "spec", "items": [{"key": "max_steps", "left": 10, "right": 3, "delta": -7, "status": "changed", "detail": null}]}
  ]
}
```

- `section ∈ meta/spec/context/retrieval/tools/citations/outcome/cost`。
- item 统一为 `{key,left,right,delta,status,detail}`；未记录用 `null` + `status="missing"`。
- `comparable` 只看 `task_hash` 是否相同；`confounders` 非空时 UI 必须显示警告。
- P3 的 `citations` 只放条数/有效无效/来源数，不放覆盖率。

## 6. Trace 记录
| 字段 | 说明 |
|---|---|
| run_id / step / kind / name | kind ∈ context/retrieval/model/tool/citation/fallback |
| started_at / elapsed_ms | 时间线排序 |
| tokens_in / tokens_out / cost | 模型步与总成本 |
| error / visibility / meta_json | 错误、可见性、结构化摘要 |

- 不存 system prompt 全文、网页正文、用户记忆正文、工具结果全文。
- 写入失败只记日志，不影响聊天；运行中不轮询，继续用 `tool_call` / `tool_result` SSE。
- 清理：`python -m app.tools.cleanup_traces --days 90`，不新增定时 worker。

## 7. P0 评测问题草案（P4 扩成 10 个任务）
1. 该查资料时，是否触发检索或搜索？
2. 不该查时，是否克制、不滥用工具？
3. 结论是否有可验证来源？
4. 是否用到个人背景/记忆，且未越界？
5. RAG/rerank/工具失败时，是否仍能回答并说明降级？

每题在 P4 落成确定性断言：`contains / not_contains / regex / max_steps / used_tools / min_citations / latency_max_ms`。

## 8. P1 文件级改动清单
| 文件 | 改动 | 关联测试 |
|---|---|---|
| `backend/app/config.py` | 加 `trust_proxy_headers`、`member_daily_rounds`、`global_daily_rounds`、`guest_docs_per_day`、`guest_docs_ip_per_day`、`guest_max_upload_mb`、`register_ip_daily`、`member_first_day_rounds`；废弃未使用的 `user_messages_per_day` | 配置单测 |
| `backend/app/models/account.py` | `User.created_ip` | 注册限流 |
| `backend/app/models/chat.py` | `Run.owner_key/task_hash/spec_preset/spec_json/pricing_version` | 迁移/快照 |
| `backend/app/models/document.py` | `Document.source_ip` | 游客上传 |
| `backend/migrations/versions/<rev1>_run_contract.py` | 加列、索引；从 conversations 回填 `runs.owner_key`；旧行 null 可读 | `alembic upgrade head` |
| `backend/app/capabilities.py` | 新建：`ADMIN_ACCESS`、`LAB_VIEW_OWN`、`LAB_VIEW_ALL`、`SPEC_EDIT`；`has/require` | `test_capabilities.py` |
| `backend/app/services/quota.py` | `day_start_utc`、`rounds_today`、`global_rounds_today`、`docs_today`、`docs_today_by_ip`；保留 `rounds_used` | `test_chat_quota.py`、`test_guest_docs.py` |
| `backend/app/services/auth_session.py` | `client_ip` 支持 `X-Real-IP`；`user_payload` 增加 capabilities；保留 guest 配额 | `test_proxy_ip.py` |
| `backend/app/services/task_hash.py` | 新建规范化与哈希函数 | `test_task_hash.py` |
| `backend/app/services/run_store.py` | `create_run` 接收 owner_key/task_hash/spec_preset/spec_json | `test_spec_snapshot.py` |
| `backend/app/api/deps.py` | `Principal` 增加 `created_at`，供首日额度 | `test_roles.py` |
| `backend/app/api/chat.py` | 配额移入身份锁；member 日限/首日限/全站 fuse；解析 spec 与 task_hash；建 run 落快照 | `test_chat_quota.py`、`test_guest_auth.py` |
| `backend/app/api/documents.py` | 取真实 IP；游客大小/日限/IP 限；写 `source_ip` | `test_guest_docs.py` |
| `backend/app/api/auth.py` | 注册 IP 日限；`/me` 返回 capabilities | `test_registration_limit.py` |
| `backend/app/api/admin.py`、`knowledge.py` | 把 `require_role` 替换为 capability 依赖，语义不变 | `test_capabilities.py` |
| `backend/app/agent/spec.py` | 新建：预设、角色映射、解析、哈希、excluded | `test_spec_snapshot.py` |
| `backend/app/agent/tools.py` | 加 `specs_for(names)`；`available()` 保留兼容 | `test_spec_snapshot.py` |
| `backend/app/agent/context.py` | `build_messages` 接受 history 轮数；预算只记录不强制 | `test_history_compression.py` |
| `backend/app/agent/runtime.py` | 只消费 spec；tools/max_steps/history/retrieval/memory 开关生效；model/temperature 下传 | 现有对话回归 |
| `backend/app/services/llm.py` | `stream_with_tools` 接受 model/temperature | 现有对话回归 |
| `Caddyfile` | `reverse_proxy app:8000` 加 `header_up X-Real-IP {remote_host}` | 部署后 curl |
| `.env.example`、`server.env.example` | 同步新增配置；生产设 `TRUST_PROXY_HEADERS=true` | 配置检查 |

## 9. P1 验收
```bash
cd backend
alembic upgrade head && alembic current
python -m pytest tests -q
cd ../frontend
npx tsc --noEmit && npm run build
```

手工验收：
- member 第 301 轮返回 403，`X-Onefold-Code=member_daily_quota`（测试时临时调高全站上限）；生产全站 300 会先触发。
- 游客清 Cookie 后第 7 篇仍被 IP 限挡住；第 3 篇被账号日限挡住。
- 同一 IP 第 4 个注册被拒；新账号首日第 16 轮被拒。
- 新 Run 能读出 `spec_json/spec_preset/task_hash/owner_key`；旧 Run 不报错。
- 伪造 `X-Real-IP` 且 `TRUST_PROXY_HEADERS=false` 时，不采用该头。

## 10. 风险与回滚
- 迁移只加列/索引，可 `alembic downgrade -1`；先备份再上生产。
- `runs.owner_key` 回填失败的旧行保持 NULL，查询必须降级，不得因此 500。
- 全站日限存在少量并发超发（≤并发数），接受；不做跨请求锁。
- 历史 visits/email IP 已记错，不回溯；只保证新数据正确。
- P1 不交付 trace/引用/Diff；这些属于 P2/P3，不得提前混入。

## 11. 已确认
1. 注册开放；IP 3 个/日；首日 15 轮；member 300 轮/日；全站 300 轮/日。
2. P1 新增 `users.created_ip`。
3. 错误码走 `X-Onefold-Code` 响应头，不改 `lib/http.ts`。

下一步：按 §8 顺序实施 P1；先 config/models/migration，再配额与快照，最后路由与测试。
