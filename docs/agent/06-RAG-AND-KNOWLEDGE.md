# 检索与知识

[目录](00-INDEX.md) · [English](en/06-RAG-AND-KNOWLEDGE.md)

[共享检索模块](../../packages/core/src/agent/rag/README.md)在 TypeScript 中完成来源投影、召回、融合、排序和预算裁剪。宿主注入身份、授权范围、业务数据、存储和可选的向量能力。索引可重建，数据更新仍由各领域服务负责。

## 索引更新和查询路径

```mermaid
flowchart TD
  A[业务记录变更] --> B[更新索引]
  Q[用户查询] --> C[校验检索范围]
  B --> D[范围快照]
  C --> D
  D --> E[BM25 召回候选]
  E -->|有可用向量| V[重排已有候选]
  E -->|仅词法| F[重算词分与置信度]
  V --> F
  F -->|自动注入| G[按分数带入选]
  F -->|主动搜索| H[取前 K 项]
  G --> I[去重并裁剪预算]
  H --> I
  I --> J[复查访问权限]
  J -->|通过| K[返回检索结果]
  J -->|撤权| X[停止并拒绝返回]
```

[写入器](../../packages/core/src/agent/rag/persistent-writer.ts)处理新增、更新与删除标记。[重建任务](../../packages/core/src/agent/rag/rebuild-worker.ts)负责重建投影。排查旧内容时比较源记录版本、投影水位与内存快照，先确认是哪一层过期。

[范围检索](../../packages/core/src/agent/rag/scoped-search.ts)在召回前后核验访问范围。[词法索引](../../packages/core/src/agent/rag/lexical-index.ts)提供 BM25 召回，可结合向量重排。最后由[上下文构建器](../../packages/core/src/agent/rag/context-builder.ts)形成 `knowledge-context`。若命中后仍未进入请求，核对权限变化、排序和剩余预算。

## 来源与权限

| 来源 | 检索时要保留的约束 |
| --- | --- |
| 项目、日历、笔记、定时任务 | 当前 owner、对象存活状态及来源记录的稳定 ID。 |
| 画布 | 画布、画布项和节点的可见范围。 |
| 会话 | 历史范围、角色、群与私聊作用域，区分排序正文和展示所需的相邻内容。 |
| 知识、记忆 | 从宿主授权的文件存储读取，复核来源、范围和删除状态。 |

模型不能通过查询参数指定其他 owner。读取普通文件时仍需通过文件工具及其工作区权限，检索命中不会扩大文件访问范围。

## 从更新到检索

业务来源发生变化后，适配器把可见记录转换为文档。持久投影和按 owner、版本分隔的进程内缓存用于查询。召回结果经筛选、融合、排序后在预算内带来源注入上下文。知识正文和元数据由 [knowledge/](../../packages/core/src/agent/knowledge/) 维护。[记忆与反思](07-MEMORY-AND-REFLECTION.md)有自己的写入与范围约束。

## 一条资料为什么能进入模型请求

检索有三个独立的决定。**召回**决定哪些片段有资格参与比较，**置信度**决定哪些片段入选，**交付**决定有限的上下文先装入哪些内容。排查时先找到片段在哪一步消失。

### 1. 分词和 BM25 召回

[分词器](../../packages/core/src/agent/rag/tokenizer.ts)统一小写，中文交给宿主注入的 Jieba 分词，连续的 ASCII 字母、数字和下划线作为完整词项。为兼容不同写法，还会补充字母与数字之间去掉空格的词项和月份别名，例如“十一月”和 November 可共同命中 `month_11`。

[BM25](../../packages/core/src/agent/rag/ranking/bm25.ts)按倒排表查找命中词项的片段。设索引有 N 个片段，包含词 t 的片段数为 df，词在当前片段出现 f 次，长度为 L，平均长度为 A。每个词贡献如下，求和即为词法分。

$$
IDF(t)=\ln\left(1+\frac{N-df+0.5}{df+0.5}\right)
$$

$$
B(t,d)=IDF(t)\frac{2.2f}{f+1.2(0.25+0.75L/A)}
$$

罕见项目代号通常比通用词更有区分度。若片段长度等于平均长度，同一个词出现一次贡献 1 倍 IDF，出现三次约为 1.57 倍。重复词不会线性放大得分。

### 2. 稀有词重排与向量融合

[非线性重排](../../packages/core/src/agent/rag/ranking/idf-rescore.ts)用已入索引的去重查询词计算平均 IDF。每个词的权重为自身 IDF 除以均值，限制在 0.25 到 4 之间。每项先乘权重、再取 1.5 次方，最后求和得到 `rank_score`。没有可用统计量时使用融合分。

[向量重排](../../packages/core/src/agent/rag/lexical-index.ts)只比较已召回片段。即使另一篇文档语义很接近，没进词法候选池也不会在这里补入。余弦相似度提供向量名次。[RRF](../../packages/core/src/agent/rag/ranking/hybrid.ts)从第 1 名开始计算，缺少向量的片段只计词法项。

$$
RRF=0.45\frac{61}{60+r_{lex}}+0.55\frac{61}{60+r_{vec}}
$$

### 3. 计算 confidence-v4

RRF 使用名次，以下公式使用分值。池内最高 `rank_score` 为正时，用它归一化各片段得到 L。片段有正余弦分时，除以池内最高正余弦得到 S，取 `F = 0.45L + 0.55S`。缺少正语义分的片段保留 `F = L`。最高词法分非正时跳过这一步归一化。

$$
confidence=(0.75F+0.25M)Q
$$

- M 是有效查询词覆盖率。排除纯数字、标点等词项后没有有效词，记 0。有有效词且去空白小写后的完整查询至少两个字符并被正文包含，记 1。否则按去重词项的命中比例计算。
- Q 是[来源权重](../../packages/core/src/agent/rag/ranking/confidence.ts)。知识为 1，项目、笔记、日历、记忆等为 0.8，画布、会话和未单列来源为 0.6。M 为 0 时最终分最高 0.34。
- 分数受同池其他候选影响，不能解释为内容真实的概率。

### 4. 选择与交付

| 入口 | [入选规则](../../packages/core/src/agent/rag/ranking/rank-candidates.ts) |
| --- | --- |
| [自动注入](../../packages/core/src/agent/rag/context-builder.ts) | `confidence` 模式最多取 5 项。有 ≥ 0.55 的候选就只用首选带。首选为空才取 ≥ 0.35 且 < 0.55 的候选。 |
| [范围搜索](../../packages/core/src/agent/rag/scoped-search.ts) | 默认 `top_k`，按置信度取指定数量，跳过分数带和多样性限制，仍受权限、正文去重与预算约束。 |

先按置信度选出集合，再由[交付器](../../packages/core/src/agent/rag/ranking/select-recall.ts)按 `rank_score` 降序、同分按 ID 升序分配字符预算。默认 3,000 字符。多样性限制开启时，同来源类型和同父文档各最多 3 项，词集 Jaccard 相似度 ≥ 0.85 的后续片段跳过。相同正文可合并多个引用。先截取入选集合再去重，因此结果可能少于请求数量。

### 算例：为何主动搜索有三条，自动注入只有一条

以 `iris cover 2026` 查询，固定三条合成候选的融合分，不提供语料统计或向量，以便单独验证排序器。分词补入 `cover2026`，纯数字 `2026` 不计覆盖率，有效词共三个。

| 候选正文 | 来源 | rank_score | M | confidence |
| --- | --- | ---: | ---: | ---: |
| A · iris cover 2026 | 项目 | 1.0 | 1 | 0.80 |
| B · iris draft | 会话 | 0.8 | 1/3 | 0.41 |
| C · 2026 | 知识 | 0.9 | 0 | 0.34 |

B 的分数为 `(0.75 × 0.8 + 0.25 ÷ 3) × 0.6 = 0.41`。自动注入只取 A。主动搜索取三条时交付顺序是 A、C、B。移除 A 后，池内最高分变为 0.9，B 重新归一化得到 0.45，成为唯一自动入选项。

## 区分历史读取、检索与记忆

已知会话和消息位置时，用 [`session_read`](05-TOOLS-AND-SKILLS.md#跨会话工具) 核对可见原文。需要从多个授权来源找关联内容时，再查召回和排序。检索命中只证明本轮找到了候选，不能证明已写入[长期记忆](07-MEMORY-AND-REFLECTION.md)。

## 检索异常

先核对当前账号和来源记录，再检查索引版本、过滤条件和注入预算。重建索引前确认目标范围，验证新增、修改、撤权和删除四种情况。不要直接改索引来修复业务数据。

## 源码入口

分别检查候选池、入选分数和交付次序。

[`rag/scoped-search.ts`](../../packages/core/src/agent/rag/scoped-search.ts) → [`rag/ranking/rank-candidates.ts`](../../packages/core/src/agent/rag/ranking/rank-candidates.ts) → [`rag/ranking/select-recall.ts`](../../packages/core/src/agent/rag/ranking/select-recall.ts)
