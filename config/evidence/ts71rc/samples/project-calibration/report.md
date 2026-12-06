# tsc-compa 兼容性报告 — project-plan

> **覆盖不完整｜官方实例总数 尚未核实｜已还原 5｜已执行 5｜已比较 5｜候选配置拒绝 0｜候选崩溃 0｜候选超时 0｜测试器未覆盖 0（本次 5 条记录内）**

> 本次运行未启用门禁（未传 `--gate`）｜诊断命中率 100.0%｜假阳性 0 例 / 0 条｜漏报 0｜错锚 0｜跳过 0
>
> 兼容档 通过 5 / 失败 0 / 无法确认 0｜严格一致档 通过 3 / 失败 0 / 无法确认 2

## 运行信息

| 项 | 值 |
| --- | --- |
| 生成时间 | 2026-12-06T14:47:09.443Z |
| 套件 / 模式 | project-plan / official（可作兼容性结论） |
| 基线 | n/a |
| 实现 | tsc-cli · 二进制 `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/typescript-7-1/bin/tsc`（sha256 `2219f428a7e5`） |
| 期望源 | tsc · tsc `7.1.1-rc` |
| 语料 | `TypeScript 7.1.1-rc 独立项目校准（非官方用例清单）` |
| 用例列表 | `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/test/fixtures/project-compatibility/calibration.json` |
| 用例列表 SHA-256 | `75d974e6483d2937ae518527a56d362b3469ce6f03980fe2ff88d6b9e1c64ac6` |
| 选项策略 | 未提供 |
| 原始运行参数 | 未提供 |
| 参考来源 | tsc `7.1.1-rc` · bin `project-plan:TypeScript 7.1.1-rc 独立项目校准（非官方用例清单）` · 语料 `TypeScript 7.1.1-rc 独立项目校准（非官方用例清单）` |
| 候选来源 | 名称 tsc-cli · 版本 `Version 7.1.1-rc` · bin `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/typescript-7-1/bin/tsc` · sha256 `2219f428a7e5` · 原生 `/Users/bytedance/dev/tsc-compa/.tower/worktrees/wt-20/node_modules/@typescript/typescript-darwin-arm64/lib/tsc` · 原生 sha256 `3d4f852fc740` |
| 运行环境 | `Bun 1.4.5 (a7733435cf40429e3b35c36072769df2052b80f1)` · `darwin/arm64` |
| 适配器 | `tsc-cli:node_modules/typescript-7-1/bin/tsc` |
| 用例 | 选中 5（源用例）/ 实际 5（展开后）：跑 5，跳过 0

## 摘要

| 指标 | 值 | 说明 |
| --- | --- | --- |
| 兼容档 | 通过 5 / 失败 0 / 无法确认 0 | 参考诊断是否都能在同一文件、同一起点找到对应 |
| 严格一致档 | 通过 3 / 失败 0 / 无法确认 2 | 全部诊断信息和输出相同 |
| 两档未确认 | 0 / 2 | 兼容 / 严格一致中无法确认的用例数；不等同于失败；旧报告没有此项时不显示 0 |
| 诊断命中率 | 100.0% | 3/3 条期望诊断位置命中 |
| 假阳性 | 0 例 / 0 条 | 实现多报、官方期望没有的诊断 |
| 漏报 | 0 条 | 官方期望有、实现没报的诊断 |
| 错锚 | 0 例 / 0 条 | 同文件同码、位置不同（单独统计，不计 fp/miss） |
| 跳过 | 0 例 | 没有跳过 |
| 兼容通过（旧字段） | 5/5 例 | 来自 metrics.totals.passCases（新口径为兼容档通过数）；严格一致看上一行 |

## 两档比较

| 档位 | 通过 | 失败 | 无法确认 |
| --- | ---: | ---: | ---: |
| 兼容档 | 5 | 0 | 0 |
| 严格一致档 | 3 | 0 | 2 |

| 字段 | 相同 | 不同 | 未提供 |
| --- | ---: | ---: | ---: |
| 诊断码（等价码差异） | 5 | 0 | 0 |
| 严重级别 | 5 | 0 | 0 |
| 主诊断位置 | 5 | 0 | 0 |
| 标记范围 | 3 | 0 | 2 |
| 首行文字 | 5 | 0 | 0 |
| 消息链 | 3 | 0 | 2 |
| related 信息 | 3 | 0 | 2 |
| 其他诊断属性 | 3 | 0 | 2 |
| 诊断数量 | 5 | 0 | 0 |
| 输出顺序 | 5 | 0 | 0 |
| 完整输出 | 5 | 0 | 0 |

### 逐案比较

<details>
<summary>`calibration/strict-omitted.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'null' is not assignable to type 'string'. → Type 'null' is not assignable to type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 1 条，候选 1 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
src/main.ts(1,14): error TS2322: Type 'null' is not assignable to type 'string'.
```

- 完整输出（候选）：

```
src/main.ts(1,14): error TS2322: Type 'null' is not assignable to type 'string'.
```
- 选项：参考 未提供；候选 未提供

</details>

<details>
<summary>`calibration/strict-false.ts`：兼容档：通过｜严格一致档：通过｜位置差异：0 对</summary>

- 退出码：未提供｜候选 0
- 字段差异：无（所有已比较字段相同）
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 诊断原文：参考 0 条，候选 0 条；输出 已提供 / 已提供

- 完整输出（参考）：

（明确为空）

- 完整输出（候选）：

（明确为空）
- 选项：参考 未提供；候选 未提供

</details>

<details>
<summary>`calibration/unknown-option.ts`：兼容档：通过｜严格一致档：无法确认｜位置差异：0 对</summary>

- 退出码：未提供｜候选 2
- 字段差异：
  - 标记范围：未提供
  - 消息链：未提供
  - related 信息：未提供
  - 其他诊断属性：未提供
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 已配对诊断的差异：
  - expected[0] ↔ actual[0]；TS2322 → TS2322；error → error；Type 'number' is not assignable to type 'string'. → Type 'number' is not assignable to type 'string'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
  - expected[1] ↔ actual[1]；TS5023 → TS5023；error → error；Unknown compiler option 'unknownOption'. → Unknown compiler option 'unknownOption'.：标记范围 未提供、消息链 未提供、related 信息 未提供、其他诊断属性 未提供
- 诊断原文：参考 2 条，候选 2 条；输出 已提供 / 已提供

- 完整输出（参考）：

```
src/main.ts(1,14): error TS2322: Type 'number' is not assignable to type 'string'.
tsconfig.json(4,5): error TS5023: Unknown compiler option 'unknownOption'.
```

- 完整输出（候选）：

```
src/main.ts(1,14): error TS2322: Type 'number' is not assignable to type 'string'.
tsconfig.json(4,5): error TS5023: Unknown compiler option 'unknownOption'.
```
- 选项：参考 未提供；候选 未提供

</details>

<details>
<summary>`calibration/real-cli-override.ts`：兼容档：通过｜严格一致档：通过｜位置差异：0 对</summary>

- 退出码：未提供｜候选 0
- 字段差异：无（所有已比较字段相同）
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 诊断原文：参考 0 条，候选 0 条；输出 已提供 / 已提供

- 完整输出（参考）：

（明确为空）

- 完整输出（候选）：

（明确为空）
- 选项：参考 未提供；候选 未提供

</details>

<details>
<summary>`calibration/extends-include-symlink-package.ts`：兼容档：通过｜严格一致档：通过｜位置差异：0 对</summary>

- 退出码：未提供｜候选 0
- 字段差异：无（所有已比较字段相同）
- 诊断对应：0 条参考诊断未对应；0 条新增 error；0 条新增 warning；0 对仅位置不同
- 诊断原文：参考 0 条，候选 0 条；输出 已提供 / 已提供

- 完整输出（参考）：

（明确为空）

- 完整输出（候选）：

（明确为空）
- 选项：参考 未提供；候选 未提供

</details>

## 门禁结论

本次运行未启用门禁（未传 `--gate`）。

## 与上次报告对比

没有提供上次运行数据（`--prev-report`），不计算 delta。

## 失败与回归

**存在差异或结论未确认的用例（2）**

- `calibration/strict-omitted.ts`：严格一致档 无法确认
- `calibration/unknown-option.ts`：严格一致档 无法确认

**门槛结论**：本次没有阻断项；兼容档与严格一致档的未通过项、非阻断回归仅供阅读，不代表门禁失败。

数据来源：`config/evidence/ts71rc/samples/project-calibration`；由 `bun src/run.ts --report-md --report-html` 或 `bun src/report.ts` 生成。
