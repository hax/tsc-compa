# tsc-compa 兼容性报告 — 7.1.1-rc-official

> 本次运行未启用门禁（未传 `--gate`）｜诊断命中率 100.0%｜假阳性 0 例 / 0 条｜漏报 0｜错锚 0｜跳过 0
>
> 兼容档 通过 28 / 失败 0 / 无法确认 0｜严格一致档 通过 4 / 失败 0 / 无法确认 24

## 运行信息

| 项 | 值 |
| --- | --- |
| 生成时间 | 2026-12-06T14:39:36.774Z |
| 套件 / 模式 | manifest / official（可作兼容性结论） |
| 基线 | 7.1.1-rc-official |
| 实现 | tsc-cli · 二进制 `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/typescript-7-1/bin/tsc`（sha256 `2219f428a7e5`） |
| 期望源 | official-baseline · tsc `7.1.1-rc` |
| 语料 | `.cache/typescript-rc/tsc/testdata/tests/cases`（pin `microsoft/TypeScript@75280642094620aaa7fa01077be1f456d0178655`） |
| 用例列表 | `config/smoke-cases-ts71-official.json` |
| 用例列表 SHA-256 | `a735fc8c1afec1f7cb0bcd555e1168bf487fd3627ad75dba2eea5f7b304147f2` |
| 选项策略 | 对齐设置（候选使用参考配置的基础参数） |
| 原始运行参数 | 未提供 |
| 参考基础参数 | `--noEmit` `--ignoreConfig` `--pretty` `false` `--target` `es2026` `--module` `es2022` `--moduleResolution` `bundler` `--strict` `true` `--skipDefaultLibCheck` `--noErrorTruncation` |
| 候选基础参数 | `--noEmit` `--ignoreConfig` `--pretty` `false` `--target` `es2026` `--module` `es2022` `--moduleResolution` `bundler` `--strict` `true` `--skipDefaultLibCheck` `--noErrorTruncation` |
| 参考来源 | tsc `7.1.1-rc` · bin `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/typescript-7-1/bin/tsc` · sha256 `2219f428a7e5` · 原生 `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/@typescript/typescript-darwin-arm64/lib/tsc` · 原生 sha256 `3d4f852fc740` · 源 `official-baseline` · 语料 `.cache/typescript-rc/tsc/testdata/tests/cases` · pin `microsoft/TypeScript@75280642094620aaa7fa01077be1f456d0178655` |
| 候选来源 | 名称 tsc-cli · 版本 `Version 7.1.1-rc` · bin `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/typescript-7-1/bin/tsc` · sha256 `2219f428a7e5` · 原生 `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/@typescript/typescript-darwin-arm64/lib/tsc` · 原生 sha256 `3d4f852fc740` |
| 运行环境 | `Bun 1.4.5 (a7733435cf40429e3b35c36072769df2052b80f1)` · `darwin/arm64` |
| 适配器 | `tsc-cli:node_modules/typescript-7-1/bin/tsc` |
| 用例 | 选中 28（源用例）/ 实际 28（展开后）：跑 28，跳过 0

## 摘要

| 指标 | 值 | 说明 |
| --- | --- | --- |
| 兼容档 | 通过 28 / 失败 0 / 无法确认 0 | 参考诊断是否都能在同一文件、同一起点找到对应 |
| 严格一致档 | 通过 4 / 失败 0 / 无法确认 24 | 全部诊断信息和输出相同 |
| 两档未确认 | 0 / 24 | 兼容 / 严格一致中无法确认的用例数；不等同于失败；旧报告没有此项时不显示 0 |
| 诊断命中率 | 100.0% | 76/76 条期望诊断位置命中 |
| 假阳性 | 0 例 / 0 条 | 实现多报、官方期望没有的诊断 |
| 漏报 | 0 条 | 官方期望有、实现没报的诊断 |
| 错锚 | 0 例 / 0 条 | 同文件同码、位置不同（单独统计，不计 fp/miss） |
| 跳过 | 0 例 | 没有跳过 |
| 兼容通过（旧字段） | 28/28 例 | 来自 metrics.totals.passCases（新口径为兼容档通过数）；严格一致看上一行 |

## 两档比较

| 档位 | 通过 | 失败 | 无法确认 |
| --- | ---: | ---: | ---: |
| 兼容档 | 28 | 0 | 0 |
| 严格一致档 | 4 | 0 | 24 |

| 字段 | 相同 | 不同 | 未提供 |
| --- | ---: | ---: | ---: |
| 诊断码（等价码差异） | 28 | 0 | 0 |
| 严重级别 | 28 | 0 | 0 |
| 主诊断位置 | 28 | 0 | 0 |
| 标记范围 | 4 | 0 | 24 |
| 首行文字 | 28 | 0 | 0 |
| 消息链 | 4 | 0 | 24 |
| related 信息 | 4 | 0 | 24 |
| 其他诊断属性 | 4 | 0 | 24 |
| 诊断数量 | 28 | 0 | 0 |
| 输出顺序 | 28 | 0 | 0 |
| 完整输出 | 28 | 0 | 0 |

### 逐案比较

<details>
<summary>`compiler/2dArrays.ts`：兼容档：通过｜严格一致档：通过｜位置差异：0 对</summary>

- 退出码：未提供｜候选 0
- 字段差异：无（所有已比较字段相同）
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 诊断原文：参考 0 条，候选 0 条；输出 已提供 / 已提供

- 完整输出（参考）：

（明确为空）

- 完整输出（候选）：

（明确为空）
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/ArrowFunctionExpression1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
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
<summary>`compiler/assignmentCompatability16.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '{ one: any[]; }'. → Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '{ one: any[]; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
assignmentCompatability16.ts(9,1): error TS2322: Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '{ one: any[]; }'.
  Types of property 'one' are incompatible.
    Type 'number' is not assignable to type 'any[]'.
```

- 完整输出（候选）：

```
assignmentCompatability16.ts(9,1): error TS2322: Type 'interfaceWithPublicAndOptional&lt;number, string>' is not assignable to type '{ one: any[]; }'.
  Types of property 'one' are incompatible.
    Type 'number' is not assignable to type 'any[]'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/builtinIterator.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2511 → TS2511；error → error；Cannot create an instance of an abstract class. → Cannot create an instance of an abstract class.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2515 → TS2515；error → error；Non-abstract class 'C' does not implement inherited abstract member next from class 'Iterator&lt;number, undefined, unknown>'. → Non-abstract class 'C' does not implement inherited abstract member next from class 'Iterator&lt;number, undefined, unknown>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2416 → TS2416；error → error；Property 'next' in type 'BadIterator1' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'. → Property 'next' in type 'BadIterator1' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2416 → TS2416；error → error；Property 'next' in type 'BadIterator2' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'. → Property 'next' in type 'BadIterator2' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2416 → TS2416；error → error；Property 'next' in type 'BadIterator3' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'. → Property 'next' in type 'BadIterator3' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2345 → TS2345；error → error；Argument of type 'Generator&lt;string, number, boolean>' is not assignable to parameter of type 'Iterable&lt;string, unknown, undefined> \| Iterator&lt;string, unknown, undefined>'. → Argument of type 'Generator&lt;string, number, boolean>' is not assignable to parameter of type 'Iterable&lt;string, unknown, undefined> \| Iterator&lt;string, unknown, undefined>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS2322 → TS2322；error → error；Type 'Generator&lt;string, number, boolean>' is not assignable to type 'Iterable&lt;string, unknown, undefined> \| Iterator&lt;string, unknown, undefined>'. → Type 'Generator&lt;string, number, boolean>' is not assignable to type 'Iterable&lt;string, unknown, undefined> \| Iterator&lt;string, unknown, undefined>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 7 条，候选 7 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
builtinIterator.ts(38,1): error TS2511: Cannot create an instance of an abstract class.
builtinIterator.ts(40,7): error TS2515: Non-abstract class 'C' does not implement inherited abstract member next from class 'Iterator&lt;number, undefined, unknown>'.
builtinIterator.ts(44,3): error TS2416: Property 'next' in type 'BadIterator1' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'.
  Type '() => { readonly done: false; readonly value: 0; } | { readonly done: true; readonly value: "a string"; }' is not assignable to type '(value?: unknown) => IteratorResult&lt;number, undefined>'.
    Type '{ readonly done: false; readonly value: 0; } | { readonly done: true; readonly value: "a string"; }' is not assignable to type 'IteratorResult&lt;number, undefined>'.
      Type '{ readonly done: true; readonly value: "a string"; }' is not assignable to type 'IteratorResult&lt;number, undefined>'.
        Type '{ readonly done: true; readonly value: "a string"; }' is not assignable to type 'IteratorReturnResult&lt;undefined>'.
          Types of property 'value' are incompatible.
            Type '"a string"' is not assignable to type 'undefined'.
builtinIterator.ts(54,3): error TS2416: Property 'next' in type 'BadIterator2' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'.
  Type '() => { done: boolean; value: number; }' is not assignable to type '(value?: unknown) => IteratorResult&lt;number, undefined>'.
    Type '{ done: boolean; value: number; }' is not assignable to type 'IteratorResult&lt;number, undefined>'.
      Type '{ done: boolean; value: number; }' is not assignable to type 'IteratorYieldResult&lt;number>'.
        Types of property 'done' are incompatible.
          Type 'boolean' is not assignable to type 'false'.
builtinIterator.ts(60,3): error TS2416: Property 'next' in type 'BadIterator3' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'.
  Type '() => { done: boolean; value: number; } | { done: boolean; value: string; }' is not assignable to type '(value?: unknown) => IteratorResult&lt;number, undefined>'.
    Type '{ done: boolean; value: number; } | { done: boolean; value: string; }' is not assignable to type 'IteratorResult&lt;number, undefined>'.
      Type '{ done: boolean; value: number; }' is not assignable to type 'IteratorResult&lt;number, undefined>'.
        Type '{ done: boolean; value: number; }' is not assignable to type 'IteratorYieldResult&lt;number>'.
          Types of property 'done' are incompatible.
            Type 'boolean' is not assignable to type 'false'.
builtinIterator.ts(70,29): error TS2345: Argument of type 'Generator&lt;string, number, boolean>' is not assignable to parameter of type 'Iterable&lt;string, unknown, undefined> | Iterator&lt;string, unknown, undefined>'.
  Type 'Generator&lt;string, number, boolean>' is not assignable to type 'Iterator&lt;string, unknown, undefined>'.
    Types of property 'next' are incompatible.
      Type '(...[value]: [] | [boolean]) => IteratorResult&lt;string, number>' is not assignable to type '(...[value]: [] | [undefined]) => IteratorResult&lt;string, unknown>'.
        Types of parameters '__0' and '__0' are incompatible.
          Type '[] | [undefined]' is not assignable to type '[] | [boolean]'.
            Type '[undefined]' is not assignable to type '[] | [boolean]'.
              Type '[undefined]' is not assignable to type '[boolean]'.
                Type 'undefined' is not assignable to type 'boolean'.
builtinIterator.ts(73,35): error TS2322: Type 'Generator&lt;string, number, boolean>' is not assignable to type 'Iterable&lt;string, unknown, undefined> | Iterator&lt;string, unknown, undefined>'.
  Type 'Generator&lt;string, number, boolean>' is not assignable to type 'Iterator&lt;string, unknown, undefined>'.
    Types of property 'next' are incompatible.
      Type '(...[value]: [] | [boolean]) => IteratorResult&lt;string, number>' is not assignable to type '(...[value]: [] | [undefined]) => IteratorResult&lt;string, unknown>'.
        Types of parameters '__0' and '__0' are incompatible.
          Type '[] | [undefined]' is not assignable to type '[] | [boolean]'.
            Type '[undefined]' is not assignable to type '[] | [boolean]'.
              Type '[undefined]' is not assignable to type '[boolean]'.
                Type 'undefined' is not assignable to type 'boolean'.
```

- 完整输出（候选）：

```
builtinIterator.ts(38,1): error TS2511: Cannot create an instance of an abstract class.
builtinIterator.ts(40,7): error TS2515: Non-abstract class 'C' does not implement inherited abstract member next from class 'Iterator&lt;number, undefined, unknown>'.
builtinIterator.ts(44,3): error TS2416: Property 'next' in type 'BadIterator1' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'.
  Type '() => { readonly done: false; readonly value: 0; } | { readonly done: true; readonly value: "a string"; }' is not assignable to type '(value?: unknown) => IteratorResult&lt;number, undefined>'.
    Type '{ readonly done: false; readonly value: 0; } | { readonly done: true; readonly value: "a string"; }' is not assignable to type 'IteratorResult&lt;number, undefined>'.
      Type '{ readonly done: true; readonly value: "a string"; }' is not assignable to type 'IteratorResult&lt;number, undefined>'.
        Type '{ readonly done: true; readonly value: "a string"; }' is not assignable to type 'IteratorReturnResult&lt;undefined>'.
          Types of property 'value' are incompatible.
            Type '"a string"' is not assignable to type 'undefined'.
builtinIterator.ts(54,3): error TS2416: Property 'next' in type 'BadIterator2' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'.
  Type '() => { done: boolean; value: number; }' is not assignable to type '(value?: unknown) => IteratorResult&lt;number, undefined>'.
    Type '{ done: boolean; value: number; }' is not assignable to type 'IteratorResult&lt;number, undefined>'.
      Type '{ done: boolean; value: number; }' is not assignable to type 'IteratorYieldResult&lt;number>'.
        Types of property 'done' are incompatible.
          Type 'boolean' is not assignable to type 'false'.
builtinIterator.ts(60,3): error TS2416: Property 'next' in type 'BadIterator3' is not assignable to the same property in base type 'Iterator&lt;number, undefined, unknown>'.
  Type '() => { done: boolean; value: number; } | { done: boolean; value: string; }' is not assignable to type '(value?: unknown) => IteratorResult&lt;number, undefined>'.
    Type '{ done: boolean; value: number; } | { done: boolean; value: string; }' is not assignable to type 'IteratorResult&lt;number, undefined>'.
      Type '{ done: boolean; value: number; }' is not assignable to type 'IteratorResult&lt;number, undefined>'.
        Type '{ done: boolean; value: number; }' is not assignable to type 'IteratorYieldResult&lt;number>'.
          Types of property 'done' are incompatible.
            Type 'boolean' is not assignable to type 'false'.
builtinIterator.ts(70,29): error TS2345: Argument of type 'Generator&lt;string, number, boolean>' is not assignable to parameter of type 'Iterable&lt;string, unknown, undefined> | Iterator&lt;string, unknown, undefined>'.
  Type 'Generator&lt;string, number, boolean>' is not assignable to type 'Iterator&lt;string, unknown, undefined>'.
    Types of property 'next' are incompatible.
      Type '(...[value]: [] | [boolean]) => IteratorResult&lt;string, number>' is not assignable to type '(...[value]: [] | [undefined]) => IteratorResult&lt;string, unknown>'.
        Types of parameters '__0' and '__0' are incompatible.
          Type '[] | [undefined]' is not assignable to type '[] | [boolean]'.
            Type '[undefined]' is not assignable to type '[] | [boolean]'.
              Type '[undefined]' is not assignable to type '[boolean]'.
                Type 'undefined' is not assignable to type 'boolean'.
builtinIterator.ts(73,35): error TS2322: Type 'Generator&lt;string, number, boolean>' is not assignable to type 'Iterable&lt;string, unknown, undefined> | Iterator&lt;string, unknown, undefined>'.
  Type 'Generator&lt;string, number, boolean>' is not assignable to type 'Iterator&lt;string, unknown, undefined>'.
    Types of property 'next' are incompatible.
      Type '(...[value]: [] | [boolean]) => IteratorResult&lt;string, number>' is not assignable to type '(...[value]: [] | [undefined]) => IteratorResult&lt;string, unknown>'.
        Types of parameters '__0' and '__0' are incompatible.
          Type '[] | [undefined]' is not assignable to type '[] | [boolean]'.
            Type '[undefined]' is not assignable to type '[] | [boolean]'.
              Type '[undefined]' is not assignable to type '[boolean]'.
                Type 'undefined' is not assignable to type 'boolean'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target esnext --strict true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target esnext --strict true`
- 用例选项：`target=esnext` `strict=true`

</details>

<details>
<summary>`compiler/cloduleTest2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2554 → TS2554；error → error；Expected 1 arguments, but got 0. → Expected 1 arguments, but got 0.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2554 → TS2554；error → error；Expected 1 arguments, but got 0. → Expected 1 arguments, but got 0.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2576 → TS2576；error → error；Property 'bar' does not exist on type 'm3d'. Did you mean to access the static member 'm3d.bar' instead? → Property 'bar' does not exist on type 'm3d'. Did you mean to access the static member 'm3d.bar' instead?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2339 → TS2339；error → error；Property 'y' does not exist on type 'm3d'. → Property 'y' does not exist on type 'm3d'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS2576 → TS2576；error → error；Property 'bar' does not exist on type 'm3d'. Did you mean to access the static member 'm3d.bar' instead? → Property 'bar' does not exist on type 'm3d'. Did you mean to access the static member 'm3d.bar' instead?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS2339 → TS2339；error → error；Property 'y' does not exist on type 'm3d'. → Property 'y' does not exist on type 'm3d'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS2554 → TS2554；error → error；Expected 1 arguments, but got 0. → Expected 1 arguments, but got 0.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[7] ↔ actual[7]；TS2554 → TS2554；error → error；Expected 1 arguments, but got 0. → Expected 1 arguments, but got 0.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 8 条，候选 8 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
cloduleTest2.ts(4,13): error TS2554: Expected 1 arguments, but got 0.
cloduleTest2.ts(10,13): error TS2554: Expected 1 arguments, but got 0.
cloduleTest2.ts(18,7): error TS2576: Property 'bar' does not exist on type 'm3d'. Did you mean to access the static member 'm3d.bar' instead?
cloduleTest2.ts(19,7): error TS2339: Property 'y' does not exist on type 'm3d'.
cloduleTest2.ts(27,7): error TS2576: Property 'bar' does not exist on type 'm3d'. Did you mean to access the static member 'm3d.bar' instead?
cloduleTest2.ts(28,7): error TS2339: Property 'y' does not exist on type 'm3d'.
cloduleTest2.ts(33,9): error TS2554: Expected 1 arguments, but got 0.
cloduleTest2.ts(36,10): error TS2554: Expected 1 arguments, but got 0.
```

- 完整输出（候选）：

```
cloduleTest2.ts(4,13): error TS2554: Expected 1 arguments, but got 0.
cloduleTest2.ts(10,13): error TS2554: Expected 1 arguments, but got 0.
cloduleTest2.ts(18,7): error TS2576: Property 'bar' does not exist on type 'm3d'. Did you mean to access the static member 'm3d.bar' instead?
cloduleTest2.ts(19,7): error TS2339: Property 'y' does not exist on type 'm3d'.
cloduleTest2.ts(27,7): error TS2576: Property 'bar' does not exist on type 'm3d'. Did you mean to access the static member 'm3d.bar' instead?
cloduleTest2.ts(28,7): error TS2339: Property 'y' does not exist on type 'm3d'.
cloduleTest2.ts(33,9): error TS2554: Expected 1 arguments, but got 0.
cloduleTest2.ts(36,10): error TS2554: Expected 1 arguments, but got 0.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/contextualTypingOfArrayLiterals1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'number' is not assignable to type 'Date'. → Type 'number' is not assignable to type 'Date'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
contextualTypingOfArrayLiterals1.ts(5,26): error TS2322: Type 'number' is not assignable to type 'Date'.
```

- 完整输出（候选）：

```
contextualTypingOfArrayLiterals1.ts(5,26): error TS2322: Type 'number' is not assignable to type 'Date'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/contextuallyTypingOrOperator3.ts`：兼容档：通过｜严格一致档：通过｜位置差异：0 对</summary>

- 退出码：未提供｜候选 0
- 字段差异：无（所有已比较字段相同）
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 诊断原文：参考 0 条，候选 0 条；输出 已提供 / 已提供

- 完整输出（参考）：

（明确为空）

- 完整输出（候选）：

（明确为空）
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/elaborationForPossiblyCallableTypeStillReferencesArgumentAtTopLevel.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2345 → TS2345；error → error；Argument of type 'new () => number' is not assignable to parameter of type 'number'. → Argument of type 'new () => number' is not assignable to parameter of type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
elaborationForPossiblyCallableTypeStillReferencesArgumentAtTopLevel.ts(3,4): error TS2345: Argument of type 'new () => number' is not assignable to parameter of type 'number'.
```

- 完整输出（候选）：

```
elaborationForPossiblyCallableTypeStillReferencesArgumentAtTopLevel.ts(3,4): error TS2345: Argument of type 'new () => number' is not assignable to parameter of type 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/fillInMissingTypeArgsOnConstructCalls.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property 'list' has no initializer and is not definitely assigned in the constructor. → Property 'list' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
fillInMissingTypeArgsOnConstructCalls.ts(2,7): error TS2564: Property 'list' has no initializer and is not definitely assigned in the constructor.
```

- 完整输出（候选）：

```
fillInMissingTypeArgsOnConstructCalls.ts(2,7): error TS2564: Property 'list' has no initializer and is not definitely assigned in the constructor.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/genericCloneReturnTypes.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2564 → TS2564；error → error；Property 't' has no initializer and is not definitely assigned in the constructor. → Property 't' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2454 → TS2454；error → error；Variable 'b' is used before being assigned. → Variable 'b' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2322 → TS2322；error → error；Type 'Bar&lt;string>' is not assignable to type 'Bar&lt;number>'. → Type 'Bar&lt;string>' is not assignable to type 'Bar&lt;number>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2454 → TS2454；error → error；Variable 'b3' is used before being assigned. → Variable 'b3' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 4 条，候选 4 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
genericCloneReturnTypes.ts(4,12): error TS2564: Property 't' has no initializer and is not definitely assigned in the constructor.
genericCloneReturnTypes.ts(22,10): error TS2454: Variable 'b' is used before being assigned.
genericCloneReturnTypes.ts(25,1): error TS2322: Type 'Bar&lt;string>' is not assignable to type 'Bar&lt;number>'.
  Type 'string' is not assignable to type 'number'.
genericCloneReturnTypes.ts(25,5): error TS2454: Variable 'b3' is used before being assigned.
```

- 完整输出（候选）：

```
genericCloneReturnTypes.ts(4,12): error TS2564: Property 't' has no initializer and is not definitely assigned in the constructor.
genericCloneReturnTypes.ts(22,10): error TS2454: Variable 'b' is used before being assigned.
genericCloneReturnTypes.ts(25,1): error TS2322: Type 'Bar&lt;string>' is not assignable to type 'Bar&lt;number>'.
  Type 'string' is not assignable to type 'number'.
genericCloneReturnTypes.ts(25,5): error TS2454: Variable 'b3' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/implicitAnyCastedValue.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS7006 → TS7006；error → error；Parameter 'x' implicitly has an 'any' type. → Parameter 'x' implicitly has an 'any' type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS7006 → TS7006；error → error；Parameter 'x' implicitly has an 'any' type. → Parameter 'x' implicitly has an 'any' type.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
implicitAnyCastedValue.ts(53,24): error TS7006: Parameter 'x' implicitly has an 'any' type.
implicitAnyCastedValue.ts(62,24): error TS7006: Parameter 'x' implicitly has an 'any' type.
```

- 完整输出（候选）：

```
implicitAnyCastedValue.ts(53,24): error TS7006: Parameter 'x' implicitly has an 'any' type.
implicitAnyCastedValue.ts(62,24): error TS7006: Parameter 'x' implicitly has an 'any' type.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noImplicitAny true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noImplicitAny true`
- 用例选项：`target=es2015` `noImplicitAny=true`

</details>

<details>
<summary>`compiler/inferenceWithNeverSource1.ts`：兼容档：通过｜严格一致档：通过｜位置差异：0 对</summary>

- 退出码：未提供｜候选 0
- 字段差异：无（所有已比较字段相同）
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 诊断原文：参考 0 条，候选 0 条；输出 已提供 / 已提供

- 完整输出（参考）：

（明确为空）

- 完整输出（候选）：

（明确为空）
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --strict true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --strict true`
- 用例选项：`strict=true`

</details>

<details>
<summary>`compiler/inheritanceStaticFuncOverridingProperty.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2417 → TS2417；error → error；Class static side 'typeof b' incorrectly extends base class static side 'typeof a'. → Class static side 'typeof b' incorrectly extends base class static side 'typeof a'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
inheritanceStaticFuncOverridingProperty.ts(5,7): error TS2417: Class static side 'typeof b' incorrectly extends base class static side 'typeof a'.
  Types of property 'x' are incompatible.
    Type '() => string' is not assignable to type 'string'.
```

- 完整输出（候选）：

```
inheritanceStaticFuncOverridingProperty.ts(5,7): error TS2417: Class static side 'typeof b' incorrectly extends base class static side 'typeof a'.
  Types of property 'x' are incompatible.
    Type '() => string' is not assignable to type 'string'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/listFailure.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'null' is not assignable to type 'List&lt;U>'. → Type 'null' is not assignable to type 'List&lt;U>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type 'null' is not assignable to type 'List&lt;U>'. → Type 'null' is not assignable to type 'List&lt;U>'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2564 → TS2564；error → error；Property 'next' has no initializer and is not definitely assigned in the constructor. → Property 'next' has no initializer and is not definitely assigned in the constructor.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 3 条，候选 3 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
listFailure.ts(20,3): error TS2322: Type 'null' is not assignable to type 'List&lt;U>'.
listFailure.ts(24,3): error TS2322: Type 'null' is not assignable to type 'List&lt;U>'.
listFailure.ts(28,16): error TS2564: Property 'next' has no initializer and is not definitely assigned in the constructor.
```

- 完整输出（候选）：

```
listFailure.ts(20,3): error TS2322: Type 'null' is not assignable to type 'List&lt;U>'.
listFailure.ts(24,3): error TS2322: Type 'null' is not assignable to type 'List&lt;U>'.
listFailure.ts(28,16): error TS2564: Property 'next' has no initializer and is not definitely assigned in the constructor.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/newAbstractInstance.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2351 → TS2351；error → error；This expression is not constructable. → This expression is not constructable.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
newAbstractInstance.ts(3,5): error TS2351: This expression is not constructable.
  Type 'B' has no construct signatures.
```

- 完整输出（候选）：

```
newAbstractInstance.ts(3,5): error TS2351: This expression is not constructable.
  Type 'B' has no construct signatures.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/operatorAddNullUndefined.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS18050 → TS18050；error → error；The value 'undefined' cannot be used here. → The value 'undefined' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS18050 → TS18050；error → error；The value 'undefined' cannot be used here. → The value 'undefined' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS18050 → TS18050；error → error；The value 'undefined' cannot be used here. → The value 'undefined' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[7] ↔ actual[7]；TS18050 → TS18050；error → error；The value 'undefined' cannot be used here. → The value 'undefined' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[8] ↔ actual[8]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[9] ↔ actual[9]；TS18050 → TS18050；error → error；The value 'undefined' cannot be used here. → The value 'undefined' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[10] ↔ actual[10]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[11] ↔ actual[11]；TS18050 → TS18050；error → error；The value 'undefined' cannot be used here. → The value 'undefined' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - …… 共 16 对
- 诊断原文：参考 16 条，候选 16 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
operatorAddNullUndefined.ts(2,10): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(2,17): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(3,10): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(3,17): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(4,10): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(4,22): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(5,10): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(5,22): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(6,14): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(7,14): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(8,10): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(9,10): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(14,11): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(15,11): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(16,17): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(17,17): error TS18050: The value 'undefined' cannot be used here.
```

- 完整输出（候选）：

```
operatorAddNullUndefined.ts(2,10): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(2,17): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(3,10): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(3,17): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(4,10): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(4,22): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(5,10): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(5,22): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(6,14): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(7,14): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(8,10): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(9,10): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(14,11): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(15,11): error TS18050: The value 'undefined' cannot be used here.
operatorAddNullUndefined.ts(16,17): error TS18050: The value 'null' cannot be used here.
operatorAddNullUndefined.ts(17,17): error TS18050: The value 'undefined' cannot be used here.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/propertyAccess4.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
propertyAccess4.ts(1,1): error TS18050: The value 'null' cannot be used here.
```

- 完整输出（候选）：

```
propertyAccess4.ts(1,1): error TS18050: The value 'null' cannot be used here.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/restElementAssignable.ts`：兼容档：通过｜严格一致档：通过｜位置差异：0 对</summary>

- 退出码：未提供｜候选 0
- 字段差异：无（所有已比较字段相同）
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 诊断原文：参考 0 条，候选 0 条；输出 已提供 / 已提供

- 完整输出（参考）：

（明确为空）

- 完整输出（候选）：

（明确为空）
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict true`
- 用例选项：`target=es2015` `strict=true`

</details>

<details>
<summary>`compiler/scopeCheckInsidePublicMethod1.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2662 → TS2662；error → error；Cannot find name 's'. Did you mean the static member 'C.s'? → Cannot find name 's'. Did you mean the static member 'C.s'?：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
scopeCheckInsidePublicMethod1.ts(4,7): error TS2662: Cannot find name 's'. Did you mean the static member 'C.s'?
```

- 完整输出（候选）：

```
scopeCheckInsidePublicMethod1.ts(4,7): error TS2662: Cannot find name 's'. Did you mean the static member 'C.s'?
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --strict false`
- 用例选项：`target=es2015` `strict=false`

</details>

<details>
<summary>`compiler/targetTypeTest3.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'number' is not assignable to type 'string'. → Type 'number' is not assignable to type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type 'number' is not assignable to type 'string'. → Type 'number' is not assignable to type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
targetTypeTest3.ts(4,21): error TS2322: Type 'number' is not assignable to type 'string'.
targetTypeTest3.ts(4,23): error TS2322: Type 'number' is not assignable to type 'string'.
```

- 完整输出（候选）：

```
targetTypeTest3.ts(4,21): error TS2322: Type 'number' is not assignable to type 'string'.
targetTypeTest3.ts(4,23): error TS2322: Type 'number' is not assignable to type 'string'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/typeParameterDiamond4.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'T \| Top \| U' is not assignable to type 'Top'. → Type 'T \| Top \| U' is not assignable to type 'Top'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2322 → TS2322；error → error；Type 'Bottom' is not assignable to type 'Top'. → Type 'Bottom' is not assignable to type 'Top'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
typeParameterDiamond4.ts(8,13): error TS2322: Type 'T | Top | U' is not assignable to type 'Top'.
  'Top' could be instantiated with an arbitrary type which could be unrelated to 'T | Top | U'.
typeParameterDiamond4.ts(10,13): error TS2322: Type 'Bottom' is not assignable to type 'Top'.
  'Top' could be instantiated with an arbitrary type which could be unrelated to 'Bottom'.
```

- 完整输出（候选）：

```
typeParameterDiamond4.ts(8,13): error TS2322: Type 'T | Top | U' is not assignable to type 'Top'.
  'Top' could be instantiated with an arbitrary type which could be unrelated to 'T | Top | U'.
typeParameterDiamond4.ts(10,13): error TS2322: Type 'Bottom' is not assignable to type 'Top'.
  'Top' could be instantiated with an arbitrary type which could be unrelated to 'Bottom'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`compiler/unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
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
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(1,18): error TS6133: 'person' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(2,9): error TS6133: 'unused' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(3,9): error TS6133: 'maker' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(3,26): error TS6133: 'child' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(4,13): error TS6133: 'unused2' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(6,27): error TS6133: 'child2' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(7,13): error TS6133: 'unused3' is declared but its value is never read.
```

- 完整输出（候选）：

```
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(1,18): error TS6133: 'person' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(2,9): error TS6133: 'unused' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(3,9): error TS6133: 'maker' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(3,26): error TS6133: 'child' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(4,13): error TS6133: 'unused2' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(6,27): error TS6133: 'child2' is declared but its value is never read.
unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts(7,13): error TS6133: 'unused3' is declared but its value is never read.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015 --noUnusedLocals true --noUnusedParameters true`
- 用例选项：`target=es2015` `noUnusedLocals=true` `noUnusedParameters=true`

</details>

<details>
<summary>`conformance/classes/constructorDeclarations/classConstructorParametersAccessibility3.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2454 → TS2454；error → error；Variable 'd' is used before being assigned. → Variable 'd' is used before being assigned.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
classConstructorParametersAccessibility3.ts(13,1): error TS2454: Variable 'd' is used before being assigned.
```

- 完整输出（候选）：

```
classConstructorParametersAccessibility3.ts(13,1): error TS2454: Variable 'd' is used before being assigned.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`conformance/es6/Symbols/symbolProperty30.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2411 → TS2411；error → error；Property '[Symbol.toStringTag]' of type '() => { x: string; }' is not assignable to 'symbol' index type '() => { x: number; }'. → Property '[Symbol.toStringTag]' of type '() => { x: string; }' is not assignable to 'symbol' index type '() => { x: number; }'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
symbolProperty30.ts(2,5): error TS2411: Property '[Symbol.toStringTag]' of type '() => { x: string; }' is not assignable to 'symbol' index type '() => { x: number; }'.
```

- 完整输出（候选）：

```
symbolProperty30.ts(2,5): error TS2411: Property '[Symbol.toStringTag]' of type '() => { x: string; }' is not assignable to 'symbol' index type '() => { x: number; }'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target ES6`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target ES6`
- 用例选项：`target=ES6`

</details>

<details>
<summary>`conformance/es6/functionPropertyAssignments/FunctionPropertyAssignments5_es6.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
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
FunctionPropertyAssignments5_es6.ts(1,13): error TS2304: Cannot find name 'foo'.
```

- 完整输出（候选）：

```
FunctionPropertyAssignments5_es6.ts(1,13): error TS2304: Cannot find name 'foo'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es6`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es6`
- 用例选项：`target=es6`

</details>

<details>
<summary>`conformance/es7/exponentiationOperator/exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS18050 → TS18050；error → error；The value 'undefined' cannot be used here. → The value 'undefined' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[4] ↔ actual[4]；TS18050 → TS18050；error → error；The value 'undefined' cannot be used here. → The value 'undefined' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[5] ↔ actual[5]；TS18050 → TS18050；error → error；The value 'null' cannot be used here. → The value 'null' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[6] ↔ actual[6]；TS18050 → TS18050；error → error；The value 'undefined' cannot be used here. → The value 'undefined' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[7] ↔ actual[7]；TS18050 → TS18050；error → error；The value 'undefined' cannot be used here. → The value 'undefined' cannot be used here.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 8 条，候选 8 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(2,10): error TS18050: The value 'null' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(2,18): error TS18050: The value 'null' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(3,10): error TS18050: The value 'null' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(3,18): error TS18050: The value 'undefined' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(4,10): error TS18050: The value 'undefined' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(4,23): error TS18050: The value 'null' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(5,10): error TS18050: The value 'undefined' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(5,23): error TS18050: The value 'undefined' cannot be used here.
```

- 完整输出（候选）：

```
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(2,10): error TS18050: The value 'null' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(2,18): error TS18050: The value 'null' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(3,10): error TS18050: The value 'null' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(3,18): error TS18050: The value 'undefined' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(4,10): error TS18050: The value 'undefined' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(4,23): error TS18050: The value 'null' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(5,10): error TS18050: The value 'undefined' cannot be used here.
exponentiationOperatorWithOnlyNullValueOrUndefinedValue.ts(5,23): error TS18050: The value 'undefined' cannot be used here.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`conformance/internalModules/DeclarationMerging/ClassAndModuleThatMergeWithStaticFunctionAndExportedFunctionThatShareAName.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2300 → TS2300；error → error；Duplicate identifier 'Origin'. → Duplicate identifier 'Origin'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS2300 → TS2300；error → error；Duplicate identifier 'Origin'. → Duplicate identifier 'Origin'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[2] ↔ actual[2]；TS2300 → TS2300；error → error；Duplicate identifier 'Origin'. → Duplicate identifier 'Origin'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[3] ↔ actual[3]；TS2300 → TS2300；error → error；Duplicate identifier 'Origin'. → Duplicate identifier 'Origin'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 4 条，候选 4 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
ClassAndModuleThatMergeWithStaticFunctionAndExportedFunctionThatShareAName.ts(4,12): error TS2300: Duplicate identifier 'Origin'.
ClassAndModuleThatMergeWithStaticFunctionAndExportedFunctionThatShareAName.ts(8,21): error TS2300: Duplicate identifier 'Origin'.
ClassAndModuleThatMergeWithStaticFunctionAndExportedFunctionThatShareAName.ts(16,16): error TS2300: Duplicate identifier 'Origin'.
ClassAndModuleThatMergeWithStaticFunctionAndExportedFunctionThatShareAName.ts(20,25): error TS2300: Duplicate identifier 'Origin'.
```

- 完整输出（候选）：

```
ClassAndModuleThatMergeWithStaticFunctionAndExportedFunctionThatShareAName.ts(4,12): error TS2300: Duplicate identifier 'Origin'.
ClassAndModuleThatMergeWithStaticFunctionAndExportedFunctionThatShareAName.ts(8,21): error TS2300: Duplicate identifier 'Origin'.
ClassAndModuleThatMergeWithStaticFunctionAndExportedFunctionThatShareAName.ts(16,16): error TS2300: Duplicate identifier 'Origin'.
ClassAndModuleThatMergeWithStaticFunctionAndExportedFunctionThatShareAName.ts(20,25): error TS2300: Duplicate identifier 'Origin'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

<details>
<summary>`conformance/types/primitives/string/stringPropertyAccessWithError.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2345 → TS2345；error → error；Argument of type 'string' is not assignable to parameter of type 'number'. → Argument of type 'string' is not assignable to parameter of type 'number'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
stringPropertyAccessWithError.ts(2,21): error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.
```

- 完整输出（候选）：

```
stringPropertyAccessWithError.ts(2,21): error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.
```
- 选项：参考 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`；候选 `--noEmit --ignoreConfig --pretty false --target es2026 --module es2022 --moduleResolution bundler --strict true --skipDefaultLibCheck --noErrorTruncation --target es2015`
- 用例选项：`target=es2015`

</details>

## 门禁结论

本次运行未启用门禁（未传 `--gate`）。

## 与上次报告对比

没有提供上次运行数据（`--prev-report`），不计算 delta。

## 失败与回归

**存在差异或结论未确认的用例（24）**

- `compiler/ArrowFunctionExpression1.ts`：严格一致档 无法确认
- `compiler/assignmentCompatability16.ts`：严格一致档 无法确认
- `compiler/builtinIterator.ts`：严格一致档 无法确认
- `compiler/cloduleTest2.ts`：严格一致档 无法确认
- `compiler/contextualTypingOfArrayLiterals1.ts`：严格一致档 无法确认
- `compiler/elaborationForPossiblyCallableTypeStillReferencesArgumentAtTopLevel.ts`：严格一致档 无法确认
- `compiler/fillInMissingTypeArgsOnConstructCalls.ts`：严格一致档 无法确认
- `compiler/genericCloneReturnTypes.ts`：严格一致档 无法确认
- `compiler/implicitAnyCastedValue.ts`：严格一致档 无法确认
- `compiler/inheritanceStaticFuncOverridingProperty.ts`：严格一致档 无法确认
- `compiler/listFailure.ts`：严格一致档 无法确认
- `compiler/newAbstractInstance.ts`：严格一致档 无法确认
- `compiler/operatorAddNullUndefined.ts`：严格一致档 无法确认
- `compiler/propertyAccess4.ts`：严格一致档 无法确认
- `compiler/scopeCheckInsidePublicMethod1.ts`：严格一致档 无法确认
- `compiler/targetTypeTest3.ts`：严格一致档 无法确认
- `compiler/typeParameterDiamond4.ts`：严格一致档 无法确认
- `compiler/unusedLocalsOnFunctionExpressionWithinFunctionDeclaration2.ts`：严格一致档 无法确认
- `conformance/classes/constructorDeclarations/classConstructorParametersAccessibility3.ts`：严格一致档 无法确认
- `conformance/es6/functionPropertyAssignments/FunctionPropertyAssignments5_es6.ts`：严格一致档 无法确认
- …… 共 24 例

**门槛结论**：本次没有阻断项；兼容档与严格一致档的未通过项、非阻断回归仅供阅读，不代表门禁失败。

数据来源：`config/evidence/ts71rc/samples/smoke-28-official-baseline`；由 `bun src/run.ts --report-md --report-html` 或 `bun src/report.ts` 生成。
