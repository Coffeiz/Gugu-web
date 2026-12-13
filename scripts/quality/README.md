# 前端质量报告

这两个可选的维护脚本只分析 [apps/ui](../../apps/ui/) 的 TypeScript。日常回归按[测试分层](../../docs/testing/README.md)执行。报告由维护者按需生成，不加入自动 CI。

## 准备

先用仓库锁文件安装 `gugu-web` 依赖。报告脚本使用独立 Python 3.11+ 环境，服务运行和构建不依赖这个环境。

```sh
corepack pnpm install --filter 'gugu-web...' --frozen-lockfile
python3 -m venv .venv-quality
. .venv-quality/bin/activate
python -m pip install lizard pytest
python -m pytest -q scripts/quality
```

## 复杂度和覆盖率

`python scripts/quality/crap_report.py` 按 [crap_scope.json](crap_scope.json) 列出的源码与用例运行 Vitest，并通过 V8 采集覆盖率。`--full` 扫描指定目录内的 TypeScript 和 TSX 源码。报告以 Lizard 函数区间内的可执行行为分母，计算 `CC² × (1 − Cov)³ + CC`。分数 ≥30 为高风险，≥15 为中风险。分数只用于排序，测试、超时或分析失败会返回非零退出码。

## 变异测试

`python scripts/quality/mutation_report.py --language typescript` 按 [mutation_scope.json](mutation_scope.json) 和 [Stryker 配置](../../apps/ui/stryker.config.mjs) 执行。修改源码范围时同步更新两处与相关测试映射。得分分母只计 killed 和 survived。超时、未覆盖、等价、未检查及工具错误独立记录。

报告默认输出到 `docs/reports/`，同日覆盖需要显式添加 `--overwrite`。提交前检查报告中没有运行配置、私有数据和本机路径。
