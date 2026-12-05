# TS 7.1.0-beta：类型检查覆盖与暂缓范围

**覆盖不完整。** 本页依据 [TypeScript 固定提交][pin] 区分三个状态：官方运行器排除、本项目因断言不涉及类型检查而暂缓、官方执行但本项目仍未覆盖。已完成比较但有差异是比较结果，不属于这三种状态。TS 5.9／6.0 不沿用本页的划分。

## 97 个嵌入 `tsconfig.json` 的 Program 实例

**这 97 个实例是本次路线验证前的原调用缺口，不是 97 个设置冲突测试。** 它们来自 94 个源用例。本地对账从固定官方清单取出这 97 个 ID，用 TS 7.1.0-beta 发布版 `openProjects` 读取未改写的配置和文件树，再把读取结果与官方运行器实际使用的设置、入口和参考结果对照。这一步用于了解缺口，不计作候选执行或比较。`tsconfigSimpleTest` 现已取得下述独立回放证据，但正式比较数、97 条记录及其余缺口均未改变。另见[改写配置的对照实验](RESULTS.md#2026-11-30把-ts-71-program-指令写入项目配置的对照)。

| 官方测试指令对已解析配置的影响 | 实例数 |
| --- | ---: |
| 替换了配置里已有的不同值：7 条换 `target`，1 条换 `moduleResolution` | 8 |
| 只补了配置未设置的选项，没有替换不同值 | 67 |
| 既不补选项、也不替换不同值（可能重复指定同一值） | 22 |

8 条替换值的用例都检查替换之后的编译结果，而不是设置优先级本身。7 条替换 `target`：3 条检查符号链接下的声明生成或类型可移植性（包括 TS2883），3 条检查 `tslib` 或辅助函数缺失（TS2343／TS2354），1 条检查 JavaScript 包的自引用。另 1 条替换 `moduleResolution`，断言源码的类型错误 TS2339。这里按解析成功的选项计数，不表示原文件没有无效值：
例如 `deprecatedCompilerOptions2` 的 `target: "ES3"` 在解析时已被拒绝，因此用例指令的 `es2015` 被归为补值，而非替换。

下列运行器统一设置不计入上表的用例级指令差异。三组都有运行器统一加的 `newLine`、`noErrorTruncation`、`skipDefaultLibCheck`，不是编译器默认值。也不只是选项问题：9 条的入口顺序不同；另 1 条（`moduleResolutionWithSymlinks_notInNodeModules`）连入口集合都不同。

实际检查内容以官方断言为准：41 条有预期诊断，另 50 条虽无诊断、却有类型和符号基线。剩余 6 条中，5 条有生成文件基线，1 条用于确保包导入解析不崩溃；不能从没有诊断推断没有运行检查器。

| 官方用例 | 实际验证的内容 |
| --- | --- |
| [`tsconfigSimpleTest`][simple] | 项目配置开启 `strictNullChecks` 后，`undefined` 赋给 `string` 要报 TS2322。没有相冲突的指令。 |
| [`defaultRootDirInheritedInclude`][include] | 继承的 `include` 纳入项目外的文件；诊断解释该文件来自哪个配置和匹配规则。 |
| [`pathsAliasTrailingSlashConflictWithAtTypes`][paths] | `paths` 映射到的声明应优先于 `@types`；官方核对解析轨迹以及源码的类型和符号。与选项同名的指令值和配置一致。 |
| [`sideEffectImports2`][sideeffect] | 四种设置下检查对 JavaScript 包的副作用导入；设置来自官方测试指令，配置只给出 `include`。 |
| [`maxNodeModuleJsDepthDefaultsToZero`][jsdepth] | 默认不深入检查 `node_modules` 的 JavaScript，并使用已有声明；运行器确实覆盖了 `moduleResolution`，但预期 TS2339 断言的是导入后的属性，不是覆盖优先级。 |

[逐案记录](../config/evidence/ts71/embedded-config-gaps.json)列出完整 ID、选项替换、入口差异、诊断码和现有官方基线类型；另有 28 个需要官方进程内内容映射的实例，不属于这 97 个。`no-additional-case-options` 不代表没有额外运行条件。

旧有两个入口不能直接合并这次调用。[`openProjects`][snapshot] 只接收配置路径；[`createPrograms`][create-program] 接收入口和选项，创建的却是没有原配置语法树的另一个 Program。本地用发布版在同一个快照里同时调用两者：配置打开的 Program 保留 `strictNullChecks: true` 和配置文件，并报 TS2322；显式设为 `false` 的 Program 不报错，但没有配置文件。两个 Program 并未合并。真实 `tsc -p` 的旗标则[在配置解析时传入][cli-parse]，与这批官方测试解析后再施加条件的顺序不同。

### 原配置诊断回放的单实例 pilot

固定发布版还提供 `createPrograms.options.configFileParsingDiagnostics`。新的回放层先在原文件树中打开原配置，核对原配置路径和字节，取得原解析诊断与项目引用并释放该解析快照；随后按官方入口集合及顺序、运行器实际选项和原 `configFilePath` 创建独立的 pre／post Program。pre 强制 `traceResolution: false`，post 先 emit 再取诊断，诊断阶段仍按官方两 Program 边界执行。两遍都核对实际选项、入口和原配置诊断，不用虚拟 `extends` 文件。

这条路线有两个已实测的限制。synthetic Program 不携带原配置 AST，Program 阶段依赖 AST 定位的诊断会失去文件和位置；例如 `bundlerOptionsCompat` 的 TS5095／TS5109 在回放后没有原配置位置。非空原解析诊断经 API 往返也会丢失文件名和起止位置，回放层因此直接拒绝这类实例，而不是补字段冒充相符。只有原配置解析诊断为空、且最终官方诊断及适用断言逐案相符的实例才能使用此路径。

[`official-ts71-program-replay.ts`](../scripts/official-ts71-program-replay.ts) 目前只接纳 `compiler/tsconfigSimpleTest.ts#default`。[逐案证据](../config/evidence/ts71/original-config-program-replay-darwin-arm64.json)保留原配置摘要、空的原配置诊断、实际选项、入口顺序、独立快照和一条 TS2322；类型、符号及生成的 `foo.js` 也与官方基线相符。报告明确标记配置 AST 未传输、非空配置诊断未支持、`virtualInheritedConfig: false`，并保持 `officialInstances: 97`、`officialSuiteComparisonsAdded: 0`。这是原配置回放路线证据，尚未增加正式比较数，也不关闭其余实例。

```sh
bun scripts/official-ts71-program-replay.ts /path/to/pinned-TypeScript /tmp/ts71-program-replay.json
```

对不依赖原配置身份的实例，可以在原文件旁生成虚拟 `tsconfig-cli.json`，用 `extends` 保留原文件，再让检查器显式打开新配置。逐案核对官方入口和真正的断言，报告须列出虚拟文件内容与原配置摘要。通过这条路径的结果标为「通过虚拟继承配置验证」，与原样执行分开。

[`official-ts71-config-overlay.ts`](../scripts/official-ts71-config-overlay.ts) 已验证 **29 条**：`sideEffectImports2` 四种组合、声明输出 `declarationEmitJsReExportDefault`、继承包导出配置并产生 TS2454 的 `tsconfigExtendsPackageJsonExportsWildcard`，两条包 `imports` 通配符用例（分别为 TS5097、零诊断；同时核对实际解析到的文件），以及 `tsconfigSimpleTest`（TS2322、类型和符号查询及生成的 `foo.js` 都与官方基线相符）。另外三条逐文件核对了路径映射、包自引用及符号链接场景的完整 JS 产物，包含两个不同目录下同名的 `index.js`。另三条核对了三斜线类型引用实际选中的 `.d.mts`／`.d.cts`、完整诊断及相关信息；显式 `require` 的一条还逐字节匹配了声明产物。两条检查 `noEmit` 与 `composite`／`incremental`，实际查询的类型、符号与官方基线一致，且没有生成文件。另四条逐文件核对完整类型和符号记录，分别检查增量项目、依赖声明诊断的抑制，以及路径映射到声明文件；有产物的三条还逐字节核对 JS。这不是 97 条的等价性结论，也不覆盖另外 28 个进程内内容映射用例。没有核实等价性或无法原样执行的实例仍逐条保留缺口。

两条 `composite` 用例分别核对 `outDir` 和 `declarationDir`：类型、符号、JS、声明文件，以及 `noCheck` 重跑生成的产物均相符。相近的 `declaration: true` 用例还有独立重编译声明文件的诊断断言，仍未验证。

六条过时编译选项用例都保留了原配置上的八条诊断，并核对类型、符号和正常检查与 `noCheck` 两次运行的 JS 产物。原文件的诊断位置直接比较，不从派生配置重新映射。

启用 `--all-embedded` 后，报告按固定清单逐条记录全部 97 个实例。macOS arm64 的发布版实测：**29 条已核对官方断言**；46 条诊断相符、其余断言尚未核对；9 条诊断不同；另外 13 条在诊断前就发现入口或实际选项不同。比如 `bundlerOptionsCompat` 的两个诊断码相同，但诊断位置从原始 `tsconfig.json` 移到派生文件，因此不能认作相符。带盘符的虚拟文件树保留原盘符，不改成宿主路径。报告保留实际和预期差异，不改变原样执行计数。退出码为零表示报告生成成功且已登记的断言核对通过；覆盖是否完整单看 `coverageComplete`。

```sh
bun scripts/official-ts71-config-overlay.ts /path/to/pinned-TypeScript /tmp/ts71-overlay.json --all-embedded
```

## 28 个内容映射 Program 实例

这 28 个实例来自 25 个源用例，官方实际运行；不可归入官方排除。它们检查非 TypeScript 文件扩展名的转换、诊断位置映射、附加类型声明或输出文件名等行为。它们的原配置、入口和文件树已经核实，缺的是调用：官方测试用的[映射插件宿主][mapper-harness]把固定映射器名称交给[内置测试实现][mapper-registry]，并不执行用例配置里的外部命令。

发布版 Async API 的 `runExternalCode` 使用[真实子进程入口][mapper-release]，不是官方测试的内置映射器。仅加 `extends`，或开启该选项去运行用例自带的命令，都不能还原官方调用。要补测，必须为固定语料提供经过校验的映射器实现，并证明转换文本、位置映射和相关断言等价；普通候选和上传项目不启用外部命令。逐案 ID 见[本地 Program 快照][program-local]的缺口记录。

## 命令行、构建与监听

用例先按官方调用清单保留，再按**实际断言**分开记账：只检查帮助文字、配置模板、清理文件等行为的实例可暂缓；同时检查类型诊断的实例仍在覆盖范围内。`--listFilesOnly` 不能作为筛除条件：TS 7.1 发布版在跳过生成文件前仍收集语义诊断，而且官方增量用例后续阶段实际构建。对于监听与构建也看完整序列，不能用第一阶段的参数替整条用例分类。

第一批确认 **48 条不涉及源码类型检查**：单次 CLI 38 条（配置展示、初始化、帮助和版本），Build 7 条（帮助、参数、清理或 dry build），Watch 3 条（启动时初始化或拒绝参数，未进入监听）。[逐案标注](../config/evidence/ts71/cli-typecheck-scope.json)保留 ID、官方源码与基线位置、判断理由、以后要核对的结果。另列 16 条不能暂缓的例子（2 条文件列表、14 条诊断颜色）。未标注的实例不因没有分类而暂缓。

后续实现这些暂缓用例时，按原调用复现其退出状态、文字和文件效果；不要把这类结果算成类型诊断比较。对官方在测类型、但还不能还原调用的实例，仍标记「未覆盖」。

[pin]: https://github.com/microsoft/TypeScript/tree/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc
[simple]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/testdata/tests/cases/compiler/tsconfigSimpleTest.ts
[include]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/testdata/tests/cases/compiler/defaultRootDirInheritedInclude.ts
[paths]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/testdata/tests/cases/compiler/pathsAliasTrailingSlashConflictWithAtTypes.ts
[sideeffect]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/testdata/tests/cases/compiler/sideEffectImports2.ts
[jsdepth]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/testdata/tests/cases/compiler/maxNodeModuleJsDepthDefaultsToZero.ts

[snapshot]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/internal/api/proto.go#L389-L411
[create-program]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/internal/api/proto.go#L454-L488
[cli-parse]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/internal/execute/tsc.go#L204-L226
[mapper-harness]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/internal/testutil/harnessutil/harnessutil.go#L194-L222
[mapper-registry]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/internal/testutil/contentmappertest/registry.go#L32-L60
[mapper-release]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/cmd/tsc/api.go#L60-L70
[program-local]: https://johnhax.net/tsc-compa/official-coverage/#snapshot-ts7-program-local
