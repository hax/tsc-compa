# tsc-compa 兼容性报告 — 7.1.1-rc-official

> 本次运行未启用门禁（未传 `--gate`）｜诊断命中率 100.0%｜假阳性 0 例 / 0 条｜漏报 0｜错锚 0｜跳过 0
>
> 兼容档 通过 120 / 失败 0 / 无法确认 0｜严格一致档 通过 0 / 失败 0 / 无法确认 120

## 运行信息

| 项 | 值 |
| --- | --- |
| 生成时间 | 2026-12-06T14:45:15.483Z |
| 套件 / 模式 | manifest / official（可作兼容性结论） |
| 基线 | 7.1.1-rc-official |
| 实现 | typescript (Version 7.1.1-rc) · 二进制 `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/typescript-7-1/bin/tsc`（sha256 `2219f428a7e5`） |
| 期望源 | tsc · tsc `7.1.1-rc` |
| 语料 | `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/.cache/typescript-rc/tsc/testdata/tests/cases`（pin `microsoft/TypeScript@75280642094620aaa7fa01077be1f456d0178655`） |
| 用例列表 | `config/official-baseline-cases-ts71.json` |
| 用例列表 SHA-256 | `53cf43329af9b662d5e9fad3a6f95a6d4fca37bcf08d0743f16ba07eb3320005` |
| 选项策略 | 对齐设置（候选使用参考配置的基础参数） |
| 原始运行参数 | 未提供 |
| 参考基础参数 | `--noEmit` `--ignoreConfig` `--pretty` `false` `--target` `es2026` `--module` `es2022` `--moduleResolution` `bundler` `--strict` `true` `--skipDefaultLibCheck` `--noErrorTruncation` |
| 候选基础参数 | `--noEmit` `--ignoreConfig` `--pretty` `false` `--target` `es2026` `--module` `es2022` `--moduleResolution` `bundler` `--strict` `true` `--skipDefaultLibCheck` `--noErrorTruncation` |
| 参考来源 | tsc `7.1.1-rc` · bin `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/typescript-7-1/bin/tsc` · sha256 `2219f428a7e5` · 原生 `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/@typescript/typescript-darwin-arm64/lib/tsc` · 原生 sha256 `3d4f852fc740` · 源 `tsc` · 语料 `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/.cache/typescript-rc/tsc/testdata/tests/cases` · pin `microsoft/TypeScript@75280642094620aaa7fa01077be1f456d0178655` |
| 候选来源 | 名称 typescript (Version 7.1.1-rc) · 版本 `Version 7.1.1-rc` · bin `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/typescript-7-1/bin/tsc` · sha256 `2219f428a7e5` · 原生 `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/@typescript/typescript-darwin-arm64/lib/tsc` · 原生 sha256 `3d4f852fc740` |
| 运行环境 | `Bun 1.4.5 (a7733435cf40429e3b35c36072769df2052b80f1)` · `darwin/arm64` |
| 适配器 | `tsc-cli:/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/typescript-7-1/bin/tsc` |
| 用例 | 选中 120（源用例）/ 实际 120（展开后）：跑 120，跳过 0

## 摘要

| 指标 | 值 | 说明 |
| --- | --- | --- |
| 兼容档 | 通过 120 / 失败 0 / 无法确认 0 | 参考诊断是否都能在同一文件、同一起点找到对应 |
| 严格一致档 | 通过 0 / 失败 0 / 无法确认 120 | 全部诊断信息和输出相同 |
| 两档未确认 | 0 / 120 | 兼容 / 严格一致中无法确认的用例数；不等同于失败；旧报告没有此项时不显示 0 |
| 诊断命中率 | 100.0% | 385/385 条期望诊断位置命中 |
| 假阳性 | 0 例 / 0 条 | 实现多报、官方期望没有的诊断 |
| 漏报 | 0 条 | 官方期望有、实现没报的诊断 |
| 错锚 | 0 例 / 0 条 | 同文件同码、位置不同（单独统计，不计 fp/miss） |
| 跳过 | 0 例 | 没有跳过 |
| 兼容通过（旧字段） | 120/120 例 | 来自 metrics.totals.passCases（新口径为兼容档通过数）；严格一致看上一行 |

## 两档比较

| 档位 | 通过 | 失败 | 无法确认 |
| --- | ---: | ---: | ---: |
| 兼容档 | 120 | 0 | 0 |
| 严格一致档 | 0 | 0 | 120 |

| 字段 | 相同 | 不同 | 未提供 |
| --- | ---: | ---: | ---: |
| 诊断码（等价码差异） | 120 | 0 | 0 |
| 严重级别 | 120 | 0 | 0 |
| 主诊断位置 | 120 | 0 | 0 |
| 标记范围 | 0 | 0 | 120 |
| 首行文字 | 120 | 0 | 0 |
| 消息链 | 0 | 0 | 120 |
| related 信息 | 0 | 0 | 120 |
| 其他诊断属性 | 0 | 0 | 120 |
| 诊断数量 | 120 | 0 | 0 |
| 输出顺序 | 120 | 0 | 0 |
| 完整输出 | 120 | 0 | 0 |

### 逐案比较

<details>
<summary>`compiler/ArrowFunctionExpression1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2369 → TS2369；error → error；A parameter property is only allowed in a constructor implementation. → A parameter property is only allowed in a constructor implementation.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
ArrowFunctionExpression1.ts(1,10): error TS2369: A parameter property is only allowed in a constructor implementation.
```

- 完整输出（候选）：

```
ArrowFunctionExpression1.ts(1,10): error TS2369: A parameter property is only allowed in a constructor implementation.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/FunctionDeclaration6.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS7010 → TS7010；error → error；'foo', which lacks return-type annotation, implicitly has an 'any' return type. → 'foo', which lacks return-type annotation, implicitly has an 'any' return type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2389 → TS2389；error → error；Function implementation name must be 'foo'. → Function implementation name must be 'foo'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
FunctionDeclaration6.ts(2,14): error TS7010: 'foo', which lacks return-type annotation, implicitly has an 'any' return type.
FunctionDeclaration6.ts(3,14): error TS2389: Function implementation name must be 'foo'.
```

- 完整输出（候选）：

```
FunctionDeclaration6.ts(2,14): error TS7010: 'foo', which lacks return-type annotation, implicitly has an 'any' return type.
FunctionDeclaration6.ts(3,14): error TS2389: Function implementation name must be 'foo'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/accessStaticMemberFromInstanceMethod01.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property 'foo' has no initializer and is not definitely assigned in the constructor. → Property 'foo' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2304 → TS2304；error → error；Cannot find name 'foo'. → Cannot find name 'foo'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
accessStaticMemberFromInstanceMethod01.ts(2,5): error TS2564: Property 'foo' has no initializer and is not definitely assigned in the constructor.
accessStaticMemberFromInstanceMethod01.ts(5,17): error TS2304: Cannot find name 'foo'.
```

- 完整输出（候选）：

```
accessStaticMemberFromInstanceMethod01.ts(2,5): error TS2564: Property 'foo' has no initializer and is not definitely assigned in the constructor.
accessStaticMemberFromInstanceMethod01.ts(5,17): error TS2304: Cannot find name 'foo'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/anyIndexedAccessArrayNoException.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2538 → TS2538；error → error；Type '[]' cannot be used as an index type. → Type '[]' cannot be used as an index type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
anyIndexedAccessArrayNoException.ts(1,12): error TS2538: Type '[]' cannot be used as an index type.
```

- 完整输出（候选）：

```
anyIndexedAccessArrayNoException.ts(1,12): error TS2538: Type '[]' cannot be used as an index type.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/arrayAssignmentTest6.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'null' is not assignable to type 'ILineTokens'. → Type 'null' is not assignable to type 'ILineTokens'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
arrayAssignmentTest6.ts(16,13): error TS2322: Type 'null' is not assignable to type 'ILineTokens'.
```

- 完整输出（候选）：

```
arrayAssignmentTest6.ts(16,13): error TS2322: Type 'null' is not assignable to type 'ILineTokens'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/arrowFunctionInConstructorArgument1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2304 → TS2304；error → error；Cannot find name 'asdf'. → Cannot find name 'asdf'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
arrowFunctionInConstructorArgument1.ts(4,30): error TS2304: Cannot find name 'asdf'.
```

- 完整输出（候选）：

```
arrowFunctionInConstructorArgument1.ts(4,30): error TS2304: Cannot find name 'asdf'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/assignmentCompatBug5.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2353 → TS2353；error → error；Object literal may only specify known properties, and 'b' does not exist in type '{ a: number; }'. → Object literal may only specify known properties, and 'b' does not exist in type '{ a: number; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type 'string' is not assignable to type 'number'. → Type 'string' is not assignable to type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2322 → TS2322；error → error；Type 'string' is not assignable to type 'number'. → Type 'string' is not assignable to type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2345 → TS2345；error → error；Argument of type '(s: string) => void' is not assignable to parameter of type '(n: number) => number'. → Argument of type '(s: string) => void' is not assignable to parameter of type '(n: number) => number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2345 → TS2345；error → error；Argument of type '(n: number) => void' is not assignable to parameter of type '(n: number) => number'. → Argument of type '(n: number) => void' is not assignable to parameter of type '(n: number) => number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 5 条，候选 5 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
assignmentCompatBug5.ts(2,8): error TS2353: Object literal may only specify known properties, and 'b' does not exist in type '{ a: number; }'.
assignmentCompatBug5.ts(5,7): error TS2322: Type 'string' is not assignable to type 'number'.
assignmentCompatBug5.ts(5,12): error TS2322: Type 'string' is not assignable to type 'number'.
assignmentCompatBug5.ts(8,6): error TS2345: Argument of type '(s: string) => void' is not assignable to parameter of type '(n: number) => number'.
  Types of parameters 's' and 'n' are incompatible.
    Type 'number' is not assignable to type 'string'.
assignmentCompatBug5.ts(9,6): error TS2345: Argument of type '(n: number) => void' is not assignable to parameter of type '(n: number) => number'.
  Type 'void' is not assignable to type 'number'.
```

- 完整输出（候选）：

```
assignmentCompatBug5.ts(2,8): error TS2353: Object literal may only specify known properties, and 'b' does not exist in type '{ a: number; }'.
assignmentCompatBug5.ts(5,7): error TS2322: Type 'string' is not assignable to type 'number'.
assignmentCompatBug5.ts(5,12): error TS2322: Type 'string' is not assignable to type 'number'.
assignmentCompatBug5.ts(8,6): error TS2345: Argument of type '(s: string) => void' is not assignable to parameter of type '(n: number) => number'.
  Types of parameters 's' and 'n' are incompatible.
    Type 'number' is not assignable to type 'string'.
assignmentCompatBug5.ts(9,6): error TS2345: Argument of type '(n: number) => void' is not assignable to parameter of type '(n: number) => number'.
  Type 'void' is not assignable to type 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/assignmentCompatability20.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '{ one: string[]; }'. → Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '{ one: string[]; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
assignmentCompatability20.ts(9,1): error TS2322: Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '{ one: string[]; }'.
  Types of property 'one' are incompatible.
    Type 'number' is not assignable to type 'string[]'.
```

- 完整输出（候选）：

```
assignmentCompatability20.ts(9,1): error TS2322: Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '{ one: string[]; }'.
  Types of property 'one' are incompatible.
    Type 'number' is not assignable to type 'string[]'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/assignmentCompatability34.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '&lt;Tnumber>(a: Tnumber) => Tnumber'. → Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '&lt;Tnumber>(a: Tnumber) => Tnumber'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
assignmentCompatability34.ts(9,1): error TS2322: Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '&lt;Tnumber>(a: Tnumber) => Tnumber'.
  Type 'interfaceWithPublicAndOptional&lt;number, string>' provides no match for the signature '&lt;Tnumber>(a: Tnumber): Tnumber'.
```

- 完整输出（候选）：

```
assignmentCompatability34.ts(9,1): error TS2322: Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '&lt;Tnumber>(a: Tnumber) => Tnumber'.
  Type 'interfaceWithPublicAndOptional&lt;number, string>' provides no match for the signature '&lt;Tnumber>(a: Tnumber): Tnumber'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/assignmentCompatability_checking-apply-member-off-of-function-interface.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'string' is not assignable to type 'Applicable'. → Type 'string' is not assignable to type 'Applicable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2741 → TS2741；error → error；Property 'apply' is missing in type 'string[]' but required in type 'Applicable'. → Property 'apply' is missing in type 'string[]' but required in type 'Applicable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2322 → TS2322；error → error；Type 'number' is not assignable to type 'Applicable'. → Type 'number' is not assignable to type 'Applicable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2741 → TS2741；error → error；Property 'apply' is missing in type '{}' but required in type 'Applicable'. → Property 'apply' is missing in type '{}' but required in type 'Applicable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2345 → TS2345；error → error；Argument of type 'string' is not assignable to parameter of type 'Applicable'. → Argument of type 'string' is not assignable to parameter of type 'Applicable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2741 → TS2741；error → error；Property 'apply' is missing in type 'string[]' but required in type 'Applicable'. → Property 'apply' is missing in type 'string[]' but required in type 'Applicable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS2345 → TS2345；error → error；Argument of type 'number' is not assignable to parameter of type 'Applicable'. → Argument of type 'number' is not assignable to parameter of type 'Applicable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[7] ↔ actual[7]；TS2741 → TS2741；error → error；Property 'apply' is missing in type '{}' but required in type 'Applicable'. → Property 'apply' is missing in type '{}' but required in type 'Applicable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 8 条，候选 8 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(10,1): error TS2322: Type 'string' is not assignable to type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(11,1): error TS2741: Property 'apply' is missing in type 'string[]' but required in type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(12,1): error TS2322: Type 'number' is not assignable to type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(13,1): error TS2741: Property 'apply' is missing in type '{}' but required in type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(22,4): error TS2345: Argument of type 'string' is not assignable to parameter of type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(23,4): error TS2741: Property 'apply' is missing in type 'string[]' but required in type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(24,4): error TS2345: Argument of type 'number' is not assignable to parameter of type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(25,4): error TS2741: Property 'apply' is missing in type '{}' but required in type 'Applicable'.
```

- 完整输出（候选）：

```
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(10,1): error TS2322: Type 'string' is not assignable to type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(11,1): error TS2741: Property 'apply' is missing in type 'string[]' but required in type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(12,1): error TS2322: Type 'number' is not assignable to type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(13,1): error TS2741: Property 'apply' is missing in type '{}' but required in type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(22,4): error TS2345: Argument of type 'string' is not assignable to parameter of type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(23,4): error TS2741: Property 'apply' is missing in type 'string[]' but required in type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(24,4): error TS2345: Argument of type 'number' is not assignable to parameter of type 'Applicable'.
assignmentCompatability_checking-apply-member-off-of-function-interface.ts(25,4): error TS2741: Property 'apply' is missing in type '{}' but required in type 'Applicable'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/augmentedClassWithPrototypePropertyOnModule.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2300 → TS2300；error → error；Duplicate identifier 'prototype'. → Duplicate identifier 'prototype'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
augmentedClassWithPrototypePropertyOnModule.ts(3,9): error TS2300: Duplicate identifier 'prototype'.
```

- 完整输出（候选）：

```
augmentedClassWithPrototypePropertyOnModule.ts(3,9): error TS2300: Duplicate identifier 'prototype'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/autolift3.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2339 → TS2339；error → error；Property 'foo' does not exist on type 'B'. → Property 'foo' does not exist on type 'B'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
autolift3.ts(26,3): error TS2339: Property 'foo' does not exist on type 'B'.
```

- 完整输出（候选）：

```
autolift3.ts(26,3): error TS2339: Property 'foo' does not exist on type 'B'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/bestCommonTypeReturnStatement.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'null' is not assignable to type 'IPromise&lt;void>'. → Type 'null' is not assignable to type 'IPromise&lt;void>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type 'null' is not assignable to type 'IPromise&lt;any>'. → Type 'null' is not assignable to type 'IPromise&lt;any>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
bestCommonTypeReturnStatement.ts(11,32): error TS2322: Type 'null' is not assignable to type 'IPromise&lt;void>'.
bestCommonTypeReturnStatement.ts(12,31): error TS2322: Type 'null' is not assignable to type 'IPromise&lt;any>'.
```

- 完整输出（候选）：

```
bestCommonTypeReturnStatement.ts(11,32): error TS2322: Type 'null' is not assignable to type 'IPromise&lt;void>'.
bestCommonTypeReturnStatement.ts(12,31): error TS2322: Type 'null' is not assignable to type 'IPromise&lt;any>'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --allowUnreachableCode true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --allowUnreachableCode true`
- 用例选项：`target=es2015` `allowUnreachableCode=true`

</details>

<details>
<summary>`compiler/blockScopedFunctionDeclarationStrictES6.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2304 → TS2304；error → error；Cannot find name 'foo'. → Cannot find name 'foo'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
blockScopedFunctionDeclarationStrictES6.ts(6,1): error TS2304: Cannot find name 'foo'.
```

- 完整输出（候选）：

```
blockScopedFunctionDeclarationStrictES6.ts(6,1): error TS2304: Cannot find name 'foo'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target ES6`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target ES6`
- 用例选项：`target=ES6`

</details>

<details>
<summary>`compiler/callOverloads4.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2814 → TS2814；error → error；Function with bodies can only merge with classes that are ambient. → Function with bodies can only merge with classes that are ambient.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2391 → TS2391；error → error；Function implementation is missing or not immediately following the declaration. → Function implementation is missing or not immediately following the declaration.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2814 → TS2814；error → error；Function with bodies can only merge with classes that are ambient. → Function with bodies can only merge with classes that are ambient.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2813 → TS2813；error → error；Class declaration cannot implement overload list for 'Foo'. → Class declaration cannot implement overload list for 'Foo'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 4 条，候选 4 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
callOverloads4.ts(1,10): error TS2814: Function with bodies can only merge with classes that are ambient.
callOverloads4.ts(2,10): error TS2391: Function implementation is missing or not immediately following the declaration.
callOverloads4.ts(2,10): error TS2814: Function with bodies can only merge with classes that are ambient.
callOverloads4.ts(3,7): error TS2813: Class declaration cannot implement overload list for 'Foo'.
```

- 完整输出（候选）：

```
callOverloads4.ts(1,10): error TS2814: Function with bodies can only merge with classes that are ambient.
callOverloads4.ts(2,10): error TS2391: Function implementation is missing or not immediately following the declaration.
callOverloads4.ts(2,10): error TS2814: Function with bodies can only merge with classes that are ambient.
callOverloads4.ts(3,7): error TS2813: Class declaration cannot implement overload list for 'Foo'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/capturedLetConstInLoop8_ES6.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '1' have no overlap. → This comparison appears to be unintentional because the types '0' and '1' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '1' have no overlap. → This comparison appears to be unintentional because the types '0' and '1' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '1' have no overlap. → This comparison appears to be unintentional because the types '0' and '1' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '1' have no overlap. → This comparison appears to be unintentional because the types '0' and '1' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '2' have no overlap. → This comparison appears to be unintentional because the types '0' and '2' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '2' have no overlap. → This comparison appears to be unintentional because the types '0' and '2' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '2' have no overlap. → This comparison appears to be unintentional because the types '0' and '2' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[7] ↔ actual[7]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '2' have no overlap. → This comparison appears to be unintentional because the types '0' and '2' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[8] ↔ actual[8]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '3' have no overlap. → This comparison appears to be unintentional because the types '0' and '3' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[9] ↔ actual[9]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '1' have no overlap. → This comparison appears to be unintentional because the types '0' and '1' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[10] ↔ actual[10]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '1' have no overlap. → This comparison appears to be unintentional because the types '0' and '1' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[11] ↔ actual[11]；TS2367 → TS2367；error → error；This comparison appears to be unintentional because the types '0' and '2' have no overlap. → This comparison appears to be unintentional because the types '0' and '2' have no overlap.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - …… 共 16 对
- 诊断原文：参考 16 条，候选 16 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
capturedLetConstInLoop8_ES6.ts(73,21): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(76,21): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(79,21): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(82,21): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(86,21): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(89,21): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(92,21): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(95,21): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(98,21): error TS2367: This comparison appears to be unintentional because the types '0' and '3' have no overlap.
capturedLetConstInLoop8_ES6.ts(102,17): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(105,17): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(108,17): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(111,17): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(114,17): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(117,17): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(120,17): error TS2367: This comparison appears to be unintentional because the types '0' and '3' have no overlap.
```

- 完整输出（候选）：

```
capturedLetConstInLoop8_ES6.ts(73,21): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(76,21): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(79,21): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(82,21): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(86,21): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(89,21): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(92,21): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(95,21): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(98,21): error TS2367: This comparison appears to be unintentional because the types '0' and '3' have no overlap.
capturedLetConstInLoop8_ES6.ts(102,17): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(105,17): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
capturedLetConstInLoop8_ES6.ts(108,17): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(111,17): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(114,17): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(117,17): error TS2367: This comparison appears to be unintentional because the types '0' and '2' have no overlap.
capturedLetConstInLoop8_ES6.ts(120,17): error TS2367: This comparison appears to be unintentional because the types '0' and '3' have no overlap.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target ES6`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target ES6`
- 用例选项：`target=ES6`

</details>

<details>
<summary>`compiler/checkSuperCallBeforeThisAccess.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS17009 → TS17009；error → error；'super' must be called before accessing 'this' in the constructor of a derived class. → 'super' must be called before accessing 'this' in the constructor of a derived class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS17009 → TS17009；error → error；'super' must be called before accessing 'this' in the constructor of a derived class. → 'super' must be called before accessing 'this' in the constructor of a derived class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS17011 → TS17011；error → error；'super' must be called before accessing a property of 'super' in the constructor of a derived class. → 'super' must be called before accessing a property of 'super' in the constructor of a derived class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2855 → TS2855；error → error；Class field 'x' defined by the parent class is not accessible in the child class via super. → Class field 'x' defined by the parent class is not accessible in the child class via super.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2855 → TS2855；error → error；Class field 'x' defined by the parent class is not accessible in the child class via super. → Class field 'x' defined by the parent class is not accessible in the child class via super.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2855 → TS2855；error → error；Class field 'x' defined by the parent class is not accessible in the child class via super. → Class field 'x' defined by the parent class is not accessible in the child class via super.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS17009 → TS17009；error → error；'super' must be called before accessing 'this' in the constructor of a derived class. → 'super' must be called before accessing 'this' in the constructor of a derived class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[7] ↔ actual[7]；TS17009 → TS17009；error → error；'super' must be called before accessing 'this' in the constructor of a derived class. → 'super' must be called before accessing 'this' in the constructor of a derived class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[8] ↔ actual[8]；TS17011 → TS17011；error → error；'super' must be called before accessing a property of 'super' in the constructor of a derived class. → 'super' must be called before accessing a property of 'super' in the constructor of a derived class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[9] ↔ actual[9]；TS2855 → TS2855；error → error；Class field 'x' defined by the parent class is not accessible in the child class via super. → Class field 'x' defined by the parent class is not accessible in the child class via super.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[10] ↔ actual[10]；TS17009 → TS17009；error → error；'super' must be called before accessing 'this' in the constructor of a derived class. → 'super' must be called before accessing 'this' in the constructor of a derived class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[11] ↔ actual[11]；TS17009 → TS17009；error → error；'super' must be called before accessing 'this' in the constructor of a derived class. → 'super' must be called before accessing 'this' in the constructor of a derived class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - …… 共 18 对
- 诊断原文：参考 18 条，候选 18 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
checkSuperCallBeforeThisAccess.ts(7,18): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(8,18): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(9,18): error TS17011: 'super' must be called before accessing a property of 'super' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(9,24): error TS2855: Class field 'x' defined by the parent class is not accessible in the child class via super.
checkSuperCallBeforeThisAccess.ts(12,30): error TS2855: Class field 'x' defined by the parent class is not accessible in the child class via super.
checkSuperCallBeforeThisAccess.ts(17,28): error TS2855: Class field 'x' defined by the parent class is not accessible in the child class via super.
checkSuperCallBeforeThisAccess.ts(20,22): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(21,22): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(22,22): error TS17011: 'super' must be called before accessing a property of 'super' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(22,28): error TS2855: Class field 'x' defined by the parent class is not accessible in the child class via super.
checkSuperCallBeforeThisAccess.ts(30,30): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(39,22): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(43,18): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(44,18): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(45,18): error TS17011: 'super' must be called before accessing a property of 'super' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(45,24): error TS2855: Class field 'x' defined by the parent class is not accessible in the child class via super.
checkSuperCallBeforeThisAccess.ts(59,27): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(75,27): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
```

- 完整输出（候选）：

```
checkSuperCallBeforeThisAccess.ts(7,18): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(8,18): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(9,18): error TS17011: 'super' must be called before accessing a property of 'super' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(9,24): error TS2855: Class field 'x' defined by the parent class is not accessible in the child class via super.
checkSuperCallBeforeThisAccess.ts(12,30): error TS2855: Class field 'x' defined by the parent class is not accessible in the child class via super.
checkSuperCallBeforeThisAccess.ts(17,28): error TS2855: Class field 'x' defined by the parent class is not accessible in the child class via super.
checkSuperCallBeforeThisAccess.ts(20,22): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(21,22): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(22,22): error TS17011: 'super' must be called before accessing a property of 'super' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(22,28): error TS2855: Class field 'x' defined by the parent class is not accessible in the child class via super.
checkSuperCallBeforeThisAccess.ts(30,30): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(39,22): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(43,18): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(44,18): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(45,18): error TS17011: 'super' must be called before accessing a property of 'super' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(45,24): error TS2855: Class field 'x' defined by the parent class is not accessible in the child class via super.
checkSuperCallBeforeThisAccess.ts(59,27): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
checkSuperCallBeforeThisAccess.ts(75,27): error TS17009: 'super' must be called before accessing 'this' in the constructor of a derived class.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --strict true --target esnext --useDefineForClassFields false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --strict true --target esnext --useDefineForClassFields false`
- 用例选项：`strict=true` `target=esnext` `useDefineForClassFields=false`

</details>

<details>
<summary>`compiler/classExpressionTest2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2454 → TS2454；error → error；Variable 't' is used before being assigned. → Variable 't' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2454 → TS2454；error → error；Variable 'x' is used before being assigned. → Variable 'x' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
classExpressionTest2.ts(6,22): error TS2454: Variable 't' is used before being assigned.
classExpressionTest2.ts(6,25): error TS2454: Variable 'x' is used before being assigned.
```

- 完整输出（候选）：

```
classExpressionTest2.ts(6,22): error TS2454: Variable 't' is used before being assigned.
classExpressionTest2.ts(6,25): error TS2454: Variable 'x' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/classImplementsClass3.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2454 → TS2454；error → error；Variable 'c2' is used before being assigned. → Variable 'c2' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
classImplementsClass3.ts(13,5): error TS2454: Variable 'c2' is used before being assigned.
```

- 完整输出（候选）：

```
classImplementsClass3.ts(13,5): error TS2454: Variable 'c2' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/classOrder2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2449 → TS2449；error → error；Class 'B' used before its declaration. → Class 'B' used before its declaration.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
classOrder2.ts(1,17): error TS2449: Class 'B' used before its declaration.
```

- 完整输出（候选）：

```
classOrder2.ts(1,17): error TS2449: Class 'B' used before its declaration.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/cloduleGenericOnSelfMember.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property 'field' has no initializer and is not definitely assigned in the constructor. → Property 'field' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
cloduleGenericOnSelfMember.ts(2,5): error TS2564: Property 'field' has no initializer and is not definitely assigned in the constructor.
```

- 完整输出（候选）：

```
cloduleGenericOnSelfMember.ts(2,5): error TS2564: Property 'field' has no initializer and is not definitely assigned in the constructor.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/complicatedIndexedAccessKeyofReliesOnKeyofNeverUpperBound.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type '{ type: T; localChannelId: string; }' is not assignable to type 'NewChannel&lt;ChannelOfType&lt;T, EmailChannel> \| ChannelOfType&lt;T, TextChannel>>'. → Type '{ type: T; localChannelId: string; }' is not assignable to type 'NewChannel&lt;ChannelOfType&lt;T, EmailChannel> \| ChannelOfType&lt;T, TextChannel>>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
complicatedIndexedAccessKeyofReliesOnKeyofNeverUpperBound.ts(33,5): error TS2322: Type '{ type: T; localChannelId: string; }' is not assignable to type 'NewChannel&lt;ChannelOfType&lt;T, EmailChannel> | ChannelOfType&lt;T, TextChannel>>'.
  Type '{ type: T; localChannelId: string; }' is not assignable to type 'Pick&lt;ChannelOfType&lt;T, EmailChannel> | ChannelOfType&lt;T, TextChannel>, "type">'.
    Types of property 'type' are incompatible.
      Type 'T' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"] &amp; ChannelOfType&lt;T, TextChannel>["type"]'.
        Type 'string' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"] &amp; ChannelOfType&lt;T, TextChannel>["type"]'.
          Type 'string' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"] &amp; ChannelOfType&lt;T, TextChannel>["type"]'.
            Type 'string' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"]'.
              Type '"email"' is not assignable to type 'T &amp; "email"'.
                Type '"email"' is not assignable to type 'T'.
                  '"email"' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint '"email" | "text"'.
                    Type 'T' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"]'.
                      Type 'string' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"]'.
                        Type 'string' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"]'.
                          Type '"email"' is not assignable to type 'T &amp; "email"'.
                            Type '"email"' is not assignable to type 'T'.
                              '"email"' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint '"email" | "text"'.
                                Type 'T' is not assignable to type 'T &amp; "email"'.
                                  Type '"email" | "text"' is not assignable to type 'T &amp; "email"'.
                                    Type '"email"' is not assignable to type 'T &amp; "email"'.
                                      Type '"email"' is not assignable to type 'T'.
                                        '"email"' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint '"email" | "text"'.
                                          Type 'T' is not assignable to type '"email"'.
                                            Type '"email" | "text"' is not assignable to type '"email"'.
                                              Type '"text"' is not assignable to type '"email"'.
```

- 完整输出（候选）：

```
complicatedIndexedAccessKeyofReliesOnKeyofNeverUpperBound.ts(33,5): error TS2322: Type '{ type: T; localChannelId: string; }' is not assignable to type 'NewChannel&lt;ChannelOfType&lt;T, EmailChannel> | ChannelOfType&lt;T, TextChannel>>'.
  Type '{ type: T; localChannelId: string; }' is not assignable to type 'Pick&lt;ChannelOfType&lt;T, EmailChannel> | ChannelOfType&lt;T, TextChannel>, "type">'.
    Types of property 'type' are incompatible.
      Type 'T' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"] &amp; ChannelOfType&lt;T, TextChannel>["type"]'.
        Type 'string' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"] &amp; ChannelOfType&lt;T, TextChannel>["type"]'.
          Type 'string' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"] &amp; ChannelOfType&lt;T, TextChannel>["type"]'.
            Type 'string' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"]'.
              Type '"email"' is not assignable to type 'T &amp; "email"'.
                Type '"email"' is not assignable to type 'T'.
                  '"email"' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint '"email" | "text"'.
                    Type 'T' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"]'.
                      Type 'string' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"]'.
                        Type 'string' is not assignable to type 'ChannelOfType&lt;T, EmailChannel>["type"]'.
                          Type '"email"' is not assignable to type 'T &amp; "email"'.
                            Type '"email"' is not assignable to type 'T'.
                              '"email"' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint '"email" | "text"'.
                                Type 'T' is not assignable to type 'T &amp; "email"'.
                                  Type '"email" | "text"' is not assignable to type 'T &amp; "email"'.
                                    Type '"email"' is not assignable to type 'T &amp; "email"'.
                                      Type '"email"' is not assignable to type 'T'.
                                        '"email"' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint '"email" | "text"'.
                                          Type 'T' is not assignable to type '"email"'.
                                            Type '"email" | "text"' is not assignable to type '"email"'.
                                              Type '"text"' is not assignable to type '"email"'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/conditionalExpressionNewLine2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2304 → TS2304；error → error；Cannot find name 'a'. → Cannot find name 'a'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2304 → TS2304；error → error；Cannot find name 'b'. → Cannot find name 'b'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2304 → TS2304；error → error；Cannot find name 'c'. → Cannot find name 'c'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
conditionalExpressionNewLine2.ts(1,9): error TS2304: Cannot find name 'a'.
conditionalExpressionNewLine2.ts(2,5): error TS2304: Cannot find name 'b'.
conditionalExpressionNewLine2.ts(2,9): error TS2304: Cannot find name 'c'.
```

- 完整输出（候选）：

```
conditionalExpressionNewLine2.ts(1,9): error TS2304: Cannot find name 'a'.
conditionalExpressionNewLine2.ts(2,5): error TS2304: Cannot find name 'b'.
conditionalExpressionNewLine2.ts(2,9): error TS2304: Cannot find name 'c'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/conflictingTypeParameterSymbolTransfer.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2304 → TS2304；error → error；Cannot find name 'U'. → Cannot find name 'U'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2564 → TS2564；error → error；Property 'data' has no initializer and is not definitely assigned in the constructor. → Property 'data' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
conflictingTypeParameterSymbolTransfer.ts(13,16): error TS2304: Cannot find name 'U'.
conflictingTypeParameterSymbolTransfer.ts(29,5): error TS2564: Property 'data' has no initializer and is not definitely assigned in the constructor.
```

- 完整输出（候选）：

```
conflictingTypeParameterSymbolTransfer.ts(13,16): error TS2304: Cannot find name 'U'.
conflictingTypeParameterSymbolTransfer.ts(29,5): error TS2564: Property 'data' has no initializer and is not definitely assigned in the constructor.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/constraintErrors1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2304 → TS2304；error → error；Cannot find name 'hm'. → Cannot find name 'hm'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
constraintErrors1.ts(1,25): error TS2304: Cannot find name 'hm'.
```

- 完整输出（候选）：

```
constraintErrors1.ts(1,25): error TS2304: Cannot find name 'hm'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/constructorReturningAPrimitive.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'T' is not assignable to type 'B&lt;T>'. → Type 'T' is not assignable to type 'B&lt;T>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2409 → TS2409；error → error；Return type of constructor signature must be assignable to the instance type of the class. → Return type of constructor signature must be assignable to the instance type of the class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2454 → TS2454；error → error；Variable 'x' is used before being assigned. → Variable 'x' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
constructorReturningAPrimitive.ts(15,9): error TS2322: Type 'T' is not assignable to type 'B&lt;T>'.
constructorReturningAPrimitive.ts(15,9): error TS2409: Return type of constructor signature must be assignable to the instance type of the class.
constructorReturningAPrimitive.ts(15,16): error TS2454: Variable 'x' is used before being assigned.
```

- 完整输出（候选）：

```
constructorReturningAPrimitive.ts(15,9): error TS2322: Type 'T' is not assignable to type 'B&lt;T>'.
constructorReturningAPrimitive.ts(15,9): error TS2409: Return type of constructor signature must be assignable to the instance type of the class.
constructorReturningAPrimitive.ts(15,16): error TS2454: Variable 'x' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/contextualTyping2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2353 → TS2353；error → error；Object literal may only specify known properties, and 'name' does not exist in type '{ id: number; }'. → Object literal may only specify known properties, and 'name' does not exist in type '{ id: number; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
contextualTyping2.ts(1,32): error TS2353: Object literal may only specify known properties, and 'name' does not exist in type '{ id: number; }'.
```

- 完整输出（候选）：

```
contextualTyping2.ts(1,32): error TS2353: Object literal may only specify known properties, and 'name' does not exist in type '{ id: number; }'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/contextualTypingOfConditionalExpression2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type '((a: C) => number) \| ((b: number) => void)' is not assignable to type '(a: A) => void'. → Type '((a: C) => number) \| ((b: number) => void)' is not assignable to type '(a: A) => void'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
contextualTypingOfConditionalExpression2.ts(11,5): error TS2322: Type '((a: C) => number) | ((b: number) => void)' is not assignable to type '(a: A) => void'.
  Type '(b: number) => void' is not assignable to type '(a: A) => void'.
    Types of parameters 'b' and 'a' are incompatible.
      Type 'A' is not assignable to type 'number'.
```

- 完整输出（候选）：

```
contextualTypingOfConditionalExpression2.ts(11,5): error TS2322: Type '((a: C) => number) | ((b: number) => void)' is not assignable to type '(a: A) => void'.
  Type '(b: number) => void' is not assignable to type '(a: A) => void'.
    Types of parameters 'b' and 'a' are incompatible.
      Type 'A' is not assignable to type 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/controlFlowLoopAnalysis.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2345 → TS2345；error → error；Argument of type 'number \| undefined' is not assignable to parameter of type 'number'. → Argument of type 'number \| undefined' is not assignable to parameter of type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
controlFlowLoopAnalysis.ts(12,25): error TS2345: Argument of type 'number | undefined' is not assignable to parameter of type 'number'.
  Type 'undefined' is not assignable to type 'number'.
```

- 完整输出（候选）：

```
controlFlowLoopAnalysis.ts(12,25): error TS2345: Argument of type 'number | undefined' is not assignable to parameter of type 'number'.
  Type 'undefined' is not assignable to type 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strictNullChecks true --noImplicitAny true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strictNullChecks true --noImplicitAny true`
- 用例选项：`target=es2015` `strictNullChecks=true` `noImplicitAny=true`

</details>

<details>
<summary>`compiler/cyclicTypeInstantiation.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2454 → TS2454；error → error；Variable 'x' is used before being assigned. → Variable 'x' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2454 → TS2454；error → error；Variable 'x' is used before being assigned. → Variable 'x' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
cyclicTypeInstantiation.ts(6,12): error TS2454: Variable 'x' is used before being assigned.
cyclicTypeInstantiation.ts(14,12): error TS2454: Variable 'x' is used before being assigned.
```

- 完整输出（候选）：

```
cyclicTypeInstantiation.ts(6,12): error TS2454: Variable 'x' is used before being assigned.
cyclicTypeInstantiation.ts(14,12): error TS2454: Variable 'x' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/defaultBestCommonTypesHaveDecls.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2339 → TS2339；error → error；Property 'length' does not exist on type '{}'. → Property 'length' does not exist on type '{}'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2339 → TS2339；error → error；Property 'length' does not exist on type 'Object'. → Property 'length' does not exist on type 'Object'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2345 → TS2345；error → error；Argument of type '""' is not assignable to parameter of type '1'. → Argument of type '""' is not assignable to parameter of type '1'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2339 → TS2339；error → error；Property 'length' does not exist on type 'number'. → Property 'length' does not exist on type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2339 → TS2339；error → error；Property 'length' does not exist on type 'number'. → Property 'length' does not exist on type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 5 条，候选 5 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
defaultBestCommonTypesHaveDecls.ts(2,6): error TS2339: Property 'length' does not exist on type '{}'.
defaultBestCommonTypesHaveDecls.ts(5,6): error TS2339: Property 'length' does not exist on type 'Object'.
defaultBestCommonTypesHaveDecls.ts(8,24): error TS2345: Argument of type '""' is not assignable to parameter of type '1'.
defaultBestCommonTypesHaveDecls.ts(9,27): error TS2339: Property 'length' does not exist on type 'number'.
defaultBestCommonTypesHaveDecls.ts(13,28): error TS2339: Property 'length' does not exist on type 'number'.
```

- 完整输出（候选）：

```
defaultBestCommonTypesHaveDecls.ts(2,6): error TS2339: Property 'length' does not exist on type '{}'.
defaultBestCommonTypesHaveDecls.ts(5,6): error TS2339: Property 'length' does not exist on type 'Object'.
defaultBestCommonTypesHaveDecls.ts(8,24): error TS2345: Argument of type '""' is not assignable to parameter of type '1'.
defaultBestCommonTypesHaveDecls.ts(9,27): error TS2339: Property 'length' does not exist on type 'number'.
defaultBestCommonTypesHaveDecls.ts(13,28): error TS2339: Property 'length' does not exist on type 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/destructuringAssignment_private.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2341 → TS2341；error → error；Property 'x' is private and only accessible within class 'C'. → Property 'x' is private and only accessible within class 'C'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2341 → TS2341；error → error；Property 'o' is private and only accessible within class 'C'. → Property 'o' is private and only accessible within class 'C'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2341 → TS2341；error → error；Property 'x' is private and only accessible within class 'C'. → Property 'x' is private and only accessible within class 'C'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2341 → TS2341；error → error；Property 'o' is private and only accessible within class 'C'. → Property 'o' is private and only accessible within class 'C'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 4 条，候选 4 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
destructuringAssignment_private.ts(6,10): error TS2341: Property 'x' is private and only accessible within class 'C'.
destructuringAssignment_private.ts(7,4): error TS2341: Property 'o' is private and only accessible within class 'C'.
destructuringAssignment_private.ts(10,10): error TS2341: Property 'x' is private and only accessible within class 'C'.
destructuringAssignment_private.ts(13,4): error TS2341: Property 'o' is private and only accessible within class 'C'.
```

- 完整输出（候选）：

```
destructuringAssignment_private.ts(6,10): error TS2341: Property 'x' is private and only accessible within class 'C'.
destructuringAssignment_private.ts(7,4): error TS2341: Property 'o' is private and only accessible within class 'C'.
destructuringAssignment_private.ts(10,10): error TS2341: Property 'x' is private and only accessible within class 'C'.
destructuringAssignment_private.ts(13,4): error TS2341: Property 'o' is private and only accessible within class 'C'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/divergentAccessorsTypes2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'number' is not assignable to type 'string'. → Type 'number' is not assignable to type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
divergentAccessorsTypes2.ts(10,1): error TS2322: Type 'number' is not assignable to type 'string'.
```

- 完整输出（候选）：

```
divergentAccessorsTypes2.ts(10,1): error TS2322: Type 'number' is not assignable to type 'string'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --strict true --target esnext`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --strict true --target esnext`
- 用例选项：`strict=true` `target=esnext`

</details>

<details>
<summary>`compiler/duplicateInterfaceMembers1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2300 → TS2300；error → error；Duplicate identifier 'x'. → Duplicate identifier 'x'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2300 → TS2300；error → error；Duplicate identifier 'x'. → Duplicate identifier 'x'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
duplicateInterfaceMembers1.ts(2,4): error TS2300: Duplicate identifier 'x'.
duplicateInterfaceMembers1.ts(3,4): error TS2300: Duplicate identifier 'x'.
```

- 完整输出（候选）：

```
duplicateInterfaceMembers1.ts(2,4): error TS2300: Duplicate identifier 'x'.
duplicateInterfaceMembers1.ts(3,4): error TS2300: Duplicate identifier 'x'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/emitSkipsThisWithRestParameter.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2345 → TS2345；error → error；Argument of type 'any[]' is not assignable to parameter of type '[base: any, ...args: any[]]'. → Argument of type 'any[]' is not assignable to parameter of type '[base: any, ...args: any[]]'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
emitSkipsThisWithRestParameter.ts(3,31): error TS2345: Argument of type 'any[]' is not assignable to parameter of type '[base: any, ...args: any[]]'.
  Source provides no match for required element at position 0 in target.
```

- 完整输出（候选）：

```
emitSkipsThisWithRestParameter.ts(3,31): error TS2345: Argument of type 'any[]' is not assignable to parameter of type '[base: any, ...args: any[]]'.
  Source provides no match for required element at position 0 in target.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/enumIdentifierLiterals.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2452 → TS2452；error → error；An enum member cannot have a numeric name. → An enum member cannot have a numeric name.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2452 → TS2452；error → error；An enum member cannot have a numeric name. → An enum member cannot have a numeric name.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2452 → TS2452；error → error；An enum member cannot have a numeric name. → An enum member cannot have a numeric name.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2452 → TS2452；error → error；An enum member cannot have a numeric name. → An enum member cannot have a numeric name.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 4 条，候选 4 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
enumIdentifierLiterals.ts(2,5): error TS2452: An enum member cannot have a numeric name.
enumIdentifierLiterals.ts(3,5): error TS2452: An enum member cannot have a numeric name.
enumIdentifierLiterals.ts(4,5): error TS2452: An enum member cannot have a numeric name.
enumIdentifierLiterals.ts(6,5): error TS2452: An enum member cannot have a numeric name.
```

- 完整输出（候选）：

```
enumIdentifierLiterals.ts(2,5): error TS2452: An enum member cannot have a numeric name.
enumIdentifierLiterals.ts(3,5): error TS2452: An enum member cannot have a numeric name.
enumIdentifierLiterals.ts(4,5): error TS2452: An enum member cannot have a numeric name.
enumIdentifierLiterals.ts(6,5): error TS2452: An enum member cannot have a numeric name.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/errorForUsingPropertyOfTypeAsType03.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2749 → TS2749；error → error；'Color.Red.toString' refers to a value, but is being used as a type here. Did you mean 'typeof Color.Red.toString'? → 'Color.Red.toString' refers to a value, but is being used as a type here. Did you mean 'typeof Color.Red.toString'?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2339 → TS2339；error → error；Property 'Red' does not exist on type 'Color'. → Property 'Red' does not exist on type 'Color'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2702 → TS2702；error → error；'C1' only refers to a type, but is being used as a namespace here. → 'C1' only refers to a type, but is being used as a namespace here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2702 → TS2702；error → error；'C1' only refers to a type, but is being used as a namespace here. → 'C1' only refers to a type, but is being used as a namespace here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2339 → TS2339；error → error；Property 'Red' does not exist on type 'Color'. → Property 'Red' does not exist on type 'Color'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2713 → TS2713；error → error；Cannot access 'C2.Red' because 'C2' is a type, but not a namespace. Did you mean to retrieve the type of the property 'Red' in 'C2' with 'C2["Red"]'? → Cannot access 'C2.Red' because 'C2' is a type, but not a namespace. Did you mean to retrieve the type of the property 'Red' in 'C2' with 'C2["Red"]'?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS2713 → TS2713；error → error；Cannot access 'C2.Red' because 'C2' is a type, but not a namespace. Did you mean to retrieve the type of the property 'Red' in 'C2' with 'C2["Red"]'? → Cannot access 'C2.Red' because 'C2' is a type, but not a namespace. Did you mean to retrieve the type of the property 'Red' in 'C2' with 'C2["Red"]'?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 7 条，候选 7 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
errorForUsingPropertyOfTypeAsType03.ts(11,13): error TS2749: 'Color.Red.toString' refers to a value, but is being used as a type here. Did you mean 'typeof Color.Red.toString'?
errorForUsingPropertyOfTypeAsType03.ts(13,19): error TS2339: Property 'Red' does not exist on type 'Color'.
errorForUsingPropertyOfTypeAsType03.ts(19,13): error TS2702: 'C1' only refers to a type, but is being used as a namespace here.
errorForUsingPropertyOfTypeAsType03.ts(20,13): error TS2702: 'C1' only refers to a type, but is being used as a namespace here.
errorForUsingPropertyOfTypeAsType03.ts(21,16): error TS2339: Property 'Red' does not exist on type 'Color'.
errorForUsingPropertyOfTypeAsType03.ts(23,13): error TS2713: Cannot access 'C2.Red' because 'C2' is a type, but not a namespace. Did you mean to retrieve the type of the property 'Red' in 'C2' with 'C2["Red"]'?
errorForUsingPropertyOfTypeAsType03.ts(24,13): error TS2713: Cannot access 'C2.Red' because 'C2' is a type, but not a namespace. Did you mean to retrieve the type of the property 'Red' in 'C2' with 'C2["Red"]'?
```

- 完整输出（候选）：

```
errorForUsingPropertyOfTypeAsType03.ts(11,13): error TS2749: 'Color.Red.toString' refers to a value, but is being used as a type here. Did you mean 'typeof Color.Red.toString'?
errorForUsingPropertyOfTypeAsType03.ts(13,19): error TS2339: Property 'Red' does not exist on type 'Color'.
errorForUsingPropertyOfTypeAsType03.ts(19,13): error TS2702: 'C1' only refers to a type, but is being used as a namespace here.
errorForUsingPropertyOfTypeAsType03.ts(20,13): error TS2702: 'C1' only refers to a type, but is being used as a namespace here.
errorForUsingPropertyOfTypeAsType03.ts(21,16): error TS2339: Property 'Red' does not exist on type 'Color'.
errorForUsingPropertyOfTypeAsType03.ts(23,13): error TS2713: Cannot access 'C2.Red' because 'C2' is a type, but not a namespace. Did you mean to retrieve the type of the property 'Red' in 'C2' with 'C2["Red"]'?
errorForUsingPropertyOfTypeAsType03.ts(24,13): error TS2713: Cannot access 'C2.Red' because 'C2' is a type, but not a namespace. Did you mean to retrieve the type of the property 'Red' in 'C2' with 'C2["Red"]'?
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/errorSupression1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2339 → TS2339；error → error；Property 'b' does not exist on type 'typeof Foo'. → Property 'b' does not exist on type 'typeof Foo'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
errorSupression1.ts(3,15): error TS2339: Property 'b' does not exist on type 'typeof Foo'.
```

- 完整输出（候选）：

```
errorSupression1.ts(3,15): error TS2339: Property 'b' does not exist on type 'typeof Foo'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/excessPropertiesInOverloads.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2769 → TS2769；error → error；No overload matches this call. → No overload matches this call.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
excessPropertiesInOverloads.ts(3,6): error TS2769: No overload matches this call.
  The last overload gave the following error.
    Object literal may only specify known properties, and 'z' does not exist in type '{ y: string; }'.
```

- 完整输出（候选）：

```
excessPropertiesInOverloads.ts(3,6): error TS2769: No overload matches this call.
  The last overload gave the following error.
    Object literal may only specify known properties, and 'z' does not exist in type '{ y: string; }'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict true`
- 用例选项：`target=es2015` `strict=true`

</details>

<details>
<summary>`compiler/exportSpecifierAndLocalMemberDeclaration.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2503 → TS2503；error → error；Cannot find namespace 'X'. → Cannot find namespace 'X'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
exportSpecifierAndLocalMemberDeclaration.ts(11,20): error TS2503: Cannot find namespace 'X'.
```

- 完整输出（候选）：

```
exportSpecifierAndLocalMemberDeclaration.ts(11,20): error TS2503: Cannot find namespace 'X'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/extendNonClassSymbol2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2507 → TS2507；error → error；Type '() => void' is not a constructor function type. → Type '() => void' is not a constructor function type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
extendNonClassSymbol2.ts(5,17): error TS2507: Type '() => void' is not a constructor function type.
```

- 完整输出（候选）：

```
extendNonClassSymbol2.ts(5,17): error TS2507: Type '() => void' is not a constructor function type.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/forInStatement2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2407 → TS2407；error → error；The right-hand side of a 'for...in' statement must be of type 'any', an object type or a type parameter, but here has type 'number'. → The right-hand side of a 'for...in' statement must be of type 'any', an object type or a type parameter, but here has type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
forInStatement2.ts(2,15): error TS2407: The right-hand side of a 'for...in' statement must be of type 'any', an object type or a type parameter, but here has type 'number'.
```

- 完整输出（候选）：

```
forInStatement2.ts(2,15): error TS2407: The right-hand side of a 'for...in' statement must be of type 'any', an object type or a type parameter, but here has type 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/functionCall12.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2554 → TS2554；error → error；Expected 1-3 arguments, but got 0. → Expected 1-3 arguments, but got 0.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2345 → TS2345；error → error；Argument of type 'number' is not assignable to parameter of type 'string'. → Argument of type 'number' is not assignable to parameter of type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2345 → TS2345；error → error；Argument of type 'number' is not assignable to parameter of type 'string'. → Argument of type 'number' is not assignable to parameter of type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
functionCall12.ts(4,1): error TS2554: Expected 1-3 arguments, but got 0.
functionCall12.ts(5,5): error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.
functionCall12.ts(7,15): error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.
```

- 完整输出（候选）：

```
functionCall12.ts(4,1): error TS2554: Expected 1-3 arguments, but got 0.
functionCall12.ts(5,5): error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.
functionCall12.ts(7,15): error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/functionOverloadImplementationOfWrongName.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2389 → TS2389；error → error；Function implementation name must be 'foo'. → Function implementation name must be 'foo'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
functionOverloadImplementationOfWrongName.ts(3,10): error TS2389: Function implementation name must be 'foo'.
```

- 完整输出（候选）：

```
functionOverloadImplementationOfWrongName.ts(3,10): error TS2389: Function implementation name must be 'foo'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/functionOverloads34.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2554 → TS2554；error → error；Expected 1 arguments, but got 0. → Expected 1 arguments, but got 0.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
functionOverloads34.ts(4,9): error TS2554: Expected 1 arguments, but got 0.
```

- 完整输出（候选）：

```
functionOverloads34.ts(4,9): error TS2554: Expected 1 arguments, but got 0.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/functionTypeArgumentAssignmentCompat.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type '&lt;S>() => S[]' is not assignable to type '&lt;T>(x: T) => T'. → Type '&lt;S>() => S[]' is not assignable to type '&lt;T>(x: T) => T'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
functionTypeArgumentAssignmentCompat.ts(9,1): error TS2322: Type '&lt;S>() => S[]' is not assignable to type '&lt;T>(x: T) => T'.
  Type 'unknown[]' is not assignable to type 'T'.
    'T' could be instantiated with an arbitrary type which could be unrelated to 'unknown[]'.
```

- 完整输出（候选）：

```
functionTypeArgumentAssignmentCompat.ts(9,1): error TS2322: Type '&lt;S>() => S[]' is not assignable to type '&lt;T>(x: T) => T'.
  Type 'unknown[]' is not assignable to type 'T'.
    'T' could be instantiated with an arbitrary type which could be unrelated to 'unknown[]'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/genericArrayExtenstions.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2420 → TS2420；error → error；Class 'ObservableArray&lt;T>' incorrectly implements interface 'T[]'. → Class 'ObservableArray&lt;T>' incorrectly implements interface 'T[]'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
genericArrayExtenstions.ts(1,22): error TS2420: Class 'ObservableArray&lt;T>' incorrectly implements interface 'T[]'.
  Type 'ObservableArray&lt;T>' is missing the following properties from type 'T[]': length, pop, push, join, and 24 more.
```

- 完整输出（候选）：

```
genericArrayExtenstions.ts(1,22): error TS2420: Class 'ObservableArray&lt;T>' incorrectly implements interface 'T[]'.
  Type 'ObservableArray&lt;T>' is missing the following properties from type 'T[]': length, pop, push, join, and 24 more.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/genericClassesRedeclaration.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2374 → TS2374；error → error；Duplicate index signature for type 'string'. → Duplicate index signature for type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2300 → TS2300；error → error；Duplicate identifier 'StringHashTable'. → Duplicate identifier 'StringHashTable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2300 → TS2300；error → error；Duplicate identifier 'IdentifierNameHashTable'. → Duplicate identifier 'IdentifierNameHashTable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2374 → TS2374；error → error；Duplicate index signature for type 'string'. → Duplicate index signature for type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2300 → TS2300；error → error；Duplicate identifier 'StringHashTable'. → Duplicate identifier 'StringHashTable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2300 → TS2300；error → error；Duplicate identifier 'IdentifierNameHashTable'. → Duplicate identifier 'IdentifierNameHashTable'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 6 条，候选 6 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
genericClassesRedeclaration.ts(3,9): error TS2374: Duplicate index signature for type 'string'.
genericClassesRedeclaration.ts(16,11): error TS2300: Duplicate identifier 'StringHashTable'.
genericClassesRedeclaration.ts(29,11): error TS2300: Duplicate identifier 'IdentifierNameHashTable'.
genericClassesRedeclaration.ts(42,9): error TS2374: Duplicate index signature for type 'string'.
genericClassesRedeclaration.ts(55,11): error TS2300: Duplicate identifier 'StringHashTable'.
genericClassesRedeclaration.ts(68,11): error TS2300: Duplicate identifier 'IdentifierNameHashTable'.
```

- 完整输出（候选）：

```
genericClassesRedeclaration.ts(3,9): error TS2374: Duplicate index signature for type 'string'.
genericClassesRedeclaration.ts(16,11): error TS2300: Duplicate identifier 'StringHashTable'.
genericClassesRedeclaration.ts(29,11): error TS2300: Duplicate identifier 'IdentifierNameHashTable'.
genericClassesRedeclaration.ts(42,9): error TS2374: Duplicate index signature for type 'string'.
genericClassesRedeclaration.ts(55,11): error TS2300: Duplicate identifier 'StringHashTable'.
genericClassesRedeclaration.ts(68,11): error TS2300: Duplicate identifier 'IdentifierNameHashTable'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/genericDerivedTypeWithSpecializedBase2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property 'x' has no initializer and is not definitely assigned in the constructor. → Property 'x' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2564 → TS2564；error → error；Property 'y' has no initializer and is not definitely assigned in the constructor. → Property 'y' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2322 → TS2322；error → error；Type 'B&lt;number>' is not assignable to type 'A&lt;{ length: number; foo: number; }>'. → Type 'B&lt;number>' is not assignable to type 'A&lt;{ length: number; foo: number; }>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
genericDerivedTypeWithSpecializedBase2.ts(2,5): error TS2564: Property 'x' has no initializer and is not definitely assigned in the constructor.
genericDerivedTypeWithSpecializedBase2.ts(6,5): error TS2564: Property 'y' has no initializer and is not definitely assigned in the constructor.
genericDerivedTypeWithSpecializedBase2.ts(11,1): error TS2322: Type 'B&lt;number>' is not assignable to type 'A&lt;{ length: number; foo: number; }>'.
  Types of property 'x' are incompatible.
    Type 'string' is not assignable to type '{ length: number; foo: number; }'.
```

- 完整输出（候选）：

```
genericDerivedTypeWithSpecializedBase2.ts(2,5): error TS2564: Property 'x' has no initializer and is not definitely assigned in the constructor.
genericDerivedTypeWithSpecializedBase2.ts(6,5): error TS2564: Property 'y' has no initializer and is not definitely assigned in the constructor.
genericDerivedTypeWithSpecializedBase2.ts(11,1): error TS2322: Type 'B&lt;number>' is not assignable to type 'A&lt;{ length: number; foo: number; }>'.
  Types of property 'x' are incompatible.
    Type 'string' is not assignable to type '{ length: number; foo: number; }'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/genericInheritedDefaultConstructors.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property 'a' has no initializer and is not definitely assigned in the constructor. → Property 'a' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2564 → TS2564；error → error；Property 'b' has no initializer and is not definitely assigned in the constructor. → Property 'b' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
genericInheritedDefaultConstructors.ts(7,14): error TS2564: Property 'a' has no initializer and is not definitely assigned in the constructor.
genericInheritedDefaultConstructors.ts(8,27): error TS2564: Property 'b' has no initializer and is not definitely assigned in the constructor.
```

- 完整输出（候选）：

```
genericInheritedDefaultConstructors.ts(7,14): error TS2564: Property 'a' has no initializer and is not definitely assigned in the constructor.
genericInheritedDefaultConstructors.ts(8,27): error TS2564: Property 'b' has no initializer and is not definitely assigned in the constructor.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/genericRecursiveImplicitConstructorErrors2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'undefined' is not assignable to type 'PullTypeSymbol&lt;A, B, C>'. → Type 'undefined' is not assignable to type 'PullTypeSymbol&lt;A, B, C>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
genericRecursiveImplicitConstructorErrors2.ts(20,7): error TS2322: Type 'undefined' is not assignable to type 'PullTypeSymbol&lt;A, B, C>'.
```

- 完整输出（候选）：

```
genericRecursiveImplicitConstructorErrors2.ts(20,7): error TS2322: Type 'undefined' is not assignable to type 'PullTypeSymbol&lt;A, B, C>'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/genericTypeAssertions4.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'A' is not assignable to type 'T'. → Type 'A' is not assignable to type 'T'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type 'B' is not assignable to type 'T'. → Type 'B' is not assignable to type 'T'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2322 → TS2322；error → error；Type 'C' is not assignable to type 'T'. → Type 'C' is not assignable to type 'T'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2352 → TS2352；error → error；Conversion of type 'B' to type 'T' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first. → Conversion of type 'B' to type 'T' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2352 → TS2352；error → error；Conversion of type 'C' to type 'T' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first. → Conversion of type 'C' to type 'T' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 5 条，候选 5 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
genericTypeAssertions4.ts(19,5): error TS2322: Type 'A' is not assignable to type 'T'.
  'A' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint 'A'.
genericTypeAssertions4.ts(20,5): error TS2322: Type 'B' is not assignable to type 'T'.
  'B' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint 'A'.
genericTypeAssertions4.ts(21,5): error TS2322: Type 'C' is not assignable to type 'T'.
  'C' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint 'A'.
genericTypeAssertions4.ts(23,9): error TS2352: Conversion of type 'B' to type 'T' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
  'B' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint 'A'.
genericTypeAssertions4.ts(24,9): error TS2352: Conversion of type 'C' to type 'T' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
  'C' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint 'A'.
```

- 完整输出（候选）：

```
genericTypeAssertions4.ts(19,5): error TS2322: Type 'A' is not assignable to type 'T'.
  'A' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint 'A'.
genericTypeAssertions4.ts(20,5): error TS2322: Type 'B' is not assignable to type 'T'.
  'B' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint 'A'.
genericTypeAssertions4.ts(21,5): error TS2322: Type 'C' is not assignable to type 'T'.
  'C' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint 'A'.
genericTypeAssertions4.ts(23,9): error TS2352: Conversion of type 'B' to type 'T' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
  'B' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint 'A'.
genericTypeAssertions4.ts(24,9): error TS2352: Conversion of type 'C' to type 'T' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
  'C' is assignable to the constraint of type 'T', but 'T' could be instantiated with a different subtype of constraint 'A'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/generics1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2741 → TS2741；error → error；Property 'b' is missing in type 'A' but required in type 'B'. → Property 'b' is missing in type 'A' but required in type 'B'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2314 → TS2314；error → error；Generic type 'G&lt;T, U>' requires 2 type argument(s). → Generic type 'G&lt;T, U>' requires 2 type argument(s).：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2314 → TS2314；error → error；Generic type 'G&lt;T, U>' requires 2 type argument(s). → Generic type 'G&lt;T, U>' requires 2 type argument(s).：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
generics1.ts(10,14): error TS2741: Property 'b' is missing in type 'A' but required in type 'B'.
generics1.ts(13,9): error TS2314: Generic type 'G&lt;T, U>' requires 2 type argument(s).
generics1.ts(14,9): error TS2314: Generic type 'G&lt;T, U>' requires 2 type argument(s).
```

- 完整输出（候选）：

```
generics1.ts(10,14): error TS2741: Property 'b' is missing in type 'A' but required in type 'B'.
generics1.ts(13,9): error TS2314: Generic type 'G&lt;T, U>' requires 2 type argument(s).
generics1.ts(14,9): error TS2314: Generic type 'G&lt;T, U>' requires 2 type argument(s).
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/hidingConstructSignatures.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2454 → TS2454；error → error；Variable 'd' is used before being assigned. → Variable 'd' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2454 → TS2454；error → error；Variable 'd' is used before being assigned. → Variable 'd' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2454 → TS2454；error → error；Variable 'f' is used before being assigned. → Variable 'f' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2454 → TS2454；error → error；Variable 'e' is used before being assigned. → Variable 'e' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 4 条，候选 4 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
hidingConstructSignatures.ts(18,1): error TS2454: Variable 'd' is used before being assigned.
hidingConstructSignatures.ts(19,5): error TS2454: Variable 'd' is used before being assigned.
hidingConstructSignatures.ts(22,5): error TS2454: Variable 'f' is used before being assigned.
hidingConstructSignatures.ts(25,5): error TS2454: Variable 'e' is used before being assigned.
```

- 完整输出（候选）：

```
hidingConstructSignatures.ts(18,1): error TS2454: Variable 'd' is used before being assigned.
hidingConstructSignatures.ts(19,5): error TS2454: Variable 'd' is used before being assigned.
hidingConstructSignatures.ts(22,5): error TS2454: Variable 'f' is used before being assigned.
hidingConstructSignatures.ts(25,5): error TS2454: Variable 'e' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/implicitAnyDeclareFunctionExprWithoutFormalType.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS7006 → TS7006；error → error；Parameter 'l1' implicitly has an 'any' type. → Parameter 'l1' implicitly has an 'any' type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS7006 → TS7006；error → error；Parameter 'll1' implicitly has an 'any' type. → Parameter 'll1' implicitly has an 'any' type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS7006 → TS7006；error → error；Parameter 'myParam' implicitly has an 'any' type. → Parameter 'myParam' implicitly has an 'any' type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
implicitAnyDeclareFunctionExprWithoutFormalType.ts(2,15): error TS7006: Parameter 'l1' implicitly has an 'any' type.
implicitAnyDeclareFunctionExprWithoutFormalType.ts(3,15): error TS7006: Parameter 'll1' implicitly has an 'any' type.
implicitAnyDeclareFunctionExprWithoutFormalType.ts(4,33): error TS7006: Parameter 'myParam' implicitly has an 'any' type.
```

- 完整输出（候选）：

```
implicitAnyDeclareFunctionExprWithoutFormalType.ts(2,15): error TS7006: Parameter 'l1' implicitly has an 'any' type.
implicitAnyDeclareFunctionExprWithoutFormalType.ts(3,15): error TS7006: Parameter 'll1' implicitly has an 'any' type.
implicitAnyDeclareFunctionExprWithoutFormalType.ts(4,33): error TS7006: Parameter 'myParam' implicitly has an 'any' type.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noImplicitAny true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noImplicitAny true`
- 用例选项：`target=es2015` `noImplicitAny=true`

</details>

<details>
<summary>`compiler/implicitConstParameters.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS18048 → TS18048；error → error；'x' is possibly 'undefined'. → 'x' is possibly 'undefined'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
implicitConstParameters.ts(44,27): error TS18048: 'x' is possibly 'undefined'.
```

- 完整输出（候选）：

```
implicitConstParameters.ts(44,27): error TS18048: 'x' is possibly 'undefined'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strictNullChecks true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strictNullChecks true`
- 用例选项：`target=es2015` `strictNullChecks=true`

</details>

<details>
<summary>`compiler/incompatibleExports1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2309 → TS2309；error → error；An export assignment cannot be used in a module with other exported elements. → An export assignment cannot be used in a module with other exported elements.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
incompatibleExports1.ts(16,5): error TS2309: An export assignment cannot be used in a module with other exported elements.
```

- 完整输出（候选）：

```
incompatibleExports1.ts(16,5): error TS2309: An export assignment cannot be used in a module with other exported elements.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/indexWithoutParamType2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property '[x]' has no initializer and is not definitely assigned in the constructor. → Property '[x]' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2304 → TS2304；error → error；Cannot find name 'x'. → Cannot find name 'x'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
indexWithoutParamType2.ts(3,5): error TS2564: Property '[x]' has no initializer and is not definitely assigned in the constructor.
indexWithoutParamType2.ts(3,6): error TS2304: Cannot find name 'x'.
```

- 完整输出（候选）：

```
indexWithoutParamType2.ts(3,5): error TS2564: Property '[x]' has no initializer and is not definitely assigned in the constructor.
indexWithoutParamType2.ts(3,6): error TS2304: Cannot find name 'x'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/inferFromGenericFunctionReturnTypes1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property '_store' has no initializer and is not definitely assigned in the constructor. → Property '_store' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2339 → TS2339；error → error；Property 'toUpperCase' does not exist on type 'number'. → Property 'toUpperCase' does not exist on type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
inferFromGenericFunctionReturnTypes1.ts(5,3): error TS2564: Property '_store' has no initializer and is not definitely assigned in the constructor.
inferFromGenericFunctionReturnTypes1.ts(68,16): error TS2339: Property 'toUpperCase' does not exist on type 'number'.
```

- 完整输出（候选）：

```
inferFromGenericFunctionReturnTypes1.ts(5,3): error TS2564: Property '_store' has no initializer and is not definitely assigned in the constructor.
inferFromGenericFunctionReturnTypes1.ts(68,16): error TS2339: Property 'toUpperCase' does not exist on type 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/infiniteConstraints.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2536 → TS2536；error → error；Type '"val"' cannot be used to index type 'B[Exclude&lt;keyof B, K>]'. → Type '"val"' cannot be used to index type 'B[Exclude&lt;keyof B, K>]'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type 'Value&lt;"dup">' is not assignable to type 'never'. → Type 'Value&lt;"dup">' is not assignable to type 'never'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2322 → TS2322；error → error；Type 'Value&lt;"dup">' is not assignable to type 'never'. → Type 'Value&lt;"dup">' is not assignable to type 'never'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2536 → TS2536；error → error；Type '"foo"' cannot be used to index type 'T[keyof T]'. → Type '"foo"' cannot be used to index type 'T[keyof T]'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 4 条，候选 4 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
infiniteConstraints.ts(4,37): error TS2536: Type '"val"' cannot be used to index type 'B[Exclude&lt;keyof B, K>]'.
infiniteConstraints.ts(31,43): error TS2322: Type 'Value&lt;"dup">' is not assignable to type 'never'.
infiniteConstraints.ts(31,63): error TS2322: Type 'Value&lt;"dup">' is not assignable to type 'never'.
infiniteConstraints.ts(36,71): error TS2536: Type '"foo"' cannot be used to index type 'T[keyof T]'.
```

- 完整输出（候选）：

```
infiniteConstraints.ts(4,37): error TS2536: Type '"val"' cannot be used to index type 'B[Exclude&lt;keyof B, K>]'.
infiniteConstraints.ts(31,43): error TS2322: Type 'Value&lt;"dup">' is not assignable to type 'never'.
infiniteConstraints.ts(31,63): error TS2322: Type 'Value&lt;"dup">' is not assignable to type 'never'.
infiniteConstraints.ts(36,71): error TS2536: Type '"foo"' cannot be used to index type 'T[keyof T]'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict true`
- 用例选项：`target=es2015` `strict=true`

</details>

<details>
<summary>`compiler/inheritance.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2425 → TS2425；error → error；Class 'Good' defines instance member property 'f', but extended class 'Baad' defines it as instance member function. → Class 'Good' defines instance member property 'f', but extended class 'Baad' defines it as instance member function.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2416 → TS2416；error → error；Property 'g' in type 'Baad' is not assignable to the same property in base type 'Good'. → Property 'g' in type 'Baad' is not assignable to the same property in base type 'Good'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
inheritance.ts(31,12): error TS2425: Class 'Good' defines instance member property 'f', but extended class 'Baad' defines it as instance member function.
inheritance.ts(32,12): error TS2416: Property 'g' in type 'Baad' is not assignable to the same property in base type 'Good'.
  Type '(n: number) => number' is not assignable to type '() => number'.
    Target signature provides too few arguments. Expected 1 or more, but got 0.
```

- 完整输出（候选）：

```
inheritance.ts(31,12): error TS2425: Class 'Good' defines instance member property 'f', but extended class 'Baad' defines it as instance member function.
inheritance.ts(32,12): error TS2416: Property 'g' in type 'Baad' is not assignable to the same property in base type 'Good'.
  Type '(n: number) => number' is not assignable to type '() => number'.
    Target signature provides too few arguments. Expected 1 or more, but got 0.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/inheritedConstructorWithRestParams.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2345 → TS2345；error → error；Argument of type 'number' is not assignable to parameter of type 'string'. → Argument of type 'number' is not assignable to parameter of type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2345 → TS2345；error → error；Argument of type 'number' is not assignable to parameter of type 'string'. → Argument of type 'number' is not assignable to parameter of type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
inheritedConstructorWithRestParams.ts(13,17): error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.
inheritedConstructorWithRestParams.ts(14,13): error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.
```

- 完整输出（候选）：

```
inheritedConstructorWithRestParams.ts(13,17): error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.
inheritedConstructorWithRestParams.ts(14,13): error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/instanceofOnInstantiationExpression.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2848 → TS2848；error → error；The right-hand side of an 'instanceof' expression must not be an instantiation expression. → The right-hand side of an 'instanceof' expression must not be an instantiation expression.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2848 → TS2848；error → error；The right-hand side of an 'instanceof' expression must not be an instantiation expression. → The right-hand side of an 'instanceof' expression must not be an instantiation expression.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2848 → TS2848；error → error；The right-hand side of an 'instanceof' expression must not be an instantiation expression. → The right-hand side of an 'instanceof' expression must not be an instantiation expression.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
instanceofOnInstantiationExpression.ts(10,21): error TS2848: The right-hand side of an 'instanceof' expression must not be an instantiation expression.
instanceofOnInstantiationExpression.ts(11,22): error TS2848: The right-hand side of an 'instanceof' expression must not be an instantiation expression.
instanceofOnInstantiationExpression.ts(12,23): error TS2848: The right-hand side of an 'instanceof' expression must not be an instantiation expression.
```

- 完整输出（候选）：

```
instanceofOnInstantiationExpression.ts(10,21): error TS2848: The right-hand side of an 'instanceof' expression must not be an instantiation expression.
instanceofOnInstantiationExpression.ts(11,22): error TS2848: The right-hand side of an 'instanceof' expression must not be an instantiation expression.
instanceofOnInstantiationExpression.ts(12,23): error TS2848: The right-hand side of an 'instanceof' expression must not be an instantiation expression.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/interfaceClassMerging2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property 'classFooProperty' has no initializer and is not definitely assigned in the constructor. → Property 'classFooProperty' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2564 → TS2564；error → error；Property 'classBarProperty' has no initializer and is not definitely assigned in the constructor. → Property 'classBarProperty' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
interfaceClassMerging2.ts(7,5): error TS2564: Property 'classFooProperty' has no initializer and is not definitely assigned in the constructor.
interfaceClassMerging2.ts(21,5): error TS2564: Property 'classBarProperty' has no initializer and is not definitely assigned in the constructor.
```

- 完整输出（候选）：

```
interfaceClassMerging2.ts(7,5): error TS2564: Property 'classFooProperty' has no initializer and is not definitely assigned in the constructor.
interfaceClassMerging2.ts(21,5): error TS2564: Property 'classBarProperty' has no initializer and is not definitely assigned in the constructor.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/interfaceMayNotBeExtendedWitACall.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2499 → TS2499；error → error；An interface can only extend an identifier/qualified-name with optional type arguments. → An interface can only extend an identifier/qualified-name with optional type arguments.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
interfaceMayNotBeExtendedWitACall.ts(3,24): error TS2499: An interface can only extend an identifier/qualified-name with optional type arguments.
```

- 完整输出（候选）：

```
interfaceMayNotBeExtendedWitACall.ts(3,24): error TS2499: An interface can only extend an identifier/qualified-name with optional type arguments.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/intersectionWithConflictingPrivates.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2339 → TS2339；error → error；Property 'y' does not exist on type 'never'. → Property 'y' does not exist on type 'never'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type '{}' is not assignable to type 'never'. → Type '{}' is not assignable to type 'never'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
intersectionWithConflictingPrivates.ts(5,4): error TS2339: Property 'y' does not exist on type 'never'.
  The intersection 'A &amp; B' was reduced to 'never' because property 'x' exists in multiple constituents and is private in some.
intersectionWithConflictingPrivates.ts(6,1): error TS2322: Type '{}' is not assignable to type 'never'.
  The intersection 'A &amp; B' was reduced to 'never' because property 'x' exists in multiple constituents and is private in some.
```

- 完整输出（候选）：

```
intersectionWithConflictingPrivates.ts(5,4): error TS2339: Property 'y' does not exist on type 'never'.
  The intersection 'A &amp; B' was reduced to 'never' because property 'x' exists in multiple constituents and is private in some.
intersectionWithConflictingPrivates.ts(6,1): error TS2322: Type '{}' is not assignable to type 'never'.
  The intersection 'A &amp; B' was reduced to 'never' because property 'x' exists in multiple constituents and is private in some.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --strict true --target esnext --useDefineForClassFields false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --strict true --target esnext --useDefineForClassFields false`
- 用例选项：`strict=true` `target=esnext` `useDefineForClassFields=false`

</details>

<details>
<summary>`compiler/ipromise2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2454 → TS2454；error → error；Variable 'p' is used before being assigned. → Variable 'p' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
ipromise2.ts(14,10): error TS2454: Variable 'p' is used before being assigned.
```

- 完整输出（候选）：

```
ipromise2.ts(14,10): error TS2454: Variable 'p' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/letDeclarations-scopes-duplicates.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2451 → TS2451；error → error；Cannot redeclare block-scoped variable 'var1'. → Cannot redeclare block-scoped variable 'var1'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2451 → TS2451；error → error；Cannot redeclare block-scoped variable 'var1'. → Cannot redeclare block-scoped variable 'var1'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2451 → TS2451；error → error；Cannot redeclare block-scoped variable 'var2'. → Cannot redeclare block-scoped variable 'var2'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2451 → TS2451；error → error；Cannot redeclare block-scoped variable 'var2'. → Cannot redeclare block-scoped variable 'var2'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2451 → TS2451；error → error；Cannot redeclare block-scoped variable 'var3'. → Cannot redeclare block-scoped variable 'var3'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2451 → TS2451；error → error；Cannot redeclare block-scoped variable 'var3'. → Cannot redeclare block-scoped variable 'var3'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS2451 → TS2451；error → error；Cannot redeclare block-scoped variable 'var4'. → Cannot redeclare block-scoped variable 'var4'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[7] ↔ actual[7]；TS2451 → TS2451；error → error；Cannot redeclare block-scoped variable 'var4'. → Cannot redeclare block-scoped variable 'var4'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[8] ↔ actual[8]；TS2300 → TS2300；error → error；Duplicate identifier 'var5'. → Duplicate identifier 'var5'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[9] ↔ actual[9]；TS2300 → TS2300；error → error；Duplicate identifier 'var5'. → Duplicate identifier 'var5'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[10] ↔ actual[10]；TS2451 → TS2451；error → error；Cannot redeclare block-scoped variable 'var6'. → Cannot redeclare block-scoped variable 'var6'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[11] ↔ actual[11]；TS2451 → TS2451；error → error；Cannot redeclare block-scoped variable 'var6'. → Cannot redeclare block-scoped variable 'var6'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - …… 共 24 对
- 诊断原文：参考 24 条，候选 24 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
letDeclarations-scopes-duplicates.ts(2,5): error TS2451: Cannot redeclare block-scoped variable 'var1'.
letDeclarations-scopes-duplicates.ts(3,5): error TS2451: Cannot redeclare block-scoped variable 'var1'.
letDeclarations-scopes-duplicates.ts(5,5): error TS2451: Cannot redeclare block-scoped variable 'var2'.
letDeclarations-scopes-duplicates.ts(6,7): error TS2451: Cannot redeclare block-scoped variable 'var2'.
letDeclarations-scopes-duplicates.ts(8,7): error TS2451: Cannot redeclare block-scoped variable 'var3'.
letDeclarations-scopes-duplicates.ts(9,5): error TS2451: Cannot redeclare block-scoped variable 'var3'.
letDeclarations-scopes-duplicates.ts(11,7): error TS2451: Cannot redeclare block-scoped variable 'var4'.
letDeclarations-scopes-duplicates.ts(12,7): error TS2451: Cannot redeclare block-scoped variable 'var4'.
letDeclarations-scopes-duplicates.ts(14,5): error TS2300: Duplicate identifier 'var5'.
letDeclarations-scopes-duplicates.ts(15,5): error TS2300: Duplicate identifier 'var5'.
letDeclarations-scopes-duplicates.ts(17,5): error TS2451: Cannot redeclare block-scoped variable 'var6'.
letDeclarations-scopes-duplicates.ts(18,5): error TS2451: Cannot redeclare block-scoped variable 'var6'.
letDeclarations-scopes-duplicates.ts(21,9): error TS2451: Cannot redeclare block-scoped variable 'var7'.
letDeclarations-scopes-duplicates.ts(22,9): error TS2451: Cannot redeclare block-scoped variable 'var7'.
letDeclarations-scopes-duplicates.ts(24,13): error TS2451: Cannot redeclare block-scoped variable 'var8'.
letDeclarations-scopes-duplicates.ts(25,15): error TS2451: Cannot redeclare block-scoped variable 'var8'.
letDeclarations-scopes-duplicates.ts(31,13): error TS2451: Cannot redeclare block-scoped variable 'var9'.
letDeclarations-scopes-duplicates.ts(32,13): error TS2451: Cannot redeclare block-scoped variable 'var9'.
letDeclarations-scopes-duplicates.ts(36,11): error TS2451: Cannot redeclare block-scoped variable 'var10'.
letDeclarations-scopes-duplicates.ts(37,11): error TS2451: Cannot redeclare block-scoped variable 'var10'.
letDeclarations-scopes-duplicates.ts(40,9): error TS2451: Cannot redeclare block-scoped variable 'var11'.
letDeclarations-scopes-duplicates.ts(41,9): error TS2451: Cannot redeclare block-scoped variable 'var11'.
letDeclarations-scopes-duplicates.ts(45,9): error TS2451: Cannot redeclare block-scoped variable 'var12'.
letDeclarations-scopes-duplicates.ts(46,9): error TS2451: Cannot redeclare block-scoped variable 'var12'.
```

- 完整输出（候选）：

```
letDeclarations-scopes-duplicates.ts(2,5): error TS2451: Cannot redeclare block-scoped variable 'var1'.
letDeclarations-scopes-duplicates.ts(3,5): error TS2451: Cannot redeclare block-scoped variable 'var1'.
letDeclarations-scopes-duplicates.ts(5,5): error TS2451: Cannot redeclare block-scoped variable 'var2'.
letDeclarations-scopes-duplicates.ts(6,7): error TS2451: Cannot redeclare block-scoped variable 'var2'.
letDeclarations-scopes-duplicates.ts(8,7): error TS2451: Cannot redeclare block-scoped variable 'var3'.
letDeclarations-scopes-duplicates.ts(9,5): error TS2451: Cannot redeclare block-scoped variable 'var3'.
letDeclarations-scopes-duplicates.ts(11,7): error TS2451: Cannot redeclare block-scoped variable 'var4'.
letDeclarations-scopes-duplicates.ts(12,7): error TS2451: Cannot redeclare block-scoped variable 'var4'.
letDeclarations-scopes-duplicates.ts(14,5): error TS2300: Duplicate identifier 'var5'.
letDeclarations-scopes-duplicates.ts(15,5): error TS2300: Duplicate identifier 'var5'.
letDeclarations-scopes-duplicates.ts(17,5): error TS2451: Cannot redeclare block-scoped variable 'var6'.
letDeclarations-scopes-duplicates.ts(18,5): error TS2451: Cannot redeclare block-scoped variable 'var6'.
letDeclarations-scopes-duplicates.ts(21,9): error TS2451: Cannot redeclare block-scoped variable 'var7'.
letDeclarations-scopes-duplicates.ts(22,9): error TS2451: Cannot redeclare block-scoped variable 'var7'.
letDeclarations-scopes-duplicates.ts(24,13): error TS2451: Cannot redeclare block-scoped variable 'var8'.
letDeclarations-scopes-duplicates.ts(25,15): error TS2451: Cannot redeclare block-scoped variable 'var8'.
letDeclarations-scopes-duplicates.ts(31,13): error TS2451: Cannot redeclare block-scoped variable 'var9'.
letDeclarations-scopes-duplicates.ts(32,13): error TS2451: Cannot redeclare block-scoped variable 'var9'.
letDeclarations-scopes-duplicates.ts(36,11): error TS2451: Cannot redeclare block-scoped variable 'var10'.
letDeclarations-scopes-duplicates.ts(37,11): error TS2451: Cannot redeclare block-scoped variable 'var10'.
letDeclarations-scopes-duplicates.ts(40,9): error TS2451: Cannot redeclare block-scoped variable 'var11'.
letDeclarations-scopes-duplicates.ts(41,9): error TS2451: Cannot redeclare block-scoped variable 'var11'.
letDeclarations-scopes-duplicates.ts(45,9): error TS2451: Cannot redeclare block-scoped variable 'var12'.
letDeclarations-scopes-duplicates.ts(46,9): error TS2451: Cannot redeclare block-scoped variable 'var12'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target ES6`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target ES6`
- 用例选项：`target=ES6`

</details>

<details>
<summary>`compiler/literals-negative.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2352 → TS2352；error → error；Conversion of type 'null' to type 'number' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first. → Conversion of type 'null' to type 'number' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2352 → TS2352；error → error；Conversion of type 'null' to type 'string' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first. → Conversion of type 'null' to type 'string' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2352 → TS2352；error → error；Conversion of type 'number' to type 'boolean' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first. → Conversion of type 'number' to type 'boolean' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
literals-negative.ts(3,9): error TS2352: Conversion of type 'null' to type 'number' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
literals-negative.ts(4,9): error TS2352: Conversion of type 'null' to type 'string' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
literals-negative.ts(5,9): error TS2352: Conversion of type 'number' to type 'boolean' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
```

- 完整输出（候选）：

```
literals-negative.ts(3,9): error TS2352: Conversion of type 'null' to type 'number' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
literals-negative.ts(4,9): error TS2352: Conversion of type 'null' to type 'string' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
literals-negative.ts(5,9): error TS2352: Conversion of type 'number' to type 'boolean' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/mergedClassNamespaceRecordCast.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2352 → TS2352；error → error；Conversion of type 'C1' to type 'Record&lt;string, unknown>' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first. → Conversion of type 'C1' to type 'Record&lt;string, unknown>' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2352 → TS2352；error → error；Conversion of type 'C2' to type 'Record&lt;string, unknown>' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first. → Conversion of type 'C2' to type 'Record&lt;string, unknown>' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2339 → TS2339；error → error；Property 'unrelated' does not exist on type 'C2'. → Property 'unrelated' does not exist on type 'C2'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
mergedClassNamespaceRecordCast.ts(3,1): error TS2352: Conversion of type 'C1' to type 'Record&lt;string, unknown>' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
  Index signature for type 'string' is missing in type 'C1'.
mergedClassNamespaceRecordCast.ts(9,1): error TS2352: Conversion of type 'C2' to type 'Record&lt;string, unknown>' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
  Index signature for type 'string' is missing in type 'C2'.
mergedClassNamespaceRecordCast.ts(12,10): error TS2339: Property 'unrelated' does not exist on type 'C2'.
```

- 完整输出（候选）：

```
mergedClassNamespaceRecordCast.ts(3,1): error TS2352: Conversion of type 'C1' to type 'Record&lt;string, unknown>' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
  Index signature for type 'string' is missing in type 'C1'.
mergedClassNamespaceRecordCast.ts(9,1): error TS2352: Conversion of type 'C2' to type 'Record&lt;string, unknown>' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
  Index signature for type 'string' is missing in type 'C2'.
mergedClassNamespaceRecordCast.ts(12,10): error TS2339: Property 'unrelated' does not exist on type 'C2'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/missingReturnStatement1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2355 → TS2355；error → error；A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value. → A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
missingReturnStatement1.ts(2,12): error TS2355: A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value.
```

- 完整输出（候选）：

```
missingReturnStatement1.ts(2,12): error TS2355: A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/moduleAssignmentCompat3.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2709 → TS2709；error → error；Cannot use namespace 'A' as a type. → Cannot use namespace 'A' as a type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2709 → TS2709；error → error；Cannot use namespace 'B' as a type. → Cannot use namespace 'B' as a type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
moduleAssignmentCompat3.ts(8,8): error TS2709: Cannot use namespace 'A' as a type.
moduleAssignmentCompat3.ts(9,8): error TS2709: Cannot use namespace 'B' as a type.
```

- 完整输出（候选）：

```
moduleAssignmentCompat3.ts(8,8): error TS2709: Cannot use namespace 'A' as a type.
moduleAssignmentCompat3.ts(9,8): error TS2709: Cannot use namespace 'B' as a type.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/moduleSharesNameWithImportDeclarationInsideIt3.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2300 → TS2300；error → error；Duplicate identifier 'M'. → Duplicate identifier 'M'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2300 → TS2300；error → error；Duplicate identifier 'M'. → Duplicate identifier 'M'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
moduleSharesNameWithImportDeclarationInsideIt3.ts(10,12): error TS2300: Duplicate identifier 'M'.
moduleSharesNameWithImportDeclarationInsideIt3.ts(11,12): error TS2300: Duplicate identifier 'M'.
```

- 完整输出（候选）：

```
moduleSharesNameWithImportDeclarationInsideIt3.ts(10,12): error TS2300: Duplicate identifier 'M'.
moduleSharesNameWithImportDeclarationInsideIt3.ts(11,12): error TS2300: Duplicate identifier 'M'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/mutuallyRecursiveCallbacks.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type '&lt;T>(bar: Bar&lt;T>) => void' is not assignable to type 'Bar&lt;{}>'. → Type '&lt;T>(bar: Bar&lt;T>) => void' is not assignable to type 'Bar&lt;{}>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
mutuallyRecursiveCallbacks.ts(7,1): error TS2322: Type '&lt;T>(bar: Bar&lt;T>) => void' is not assignable to type 'Bar&lt;{}>'.
  Types of parameters 'bar' and 'foo' are incompatible.
    Types of parameters 'bar' and 'foo' are incompatible.
      Type 'Foo&lt;unknown>' is not assignable to type 'Bar&lt;{}>'.
        Types of parameters 'bar' and 'foo' are incompatible.
          Type 'void' is not assignable to type 'Foo&lt;unknown>'.
```

- 完整输出（候选）：

```
mutuallyRecursiveCallbacks.ts(7,1): error TS2322: Type '&lt;T>(bar: Bar&lt;T>) => void' is not assignable to type 'Bar&lt;{}>'.
  Types of parameters 'bar' and 'foo' are incompatible.
    Types of parameters 'bar' and 'foo' are incompatible.
      Type 'Foo&lt;unknown>' is not assignable to type 'Bar&lt;{}>'.
        Types of parameters 'bar' and 'foo' are incompatible.
          Type 'void' is not assignable to type 'Foo&lt;unknown>'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/narrowingUnionToNeverAssigment.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type '"c" \| "d"' is not assignable to type 'never'. → Type '"c" \| "d"' is not assignable to type 'never'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
narrowingUnionToNeverAssigment.ts(8,15): error TS2322: Type '"c" | "d"' is not assignable to type 'never'.
  Type '"c"' is not assignable to type 'never'.
```

- 完整输出（候选）：

```
narrowingUnionToNeverAssigment.ts(8,15): error TS2322: Type '"c" | "d"' is not assignable to type 'never'.
  Type '"c"' is not assignable to type 'never'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict true`
- 用例选项：`target=es2015` `strict=true`

</details>

<details>
<summary>`compiler/newNonReferenceType.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2693 → TS2693；error → error；'any' only refers to a type, but is being used as a value here. → 'any' only refers to a type, but is being used as a value here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2693 → TS2693；error → error；'boolean' only refers to a type, but is being used as a value here. → 'boolean' only refers to a type, but is being used as a value here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
newNonReferenceType.ts(1,13): error TS2693: 'any' only refers to a type, but is being used as a value here.
newNonReferenceType.ts(2,13): error TS2693: 'boolean' only refers to a type, but is being used as a value here.
```

- 完整输出（候选）：

```
newNonReferenceType.ts(1,13): error TS2693: 'any' only refers to a type, but is being used as a value here.
newNonReferenceType.ts(2,13): error TS2693: 'boolean' only refers to a type, but is being used as a value here.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/noImplicitAnyIndexing.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS7015 → TS7015；error → error；Element implicitly has an 'any' type because index expression is not of type 'number'. → Element implicitly has an 'any' type because index expression is not of type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2339 → TS2339；error → error；Property 'hi' does not exist on type '{}'. → Property 'hi' does not exist on type '{}'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2339 → TS2339；error → error；Property '10' does not exist on type '{}'. → Property '10' does not exist on type '{}'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS7053 → TS7053；error → error；Element implicitly has an 'any' type because expression of type 'any' can't be used to index type '{}'. → Element implicitly has an 'any' type because expression of type 'any' can't be used to index type '{}'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 4 条，候选 4 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
noImplicitAnyIndexing.ts(12,37): error TS7015: Element implicitly has an 'any' type because index expression is not of type 'number'.
noImplicitAnyIndexing.ts(19,9): error TS2339: Property 'hi' does not exist on type '{}'.
noImplicitAnyIndexing.ts(22,9): error TS2339: Property '10' does not exist on type '{}'.
noImplicitAnyIndexing.ts(30,10): error TS7053: Element implicitly has an 'any' type because expression of type 'any' can't be used to index type '{}'.
```

- 完整输出（候选）：

```
noImplicitAnyIndexing.ts(12,37): error TS7015: Element implicitly has an 'any' type because index expression is not of type 'number'.
noImplicitAnyIndexing.ts(19,9): error TS2339: Property 'hi' does not exist on type '{}'.
noImplicitAnyIndexing.ts(22,9): error TS2339: Property '10' does not exist on type '{}'.
noImplicitAnyIndexing.ts(30,10): error TS7053: Element implicitly has an 'any' type because expression of type 'any' can't be used to index type '{}'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noImplicitAny true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noImplicitAny true`
- 用例选项：`target=es2015` `noImplicitAny=true`

</details>

<details>
<summary>`compiler/noImplicitReturnsWithProtectedBlocks2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2366 → TS2366；error → error；Function lacks ending return statement and return type does not include 'undefined'. → Function lacks ending return statement and return type does not include 'undefined'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
noImplicitReturnsWithProtectedBlocks2.ts(4,20): error TS2366: Function lacks ending return statement and return type does not include 'undefined'.
```

- 完整输出（候选）：

```
noImplicitReturnsWithProtectedBlocks2.ts(4,20): error TS2366: Function lacks ending return statement and return type does not include 'undefined'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noImplicitReturns true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noImplicitReturns true`
- 用例选项：`target=es2015` `noImplicitReturns=true`

</details>

<details>
<summary>`compiler/nonArrayRestArgs.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2370 → TS2370；error → error；A rest parameter must be of an array type. → A rest parameter must be of an array type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
nonArrayRestArgs.ts(1,14): error TS2370: A rest parameter must be of an array type.
```

- 完整输出（候选）：

```
nonArrayRestArgs.ts(1,14): error TS2370: A rest parameter must be of an array type.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/numberToString.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'number' is not assignable to type 'string'. → Type 'number' is not assignable to type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2345 → TS2345；error → error；Argument of type 'number' is not assignable to parameter of type 'string'. → Argument of type 'number' is not assignable to parameter of type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
numberToString.ts(2,5): error TS2322: Type 'number' is not assignable to type 'string'.
numberToString.ts(9,4): error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.
```

- 完整输出（候选）：

```
numberToString.ts(2,5): error TS2322: Type 'number' is not assignable to type 'string'.
numberToString.ts(9,4): error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/objectCreationOfElementAccessExpression.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property 'isDairyFree' has no initializer and is not definitely assigned in the constructor. → Property 'isDairyFree' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2538 → TS2538；error → error；Type 'Cookie' cannot be used as an index type. → Type 'Cookie' cannot be used as an index type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2348 → TS2348；error → error；Value of type 'typeof Cookie' is not callable. Did you mean to include 'new'? → Value of type 'typeof Cookie' is not callable. Did you mean to include 'new'?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2538 → TS2538；error → error；Type 'Cookie' cannot be used as an index type. → Type 'Cookie' cannot be used as an index type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2348 → TS2348；error → error；Value of type 'typeof Cookie' is not callable. Did you mean to include 'new'? → Value of type 'typeof Cookie' is not callable. Did you mean to include 'new'?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 5 条，候选 5 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
objectCreationOfElementAccessExpression.ts(23,13): error TS2564: Property 'isDairyFree' has no initializer and is not definitely assigned in the constructor.
objectCreationOfElementAccessExpression.ts(53,25): error TS2538: Type 'Cookie' cannot be used as an index type.
objectCreationOfElementAccessExpression.ts(53,63): error TS2348: Value of type 'typeof Cookie' is not callable. Did you mean to include 'new'?
objectCreationOfElementAccessExpression.ts(54,41): error TS2538: Type 'Cookie' cannot be used as an index type.
objectCreationOfElementAccessExpression.ts(54,79): error TS2348: Value of type 'typeof Cookie' is not callable. Did you mean to include 'new'?
```

- 完整输出（候选）：

```
objectCreationOfElementAccessExpression.ts(23,13): error TS2564: Property 'isDairyFree' has no initializer and is not definitely assigned in the constructor.
objectCreationOfElementAccessExpression.ts(53,25): error TS2538: Type 'Cookie' cannot be used as an index type.
objectCreationOfElementAccessExpression.ts(53,63): error TS2348: Value of type 'typeof Cookie' is not callable. Did you mean to include 'new'?
objectCreationOfElementAccessExpression.ts(54,41): error TS2538: Type 'Cookie' cannot be used as an index type.
objectCreationOfElementAccessExpression.ts(54,79): error TS2348: Value of type 'typeof Cookie' is not callable. Did you mean to include 'new'?
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/objectLiteralReferencingInternalProperties.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2304 → TS2304；error → error；Cannot find name 'b'. → Cannot find name 'b'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
objectLiteralReferencingInternalProperties.ts(1,21): error TS2304: Cannot find name 'b'.
```

- 完整输出（候选）：

```
objectLiteralReferencingInternalProperties.ts(1,21): error TS2304: Cannot find name 'b'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/optionalParameterProperty.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2415 → TS2415；error → error；Class 'D' incorrectly extends base class 'C'. → Class 'D' incorrectly extends base class 'C'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
optionalParameterProperty.ts(5,7): error TS2415: Class 'D' incorrectly extends base class 'C'.
  Types of property 'p' are incompatible.
    Type 'number | undefined' is not assignable to type 'number'.
      Type 'undefined' is not assignable to type 'number'.
```

- 完整输出（候选）：

```
optionalParameterProperty.ts(5,7): error TS2415: Class 'D' incorrectly extends base class 'C'.
  Types of property 'p' are incompatible.
    Type 'number | undefined' is not assignable to type 'number'.
      Type 'undefined' is not assignable to type 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strictNullChecks true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strictNullChecks true`
- 用例选项：`target=es2015` `strictNullChecks=true`

</details>

<details>
<summary>`compiler/overloadOnConstConstraintChecks1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'null' is not assignable to type 'Base'. → Type 'null' is not assignable to type 'Base'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
overloadOnConstConstraintChecks1.ts(20,9): error TS2322: Type 'null' is not assignable to type 'Base'.
```

- 完整输出（候选）：

```
overloadOnConstConstraintChecks1.ts(20,9): error TS2322: Type 'null' is not assignable to type 'Base'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/overloadingOnConstants2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2394 → TS2394；error → error；This overload signature is not compatible with its implementation signature. → This overload signature is not compatible with its implementation signature.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type 'null' is not assignable to type 'C'. → Type 'null' is not assignable to type 'C'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2769 → TS2769；error → error；No overload matches this call. → No overload matches this call.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2394 → TS2394；error → error；This overload signature is not compatible with its implementation signature. → This overload signature is not compatible with its implementation signature.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2322 → TS2322；error → error；Type 'null' is not assignable to type 'C'. → Type 'null' is not assignable to type 'C'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 5 条，候选 5 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
overloadingOnConstants2.ts(9,10): error TS2394: This overload signature is not compatible with its implementation signature.
overloadingOnConstants2.ts(11,4): error TS2322: Type 'null' is not assignable to type 'C'.
overloadingOnConstants2.ts(15,13): error TS2769: No overload matches this call.
  The last overload gave the following error.
    Argument of type '"um"' is not assignable to parameter of type '"bye"'.
overloadingOnConstants2.ts(19,10): error TS2394: This overload signature is not compatible with its implementation signature.
overloadingOnConstants2.ts(22,4): error TS2322: Type 'null' is not assignable to type 'C'.
```

- 完整输出（候选）：

```
overloadingOnConstants2.ts(9,10): error TS2394: This overload signature is not compatible with its implementation signature.
overloadingOnConstants2.ts(11,4): error TS2322: Type 'null' is not assignable to type 'C'.
overloadingOnConstants2.ts(15,13): error TS2769: No overload matches this call.
  The last overload gave the following error.
    Argument of type '"um"' is not assignable to parameter of type '"bye"'.
overloadingOnConstants2.ts(19,10): error TS2394: This overload signature is not compatible with its implementation signature.
overloadingOnConstants2.ts(22,4): error TS2322: Type 'null' is not assignable to type 'C'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/parameterPropertyOutsideConstructor.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2369 → TS2369；error → error；A parameter property is only allowed in a constructor implementation. → A parameter property is only allowed in a constructor implementation.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
parameterPropertyOutsideConstructor.ts(2,9): error TS2369: A parameter property is only allowed in a constructor implementation.
```

- 完整输出（候选）：

```
parameterPropertyOutsideConstructor.ts(2,9): error TS2369: A parameter property is only allowed in a constructor implementation.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/primaryExpressionMods.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2709 → TS2709；error → error；Cannot use namespace 'M' as a type. → Cannot use namespace 'M' as a type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2833 → TS2833；error → error；Cannot find namespace 'm'. Did you mean 'M'? → Cannot find namespace 'm'. Did you mean 'M'?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
primaryExpressionMods.ts(7,8): error TS2709: Cannot use namespace 'M' as a type.
primaryExpressionMods.ts(11,8): error TS2833: Cannot find namespace 'm'. Did you mean 'M'?
```

- 完整输出（候选）：

```
primaryExpressionMods.ts(7,8): error TS2709: Cannot use namespace 'M' as a type.
primaryExpressionMods.ts(11,8): error TS2833: Cannot find namespace 'm'. Did you mean 'M'?
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/promiseChaining1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'string' is not assignable to type 'Function'. → Type 'string' is not assignable to type 'Function'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type 'number' is not assignable to type 'Function'. → Type 'number' is not assignable to type 'Function'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
promiseChaining1.ts(7,55): error TS2322: Type 'string' is not assignable to type 'Function'.
promiseChaining1.ts(7,84): error TS2322: Type 'number' is not assignable to type 'Function'.
```

- 完整输出（候选）：

```
promiseChaining1.ts(7,55): error TS2322: Type 'string' is not assignable to type 'Function'.
promiseChaining1.ts(7,84): error TS2322: Type 'number' is not assignable to type 'Function'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/propertyAccess1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2339 → TS2339；error → error；Property 'b' does not exist on type '{ a: number; }'. → Property 'b' does not exist on type '{ a: number; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
propertyAccess1.ts(3,5): error TS2339: Property 'b' does not exist on type '{ a: number; }'.
```

- 完整输出（候选）：

```
propertyAccess1.ts(3,5): error TS2339: Property 'b' does not exist on type '{ a: number; }'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/propertySignatures.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2300 → TS2300；error → error；Duplicate identifier 'a'. → Duplicate identifier 'a'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2300 → TS2300；error → error；Duplicate identifier 'a'. → Duplicate identifier 'a'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2552 → TS2552；error → error；Cannot find name 'foo'. Did you mean 'foo1'? → Cannot find name 'foo'. Did you mean 'foo1'?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
propertySignatures.ts(2,21): error TS2300: Duplicate identifier 'a'.
propertySignatures.ts(2,31): error TS2300: Duplicate identifier 'a'.
propertySignatures.ts(14,12): error TS2552: Cannot find name 'foo'. Did you mean 'foo1'?
```

- 完整输出（候选）：

```
propertySignatures.ts(2,21): error TS2300: Duplicate identifier 'a'.
propertySignatures.ts(2,31): error TS2300: Duplicate identifier 'a'.
propertySignatures.ts(14,12): error TS2552: Cannot find name 'foo'. Did you mean 'foo1'?
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/reachabilityChecks4.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS7029 → TS7029；error → error；Fallthrough case in switch. → Fallthrough case in switch.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS7029 → TS7029；error → error；Fallthrough case in switch. → Fallthrough case in switch.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
reachabilityChecks4.ts(6,9): error TS7029: Fallthrough case in switch.
reachabilityChecks4.ts(22,9): error TS7029: Fallthrough case in switch.
```

- 完整输出（候选）：

```
reachabilityChecks4.ts(6,9): error TS7029: Fallthrough case in switch.
reachabilityChecks4.ts(22,9): error TS7029: Fallthrough case in switch.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false --noFallthroughCasesInSwitch true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false --noFallthroughCasesInSwitch true`
- 用例选项：`target=es2015` `strict=false` `noFallthroughCasesInSwitch=true`

</details>

<details>
<summary>`compiler/recursiveBaseCheck4.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2506 → TS2506；error → error；'M' is referenced directly or indirectly in its own base expression. → 'M' is referenced directly or indirectly in its own base expression.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2339 → TS2339；error → error；Property 'blah' does not exist on type 'M&lt;unknown>'. → Property 'blah' does not exist on type 'M&lt;unknown>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
recursiveBaseCheck4.ts(1,7): error TS2506: 'M' is referenced directly or indirectly in its own base expression.
recursiveBaseCheck4.ts(2,9): error TS2339: Property 'blah' does not exist on type 'M&lt;unknown>'.
```

- 完整输出（候选）：

```
recursiveBaseCheck4.ts(1,7): error TS2506: 'M' is referenced directly or indirectly in its own base expression.
recursiveBaseCheck4.ts(2,9): error TS2339: Property 'blah' does not exist on type 'M&lt;unknown>'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/recursiveObjectLiteral.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS7022 → TS7022；error → error；'a' implicitly has type 'any' because it does not have a type annotation and is referenced directly or indirectly in its own initializer. → 'a' implicitly has type 'any' because it does not have a type annotation and is referenced directly or indirectly in its own initializer.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
recursiveObjectLiteral.ts(1,5): error TS7022: 'a' implicitly has type 'any' because it does not have a type annotation and is referenced directly or indirectly in its own initializer.
```

- 完整输出（候选）：

```
recursiveObjectLiteral.ts(1,5): error TS7022: 'a' implicitly has type 'any' because it does not have a type annotation and is referenced directly or indirectly in its own initializer.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/relationalOperatorComparable.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2365 → TS2365；error → error；Operator '&lt;' cannot be applied to types 'number' and 'boolean'. → Operator '&lt;' cannot be applied to types 'number' and 'boolean'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2365 → TS2365；error → error；Operator '&lt;=' cannot be applied to types 'number' and 'boolean'. → Operator '&lt;=' cannot be applied to types 'number' and 'boolean'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2365 → TS2365；error → error；Operator '>=' cannot be applied to types 'number' and 'boolean'. → Operator '>=' cannot be applied to types 'number' and 'boolean'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2365 → TS2365；error → error；Operator '>' cannot be applied to types 'number' and 'boolean'. → Operator '>' cannot be applied to types 'number' and 'boolean'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2365 → TS2365；error → error；Operator '&lt;' cannot be applied to types 'boolean' and 'number'. → Operator '&lt;' cannot be applied to types 'boolean' and 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2365 → TS2365；error → error；Operator '&lt;' cannot be applied to types 'boolean' and 'number'. → Operator '&lt;' cannot be applied to types 'boolean' and 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS2365 → TS2365；error → error；Operator '&lt;' cannot be applied to types 'string' and 'number'. → Operator '&lt;' cannot be applied to types 'string' and 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 7 条，候选 7 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
relationalOperatorComparable.ts(5,14): error TS2365: Operator '&lt;' cannot be applied to types 'number' and 'boolean'.
relationalOperatorComparable.ts(6,14): error TS2365: Operator '&lt;=' cannot be applied to types 'number' and 'boolean'.
relationalOperatorComparable.ts(7,14): error TS2365: Operator '>=' cannot be applied to types 'number' and 'boolean'.
relationalOperatorComparable.ts(8,14): error TS2365: Operator '>' cannot be applied to types 'number' and 'boolean'.
relationalOperatorComparable.ts(9,14): error TS2365: Operator '&lt;' cannot be applied to types 'boolean' and 'number'.
relationalOperatorComparable.ts(10,14): error TS2365: Operator '&lt;' cannot be applied to types 'boolean' and 'number'.
relationalOperatorComparable.ts(11,14): error TS2365: Operator '&lt;' cannot be applied to types 'string' and 'number'.
```

- 完整输出（候选）：

```
relationalOperatorComparable.ts(5,14): error TS2365: Operator '&lt;' cannot be applied to types 'number' and 'boolean'.
relationalOperatorComparable.ts(6,14): error TS2365: Operator '&lt;=' cannot be applied to types 'number' and 'boolean'.
relationalOperatorComparable.ts(7,14): error TS2365: Operator '>=' cannot be applied to types 'number' and 'boolean'.
relationalOperatorComparable.ts(8,14): error TS2365: Operator '>' cannot be applied to types 'number' and 'boolean'.
relationalOperatorComparable.ts(9,14): error TS2365: Operator '&lt;' cannot be applied to types 'boolean' and 'number'.
relationalOperatorComparable.ts(10,14): error TS2365: Operator '&lt;' cannot be applied to types 'boolean' and 'number'.
relationalOperatorComparable.ts(11,14): error TS2365: Operator '&lt;' cannot be applied to types 'string' and 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/returnInConstructor1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'number' is not assignable to type 'B'. → Type 'number' is not assignable to type 'B'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2409 → TS2409；error → error；Return type of constructor signature must be assignable to the instance type of the class. → Return type of constructor signature must be assignable to the instance type of the class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2322 → TS2322；error → error；Type 'string' is not assignable to type 'D'. → Type 'string' is not assignable to type 'D'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2409 → TS2409；error → error；Return type of constructor signature must be assignable to the instance type of the class. → Return type of constructor signature must be assignable to the instance type of the class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2564 → TS2564；error → error；Property 'foo' has no initializer and is not definitely assigned in the constructor. → Property 'foo' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2564 → TS2564；error → error；Property 'foo' has no initializer and is not definitely assigned in the constructor. → Property 'foo' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS2409 → TS2409；error → error；Return type of constructor signature must be assignable to the instance type of the class. → Return type of constructor signature must be assignable to the instance type of the class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[7] ↔ actual[7]；TS2322 → TS2322；error → error；Type 'number' is not assignable to type 'string'. → Type 'number' is not assignable to type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[8] ↔ actual[8]；TS2322 → TS2322；error → error；Type 'G' is not assignable to type 'H'. → Type 'G' is not assignable to type 'H'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[9] ↔ actual[9]；TS2409 → TS2409；error → error；Return type of constructor signature must be assignable to the instance type of the class. → Return type of constructor signature must be assignable to the instance type of the class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 10 条，候选 10 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
returnInConstructor1.ts(11,9): error TS2322: Type 'number' is not assignable to type 'B'.
returnInConstructor1.ts(11,9): error TS2409: Return type of constructor signature must be assignable to the instance type of the class.
returnInConstructor1.ts(25,9): error TS2322: Type 'string' is not assignable to type 'D'.
returnInConstructor1.ts(25,9): error TS2409: Return type of constructor signature must be assignable to the instance type of the class.
returnInConstructor1.ts(30,12): error TS2564: Property 'foo' has no initializer and is not definitely assigned in the constructor.
returnInConstructor1.ts(37,12): error TS2564: Property 'foo' has no initializer and is not definitely assigned in the constructor.
returnInConstructor1.ts(39,9): error TS2409: Return type of constructor signature must be assignable to the instance type of the class.
returnInConstructor1.ts(39,18): error TS2322: Type 'number' is not assignable to type 'string'.
returnInConstructor1.ts(55,9): error TS2322: Type 'G' is not assignable to type 'H'.
  Types of property 'foo' are incompatible.
    Type '() => void' is not assignable to type 'string'.
returnInConstructor1.ts(55,9): error TS2409: Return type of constructor signature must be assignable to the instance type of the class.
```

- 完整输出（候选）：

```
returnInConstructor1.ts(11,9): error TS2322: Type 'number' is not assignable to type 'B'.
returnInConstructor1.ts(11,9): error TS2409: Return type of constructor signature must be assignable to the instance type of the class.
returnInConstructor1.ts(25,9): error TS2322: Type 'string' is not assignable to type 'D'.
returnInConstructor1.ts(25,9): error TS2409: Return type of constructor signature must be assignable to the instance type of the class.
returnInConstructor1.ts(30,12): error TS2564: Property 'foo' has no initializer and is not definitely assigned in the constructor.
returnInConstructor1.ts(37,12): error TS2564: Property 'foo' has no initializer and is not definitely assigned in the constructor.
returnInConstructor1.ts(39,9): error TS2409: Return type of constructor signature must be assignable to the instance type of the class.
returnInConstructor1.ts(39,18): error TS2322: Type 'number' is not assignable to type 'string'.
returnInConstructor1.ts(55,9): error TS2322: Type 'G' is not assignable to type 'H'.
  Types of property 'foo' are incompatible.
    Type '() => void' is not assignable to type 'string'.
returnInConstructor1.ts(55,9): error TS2409: Return type of constructor signature must be assignable to the instance type of the class.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/scopeCheckStaticInitializer.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2729 → TS2729；error → error；Property 'data' is used before its initialization. → Property 'data' is used before its initialization.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2449 → TS2449；error → error；Class 'After' used before its declaration. → Class 'After' used before its declaration.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2729 → TS2729；error → error；Property 'data' is used before its initialization. → Property 'data' is used before its initialization.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2449 → TS2449；error → error；Class 'After' used before its declaration. → Class 'After' used before its declaration.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 4 条，候选 4 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
scopeCheckStaticInitializer.ts(2,38): error TS2729: Property 'data' is used before its initialization.
scopeCheckStaticInitializer.ts(5,23): error TS2449: Class 'After' used before its declaration.
scopeCheckStaticInitializer.ts(5,29): error TS2729: Property 'data' is used before its initialization.
scopeCheckStaticInitializer.ts(6,23): error TS2449: Class 'After' used before its declaration.
```

- 完整输出（候选）：

```
scopeCheckStaticInitializer.ts(2,38): error TS2729: Property 'data' is used before its initialization.
scopeCheckStaticInitializer.ts(5,23): error TS2449: Class 'After' used before its declaration.
scopeCheckStaticInitializer.ts(5,29): error TS2729: Property 'data' is used before its initialization.
scopeCheckStaticInitializer.ts(6,23): error TS2449: Class 'After' used before its declaration.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/sigantureIsSubTypeIfTheyAreIdentical.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'undefined' is not assignable to type 'T'. → Type 'undefined' is not assignable to type 'T'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
sigantureIsSubTypeIfTheyAreIdentical.ts(6,9): error TS2322: Type 'undefined' is not assignable to type 'T'.
  'T' could be instantiated with an arbitrary type which could be unrelated to 'undefined'.
```

- 完整输出（候选）：

```
sigantureIsSubTypeIfTheyAreIdentical.ts(6,9): error TS2322: Type 'undefined' is not assignable to type 'T'.
  'T' could be instantiated with an arbitrary type which could be unrelated to 'undefined'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/spellingSuggestionGlobal3.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2552 → TS2552；error → error；Cannot find name 'globals'. Did you mean 'global'? → Cannot find name 'globals'. Did you mean 'global'?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
spellingSuggestionGlobal3.ts(2,1): error TS2552: Cannot find name 'globals'. Did you mean 'global'?
```

- 完整输出（候选）：

```
spellingSuggestionGlobal3.ts(2,1): error TS2552: Cannot find name 'globals'. Did you mean 'global'?
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/staticMethodsReferencingClassTypeParameters.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2302 → TS2302；error → error；Static members cannot reference class type parameters. → Static members cannot reference class type parameters.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
staticMethodsReferencingClassTypeParameters.ts(2,17): error TS2302: Static members cannot reference class type parameters.
```

- 完整输出（候选）：

```
staticMethodsReferencingClassTypeParameters.ts(2,17): error TS2302: Static members cannot reference class type parameters.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/stringIndexerAndConstructor1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2411 → TS2411；error → error；Property '""' of type 'string' is not assignable to 'string' index type 'number'. → Property '""' of type 'string' is not assignable to 'string' index type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
stringIndexerAndConstructor1.ts(3,5): error TS2411: Property '""' of type 'string' is not assignable to 'string' index type 'number'.
```

- 完整输出（候选）：

```
stringIndexerAndConstructor1.ts(3,5): error TS2411: Property '""' of type 'string' is not assignable to 'string' index type 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/superCallInsideClassDeclaration.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2377 → TS2377；error → error；Constructors for derived classes must contain a 'super' call. → Constructors for derived classes must contain a 'super' call.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
superCallInsideClassDeclaration.ts(8,5): error TS2377: Constructors for derived classes must contain a 'super' call.
```

- 完整输出（候选）：

```
superCallInsideClassDeclaration.ts(8,5): error TS2377: Constructors for derived classes must contain a 'super' call.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/switchCaseCircularRefeference.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2678 → TS2678；error → error；Type '{ a: "A"; b: any; } \| { a: "C"; e: any; }' is not comparable to type '"A" \| "C"'. → Type '{ a: "A"; b: any; } \| { a: "C"; e: any; }' is not comparable to type '"A" \| "C"'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
switchCaseCircularRefeference.ts(5,10): error TS2678: Type '{ a: "A"; b: any; } | { a: "C"; e: any; }' is not comparable to type '"A" | "C"'.
  Type '{ a: "C"; e: any; }' is not comparable to type '"A" | "C"'.
```

- 完整输出（候选）：

```
switchCaseCircularRefeference.ts(5,10): error TS2678: Type '{ a: "A"; b: any; } | { a: "C"; e: any; }' is not comparable to type '"A" | "C"'.
  Type '{ a: "C"; e: any; }' is not comparable to type '"A" | "C"'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/thisBinding2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2683 → TS2683；error → error；'this' implicitly has type 'any' because it does not have a type annotation. → 'this' implicitly has type 'any' because it does not have a type annotation.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
thisBinding2.ts(10,11): error TS2683: 'this' implicitly has type 'any' because it does not have a type annotation.
```

- 完整输出（候选）：

```
thisBinding2.ts(10,11): error TS2683: 'this' implicitly has type 'any' because it does not have a type annotation.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noImplicitAny true --noImplicitThis true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noImplicitAny true --noImplicitThis true`
- 用例选项：`target=es2015` `noImplicitAny=true` `noImplicitThis=true`

</details>

<details>
<summary>`compiler/thisInTupleTypeParameterConstraints.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2454 → TS2454；error → error；Variable 'x' is used before being assigned. → Variable 'x' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
thisInTupleTypeParameterConstraints.ts(20,3): error TS2454: Variable 'x' is used before being assigned.
```

- 完整输出（候选）：

```
thisInTupleTypeParameterConstraints.ts(20,3): error TS2454: Variable 'x' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/truthinessPromiseCoercion.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2801 → TS2801；error → error；This condition will always return true since this 'Promise&lt;number>' is always defined. → This condition will always return true since this 'Promise&lt;number>' is always defined.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2801 → TS2801；error → error；This condition will always return true since this 'Promise&lt;number>' is always defined. → This condition will always return true since this 'Promise&lt;number>' is always defined.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2801 → TS2801；error → error；This condition will always return true since this 'Promise&lt;unknown>' is always defined. → This condition will always return true since this 'Promise&lt;unknown>' is always defined.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2801 → TS2801；error → error；This condition will always return true since this 'Promise&lt;boolean>' is always defined. → This condition will always return true since this 'Promise&lt;boolean>' is always defined.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2801 → TS2801；error → error；This condition will always return true since this 'Promise&lt;boolean>' is always defined. → This condition will always return true since this 'Promise&lt;boolean>' is always defined.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 5 条，候选 5 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
truthinessPromiseCoercion.ts(7,9): error TS2801: This condition will always return true since this 'Promise&lt;number>' is always defined.
truthinessPromiseCoercion.ts(11,5): error TS2801: This condition will always return true since this 'Promise&lt;number>' is always defined.
truthinessPromiseCoercion.ts(32,9): error TS2801: This condition will always return true since this 'Promise&lt;unknown>' is always defined.
truthinessPromiseCoercion.ts(40,9): error TS2801: This condition will always return true since this 'Promise&lt;boolean>' is always defined.
truthinessPromiseCoercion.ts(43,9): error TS2801: This condition will always return true since this 'Promise&lt;boolean>' is always defined.
```

- 完整输出（候选）：

```
truthinessPromiseCoercion.ts(7,9): error TS2801: This condition will always return true since this 'Promise&lt;number>' is always defined.
truthinessPromiseCoercion.ts(11,5): error TS2801: This condition will always return true since this 'Promise&lt;number>' is always defined.
truthinessPromiseCoercion.ts(32,9): error TS2801: This condition will always return true since this 'Promise&lt;unknown>' is always defined.
truthinessPromiseCoercion.ts(40,9): error TS2801: This condition will always return true since this 'Promise&lt;boolean>' is always defined.
truthinessPromiseCoercion.ts(43,9): error TS2801: This condition will always return true since this 'Promise&lt;boolean>' is always defined.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --strictNullChecks true --target esnext`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --strictNullChecks true --target esnext`
- 用例选项：`strictNullChecks=true` `target=esnext`

</details>

<details>
<summary>`compiler/typeArgumentInferenceWithRecursivelyReferencedTypeAliasToTypeLiteral01.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2454 → TS2454；error → error；Variable 'nodes' is used before being assigned. → Variable 'nodes' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
typeArgumentInferenceWithRecursivelyReferencedTypeAliasToTypeLiteral01.ts(7,1): error TS2454: Variable 'nodes' is used before being assigned.
```

- 完整输出（候选）：

```
typeArgumentInferenceWithRecursivelyReferencedTypeAliasToTypeLiteral01.ts(7,1): error TS2454: Variable 'nodes' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/typeGuardNarrowsIndexedAccessOfKnownProperty9.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS6133 → TS6133；error → error；'c' is declared but its value is never read. → 'c' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS6133 → TS6133；error → error；'d' is declared but its value is never read. → 'd' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
typeGuardNarrowsIndexedAccessOfKnownProperty9.ts(5,13): error TS6133: 'c' is declared but its value is never read.
typeGuardNarrowsIndexedAccessOfKnownProperty9.ts(6,13): error TS6133: 'd' is declared but its value is never read.
```

- 完整输出（候选）：

```
typeGuardNarrowsIndexedAccessOfKnownProperty9.ts(5,13): error TS6133: 'c' is declared but its value is never read.
typeGuardNarrowsIndexedAccessOfKnownProperty9.ts(6,13): error TS6133: 'd' is declared but its value is never read.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --noUnusedLocals true --strict true --target esnext`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --noUnusedLocals true --strict true --target esnext`
- 用例选项：`noUnusedLocals=true` `strict=true` `target=esnext`

</details>

<details>
<summary>`compiler/typeParamExtendsOtherTypeParam.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property 'data' has no initializer and is not definitely assigned in the constructor. → Property 'data' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2741 → TS2741；error → error；Property 'a' is missing in type '{ b: string; }' but required in type '{ a: string; }'. → Property 'a' is missing in type '{ b: string; }' but required in type '{ a: string; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2344 → TS2344；error → error；Type '{ a: number; }' does not satisfy the constraint '{ a: string; }'. → Type '{ a: number; }' does not satisfy the constraint '{ a: string; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2741 → TS2741；error → error；Property 'a' is missing in type '{ b: string; }' but required in type '{ a: string; }'. → Property 'a' is missing in type '{ b: string; }' but required in type '{ a: string; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2344 → TS2344；error → error；Type '{ a: number; }' does not satisfy the constraint '{ a: string; }'. → Type '{ a: number; }' does not satisfy the constraint '{ a: string; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2741 → TS2741；error → error；Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: number; }'. → Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: number; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS2741 → TS2741；error → error；Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: number; }'. → Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: number; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[7] ↔ actual[7]；TS2741 → TS2741；error → error；Property 'b' is missing in type 'I1' but required in type 'I2'. → Property 'b' is missing in type 'I1' but required in type 'I2'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[8] ↔ actual[8]；TS2741 → TS2741；error → error；Property 'b' is missing in type 'I1' but required in type 'I2'. → Property 'b' is missing in type 'I1' but required in type 'I2'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 9 条，候选 9 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
typeParamExtendsOtherTypeParam.ts(3,5): error TS2564: Property 'data' has no initializer and is not definitely assigned in the constructor.
typeParamExtendsOtherTypeParam.ts(12,26): error TS2741: Property 'a' is missing in type '{ b: string; }' but required in type '{ a: string; }'.
typeParamExtendsOtherTypeParam.ts(13,26): error TS2344: Type '{ a: number; }' does not satisfy the constraint '{ a: string; }'.
  Types of property 'a' are incompatible.
    Type 'number' is not assignable to type 'string'.
typeParamExtendsOtherTypeParam.ts(14,26): error TS2741: Property 'a' is missing in type '{ b: string; }' but required in type '{ a: string; }'.
typeParamExtendsOtherTypeParam.ts(15,26): error TS2344: Type '{ a: number; }' does not satisfy the constraint '{ a: string; }'.
  Types of property 'a' are incompatible.
    Type 'number' is not assignable to type 'string'.
typeParamExtendsOtherTypeParam.ts(16,37): error TS2741: Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: number; }'.
typeParamExtendsOtherTypeParam.ts(17,37): error TS2741: Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: number; }'.
typeParamExtendsOtherTypeParam.ts(28,15): error TS2741: Property 'b' is missing in type 'I1' but required in type 'I2'.
typeParamExtendsOtherTypeParam.ts(29,15): error TS2741: Property 'b' is missing in type 'I1' but required in type 'I2'.
```

- 完整输出（候选）：

```
typeParamExtendsOtherTypeParam.ts(3,5): error TS2564: Property 'data' has no initializer and is not definitely assigned in the constructor.
typeParamExtendsOtherTypeParam.ts(12,26): error TS2741: Property 'a' is missing in type '{ b: string; }' but required in type '{ a: string; }'.
typeParamExtendsOtherTypeParam.ts(13,26): error TS2344: Type '{ a: number; }' does not satisfy the constraint '{ a: string; }'.
  Types of property 'a' are incompatible.
    Type 'number' is not assignable to type 'string'.
typeParamExtendsOtherTypeParam.ts(14,26): error TS2741: Property 'a' is missing in type '{ b: string; }' but required in type '{ a: string; }'.
typeParamExtendsOtherTypeParam.ts(15,26): error TS2344: Type '{ a: number; }' does not satisfy the constraint '{ a: string; }'.
  Types of property 'a' are incompatible.
    Type 'number' is not assignable to type 'string'.
typeParamExtendsOtherTypeParam.ts(16,37): error TS2741: Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: number; }'.
typeParamExtendsOtherTypeParam.ts(17,37): error TS2741: Property 'b' is missing in type '{ a: string; }' but required in type '{ a: string; b: number; }'.
typeParamExtendsOtherTypeParam.ts(28,15): error TS2741: Property 'b' is missing in type 'I1' but required in type 'I2'.
typeParamExtendsOtherTypeParam.ts(29,15): error TS2741: Property 'b' is missing in type 'I1' but required in type 'I2'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/typeParameterDiamond1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2454 → TS2454；error → error；Variable 'middle' is used before being assigned. → Variable 'middle' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2454 → TS2454；error → error；Variable 'bottom' is used before being assigned. → Variable 'bottom' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2454 → TS2454；error → error；Variable 'bottom' is used before being assigned. → Variable 'bottom' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
typeParameterDiamond1.ts(8,19): error TS2454: Variable 'middle' is used before being assigned.
typeParameterDiamond1.ts(9,22): error TS2454: Variable 'bottom' is used before being assigned.
typeParameterDiamond1.ts(10,19): error TS2454: Variable 'bottom' is used before being assigned.
```

- 完整输出（候选）：

```
typeParameterDiamond1.ts(8,19): error TS2454: Variable 'middle' is used before being assigned.
typeParameterDiamond1.ts(9,22): error TS2454: Variable 'bottom' is used before being assigned.
typeParameterDiamond1.ts(10,19): error TS2454: Variable 'bottom' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/typeParametersInStaticMethods.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2302 → TS2302；error → error；Static members cannot reference class type parameters. → Static members cannot reference class type parameters.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2302 → TS2302；error → error；Static members cannot reference class type parameters. → Static members cannot reference class type parameters.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
typeParametersInStaticMethods.ts(2,21): error TS2302: Static members cannot reference class type parameters.
typeParametersInStaticMethods.ts(2,37): error TS2302: Static members cannot reference class type parameters.
```

- 完整输出（候选）：

```
typeParametersInStaticMethods.ts(2,21): error TS2302: Static members cannot reference class type parameters.
typeParametersInStaticMethods.ts(2,37): error TS2302: Static members cannot reference class type parameters.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/typedArraysCrossAssignability01.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'. → Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'. → Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2322 → TS2322；error → error；Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'. → Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2322 → TS2322；error → error；Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'. → Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2322 → TS2322；error → error；Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'. → Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2322 → TS2322；error → error；Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'. → Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS2322 → TS2322；error → error；Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'. → Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[7] ↔ actual[7]；TS2322 → TS2322；error → error；Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'. → Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[8] ↔ actual[8]；TS2322 → TS2322；error → error；Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'. → Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[9] ↔ actual[9]；TS2322 → TS2322；error → error；Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'. → Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[10] ↔ actual[10]；TS2322 → TS2322；error → error；Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'. → Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[11] ↔ actual[11]；TS2322 → TS2322；error → error；Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'. → Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - …… 共 64 对
- 诊断原文：参考 64 条，候选 64 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
typedArraysCrossAssignability01.ts(13,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(14,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(15,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(16,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(17,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(18,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(19,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(20,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(22,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(24,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(25,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(26,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(27,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(28,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(29,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(30,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(32,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(33,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(35,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(36,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(37,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(38,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(39,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(40,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(42,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(43,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(44,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(46,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(47,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(48,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(49,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(50,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(52,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(53,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(54,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(55,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(57,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(58,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(59,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(60,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(62,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(63,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(64,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(65,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(66,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(67,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(69,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(70,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(72,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(73,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(74,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(75,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(76,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(77,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(78,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(80,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(82,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(83,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(84,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(85,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(86,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(87,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(88,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(89,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Uint8ClampedArray"'.
```

- 完整输出（候选）：

```
typedArraysCrossAssignability01.ts(13,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(14,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(15,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(16,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(17,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(18,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(19,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(20,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Int8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Int8Array"'.
typedArraysCrossAssignability01.ts(22,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(24,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(25,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(26,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(27,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(28,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(29,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(30,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Uint8Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Uint8Array"'.
typedArraysCrossAssignability01.ts(32,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(33,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(35,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(36,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(37,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(38,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(39,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(40,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Int16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Int16Array"'.
typedArraysCrossAssignability01.ts(42,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(43,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(44,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(46,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(47,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(48,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(49,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(50,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Uint16Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Uint16Array"'.
typedArraysCrossAssignability01.ts(52,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(53,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(54,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(55,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(57,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(58,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(59,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(60,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Int32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Int32Array"'.
typedArraysCrossAssignability01.ts(62,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(63,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(64,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(65,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(66,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(67,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(69,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(70,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Float32Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Float32Array"'.
typedArraysCrossAssignability01.ts(72,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(73,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(74,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(75,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(76,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(77,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(78,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(80,5): error TS2322: Type 'Uint8ClampedArray&lt;ArrayBuffer>' is not assignable to type 'Float64Array&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8ClampedArray"' is not assignable to type '"Float64Array"'.
typedArraysCrossAssignability01.ts(82,5): error TS2322: Type 'Int8Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int8Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(83,5): error TS2322: Type 'Uint8Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint8Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(84,5): error TS2322: Type 'Int16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int16Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(85,5): error TS2322: Type 'Uint16Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint16Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(86,5): error TS2322: Type 'Int32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Int32Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(87,5): error TS2322: Type 'Uint32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Uint32Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(88,5): error TS2322: Type 'Float32Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float32Array"' is not assignable to type '"Uint8ClampedArray"'.
typedArraysCrossAssignability01.ts(89,5): error TS2322: Type 'Float64Array&lt;ArrayBuffer>' is not assignable to type 'Uint8ClampedArray&lt;ArrayBuffer>'.
  Types of property '[Symbol.toStringTag]' are incompatible.
    Type '"Float64Array"' is not assignable to type '"Uint8ClampedArray"'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target ES6`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target ES6`
- 用例选项：`target=ES6`

</details>

<details>
<summary>`compiler/undefinedAssignableToGenericMappedIntersection.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'undefined' is not assignable to type 'Errors&lt;T>[keyof T]'. → Type 'undefined' is not assignable to type 'Errors&lt;T>[keyof T]'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
undefinedAssignableToGenericMappedIntersection.ts(5,5): error TS2322: Type 'undefined' is not assignable to type 'Errors&lt;T>[keyof T]'.
```

- 完整输出（候选）：

```
undefinedAssignableToGenericMappedIntersection.ts(5,5): error TS2322: Type 'undefined' is not assignable to type 'Errors&lt;T>[keyof T]'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict true`
- 用例选项：`target=es2015` `strict=true`

</details>

<details>
<summary>`compiler/unionTypeWithRecursiveSubtypeReduction1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property 'members' has no initializer and is not definitely assigned in the constructor. → Property 'members' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2564 → TS2564；error → error；Property 'members' has no initializer and is not definitely assigned in the constructor. → Property 'members' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2564 → TS2564；error → error；Property 'parent' has no initializer and is not definitely assigned in the constructor. → Property 'parent' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2564 → TS2564；error → error；Property 'parent' has no initializer and is not definitely assigned in the constructor. → Property 'parent' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2454 → TS2454；error → error；Variable 't' is used before being assigned. → Variable 't' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 5 条，候选 5 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
unionTypeWithRecursiveSubtypeReduction1.ts(2,12): error TS2564: Property 'members' has no initializer and is not definitely assigned in the constructor.
unionTypeWithRecursiveSubtypeReduction1.ts(6,12): error TS2564: Property 'members' has no initializer and is not definitely assigned in the constructor.
unionTypeWithRecursiveSubtypeReduction1.ts(10,12): error TS2564: Property 'parent' has no initializer and is not definitely assigned in the constructor.
unionTypeWithRecursiveSubtypeReduction1.ts(14,12): error TS2564: Property 'parent' has no initializer and is not definitely assigned in the constructor.
unionTypeWithRecursiveSubtypeReduction1.ts(18,1): error TS2454: Variable 't' is used before being assigned.
```

- 完整输出（候选）：

```
unionTypeWithRecursiveSubtypeReduction1.ts(2,12): error TS2564: Property 'members' has no initializer and is not definitely assigned in the constructor.
unionTypeWithRecursiveSubtypeReduction1.ts(6,12): error TS2564: Property 'members' has no initializer and is not definitely assigned in the constructor.
unionTypeWithRecursiveSubtypeReduction1.ts(10,12): error TS2564: Property 'parent' has no initializer and is not definitely assigned in the constructor.
unionTypeWithRecursiveSubtypeReduction1.ts(14,12): error TS2564: Property 'parent' has no initializer and is not definitely assigned in the constructor.
unionTypeWithRecursiveSubtypeReduction1.ts(18,1): error TS2454: Variable 't' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/unusedClassesinNamespace1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS6196 → TS6196；error → error；'c1' is declared but never used. → 'c1' is declared but never used.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
unusedClassesinNamespace1.ts(2,11): error TS6196: 'c1' is declared but never used.
```

- 完整输出（候选）：

```
unusedClassesinNamespace1.ts(2,11): error TS6196: 'c1' is declared but never used.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`
- 用例选项：`target=es2015` `noUnusedLocals=true` `noUnusedParameters=true`

</details>

<details>
<summary>`compiler/unusedInterfaceinNamespace1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS6196 → TS6196；error → error；'i1' is declared but never used. → 'i1' is declared but never used.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
unusedInterfaceinNamespace1.ts(2,15): error TS6196: 'i1' is declared but never used.
```

- 完整输出（候选）：

```
unusedInterfaceinNamespace1.ts(2,15): error TS6196: 'i1' is declared but never used.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`
- 用例选项：`target=es2015` `noUnusedLocals=true` `noUnusedParameters=true`

</details>

<details>
<summary>`compiler/unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS6133 → TS6133；error → error；'person' is declared but its value is never read. → 'person' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS6133 → TS6133；error → error；'unused' is declared but its value is never read. → 'unused' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS6133 → TS6133；error → error；'maker' is declared but its value is never read. → 'maker' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS6133 → TS6133；error → error；'child' is declared but its value is never read. → 'child' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS6133 → TS6133；error → error；'unused2' is declared but its value is never read. → 'unused2' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS6133 → TS6133；error → error；'child2' is declared but its value is never read. → 'child2' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS6133 → TS6133；error → error；'unused3' is declared but its value is never read. → 'unused3' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 7 条，候选 7 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(1,25): error TS6133: 'person' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(2,9): error TS6133: 'unused' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(3,9): error TS6133: 'maker' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(3,27): error TS6133: 'child' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(4,13): error TS6133: 'unused2' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(6,28): error TS6133: 'child2' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(7,13): error TS6133: 'unused3' is declared but its value is never read.
```

- 完整输出（候选）：

```
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(1,25): error TS6133: 'person' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(2,9): error TS6133: 'unused' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(3,9): error TS6133: 'maker' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(3,27): error TS6133: 'child' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(4,13): error TS6133: 'unused2' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(6,28): error TS6133: 'child2' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionExpression2.ts(7,13): error TS6133: 'unused3' is declared but its value is never read.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`
- 用例选项：`target=es2015` `noUnusedLocals=true` `noUnusedParameters=true`

</details>

<details>
<summary>`compiler/unusedNamespaceInNamespace.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS6133 → TS6133；error → error；'B' is declared but its value is never read. → 'B' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
unusedNamespaceInNamespace.ts(2,15): error TS6133: 'B' is declared but its value is never read.
```

- 完整输出（候选）：

```
unusedNamespaceInNamespace.ts(2,15): error TS6133: 'B' is declared but its value is never read.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`
- 用例选项：`target=es2015` `noUnusedLocals=true` `noUnusedParameters=true`

</details>

<details>
<summary>`compiler/unusedPrivateStaticMembers.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS6133 → TS6133；error → error；'p1' is declared but its value is never read. → 'p1' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS6133 → TS6133；error → error；'m1' is declared but its value is never read. → 'm1' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS6133 → TS6133；error → error；'m1' is declared but its value is never read. → 'm1' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS6133 → TS6133；error → error；'m2' is declared but its value is never read. → 'm2' is declared but its value is never read.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 4 条，候选 4 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
unusedPrivateStaticMembers.ts(16,20): error TS6133: 'p1' is declared but its value is never read.
unusedPrivateStaticMembers.ts(17,20): error TS6133: 'm1' is declared but its value is never read.
unusedPrivateStaticMembers.ts(21,20): error TS6133: 'm1' is declared but its value is never read.
unusedPrivateStaticMembers.ts(25,20): error TS6133: 'm2' is declared but its value is never read.
```

- 完整输出（候选）：

```
unusedPrivateStaticMembers.ts(16,20): error TS6133: 'p1' is declared but its value is never read.
unusedPrivateStaticMembers.ts(17,20): error TS6133: 'm1' is declared but its value is never read.
unusedPrivateStaticMembers.ts(21,20): error TS6133: 'm1' is declared but its value is never read.
unusedPrivateStaticMembers.ts(25,20): error TS6133: 'm2' is declared but its value is never read.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --noUnusedLocals true --target esnext --useDefineForClassFields false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --noUnusedLocals true --target esnext --useDefineForClassFields false`
- 用例选项：`noUnusedLocals=true` `target=esnext` `useDefineForClassFields=false`

</details>

<details>
<summary>`compiler/unusedTypeParameterInFunction4.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS6196 → TS6196；error → error；'X' is declared but never used. → 'X' is declared but never used.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
unusedTypeParameterInFunction4.ts(1,13): error TS6196: 'X' is declared but never used.
```

- 完整输出（候选）：

```
unusedTypeParameterInFunction4.ts(1,13): error TS6196: 'X' is declared but never used.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`
- 用例选项：`target=es2015` `noUnusedLocals=true` `noUnusedParameters=true`

</details>

<details>
<summary>`compiler/unusedTypeParameters3.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：参考 2｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS6196 → TS6196；error → error；'typeparameter1' is declared but never used. → 'typeparameter1' is declared but never used.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS6196 → TS6196；error → error；'typeparameter3' is declared but never used. → 'typeparameter3' is declared but never used.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2564 → TS2564；error → error；Property 'x' has no initializer and is not definitely assigned in the constructor. → Property 'x' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
unusedTypeParameters3.ts(1,15): error TS6196: 'typeparameter1' is declared but never used.
unusedTypeParameters3.ts(1,47): error TS6196: 'typeparameter3' is declared but never used.
unusedTypeParameters3.ts(2,13): error TS2564: Property 'x' has no initializer and is not definitely assigned in the constructor.
```

- 完整输出（候选）：

```
unusedTypeParameters3.ts(1,15): error TS6196: 'typeparameter1' is declared but never used.
unusedTypeParameters3.ts(1,47): error TS6196: 'typeparameter3' is declared but never used.
unusedTypeParameters3.ts(2,13): error TS2564: Property 'x' has no initializer and is not definitely assigned in the constructor.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`
- 用例选项：`target=es2015` `noUnusedLocals=true` `noUnusedParameters=true`

</details>

## 门禁结论

本次运行未启用门禁（未传 `--gate`）。

## 与上次报告对比

没有提供上次运行数据（`--prev-report`），不计算 delta。

## 失败与回归

**存在差异或结论未确认的用例（120）**

- `compiler/accessStaticMemberFromInstanceMethod01.ts`：严格一致档 无法确认
- `compiler/anyIndexedAccessArrayNoException.ts`：严格一致档 无法确认
- `compiler/arrayAssignmentTest6.ts`：严格一致档 无法确认
- `compiler/ArrowFunctionExpression1.ts`：严格一致档 无法确认
- `compiler/arrowFunctionInConstructorArgument1.ts`：严格一致档 无法确认
- `compiler/assignmentCompatability_checking-apply-member-off-of-function-interface.ts`：严格一致档 无法确认
- `compiler/assignmentCompatability20.ts`：严格一致档 无法确认
- `compiler/assignmentCompatability34.ts`：严格一致档 无法确认
- `compiler/assignmentCompatBug5.ts`：严格一致档 无法确认
- `compiler/augmentedClassWithPrototypePropertyOnModule.ts`：严格一致档 无法确认
- `compiler/autolift3.ts`：严格一致档 无法确认
- `compiler/bestCommonTypeReturnStatement.ts`：严格一致档 无法确认
- `compiler/blockScopedFunctionDeclarationStrictES6.ts`：严格一致档 无法确认
- `compiler/callOverloads4.ts`：严格一致档 无法确认
- `compiler/capturedLetConstInLoop8_ES6.ts`：严格一致档 无法确认
- `compiler/checkSuperCallBeforeThisAccess.ts`：严格一致档 无法确认
- `compiler/classExpressionTest2.ts`：严格一致档 无法确认
- `compiler/classImplementsClass3.ts`：严格一致档 无法确认
- `compiler/classOrder2.ts`：严格一致档 无法确认
- `compiler/cloduleGenericOnSelfMember.ts`：严格一致档 无法确认
- …… 共 120 例

**门槛结论**：本次没有阻断项；兼容档与严格一致档的未通过项、非阻断回归仅供阅读，不代表门禁失败。

数据来源：`/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/config/evidence/ts71rc/samples/fixed-120/tsc`；由 `bun src/run.ts --report-md --report-html` 或 `bun src/report.ts` 生成。
