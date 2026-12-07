# 维护与评测脚本

这里是本地复现和 CI 调用的命令入口，单次测试的核心逻辑在[运行器](../src/README.md)。

- [`install-impl.ts`](install-impl.ts) 获取已登记检查器；[`select-smoke.ts`](select-smoke.ts) 和 [`select-official-baseline-cases.ts`](select-official-baseline-cases.ts) 筛选用例列表。
- [`validate-compatibility.ts`](validate-compatibility.ts) 用 RC 复现固定样本的两种参考来源；[`full-compatibility.ts`](full-compatibility.ts) 负责全量分片与汇总，CLI `plan` 默认 RC，历史对照须显式传 `--reference=7.1.0-beta-official`；[`version-probes.ts`](version-probes.ts) 用 `--ts7 rc` 校准当前探针，Beta 探针另存。
- [`curate-compatibility.ts`](curate-compatibility.ts) 从固定 Actions 产物生成[差异样本草案](../config/curated-difference-v1/README.md)，不派发评测。
- [`curated-comparison.ts`](curated-comparison.ts) 将已审阅的 v1 证据生成[只读比较产物](../docs/CI.md#精选差异样本-v1单候选重跑与六方对照)，不改公开报告索引。
- [`reuse-official-ts71-reference.ts`](reuse-official-ts71-reference.ts) 校验并读取固定 TS 7.1 官方参考记录，不编译 Go；`program-rc` 选择当前 RC 清单，未带 `-rc` 的入口保留 Beta 历史证据。RC CLI／Build／Transpile 工作流直接核对各自版本化锁，不把 Beta 工件改名。
- [`official-js-program-calibration.ts`](official-js-program-calibration.ts) 只读核对 TS 5.9／6.0 `compiler/conformance` 的历史批次与缺口补测，绑定各自 runner、receipt、capture 与逐案 verdict；不把两段来源合成一次同提交运行。
- [`official-js-program-calibration-pins.ts`](official-js-program-calibration-pins.ts) 固定两来源的官方分母、来源摘要和逐案投影。
- [旧版 JS Program 校准](official-js-program-replay.md)捕捉 5.9／6.0 官方诊断阶段，再逐案重放和比较。
- [`official-ts71-local-program-pins.ts`](official-ts71-local-program-pins.ts) 固定已核验的 Beta／RC Program 本地诊断自校准证据。公开 RC 的 Program、CLI、Build、Watch、Transpile 由 `publish-official-coverage.ts --rc-local=7.1.1-rc config/evidence/ts71rc` 加法生成，保持本地来源；CI 工件只作审计，不重复登记为另一份公开快照。
- [`official-project-suite.ts`](official-project-suite.ts) 按 TS 7.1 官方 Program 清单还原和执行。嵌入配置的用例先核对原始配置、依赖、链接和工作目录；若候选入口无法同时保留配置语法树与官方运行器的进程内条件，保留输入与参考诊断，逐案记「调用未执行」。
- [`official-js-fourslash-inventory.ts`](official-js-fourslash-inventory.ts) 逐案核对 5.9.3／6.0.3 官方 FourSlash 登记，分开列出普通测试、Server 测试体和 Server 日志；不运行候选。
- [`official-js-fourslash-replay.ts`](official-js-fourslash-replay.ts) 用 5.9.3／6.0.3 发布版重放两条普通 FourSlash 的固定诊断与编辑，核对实际加载的文件和逐字段诊断；范围见[取证说明](../config/evidence/js-fourslash/README.md)。
- [`official-ts71-fourslash-lsp.ts`](official-ts71-fourslash-lsp.ts) 用固定发布版 LSP 核对两条官方 FourSlash 的局部响应；不将重定位的会话算作整案比较。
- [`official-ts71-fourslash.ts`](official-ts71-fourslash.ts) 重验已有的 FourSlash 注册、结果及文档诊断请求，保留候选未执行的逐案原因。
- [`official-ts71-config-overlay.ts`](official-ts71-config-overlay.ts) 用发布版 Async API 打开逐案生成的虚拟继承配置，核对已审阅用例的诊断、解析或生成文件；结果与原样执行分开。
- [`official-js-project-replay.ts`](official-js-project-replay.ts) 用发布版 TS 5.9／6.0 重放官方 ProjectRunner 诊断边界，重新核实参考和实际加载的文件。
- [`project-compatibility.ts`](project-compatibility.ts) 执行已还原的项目计划，按实例记录执行结果及参考证据。
- [`detect-changes.ts`](detect-changes.ts) 和 [`merge-reports.ts`](merge-reports.ts) 分别负责门禁的变化检测、报告合并。
- [`public-evaluation.ts`](public-evaluation.ts) 组织公开评测：`full --reference=7.1.1-rc-official` 是当前主线，`fixed-120` 与 curated-v1 固定 Beta。[`persist-public-evaluation.sh`](persist-public-evaluation.sh) 保存结果，[`stage-public-reports.ts`](stage-public-reports.ts) 校验并暂存发布数据。[`native-suite.ts`](native-suite.ts) 服务独立的自有检查器入口，默认 `7.1.1-rc`，旧基线须显式选择。

- [`tsc-rs-source-build.ts`](tsc-rs-source-build.ts) 为 [tsc-rs 正式标签](../docs/TSC-RS-SOURCE-BUILD.md) 准备和核验独立构建工件，不接入公开评测。

- [`official-cli-link-baselines.ts`](official-cli-link-baselines.ts) 用锁定的官方 CLI 初始文件树基线补回五条历史捕捉遗漏的符号链接。先逐字节对照已有文件、工作目录和参数；未提供基线或证据不一致时，该案仍记为未还原。

- [`official-build-suite.ts`](official-build-suite.ts) 用发布版 TS 7.1 原生命令重放官方单次构建，分别报告诊断、文件效果、文件列表及模块解析结果。只从输出中分离能核实格式和文件身份的列表、解释和解析记录；无法分类的输出标为诊断未核实。用例自带的声明库与原生命令放在逐案隔离的目录中，保留它们与项目的相对位置，不修改共享的合成声明库。交付前核对声明库内容与官方 Program 记录；构建后对照被记录的自带声明库及项目文件。
- [`official-build-sequence.ts`](official-build-sequence.ts) 从锁定的官方基线还原一组有序构建阶段：`TestBuildClean` 的首次构建、无改动重建、清理三步，以及 `TestBuildSolutionProject` 的首次构建与无改动重建两步。候选每一步沿用自己的产物和增量文件，不回填官方输出；内部缓存未核实，不并入单次构建的比较数。
- [`official-build-link-baselines.ts`](official-build-link-baselines.ts) 为历史构建工件核对原始参数、前后文件摘要与锁定的初始基线，补回初始符号链接。历史工件未记录这些链接的构建后状态，因此只比较可核实文件的效果，不能判定构建后整棵树一致；独立报告可比较的诊断。
- [`official-cli-cold-incremental.ts`](official-cli-cold-incremental.ts) 对照固定的官方 CLI 初始文件树、命令和输出证据，确认首次增量调用没有旧 `.tsbuildinfo`。执行前核对目标路径不存在；执行后核对目标文件仍是临时项目根内的普通文件，没有符号链接或外部硬链接（原子重命名是合法写出方式），再比较诊断；不比较状态文件字节，也不把后续编辑纳入一次性检查。

- [`official-cli-explain-files.ts`](official-cli-explain-files.ts) 分离已核实路径与格式的 `--explainFiles` 输出。文件解释与诊断分开记录：候选未保留 `--explainFiles` 是调用缺口；两侧都有证据但文件或原因顺序不同是断言失败，不记未覆盖；缺少候选证据时保留诊断结果，但不把整案算作已完整比较。原始输出和两侧证据都写入 `explain-files.json`。
- [`official-ts71-watch-startup.ts`](official-ts71-watch-startup.ts) 在真实伪终端重放不进入持续监听的官方命令；报告与完整 Watch 生命周期分开。
- 已核实格式的 `traceResolution` 另记模块名、来源、解析目标和包身份；诊断相符不等于解析记录相符。
- [`official-cli-color.ts`](official-cli-color.ts) 从锁定的官方源和基线还原 7 条明确使用管道的颜色用例。保留原参数，子进程只收到官方环境变量；`pipe-color.json` 分开记录退出码和原始彩色输出，不把诊断相符当成颜色行为已核对。需要真实终端的用例仍不走管道。

命令与产物见 [CI 使用说明](../docs/CI.md)。改参数、产物或退出条件时，同时核对[工作流](../.github/workflows/README.md)与[测试](../test/README.md)；生成的报告不提交到本分支。
