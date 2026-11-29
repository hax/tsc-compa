# 维护与评测脚本

这里是本地复现和 CI 调用的命令入口，单次测试的核心逻辑在[运行器](../src/README.md)。

- [`install-impl.ts`](install-impl.ts) 获取已登记检查器；[`select-smoke.ts`](select-smoke.ts) 和 [`select-official-baseline-cases.ts`](select-official-baseline-cases.ts) 筛选用例列表。
- [`validate-compatibility.ts`](validate-compatibility.ts) 复现固定样本的两种参考来源；[`full-compatibility.ts`](full-compatibility.ts) 负责全量分片与汇总；[`version-probes.ts`](version-probes.ts) 校准版本差异探针。
- [`curate-compatibility.ts`](curate-compatibility.ts) 从固定 Actions 产物生成[差异样本草案](../config/curated-difference-v1/README.md)，不派发评测。
- [`curated-comparison.ts`](curated-comparison.ts) 将已审阅的 v1 证据生成[只读比较产物](../docs/CI.md#精选差异样本-v1单候选重跑与六方对照)，不改公开报告索引。
- [`project-compatibility.ts`](project-compatibility.ts) 执行已还原的项目计划，按实例记录执行结果及参考证据。
- [`official-inventory.ts`](official-inventory.ts) 从固定官方运行器生成 compiler/conformance 清单，由 [`official-project-suite.ts`](official-project-suite.ts) 分片执行、[`official-project-aggregate.ts`](official-project-aggregate.ts) 对账；真实命令行由 [`official-cli-inventory.ts`](official-cli-inventory.ts) 独立枚举、[`official-cli-suite.ts`](official-cli-suite.ts) 执行可还原调用并逐项记录缺口。
- [`official-js-project-inventory.ts`](official-js-project-inventory.ts) 单独对账固定 TS 5.9/6.0 的 `ProjectRunner` 注册清单；`--reference` 执行并对账该版本官方项目的诊断检查。候选侧未执行的输入逐案标作缺口，官方检查通过不等于候选覆盖，也不据此推断零诊断。
- [`official-js-inventory.ts`](official-js-inventory.ts) 从 TS 5.9.3 / 6.0.3 固定标签的官方 JavaScript runner 读取其实际注册的配置，生成清单；探针见 [`fixtures/official-js-runner-probe.mjs`](fixtures/official-js-runner-probe.mjs)。未执行的清单只记录注册和参考产物：没有 `.errors.txt` 的配置一律 `inferred-zero`，即使存在同配置 `.js`/`.types` 产物也不视为零诊断证明。
- [`official-js-execution.ts`](official-js-execution.ts) 运行同一固定 runner，通过 [`fixtures/official-js-runner-execute.mjs`](fixtures/official-js-runner-execute.mjs) 在运行时包装官方 `Compiler.doErrorBaseline`，记录每个配置实际收到的输入单元、内容哈希、诊断数及官方基线比较结果。全量模式要求 `--inventory=`，并且执行结果必须与清单逐实例完全一致；任一基线比较失败或记录缺失都会中止。`verifiedZero` / `verifiedNonzero` 只来自这些执行记录。运行前需在固定检出中执行 `node_modules/.bin/hereby dts`，否则 `APISample_*` 等引用 `/.ts/typescript.d.ts` 的用例会缺少构建产物而失败；该产物不提交。
- [`detect-changes.ts`](detect-changes.ts) 和 [`merge-reports.ts`](merge-reports.ts) 分别负责门禁的变化检测、报告合并。
- [`public-evaluation.ts`](public-evaluation.ts) 组织公开评测，[`persist-public-evaluation.sh`](persist-public-evaluation.sh) 保存结果，[`stage-public-reports.ts`](stage-public-reports.ts) 校验并暂存发布数据。[`native-suite.ts`](native-suite.ts) 服务独立的自有检查器入口。

- [`tsc-rs-source-build.ts`](tsc-rs-source-build.ts) 为 [tsc-rs 正式标签](../docs/TSC-RS-SOURCE-BUILD.md) 准备和核验独立构建工件，不接入公开评测。

命令与产物见 [CI 使用说明](../docs/CI.md)。改参数、产物或退出条件时，同时核对[工作流](../.github/workflows/README.md)与[测试](../test/README.md)；生成的报告不提交到本分支。
