# 前端质量报告

在仓库根目录安装锁定依赖后手动运行。报告不接入自动 CI。

```sh
corepack pnpm install --frozen-lockfile
node --test scripts/quality/*.test.ts
node scripts/quality/crap_report.ts
node scripts/quality/crap_report.ts --full
node scripts/quality/mutation_report.ts --language typescript
```

默认在 `docs/reports/` 写入当天的 JSON 与 Markdown。可使用 `--date YYYY-MM-DD`、`--scope-file` 或 `--report-dir`，输出仅限报告目录及其子目录。覆盖已有报告需要显式指定 `--overwrite`。测试进程失败、超时或分析失败时命令返回非零退出码。报告不收录子进程原始输出。

## CRAP

按 [crap_scope.json](crap_scope.json) 运行指定的 Vitest 用例。全量模式运行前端测试，扫描指定目录的 TS 和 TSX，低风险函数仅计数。未登记用例的条目标记为 `pending_manual`。

复杂度从 1 开始，TypeScript AST 中的条件分支、循环、catch、三元表达式、case 和逻辑运算符 `&&`、`||`、`??` 各计一次。嵌套函数单独计数。与历史 Lizard 报告的计算口径有差异，跨版本比较前应重建基准。

覆盖率取函数区间内 V8 语句起始行的命中比例，同一行取最大命中数。没有可执行行时记为未知。分数为 CC² × (1 − Cov)³ + CC，达到 15 为中风险，达到 30 为高风险，仅供排序。

## 变异测试

按 [mutation_scope.json](mutation_scope.json) 核对 Stryker 输出。检出率为检出数除以检出与存活数之和，分母为零时记 0。超时、编译失败、运行错误、未覆盖、等价与未检查分别统计。未检查的变体会使报告失败。
