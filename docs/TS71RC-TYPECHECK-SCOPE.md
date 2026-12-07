# TS 7.1.1-rc：官方 Program 范围与覆盖边界

本文记录 TypeScript `7.1.1-rc` 的官方 `compiler`／`conformance` Program 证据。RC 语料和发布包都固定到 npm `typescript@7.1.1-rc` 的 `gitHead`：[`75280642094620aaa7fa01077be1f456d0178655`][pin]。TS 7.1.0-beta 的清单、缺口和回放记录保留在 [Beta 范围说明](TS71-TYPECHECK-SCOPE.md)，不作为 RC 证据。

## 证据来源

RC 清单由本机 macOS arm64 上的 Go 1.27.4 重新生成，模块代理使用 `goproxy.cn`。生成过程没有修改官方运行器源码：只读 Go overlay 加入清单探针，调用官方 `EnumerateTestFiles`、`getCompilerFileBasedTest`、`GetFileBasedTestConfigurations` 和实际 Program 构造路径，捕获排除项、入口、选项及参考诊断。它是**本地衍生证据，不是 Actions 工件**，也不是第三方候选或旧 ratchet 的结果。

- [Go 原始记录](../config/evidence/ts71rc/program-probe.json.gz)：未压缩 JSON 的 SHA-256 为 `ae9b1ea24c14fd8fcd009e731c93101f7596b3a7f102f4f2524d44a42f9f08f5`。
- [结构校验后的清单](../config/evidence/ts71rc/program.json.gz)：未压缩 JSON 的 SHA-256 为 `29e74d776e498f00b22bca632c498302761d8681f7bd3d335a5203fbfb033c66`。
- 可执行 ID 排序后求 SHA-256：`12fe9697f8693c32a7117f675846e7b135d0e22b0224e7180dbe9ab4ba51d99b`。
- 源排除与配置排除投影的 SHA-256：`209737dc3b76f361966b18fb3916a0a43bdb7aa3fd0708003a041b32e6acefc3`。

测试从原始 Go 记录重新生成 verified inventory，并逐字比较；同时交叉检查每个稳定 ID、源摘要、排除原因、Program roots/options 和结构化诊断。压缩摘要、探针摘要及本地来源另锁在 [`official-ts71-reference.json`](../config/official-ts71-reference.json) 的 `rc` 节点，没有 `run` 或 `artifact` 字段。

## 官方分母

| 类别 | 枚举源 | 运行器排除源 | 枚举配置 | 选项门控配置 | 可执行配置 |
| --- | ---: | ---: | ---: | ---: | ---: |
| compiler | 7,222 | 31 | 8,110 | 651 | 7,459 |
| conformance | 5,937 | 11 | 7,729 | 1,070 | 6,659 |
| 合计 | 13,159 | 42 | 15,839 | 1,721 | **14,118** |

「可执行」表示官方运行器没有预先排除该配置，不表示本项目已经还原、执行或比较。42 个源排除和 1,721 个配置门控也不属于候选失败。

## 仍不能按原调用覆盖的实例

| 边界 | 实例 | 源用例 | 逐案记录 |
| --- | ---: | ---: | --- |
| 嵌入 `tsconfig.json`／`jsconfig.json`，但不启用内容映射 | 100 | 97 | [embedded-config-gaps.json](../config/evidence/ts71rc/embedded-config-gaps.json) |
| 需要官方进程内内容映射宿主 | 41 | 31 | [content-mapper-gaps.json](../config/evidence/ts71rc/content-mapper-gaps.json) |
| 非默认 `checkOrder` | 134 | 95 | [check-order-gaps.json](../config/evidence/ts71rc/check-order-gaps.json) |

三份记录都绑定上述 RC 清单摘要，保留逐案 roots/options、参考状态及诊断码，且明确写入 `comparisonInstances: 0`。只用分母减去前两类缺口可得到 13,977，再减去非默认 `checkOrder` 可得到 13,843；这两个数只是静态理论上限，**不是实际还原、执行或比较数**。实际结果只能由对应运行汇总给出。

### 嵌入配置与公开 API

公开 `openProjects` 能读取原配置，但官方运行器是在配置解析后再施加进程内测试条件；公开 `createPrograms` 能接收 roots/options，却不保留原配置语法树。不能通过 CLI 旗标或一个合成 Program 声称同时还原了这两种行为。

[100 条虚拟继承配置记录](../config/evidence/ts71rc/embedded-config-overlay-darwin-arm64.json.gz)是在原文件旁加入 `tsconfig-cli.json` 的对照实验，不是原样执行：

- 29 条已逐案核对诊断及登记的额外官方断言；
- 49 条诊断相符，但其他官方断言尚未核对；
- 9 条诊断不同；
- 13 条在诊断前就发现入口顺序、入口集合或实际选项不同。

因此报告为 87 条执行诊断、78 条诊断相符，其中只有 29 条标为 `verified-with-overlay`。新增的 `patternAmbientModuleResolvedEmptyModule`、`patternAmbientModuleResolvedScript` 和 `patternAmbientModuleResolvedScriptWithoutPaths` 均只属于「诊断相符、其他断言未核对」。

[`tsconfigSimpleTest` 的原配置回放](../config/evidence/ts71rc/original-config-program-replay-darwin-arm64.json)另有一条已核实记录：原配置字节、roots/options、独立 pre／post Program、诊断、类型、符号和 JS 均相符。该路径仍未传输配置 AST，也不支持非空原配置解析诊断；100 条缺口记录和正式比较分母均未因此改变。

### 内容映射与检查顺序

官方测试把固定映射器名称交给进程内注册表；发布版的 `runExternalCode` 则启动真实外部命令。开启该选项不等于提供官方映射器，所以 41 条仍保留调用缺口。

`reverse`、`isolated`、`typesfirst` 和 `editorfirst` 会改变诊断、查询或 emit 顺序，分别为 14、12、90、18 条。当前公共执行层对这些模式 fail closed，逐案标为未覆盖，不按默认 Program 顺序执行，也不把顺序差异当作候选失败。

## 本地 RC Program 自校准汇总

[16 个真实分片的独立汇总](../config/evidence/ts71rc/local-program-summary-darwin-arm64.json.gz)使用同一 RC 发布包的 async SDK 和原生后端，对本次官方清单逐案还原并比较诊断。它不是第三方候选运行，也不是 Actions 或 Pages 产物。候选 wrapper、SDK、native 的 SHA-256 分别为 `2219f428…2ffd`、`08b62e5c…cb8d`、`3d4f852f…e469`；分片脚本、aggregate 脚本和正式 harness base `d27d614effffb19b0e3e19b1053acc68891429e7` 均锁在 [`official-ts71-local-program-pins.ts`](../scripts/official-ts71-local-program-pins.ts)。

实测 14,118 条中，**13,984 条已还原，13,843 条已执行并比较，275 条未覆盖**。未覆盖恰好分为 134 条输入阶段非默认 `checkOrder` 和 141 条调用阶段嵌入配置／内容映射，三类 ID 与上述账本逐条一致。候选配置拒绝、崩溃和超时均为 0。这里的 13,843 是实际比较数，13,984 是实际还原数，均不是套用前述理论上限得到的。

诊断比较通过 13,838 条，另有 5 条差异：`compiler/checkOrderAwaitedCycle.ts#checkorder=default`、`compiler/checkOrderCircularDefaults.ts#checkorder=default`、`compiler/checkOrderEmitBeforeCheck.ts#checkorder=default`、`compiler/selfReferencingObjectLiteralErrorSharedChecker.ts#default`、`conformance/types/mapped/recursiveMappedTypes.ts#default`。这些是 RC 发布版自校准差异，不能改写成第三方候选结果或测试器未覆盖。

未压缩汇总 SHA-256 为 `38193944b0457a0277f46ee0127761e407c8819c9bd41bf961c4925c5928567d`，逐案覆盖投影 SHA-256 为 `ca7926c3ba9fbb539a896154021fbd4f02a3720f7b3a177059bdfca82c02ed44`。测试会从 16 个分片重新 aggregate，并要求逐字重建同一份汇总。

## 复现入口

```sh
# 需要固定 RC checkout 与 Go 1.27.x；原始记录和 verified inventory 分别保存。
GO_BIN=/path/to/go GOPROXY=https://goproxy.cn,direct \
  bun scripts/official-inventory.ts generate /path/to/rc-checkout .cache/rc-program.json \
  --release rc --raw-output .cache/rc-program-probe.json

bun scripts/official-inventory.ts gaps .cache/rc-program.json .cache/rc-gaps /path/to/rc-checkout --release rc
bun scripts/official-ts71-config-overlay.ts /path/to/rc-checkout .cache/rc-overlay.json --all-embedded --release=rc
bun scripts/official-ts71-program-replay.ts /path/to/rc-checkout .cache/rc-replay.json --release=rc
bun scripts/reuse-official-ts71-reference.ts program-rc .cache/rc-reused-program.json

# 每个分片使用同一清单和 RC 后端；此处以第 1 片为例，其余为 2/16…16/16。
bun scripts/official-project-suite.ts .cache/rc-program.json /path/to/rc-checkout ts7-api .cache/rc-shards/official-project-1 1/16
bun scripts/official-project-aggregate.ts .cache/rc-program.json .cache/rc-shards .cache/rc-aggregate 16 /path/to/rc-checkout
```

`program-rc` 的 reference-reuse 只校验并复制本次 RC 本地清单，不读取 Beta 字节，也不虚构 Actions 来源。overlay 和 replay 默认仍走 Beta 历史路径；只有显式 `--release=rc` 才读取 RC 证据并启动 RC SDK。

当前 `official-project-coverage` 工作流也使用同一 `program-rc` 清单和 RC 后端，生成独立的 CI 审计工件；只有真实运行成功后才能引用对应 run。公开 RC 快照不把这些 CI 工件与本地回放重复登记，而是由 `publish-official-coverage.ts --rc-local=7.1.1-rc config/evidence/ts71rc` 从版本化锁重建，并保持 `producer=null`。历史 Beta 快照在合并时保留，不能改名成 RC。

[pin]: https://github.com/microsoft/TypeScript/tree/75280642094620aaa7fa01077be1f456d0178655/tsc
