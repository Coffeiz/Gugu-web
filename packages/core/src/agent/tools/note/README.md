# 笔记工具

组入口见 [index.ts](./index.ts)。[工具开发规范](../README.md) 定义共同的参数校验、能力装配、授权和错误处理。

## 返回与权限

搜索返回节点标识、标题和摘要；详情附正文、原始物理行号、关系与引用。普通笔记生命周期限定普通节点，删除为软删。事务收据恢复沿用原先确定的目标。

## 工具契约

### `note_search`



[字段契约](./index.ts#L24) · read。

| 参数 | 校验规则 |
| --- | --- |
| `query` | `z.string().optional()` |
| `q` | `z.string().optional()` |
| `queries` | `z.array(z.string()).optional()` |
| `kind` | `z.enum(['note','canvas_note']).optional().describe('普通时间流笔记用 note，画布便签用 canvas_note，省略时搜索两类')` |
| `mode` | `z.enum(['OR','AND']).optional()` |
| `limit` | `z.number().int().safe().optional()` |
| `include_content` | `z.boolean().optional()` |

### `note_get`

读取普通笔记或画布便签的正文、关系和引用。普通笔记按行修改前，读取最新的 `node.version` 和 `node.content`。例如下列正文的第 2 行为空，第 3 行开头有两个空格。

```text
L1:# 发布计划
L2:
L3:  周三交稿
L4:周五上线
```

要修改第 3 行，在 `note_update` 中传入节点 ID、`expected_version` 和以下 `line_edits`。只去掉第一个行号前缀，保留原文缩进。

```json
[{"target_lines":"3","expected":"  周三交稿","content":"  周四交稿"}]
```

[字段契约](./index.ts#L27) · read。

| 参数 | 校验规则 |
| --- | --- |
| `node_id` | `z.number().int().safe()` |

同一处也可以用 `find_replace` 修改。匹配必须唯一，多行片段按 LF 连接。即使原始换行是 CRLF，也只替换命中范围。

```json
{"find":"  周三交稿","replace":"  周四交稿"}
```

模型只收到一份带行号的正文。若某行显示为 `L3:L1:示例`，该行实际内容是 `L1:示例`。不要再次去除正文中的前缀。版本冲突、匹配失败或行校验失败后应重新读取。

### `note_delete`

软删精确node_id对应的普通便签，可由note_restore恢复；不按关键词模糊删除。

[字段契约](./index.ts#L87) · write。

| 参数 | 校验规则 |
| --- | --- |
| `node_id` | `z.number().int().safe()` |

### `note_restore`

恢复精确node_id对应的已软删普通便签，保留正文。

[字段契约](./index.ts#L87) · write。

| 参数 | 校验规则 |
| --- | --- |
| `node_id` | `z.number().int().safe()` |

### `note_undo`

撤销当前用户最近创建的一条咕咕笔记，不影响用户自行创建的笔记。

[字段契约](./index.ts#L87) · write。

参数及返回值见上述契约和工具实现。

### `note_create`

创建普通时间流笔记。使用 Markdown 字符串。文件引用使用文件工具返回的 gugu://open-object/file/ 路径链接，标题用于索引。captured_at 可指定归属日期。

[字段契约](./index.ts#L105) · write。

| 参数 | 校验规则 |
| --- | --- |
| `title` | `z.string().optional()` |
| `color` | `z.enum(PROJECT_COLOR_KEYS).nullable().optional()` |
| `captured_at` | `z.string().optional()` |
| `markdown` | `z.string().min(1)` |

### `note_update`

更新普通笔记。先用 note_get 读取并传 expected_version。正文四选一：全文替换直接传 markdown（含首行标题），追加传 append_markdown，局部替换用 find_replace（find 须唯一匹配原文），多处修改用 line_edits 数组。数字行按 node.content 的物理行号定位，含标题与空行，必须提供不带行号的 expected 原文。

仅在用户要求全文替换时使用 markdown。保留 line_edits 的 all 写法。单个 item 包装可还原为单元素数组；不接受混合包装、空数组或缺少原文的数字行编辑。

[字段契约](./index.ts#L106) · write。

| 参数 | 校验规则 |
| --- | --- |
| `title` | `z.string().nullable().optional()` |
| `color` | `z.enum(PROJECT_COLOR_KEYS).nullable().optional()` |
| `captured_at` | `z.string().optional()` |
| `node_id` | `z.number().int().safe()` |
| `markdown` | 非空 Markdown 全文 |
| `expected_version` | 可选，读取到的非负版本号；版本冲突时拒绝写入 |
| `append_markdown` | `z.string().optional()` |
| `find_replace` | `z.object({ find: z.string().min(1).describe('从 note_get 的 node.content 逐行去掉首个 L数字: 前缀，保留缩进和换行，原文必须唯一匹配'), replace: z.string().describe('替换文字，空字符串删除该处原文'), }).strict().optional()` |
| `line_edits` | `z.array(z.object({ target_lines: z.string().regex(/^(all\|[0-9]+([-,][0-9]+)?)$/u), content: z.string(), expected: z.string().optional() }).strict()).min(1).optional()` |
