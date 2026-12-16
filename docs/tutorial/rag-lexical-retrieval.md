# RAG 词法检索原理：lexical_candidates 全链路

> 代码位置：`backend/app/rag/`（`query.py` / `chunk.py` / `tokenizer.py` / `rrf.py` / `retrieve.py`）
> 一句话：把「文档」编译成词元表（tsvector），把「问题」编译成词元布尔树（tsquery），
> 用 `@@` 做精确匹配，用 `ts_rank_cd` 按词间距离排序，再交给 RRF / rerank 收尾。

## 0. 全链路总览

```
入库（worker）                                      查询（chat 请求内）
────────────────────────                          ─────────────────────────
parse 解析出 block                                  用户问题
  │                                                   │
  ▼                                                   ▼
chunk_blocks 切 parent/child                     tokenize (jieba 搜索模式)
  │                                                   │
  ▼                                                   ▼
_search_text: jieba 切词 + 标题重复写入           websearch_to_tsquery('simple', ...)
  │  "长期 目标 我 希望 ..."                          │  '记忆' & '系统'（空格 = AND）
  ▼                                                   ▼
chunks.search_text 落库                          to_tsvector('simple', search_text)
  │                                                   │
  ▼                                                   ▼
GIN 表达式索引                                    @@ 布尔匹配 + ts_rank_cd 打分
ix_chunks_search_tsv                                    │
                                                        ▼
                                              lexical_candidates 返回 top-100
                                                        │
                                     与向量通道 RRF 融合（保持 ts_rank_cd 名次）
                                                        │
                                     rerank（阈值 0.35）→ 回填 parent 块注入上下文
```

两条链路的交汇点只有一个：**词元（lexeme）**。入库时文本被切好的词，和查询时问题切出的词，
必须落在同一个词典与切词规则上，否则永远匹配不到——这是整篇文档最重要的一句话。

## 1. 入库侧：search_text 是怎么来的

### 1.1 只有 child 块参与检索

`chunk_blocks`（`chunk.py:69`）把文档切成两层：

- **parent 块**：给模型当上下文（整段，语义完整）；
- **child 块**：负责检索（更小，命中率高）；`search_text` **只给 child 生成**（parent 为空串）。

所以 `lexical_candidates` 的 `WHERE Chunk.kind == "child"` 是设计使然，不是过滤巧合。

### 1.2 `_search_text`：标题重复写入 + jieba 搜索模式切词

```python
# chunk.py:63
def _search_text(heading_path: str, text: str) -> str:
    # 标题重复写入，提升章节词在 tsvector 中的位置权重
    source = f"{heading_path}\n{text}" if heading_path else text
    return " ".join(tokenize(source))
```

两个设计点：

1. **标题重复写入**：正文里可能不再出现「职业规划」四个字，但章节标题里有；
   拼进 `source` 后，标题词在 tsvector 里位置更靠前、出现次数更多，
   搜「职业规划」时这一段更容易被召回。
2. **`cut_for_search` 搜索模式**：比精确模式切得更细（长词会再拆出子词），
   提高召回率；输出用空格拼接，得到 PostgreSQL 可直接按空白切词的文本。

示例（切词结果为示意，实际以 jieba 输出为准）：

```
章节标题: "长期目标"
原文:     "我希望五年内成为资深后端工程师，持续投入记忆系统的研究。"

search_text ≈ "长期 目标 我 希望 五 年 内 成为 资深 后端 工程师 持续 投入 记忆 系统 的 研究"
```

### 1.3 落库与索引

- `indexer.py:56`：`search_text=spec.search_text or None` 写入 `chunks.search_text`；
- 迁移 `8f2c1d4e5a6b` 建了**表达式 GIN 索引**，与查询侧表达式完全一致：

```sql
CREATE INDEX ix_chunks_search_tsv ON chunks
USING gin (to_tsvector('simple', coalesce(search_text, '')))
```

表达式索引能命中的前提是查询里写的表达式和索引定义**逐字一致**——`query.py:64`
的 `to_tsvector('simple', coalesce(Chunk.search_text, ''))` 正是为此对齐的。
有索引时 `@@` 先走倒排拿候选行，短语/权重等无法由索引判定的部分再回表 recheck。

## 2. 查询侧：四件套各司其职

`lexical_candidates`（`query.py:44`）核心只有四行：

```python
tsv = func.to_tsvector("simple", func.coalesce(Chunk.search_text, ""))  # 文档侧词元表
tsq = func.websearch_to_tsquery("simple", ts_query)                     # 查询侧布尔树
rank = func.ts_rank_cd(tsv, tsq)                                        # 邻近度打分
... WHERE tsv.op("@@")(tsq)                                             # 匹配筛选
```

### 2.1 tsvector：文档的「词元-位置表」

`to_tsvector` 把文本编译成结构化词元表，不是原文、也不是 embedding 向量：

```sql
SELECT to_tsvector('simple', '记忆 系统 与 长期 记忆');
-- '与':3 '系统':2 '记忆':1,5 '长期':4
```

| 元素 | 含义 |
|---|---|
| `'记忆':1,5` | 词元「记忆」出现在第 1、5 个 token 位置（同词合并，升序） |
| 排列 | 按词元字典序，便于二分查找与布尔求值 |
| 权重 | 默认 A 不显示；`setweight(...,'B')` 后显示 `:1B`，参与加权排序 |

内部是二进制结构：排好序的 WordEntry 数组 + 每个词元的位置数组（差值压缩），整体上限 1MB。

### 2.2 tsquery：问题的「词元布尔树」

`websearch_to_tsquery` 按网页搜索方言解析，再走与 `to_tsvector` **相同**的
parser + dictionary（`simple`：只转小写，不做词干化/停用词）归一化成词元，组装成树：

```sql
websearch_to_tsquery('simple', '记忆 系统')     →  '记忆' & '系统'     -- 空格 = AND
websearch_to_tsquery('simple', '记忆 or 系统')  →  '记忆' | '系统'
websearch_to_tsquery('simple', '记忆 -系统')    →  '记忆' & !'系统'
websearch_to_tsquery('simple', '"记忆 系统"')   →  '记忆' <-> '系统'   -- 短语，相邻且有序
```

本项目 `ts_query = " ".join(tokenize(query))`，所以生成的永远是**全词 AND**：
问题里每个词元都必须在文档里出现，召回才成立。

### 2.3 `@@`：最底层的匹配求值

`tsv @@ tsq` 在文档的有序词元数组上对查询树做深度优先求值：

| 节点 | 算法 |
|---|---|
| 叶子词元 | 在 WordEntry 数组里**二分查找**；存在 → true |
| `&` / `|` | 布尔求值，短路 |
| `!` | 文档中不含该词 |
| `<->` / `<N>` | 用位置数组做**偏移匹配**：存在 p，左边在 p、右边在 p+N |

用上一节的 tsvector 演示：

```
tsv = '与':3 '系统':2 '记忆':1,5 '长期':4

'长期' & '记忆'   → 4 存在、1/5 存在            → true（不要求相邻）
'系统' <-> '长期' → 2+1=3 是「与」不是「长期」  → false
'系统' <2> '长期' → 2+2=4 是「长期」            → true
```

### 2.4 `ts_rank_cd`：按「词靠多近」打分

`cd` = cover density：找能同时覆盖所有查询词元的**最短位置窗口**，窗口越短分越高。

```
查询: '记忆' & '系统'

chunk A: "…记忆系统的研究…"      窗口 [记忆,系统] 长度 2   → 密度高
chunk B: "…记忆…（相隔 200 词）…系统…"  窗口很长          → 密度低
```

两个 chunk 的 `@@` 都是 true，但 A 的分数显著更高——「碰巧都提到」被惩罚。
`rank` 只用于本通道内 `ORDER BY rank DESC` 取 top-K；通道间融合交给 RRF，
RRF 只看名次、不看分数绝对值，所以打分公式的细微差异不影响最终结果。

## 3. 从 SQL 到候选：过滤与截断

```python
# query.py:84 起
.where(
    scope_filter(owner_key, conversation_id),  # 可见性：ready + 知识库归属 + temp 按会话
    Chunk.kind == "child",                     # 只有 child 参与检索
    tsv.op("@@")(tsq),                         # 词元匹配
)
.order_by(rank.desc())
.limit(limit)                                  # 默认 settings.rag_lexical_candidates = 100
```

`scope_filter`（`query.py:29`）保证检索不越权：

- `Document.status == "ready"`：解析未完成的文档不参与；
- `visible_kb_condition`：public 全员可读，personal 按 `owner_key`，temp 再按会话；
- 访客是否可读公共库由 `public_kb_guest_read` 控制。

每行返回 `Candidate`（块 id、parent_id、文本、文件名、页码、heading 路径、scope、score=rank）。

## 4. 候选之后：RRF → rerank → parent 展开

`lexical_candidates` 只负责**召回并按 `ts_rank_cd` 排序**，融合和取舍在 `retrieve.py`：

1. **双通道 RRF 融合**（`rrf_fuse`，`rrf.py:4`）：词法名次与向量名次各贡献 `1/(k+rank)`，
   `k = rag_rrf_k = 60`；同一路里重复 id 只算一次，防止刷分。词法名次直接沿用 SQL
   `ts_rank_cd` 的排序，不再做本地 BM25 重排。
2. **可选 rerank**（`rerank.py`）：只对融合后的前 20 条做，分数低于
   `rag_rerank_min_score = 0.35` 的直接丢弃；rerank 失败/未启用则保持 RRF 顺序。
3. **parent 展开**（`load_parents` + `_expand`）：命中 child 后取回它所属的 parent 文本
   注入上下文，同一 parent 只保留一次，最终注入 `rag_top_k = 5` 个父块。

> 为什么不做 BM25 重排：`websearch_to_tsquery` 默认 AND，进入候选的 chunk 都包含全部查询词，
> 此时 BM25 的 `df ≈ N`，IDF 基本恒定或为负，只剩 TF/长度归一化；实测在 60 条查询上额外
> BM25 重排会让 Hit@1 从 40 降到 32、MRR 从 0.82 降到 0.71。直接使用 `ts_rank_cd` 名次更稳，
> 也更省一次 Python 分词/构图开销。若未来改为 OR 宽召回，再考虑基于全局统计的 BM25。

## 5. 配置一览（config.py）

| 配置 | 默认值 | 含义 |
|---|---|---|
| `rag_lexical_candidates` | 100 | 词法通道召回数（`LIMIT`） |
| `rag_vector_top` | 50 | 向量通道召回数 |
| `rag_vector_max_distance` | 0.60 | 向量距离上限（粗筛） |
| `rag_rrf_k` | 60 | RRF 平滑参数 |
| `rag_rerank_min_score` | 0.35 | rerank 最终阈值 |
| `rag_top_k` | 5 | 最终注入的父块数 |

## 6. 局限与设计取舍

| 取舍 | 说明 |
|---|---|
| 词元必须完全相等 | 「咖啡」不命中「咖啡因」；「Running」不命中「run」（simple 无词干化） |
| 同义词/错别字盲区 | 「喜爱」≠「喜欢」，靠向量通道与 rerank 补召回 |
| 全词 AND 较严格 | jieba 切出 5 个词，缺 1 个就整条不命中；靠扩大召回上限 + 向量通道兜底 |
| 分词一致性是硬前提 | 入库与查询必须同一套 `cut_for_search` + `simple` 词典，否则「精确地漏掉」 |
| parent 不建索引 | parent 只在 child 命中后回填，不参与匹配 |
| 失败必须降级 | 检索异常返回空列表、embedding 失败只用词法、rerank 失败保持 RRF 顺序 |
