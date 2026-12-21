# Retrieval and knowledge

[Index](00-INDEX.md) · [简体中文](../06-RAG-AND-KNOWLEDGE.md)

The [shared TypeScript retrieval layer](../../../packages/core/src/agent/rag/README.md) projects authorized records, recalls candidates, fuses and ranks them, then fits selected evidence into the context budget. Hosts provide trusted identity, storage, source readers and optional vector capabilities.

## Indexing and querying

```mermaid
flowchart TD
  A[Source changes] --> B[Update index]
  Q[User query] --> C[Check scope]
  B --> D[Scoped snapshot]
  C --> D
  D --> E[BM25 candidates]
  E -->|Vectors available| V[Rerank existing hits]
  E -->|Lexical only| F[Rescore and compute confidence]
  V --> F
  F -->|Automatic context| G[Select score band]
  F -->|Explicit search| H[Select top K]
  G --> I[Deduplicate and fit budget]
  H --> I
  I --> J[Recheck authorization]
  J -->|Allowed| K[Return evidence]
  J -->|Revoked| X[Stop without results]
```

The [writer](../../../packages/core/src/agent/rag/persistent-writer.ts) handles updates and tombstones. A [worker](../../../packages/core/src/agent/rag/rebuild-worker.ts) rebuilds projections. For stale content compare the source revision, projection watermark and in-memory snapshot.

[Scoped search](../../../packages/core/src/agent/rag/scoped-search.ts) checks access before and after retrieval. The [lexical index](../../../packages/core/src/agent/rag/lexical-index.ts) supports BM25 retrieval and optional vector reranking. The [context builder](../../../packages/core/src/agent/rag/context-builder.ts) produces `knowledge-context`. For a hit missing from the request inspect revoked access, rank and remaining budget.

## Sources and access

Projects, calendar events, notes, scheduled tasks and canvases preserve owner and live-object constraints. Conversations preserve roles, history boundaries and group scope. Knowledge and memory use authorized file sources and scope checks. Ordinary files still require file-tool authorization.

Source records remain authoritative. Persistent projections and in-process caches can be rebuilt. To debug missing results, check the source, scope, projection revision, filters and final context budget. Verify edits, deletion and revoked access. See [knowledge storage](../../../packages/core/src/agent/knowledge/) and [memory](07-MEMORY-AND-REFLECTION.md).

## History, retrieval and memory

Use [`session_read`](05-TOOLS-AND-SKILLS.md#cross-session-tools) to verify visible messages at a known location. Use retrieval for related material across authorized sources. Finding a candidate does not establish that it was saved to [long-term memory](07-MEMORY-AND-REFLECTION.md).

## How a passage reaches the model

**Retrieval** builds the candidate pool. **Confidence** selects a subset. **Delivery** decides which passages consume the available space first. Trace a missing passage through those three steps.

### 1. Tokenization and BM25

The [tokenizer](../../../packages/core/src/agent/rag/tokenizer.ts) lowercases input, uses host-supplied Jieba for Chinese and preserves runs of ASCII letters, digits and underscores. It also adds compact letter–digit variants and month aliases. Both November and 十一月 can match `month_11`.

[BM25](../../../packages/core/src/agent/rag/ranking/bm25.ts) follows postings. For N indexed passages, df passages containing term t, frequency f in a passage of length L and average length A, sum these contributions across terms.

$$
IDF(t)=\ln\left(1+\frac{N-df+0.5}{df+0.5}\right)
$$

$$
B(t,d)=IDF(t)\frac{2.2f}{f+1.2(0.25+0.75L/A)}
$$

Rare project codes carry more weight than common words. At average length, one occurrence contributes one IDF and three occurrences contribute about 1.57 times that amount.

### 2. Rare terms and vector ranks

[Rescoring](../../../packages/core/src/agent/rag/ranking/idf-rescore.ts) averages IDF over distinct indexed query terms. Divide each IDF by this mean and clamp to 0.25–4. Multiply each BM25 contribution by that weight, raise each product to 1.5 and sum for `rank_score`. Without usable statistics the ranker uses the fused score.

[Vector reranking](../../../packages/core/src/agent/rag/lexical-index.ts) only compares lexical hits. A semantically similar passage outside that pool cannot enter here. Cosine similarity determines vector rank. [RRF](../../../packages/core/src/agent/rag/ranking/hybrid.ts) uses one-based positions and omits the vector term for missing vectors.

$$
RRF=0.45\frac{61}{60+r_{lex}}+0.55\frac{61}{60+r_{vec}}
$$

### 3. Computing confidence-v4

RRF combines ranks. Confidence uses scores. Divide each `rank_score` by the positive pool maximum to obtain L. For a positive cosine, divide by the highest positive cosine to obtain S and use `F = 0.45L + 0.55S`. Otherwise keep `F = L` for that passage. A nonpositive maximum lexical score skips this normalization pass.

$$
confidence=(0.75F+0.25M)Q
$$

- M measures distinct query term coverage. With no meaningful terms after excluding numeric-only tokens, punctuation and similar tokens, M is zero. Otherwise a full lowercase whitespace-free substring match of at least two characters gives 1. Other matches use the fraction of meaningful terms found.
- Q is [source quality](../../../packages/core/src/agent/rag/ranking/confidence.ts). Knowledge gets 1, projects, notes, calendar and memory get 0.8, and canvas, conversations and unlisted sources get 0.6. Zero coverage caps confidence at 0.34.
- Scores depend on the pool. They do not estimate factual accuracy.

### 4. Selection and delivery

| Entry | [Selection rules](../../../packages/core/src/agent/rag/ranking/rank-candidates.ts) |
| --- | --- |
| [Automatic context](../../../packages/core/src/agent/rag/context-builder.ts) | In `confidence` mode take up to five hits scoring at least 0.55. Only when that band is empty consider scores from 0.35 inclusive to 0.55 exclusive. |
| [Scoped search](../../../packages/core/src/agent/rag/scoped-search.ts) | Defaults to `top_k`. Select by confidence without bands or diversity quotas. Authorization, exact deduplication and the character budget still apply. |

After selection by confidence, [delivery](../../../packages/core/src/agent/rag/ranking/select-recall.ts) spends the default 3,000 characters in descending `rank_score` order, breaking ties by ascending ID. Diversity limits allow three per source type and three per parent by default and skip subsequent token sets with Jaccard similarity ≥ 0.85. Identical passages can carry multiple citations. Deduplication after selection can leave fewer results than requested.

### Example: three search results but one injected passage

Query `iris cover 2026` with synthetic fused scores, no corpus statistics and no vectors to isolate ranking. Tokenization adds `cover2026`. Excluding numeric-only `2026` leaves three meaningful terms.

| Passage | Source | rank_score | M | confidence |
| --- | --- | ---: | ---: | ---: |
| A · iris cover 2026 | Project | 1.0 | 1 | 0.80 |
| B · iris draft | Conversation | 0.8 | 1/3 | 0.41 |
| C · 2026 | Knowledge | 0.9 | 0 | 0.34 |

B scores `(0.75 × 0.8 + 0.25 ÷ 3) × 0.6 = 0.41`. Automatic context takes A alone. Search requesting three hits delivers A, C, B. Remove A and the pool maximum drops to 0.9. B now scores 0.45 and becomes the only automatic selection.

## Source guide

Inspect the candidate pool, selection scores and delivery order separately.

[`rag/scoped-search.ts`](../../../packages/core/src/agent/rag/scoped-search.ts) → [`rag/ranking/rank-candidates.ts`](../../../packages/core/src/agent/rag/ranking/rank-candidates.ts) → [`rag/ranking/select-recall.ts`](../../../packages/core/src/agent/rag/ranking/select-recall.ts)
