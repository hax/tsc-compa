# 维护与评测脚本

这里是本地复现和 CI 调用的命令入口，单次测试的核心逻辑在[运行器](../src/README.md)。

- [`install-impl.ts`](install-impl.ts) 获取已登记检查器；[`select-smoke.ts`](select-smoke.ts) 和 [`select-official-baseline-cases.ts`](select-official-baseline-cases.ts) 筛选用例列表。
- [`validate-compatibility.ts`](validate-compatibility.ts) 复现固定样本的两种参考来源；[`full-compatibility.ts`](full-compatibility.ts) 负责全量分片与汇总；[`version-probes.ts`](version-probes.ts) 校准版本差异探针。
- [`curate-compatibility.ts`](curate-compatibility.ts) 从固定 Actions 产物生成[差异样本草案](../config/curated-difference-v1/README.md)，不派发评测。
- [`curated-comparison.ts`](curated-comparison.ts) 将已审阅的 v1 证据生成[只读比较产物](../docs/CI.md#精选差异样本-v1单候选重跑与六方对照)，不改公开报告索引。
- [`reuse-official-ts71-reference.ts`](reuse-official-ts71-reference.ts) 校验并读取固定 TS 7.1 官方参考记录，不编译 Go。
- [`project-compatibility.ts`](project-compatibility.ts) 执行已还原的项目计划，按实例记录执行结果及参考证据。
- [`detect-changes.ts`](detect-changes.ts) 和 [`merge-reports.ts`](merge-reports.ts) 分别负责门禁的变化检测、报告合并。
- [`public-evaluation.ts`](public-evaluation.ts) 组织公开评测，[`persist-public-evaluation.sh`](persist-public-evaluation.sh) 保存结果，[`stage-public-reports.ts`](stage-public-reports.ts) 校验并暂存发布数据。[`native-suite.ts`](native-suite.ts) 服务独立的自有检查器入口。

- [`tsc-rs-source-build.ts`](tsc-rs-source-build.ts) 为 [tsc-rs 正式标签](../docs/TSC-RS-SOURCE-BUILD.md) 准备和核验独立构建工件，不接入公开评测。

- [`official-cli-link-baselines.ts`](official-cli-link-baselines.ts) 用锁定的官方 CLI 初始文件树基线补回五条历史捕捉遗漏的符号链接。先逐字节对照已有文件、工作目录和参数；未提供基线或证据不一致时，该案仍记为未还原。

- [`official-cli-cold-incremental.ts`](official-cli-cold-incremental.ts) 对照固定的官方 CLI 初始文件树、命令和输出证据，确认首次增量调用没有旧 `.tsbuildinfo`。只有原样运行后在对应路径看到新的状态文件，才比较诊断；不比较状态文件字节，也不把后续编辑纳入一次性检查。

- [`official-cli-explain-files.ts`](official-cli-explain-files.ts) 分离已核实路径与格式的 `--explainFiles` 输出。原始输出和文件解释仍留存；诊断比较不代表文件纳入原因已经核对，同一入口也记录完整、格式已知的模块解析 trace，并独立核对模块名、来源、解析目标和包身份；未识别的输出不计为零诊断。

- [`official-cli-color.ts`](official-cli-color.ts) 从锁定的官方源和基线还原 7 条明确使用管道的颜色用例。保留原参数，子进程只收到官方环境变量；`pipe-color.json` 分开记录退出码和原始彩色输出，不把诊断相符当成颜色行为已核对。需要真实终端的用例仍不走管道。

命令与产物见 [CI 使用说明](../docs/CI.md)。改参数、产物或退出条件时，同时核对[工作流](../.github/workflows/README.md)与[测试](../test/README.md)；生成的报告不提交到本分支。
