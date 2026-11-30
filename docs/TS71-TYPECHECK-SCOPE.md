# TS 7.1.0-beta：类型检查覆盖与暂缓范围

**覆盖不完整。** 本页依据 [TypeScript 固定提交][pin] 区分三个状态：官方运行器排除、本项目因断言不涉及类型检查而暂缓、官方执行但本项目仍未覆盖。已完成比较但有差异是比较结果，不属于这三种状态。TS 5.9／6.0 不沿用本页的划分。

## 97 个嵌入 `tsconfig.json` 的 Program 实例

**这 97 个实例仍是覆盖缺口，不是 97 个设置冲突测试。** 它们来自 94 个源用例。本地对账从固定官方清单取出这 97 个 ID，用 TS 7.1.0-beta 发布版 `openProjects` 读取未改写的配置和文件树，再把读取结果与官方运行器实际使用的设置、入口和参考结果对照。这一步用于了解缺口，不计作候选执行或比较。

| 官方测试指令对已解析配置的影响 | 实例数 |
| --- | ---: |
| 替换了配置里已有的不同值：7 条换 `target`，1 条换 `moduleResolution` | 8 |
| 只补了配置未设置的选项，没有替换不同值 | 67 |
| 既不补选项、也不替换不同值（可能重复指定同一值） | 22 |

三组都有运行器统一加的 `newLine`、`noErrorTruncation`、`skipDefaultLibCheck`，不是编译器默认值。也不只是选项问题：9 条的入口顺序不同；另 1 条（`moduleResolutionWithSymlinks_notInNodeModules`）连入口集合都不同。

实际检查内容以官方断言为准：41 条有预期诊断，另 50 条虽无诊断、却有类型和符号基线。剩余 6 条中，5 条有生成文件基线，1 条用于确保包导入解析不崩溃；不能从没有诊断推断没有运行检查器。

| 官方用例 | 实际验证的内容 |
| --- | --- |
| [`tsconfigSimpleTest`][simple] | 项目配置开启 `strictNullChecks` 后，`undefined` 赋给 `string` 要报 TS2322。没有相冲突的指令。 |
| [`defaultRootDirInheritedInclude`][include] | 继承的 `include` 纳入项目外的文件；诊断解释该文件来自哪个配置和匹配规则。 |
| [`pathsAliasTrailingSlashConflictWithAtTypes`][paths] | `paths` 映射到的声明应优先于 `@types`；官方核对解析轨迹以及源码的类型和符号。与选项同名的指令值和配置一致。 |
| [`sideEffectImports2`][sideeffect] | 四种设置下检查对 JavaScript 包的副作用导入；设置来自官方测试指令，配置只给出 `include`。 |
| [`maxNodeModuleJsDepthDefaultsToZero`][jsdepth] | 默认不深入检查 `node_modules` 的 JavaScript，并使用已有声明；运行器确实覆盖了 `moduleResolution`，但预期 TS2339 断言的是导入后的属性，不是覆盖优先级。 |

[逐案记录](../config/evidence/ts71/embedded-config-gaps.json)列出完整 ID、选项替换、入口差异、诊断码和现有官方基线类型；另有 28 个需要官方进程内内容映射的实例，不属于这 97 个。`no-additional-case-options` 不代表没有额外运行条件。

要补上这些 Program 缺口，检查器入口必须同时使用原配置、官方运行条件和官方规定的入口。先用没有用例级选项差异、但有可核对诊断的实例验证，再扩到有覆盖值和入口差异的实例。不把改写配置或另跑一次普通 `tsc -p` 得到的诊断算成这批实例已覆盖。若当前公开接口无法提供同样的调用，逐案维持「未覆盖」。

[pin]: https://github.com/microsoft/TypeScript/tree/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc
[simple]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/testdata/tests/cases/compiler/tsconfigSimpleTest.ts
[include]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/testdata/tests/cases/compiler/defaultRootDirInheritedInclude.ts
[paths]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/testdata/tests/cases/compiler/pathsAliasTrailingSlashConflictWithAtTypes.ts
[sideeffect]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/testdata/tests/cases/compiler/sideEffectImports2.ts
[jsdepth]: https://github.com/microsoft/TypeScript/blob/3e9236361fa97a9e6c685f4833ac457ae2d8c50a/tsc/testdata/tests/cases/compiler/maxNodeModuleJsDepthDefaultsToZero.ts
