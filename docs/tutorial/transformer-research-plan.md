# 模型内部机制研究方案（可行性评估版）

> 目标：研究清楚语言模型从**输入文本**到**吐出输出**的完整处理过程——不只是看懂公式，
> 而是能在真实模型上观察、复现、干预每一步。
>
> 本文档给出研究地图、三线方案、8 周里程碑、资源评估与风险清单，供评估可行性。
> 前置阅读：`docs/tutorial/transformer-attention-walkthrough.md`（单层前向计算的数值演示）。

## 0. "完整过程"地图与现状盘点

```
文本
 ① tokenizer：切词/子词 → token id（BPE 词表）
 ② embedding 查表：id → d 维向量（+ 位置编码 RoPE/绝对位置）
 ③ 多层堆叠：注意力（多头、KV cache）+ FFN + 残差 LN
 ④ 输出头：h → logits（词表大小）
 ⑤ 解码：贪心 / 温度采样 / beam → 下一个 token
 ⑥ 循环 ④⑤ 直到结束符 → detokenize 回文本
 ⑦（embedding 场景）：池化 + 归一化 → 一个句向量
```

| 环节 | 当前掌握度 | 说明 |
|---|---|---|
| ③ 单层内部 | **已吃透**（手算过一遍） | 注意力打分/softmax/聚合/残差 LN/FFN |
| ① tokenizer | 空白 | 词表怎么来、子词如何切 |
| ② embedding + 位置编码 | 知道概念 | 未实现过、未观察过 |
| ③ 多层 + KV cache | 知道概念 | 未实现、未观察过 |
| ④ 输出头 | 数值演示过 | 未接触真实模型的 logits |
| ⑤ 解码策略 | 空白 | 采样参数没调过 |
| ⑥ 自回归循环 | 空白 | 没写过 generate |
| ⑦ 池化句向量 | 数值演示过 | 没在真实 embedding 模型上验证过 |

结论：**前向单层 ≈ 全流程的 1/8**，研究方案围绕补齐其余 7 块设计。

## 1. 方案总览：一条主线 + 两条支线

| 线 | 做什么 | 解决什么 | 周期 |
|---|---|---|---|
| **主线** | 从零复现 tiny GPT（nanoGPT 路线） | 打通 ①-⑥ 完整闭环，亲手写每个形状变换 | 4 周 |
| **支线 A** | TransformerLens 探针实验 | 在真实模型（GPT-2）上观察内部激活、验证行为 | 3 周（与主线并行） |
| **支线 B** | bge-m3 池化与相似度实验 | 承接项目兴趣：embedding 如何从隐状态得到句向量 | 1 周 |

三条线共享同一套前置知识（PyTorch 张量操作），可以穿插推进。

## 2. 主线：从零复现 tiny GPT

### 2.1 为什么选这条路

- **nanoGPT**（Karpathy）代码量小（几百行），训练 + 推理完整闭环；
- 字符级建模让词表只剩几十个字符，**把复杂度从 tokenizer 挪走**，专注模型本体；
- 单卡甚至 CPU 可跑，10 分钟见效果。

### 2.2 分步任务

**Step 1：跑通原版（1 周）**

- 准备 Shakespeare 小语料（约 1MB），字符级词表；
- 4 层、4 头、$d_{\text{model}}=128$ 的 tiny 配置，训练 10 分钟；
- 观察：loss 从约 4.2 降到约 1.5，采样输出从乱码变成"像英语"。

**Step 2：手写 forward（1 周）**

不看源码，自己实现：

$$
\text{logits} = W_{\text{out}}\big(\text{LN}(\text{FFN}(\text{LN}(\text{Attn}(x))))\big) \quad (\times N \text{ 层})
$$

每写一行打印形状，最终画出完整形状流转图：

```
[batch, seq]          token id
→ [batch, seq, d]     embedding
→ [batch, seq, d]     × N 层（注意力内部 [b, 头, seq, seq]）
→ [batch, seq, vocab] logits
→ [batch, seq]        采样出的 id
```

**Step 3：加 BPE tokenizer（0.5 周）**

字符级换成 `tiktoken`（GPT-2 词表），对比：词表变大（50257）、序列变短、loss 变化。

**Step 4：位置编码（0.5 周）**

实现两版：绝对位置（学习式）与 RoPE（旋转式），做消融对比——去掉位置编码后模型还能不能区分词序。

**Step 5：自写 generate（1 周）**

实现 prefill + KV cache + 温度采样：

```python
def generate(model, prompt_ids, max_new=50, temperature=0.8):
    # prefill：整段 prompt 一次前向，缓存每层 K/V
    # decode：每次只喂 1 个新 token，复用 cache
    # 采样：logits / temperature → softmax → multinomial
    ...
```

验收：输出连贯文本，且生成速度比"每步重算全序列"快一个量级（KV cache 的意义）。

### 2.3 主线验收标准

- [ ] 能徒手画出从字符串到 logits 的完整形状流转图；
- [ ] 能解释 loss.backward() 之后每个参数收到什么梯度（至少概念上）；
- [ ] 自写 generate 与 HuggingFace 的 greedy 解码结果一致；
- [ ] 能说出去掉 KV cache 后复杂度从 $O(n)$ 恶化到 $O(n^2)$ 的原因。

## 3. 支线 A：TransformerLens 探针实验

### 3.1 为什么需要

主线是"自己造"，支线是"解剖别人的"——GPT-2 small（124M）结构完整、社区工具成熟，适合观察真实训练出来的模型行为。

### 3.2 三个核心实验

**实验 1：注意力矩阵可视化**

```python
from transformer_lens import HookedTransformer
model = HookedTransformer.from_pretrained("gpt2")
_, cache = model.run_with_cache("The cat sat on the")

attn = cache["blocks.0.attn.hook_pattern"]   # [头, 位置, 位置]
# 问题：哪些头在关注"前一个词"？哪些头关注句首？
```

**实验 2：Logit lens——预测如何逐层收敛**

把每一层的隐状态直接乘输出矩阵投影到词表，看同一位置的"预测分布"从第 0 层到最后一层如何演变：

$$
\text{logits}^{(\ell)} = h^{(\ell)} W_{\text{out}}
$$

观察现象：前几层预测杂乱，中后层突然收敛到正确答案（"事实在某一层被决定"）。

**实验 3：消融实验（ablation）**

删掉某个注意力头或替换某个激活，测量输出概率变化：

$$
\Delta = \big| P(\text{目标词}) - P_{\text{消融后}}(\text{目标词}) \big|
$$

变化大 → 该组件负责这个行为；变化小 → 冗余。

### 3.3 支线 A 验收标准

- [ ] 找到至少一个"关注前一个词"的注意力头，并截图；
- [ ] 用 logit lens 找出模型"知道"答案的层数区间；
- [ ] 完成一次消融实验，量化某个头的作用。

## 4. 支线 B：embedding 侧验证（bge-m3）

承接项目 RAG 语境，验证"句向量如何从隐状态得到"：

1. `output_hidden_states=True` 导出 `bge-m3` 每层隐状态；
2. 对比两种池化：CLS 位 vs mean pooling，看相似度矩阵差异；
3. 同一个词在不同句子中（"苹果手机" vs "吃苹果"），观察其上下文向量的余弦变化；
4. 用项目文档片段构造 5-10 对查询/文档，验证"语义近 → 余弦高"是否成立，并与 `cosine_distance` 阈值 0.60 对照。

验收标准：

- [ ] 能解释 bge-m3 输出向量是"哪一层、哪种池化"的产物；
- [ ] 观察到至少一组"词义被上下文改变"的数值证据。

## 5. 8 周里程碑

| 周 | 主线 | 支线 | 周验收物 |
|---|---|---|---|
| 1 | nanoGPT 跑通 tiny 配置 | — | loss 曲线 + 采样文本 |
| 2 | 手写 forward + 形状图 | — | 形状流转图 |
| 3 | BPE tokenizer 替换 | 实验 1：注意力可视化 | 头功能截图 |
| 4 | 位置编码两版 + 消融 | 实验 2：logit lens | 层收敛曲线 |
| 5 | 自写 generate + KV cache | 实验 3：消融实验 | 推理引擎 + Δ 表 |
| 6 | 专题深挖（见 §7） | — | 研究笔记 |
| 7 | — | 支线 B：bge-m3 实验 | 相似度矩阵对比 |
| 8 | 总结：全流程串讲 | — | 一篇完整文档 |

时间预算：**每周 5-8 小时，共约 50 小时**。

## 6. 资源与可行性评估

### 6.1 硬件

| 任务 | 最低要求 | 说明 |
|---|---|---|
| nanoGPT tiny 训练 | CPU 可跑（数小时）或任意 GPU（分钟级） | 4 层 × 128 维，参数量 < 1M |
| GPT-2 small 推理 | CPU 可跑 | 124M 参数，需几 GB 内存 |
| bge-m3 推理 | CPU 可跑（较慢）；GPU 更佳 | 568M 参数，1024 维输出 |

本机（macOS）即可完成全部实验，无需租卡。

### 6.2 前置知识

| 知识 | 要求 | 补齐方式 |
|---|---|---|
| Python | 熟练 | 已具备 |
| PyTorch 张量操作 | 会 reshape/transpose/matmul | 1-2 天练习 |
| 微积分/反向传播 | 概念级（链式法则） | 边写边学 |
| 论文阅读 | 不需要先读 | 跑通再看 |

### 6.3 风险清单

| 风险 | 影响 | 缓解 |
|---|---|---|
| 反向传播卡住 | 主线 Step 2 停滞 | 先用 `torch.autograd` 小实验理解梯度，不手推公式 |
| TransformerLens 版本兼容 | 探针跑不通 | 锁定版本；备用 `output_attentions=True` 原生接口 |
| KV cache 实现混乱 | generate 结果不对 | 先实现"无 cache 版"对齐 greedy 结果，再加 cache 对比速度 |
| 沉迷论文不写代码 | 进度停滞 | 每个概念必须落一个可运行的实验 |
| bge-m3 本地加载内存不足 | 支线 B 受阻 | 用 `device="cpu"` + 半精度或换 `bge-small` 先验证方法 |

## 7. 第六周专题选项（任选其一深挖）

1. **注意力头功能分析**：归纳头（induction heads）、复制头、位置头的识别与验证；
2. **KV cache 优化**：从朴素 cache 到 PagedAttention 的动机与实现对比；
3. **对比学习深入**：InfoNCE 推导、难负样本挖掘、温度系数对检索指标的影响；
4. **位置编码比较**：绝对/RoPE/ALiBi 在长度外推上的差异实验。

## 8. 第一个可立即执行的实验

```python
from transformers import AutoModelForCausalLM, AutoTokenizer

tok = AutoTokenizer.from_pretrained("gpt2")
model = AutoModelForCausalLM.from_pretrained(
    "gpt2", output_attentions=True, output_hidden_states=True
)

inputs = tok("The cat sat on the", return_tensors="pt")
out = model(**inputs)

print(out.attentions[0].shape)      # [1, 12, 5, 5]：batch, 头, 位置, 位置
print(out.hidden_states[-1].shape)  # [1, 5, 768]：最后一层隐状态
print(out.logits.shape)             # [1, 5, 50257]：每个位置的词表打分
print(out.logits[0, -1].topk(5))    # 最后一个位置最可能的 5 个下一词
```

跑完这一步，④（logits）与 ⑤（候选词）的真实数据就都在手里了。

## 9. 避坑清单

1. **别先啃论文**：先跑代码、再看论文，理解效率高一个数量级；
2. **别碰"从头预训练大模型"**：对"理解过程"没有增量，还烧钱；
3. **每个实验只问一个问题**："第 0 层第 3 个头是不是在关注前一个词"——具体问题才有具体答案；
4. **形状优先**：任何 bug 先打印张量形状，Transformer 的 bug 九成是形状错位；
5. **对照组思维**：任何观察都要有"改一个变量"的对照（消融、去位置编码、换池化）。

## 10. 延伸资源

| 资源 | 用途 |
|---|---|
| nanoGPT（Karpathy） | 主线代码底座 |
| TransformerLens 教程 | 支线 A 的 hooks 与探针 |
| Anthropic "Transformer Circuits" 系列 | 注意力头功能的经典分析 |
| HuggingFace `transformers` 文档 | `output_attentions` / `output_hidden_states` 接口 |
| sentence-transformers 文档 | 支线 B 池化与微调 |
| 本文配套：`transformer-attention-walkthrough.md` | 单层计算的数值基准，随时对照 |
