# 持续集成与兼容性报告

按用途选择任务见[工作流索引](../.github/workflows/README.md)。本文说明如何运行门禁、查看公开评测和发布报告。
通过受控 Release 接入自有检查器的流程见
[接入自有检查器](NATIVE-CHECKERS.md)；该入口不参与公开报告部署。
设计与术语见 [DESIGN.md](DESIGN.md)，参数和比较规则见 [REFERENCE.md](REFERENCE.md)。

## 执行前检查用量

启动手动全量前，记录固定版本、输入身份、组合／分片数、预估 runner 分钟合计、预计工件大小和保留期；首次执行或超过约定预算时由维护者确认。分片预计时间相加，不取最慢分片的时间。一次只启动一个相同输入的任务；先查已有报告和可复用工件。失败先本地复现，不自动重跑；仅文档或同步分支变化不重跑输入相同的测试。公开发布优先使用既有生产 run ID，不为发布重跑测试。

## 官方清单和候选评测分别运行

- [`official-project-coverage`](../.github/workflows/official-project-coverage.yml) 通过 `program-rc` 读取固定的 TS 7.1.1-rc `compiler`／`conformance` Program 清单，再使用 RC 发布版后端分片执行。默认用同版本 `ts7-api` 校准；全量仅由显式手动执行或默认分支证据收集任务启动。最多 8 片；分片共用 80 分钟的超时额度。汇总工件 `official-project-summary` 对账 14,118 个可执行 ID，即使缺片也会列出未覆盖并让 CI 失败。`summary.json` 的 `runnerExclusions` 单列官方排除的源用例、配置和原因，不并入测试器未覆盖或候选结果。
- [`official-js-reference`](../.github/workflows/official-js-reference.yml) 核对固定 TS 5.9.3、6.0.3 的 `compiler`、`conformance`、ProjectRunner 参考诊断，以及 TranspileRunner 的输出基线。工件为 `official-js-inventory-<版本>`，不运行外部候选。
- [`official-ts71-cli`](../.github/workflows/official-ts71-cli.yml) 和 [`official-ts71-build`](../.github/workflows/official-ts71-build.yml) 分别复用 RC 的 772 条调用清单和 300 条 Build 清单，再用 RC 发布版原生程序回放可还原的检查与构建；不复用 Beta 的 550／193 条分母。
- [`official-ts71-transpile`](../.github/workflows/official-ts71-transpile.yml) 校验已留存的 RC 官方 TranspileBaselineRunner 参考工件；核对时不运行候选，也不重新构建上游。
- `public-evaluation` 评估选定候选和已登记测试集；`full` 默认 RC，`fixed-120` 与 curated-v1 固定 Beta。报告不代表整个官方范围。官方覆盖情况见[实现状态](STATUS.md#官方测试覆盖不完整)。

官方 Program 的完整虚拟文件系统可保留 `A:/`、`B:/` 等独立盘符，包括官方记录的大小写与入口顺序；不将它们落到宿主临时目录。若原案还要求解析嵌入配置或交付未支持的盘符链接，仍逐案记输入缺口。

### TS 7.1 RC 发布版和版本化官方参考数据

RC 的 Program、CLI、Build、Watch、Transpile 分别使用 [`config/evidence/ts71rc`](../config/evidence/ts71rc) 下的独立清单和锁。当前 CI 回放校验并读取这些记录，不编译 Go，也不修改发布版后端。检查器收到的输入仍须与对应官方记录对账；如果参考工件没有证明调用，或者发布版无法收到同样的输入，就按 ID 记录缺口。RC 公开页分三层展示：官方清单／参考及其不完整范围、公开 CLI／API 实际比较、内部 runner／仅参考与公开接口缺口，不要求上游或候选为关闭边界另作改造。

[RC Program 范围](TS71RC-TYPECHECK-SCOPE.md)固定 14,118 个可执行配置；本地校准比较 13,843 条。RC CLI 比较 83 条，Build 完整比较 53 条，Watch 只比较 3 条启动前命令，Transpile 的 41 条只有官方参考。上述均为已生成的本地证据，不声称相应 Actions 已运行。

### Beta 历史参考数据

[Beta 参考工件清单](../config/evidence/ts71/README.md)保留官方运行器先前实际执行留下的数据，仅用于历史核对，不能改名成 RC。Beta Watch 参考包括固定清单中 107 个 `tscInput.run` watch／build-watch ID；它记录模拟文件事件、文件快照与官方基线，并不包括候选 watch 执行，也不定义其他 Watch 测试的分母。历史证据以 `config/evidence/ts71/watch-exact-phases.json.gz` 保存，原始 JSON、压缩字节和 107 个 ID 均由 `config/official-ts71-watch-reference.json` 固定；可用 `bun scripts/official-ts71-watch.ts verify-history` 对真实 git baseline 逐条复验。该证据没有可核实的 Actions run／artifact 来源字段，因此不记录、也不推断 run ID。

历史 Watch inventory 的 SHA-256 是 `0aa207ee…dea6`，不同于当前 CLI reference lock 的 `99a15517…c3f4`。前者是产生这批 phase 观察的历史生产输入，后者是独立运行时用于核对同一 107 个 ID 的输入；两者分开校验，不互相冒充。可移植的锁定输入包括 manifest 摘要和完整 ID 集摘要、真实 runner／testmain／probe 字节、原始与压缩证据摘要，以及真实 baseline 哈希表；`verify-history <pinned-checkout>` 固定从仓库锁读取这些值，不接受调用方传入任意 SHA。

使用已验证的 CLI 测试库交付工件，在 macOS 或 Linux 本地重放不进入持续监听的命令（需要 Python 3 分配真实伪终端）：

```sh
bun scripts/official-ts71-watch-startup.ts /path/to/fixture-libs.json /path/to/pinned-TypeScript /tmp/watch-startup.json
```

报告核对退出码、原始终端输出和项目文件。创建配置和拒绝无效参数属于 CLI 启动行为，不等于监听行为；需要模拟事件和逐阶段监听注册的 104 条仍逐案标为未覆盖。

### 核对 Beta FourSlash 的历史文档诊断记录

```sh
bun scripts/official-ts71-fourslash.ts .cache/official-ts71-fourslash.json
```

此命令只读取锁定的官方运行记录，不编译 Go，也不运行候选。报告逐案保留官方注册、执行结果、跳过理由和实际 `textDocument/diagnostic` 请求及响应。官方主动跳过的 413 条单列，不算候选重放缺口。没有观察到该请求的用例不等于不涉及类型检查；候选会话及编辑序列尚未还原，不计为比较。

### 局部重放 Beta 发布版 LSP（历史）

```sh
bun scripts/official-ts71-fourslash-lsp.ts /path/to/pinned-TypeScript /tmp/ts71-lsp-observations.json
```

使用锁定的 npm 原生二进制和 Python 3，重放两条固定用例的请求顺序：先悬停后拉三次诊断，以及删除分号前后各拉两次诊断。只比较官方存档的诊断响应和官方源码断言的悬停文字；真实子进程的退出、超时及失败单列。测试文件放在隔离的临时目录，保留内容和文件关系，但尚未复现官方内存文件树、完整客户端能力及推断项目设置，因此只记局部请求核对，不计整案覆盖。这不是 Pages 上只读的历史参考下载。

### 公开官方覆盖证据

从默认分支手动运行 `Collect official coverage evidence`。它在同一次 CI 运行中并行调用两个旧版的官方参考检查，以及 RC 的 Program、真实 CLI、Build 和缓存 Transpile 校验器。CLI 使用官方测试宿主的默认声明库，不冒充 npm 发行版原装环境；TranspileRunner 子任务只校验 RC 锁定的既有官方记录，不构建 Go。各任务只生成对应版本的审计工件，缺任一类必需工件都不能冒充完整生产输入。

生产成功后，`Publish official coverage evidence` 先核对运行来源、RC Program 的 14,118 条分母、RC CLI 的 772 条分母、Build 和 Transpile 的 RC 身份，再从 `config/evidence/ts71rc` 的版本化锁重建公开快照。CI 工件不直接改名成公开结果，RC 快照保持 `producer=null` 和真实本地来源；历史 Beta 快照只在合并时保留，不与 RC 数字相加或互相替换。旧版 JS 工件仍分别发布 5.9.3／6.0.3 各 37 条 Transpile 参考，不执行候选。

随后发布器把逐案证据保存到公开报告数据分支，再调用 Pages 部署。若存储或部署失败，可从默认分支手动运行发布任务并传入原生产 run ID，不用重跑评测。若生产任务本身失败，从默认分支发起新的收集任务；发布不接受同一 run 的重跑工件，也不导入 PR 或临时 artifact。本文不触发这些操作。

Pages 单列不同官方类别、未覆盖阶段和逐案下载，并附上 [RC 范围](TS71RC-TYPECHECK-SCOPE.md)与 [Beta 历史范围](TS71-TYPECHECK-SCOPE.md)。RC Program 的 `runnerExclusion` 记录官方排除的源用例或配置及原因，不计入测试器未覆盖；旧 Beta 快照没有逐条排除记录时，页面会注明。外部候选评测仍走独立入口，官方参考或同版本校准不构成候选兼容率。

### 在本地暂存 ProjectRunner 诊断自校准

有已核验并固定的两份 ProjectRunner 重放报告时，可在本地生成 Pages 快照和逐案下载，不重新跑检查：

```sh
bun scripts/publish-official-coverage.ts --out out/data/official-coverage \
  --js-project-calibration=5.9.3 /path/to/project-5.9.3-replay.json \
  --js-project-calibration=6.0.3 /path/to/project-6.0.3-replay.json
bun scripts/stage-public-reports-official.ts out/data out/site
```

发布器仅接受摘要与仓库固定值一致的原始重放报告，并核对报告引用的官方捕获摘要。Pages 暂存时独立核对逐案覆盖状态和比较结论，不能仅靠重新计算下载文件的摘要来替换结果。页面将两份报告标为本地重放，与官方参考检查分开展示；它们只核对诊断，不覆盖 ProjectRunner 的模块解析、产物或声明断言。现有 CI 自动发布链不收集这两份本地报告。

### 在本地暂存旧版 compiler/conformance 两来源自校准

TS 5.9.3／6.0.3 的 `compiler`／`conformance` 证据来自两个不同提交，必须分开绑定，不能声称为同一提交的一次全量运行：

```sh
bun scripts/publish-official-coverage.ts --existing-data /path/to/public-report-data \
  --out /path/to/staged-official-coverage \
  --js-program-calibration=5.9.3 /path/to/executed-inventory-5.9.3.json 280 \
    /path/to/historical-5.9.3 /path/to/reconciled-5.9.3.json /path/to/supplement-5.9.3 \
  --js-program-calibration=6.0.3 /path/to/executed-inventory-6.0.3.json 300 \
    /path/to/historical-6.0.3 /path/to/reconciled-6.0.3.json /path/to/supplement-a,/path/to/supplement-b
bun scripts/stage-public-reports-official.ts /path/to/staged-data /path/to/site
```

脚本只读既有证据，不运行候选、编译器或 Actions。历史批次贡献已执行的行和每个分片的 receipt 摘要；补测只贡献历史缺口，并逐条绑定 capture 和 replay details 摘要。两段 ID 必须与固定官方清单相等且互不相交。页面和逐案 JSONL 明确列出历史/补测来源、两个 runner 和逐案 verdict；不得据此推导候选通过率。该快照只覆盖 `compiler/conformance`，不含 ProjectRunner、CLI、构建、watch 或语言服务。

### 在本地暂存 TS 7.1 RC 诊断自校准

先用 RC 固定清单和 TypeScript 检出复核本地分片，再核对已固定摘要的 `summary.json`。当前公开 RC 的 Program、CLI、Build、Watch、Transpile 由同一份版本化目录加法生成，不能只挑一个类别冒充整套证据。以下命令只核对已有证据，不执行候选，也不触发 Actions：

```sh
bun scripts/reuse-official-ts71-reference.ts program-rc /path/to/official-inventory.json
bun scripts/official-project-aggregate.ts /path/to/official-inventory.json \
  /path/to/local-shards /path/to/aggregate 16 /path/to/pinned-TypeScript-RC
bun scripts/publish-official-coverage.ts --existing-data /path/to/public-report-data \
  --out /path/to/staged-official-coverage \
  --rc-local=7.1.1-rc config/evidence/ts71rc
```

`--rc-local` 要求仓内锁定的本地证据逐字匹配；若同时带可信 CI producer 信息，只有旧版 JS 快照继承该信息，RC 快照仍为 `producer=null`。RC 与 Linux/x64 CI 审计工件、Beta 历史快照分别保存。逐案下载列出诊断差异、测试器未覆盖和官方排除；虚拟继承配置与单例回放不计入原样执行结果。

## CI 兼容性门禁（`smoke.yml`）

PR 只运行 `smoke.yml` 的一份轻量检查：类型检查、单元测试、固定版本差异探针、五个项目输入校准例和稳定的 `compat-gate` 汇总。不上传 PR 工件。分支推送、合并和定时任务不再自动启动六档兼容性矩阵。

需要运行兼容性矩阵时，手动启动 `smoke`。先运行 `detect`；输入没变就跳过，有变化或勾选 `force` 才运行以下六档：

| 任务项（slug） | 参考配置 | 测试集 | 参考结果来源 | 门禁规则 |
| --- | --- | --- | --- | --- |
| 5.9.3 自比（`5.9.3-self`） | 5.9.3 | `v5.9.3` | 运行 tsc | `aligned`；已完成用例全部兼容，零多报／漏报／位置差异 |
| 6.0.3 自比（`6.0.3-self`） | 6.0.3 | strada | 运行 tsc | 同上 |
| 7.1.1-rc 自比（`7.1.1-rc-self`） | 7.1.1-rc | strada | 运行 RC tsc | 同上 |
| TS7 RC async API 自比（`7.1.1-rc-api-self`） | 7.1.1-rc-official | TS7 RC Go 布局 | `ts7-api`（参考与候选共用 RC 实现） | `aligned`，`--gate --gate-profile strict`，无 ratchet；严格档必须全部 `pass`，`unknown` 不能当通过 |
| TS7 RC 官方结果文件（`7.1.1-rc-official`） | 7.1.1-rc-official | TS7 RC Go 布局 | 官方 `.errors.txt` | 完成用例全部兼容；不使用 `config/ratchet-ts71-official.tsv` 的 Beta 历史记录 |
| 6.0 官方结果子集（`6.0.3-official-subset`） | 6.0.3 | strada | 官方 `.errors.txt` | `config/ratchet/typescript-6.0.3-official.tsv`，另检查 `--gate-max-fp 12 --gate-max-miss 4 --gate-min-coverage 0.99` |


`--gate` 默认保护兼容档。选择 `--gate-profile strict` 也阻断严格一致性回归；字段回归始终报告。
门禁需要可作结论的运行（`official` 模式且适配器支持选项），至少一个完成用例；用回归记录时不会写回。
在 `metrics.meta.gate` 可查看阻断原因，在 `metrics.meta.ratchet.regressionDetails` 可查看逐案回归。

API 档没有 ratchet 时，严格档要求本次已完成用例全部为 `pass`；`fail` 或 `unknown` 都阻断。
2026-11-27 的 Beta 历史记录用 Bun 1.4.4 复跑，本地报告 `.cache/goal/certified-final-2026-11-27/api-self` 显示严格通过 28/28；它不是 RC 结果。
远端结果以 Actions 产物为准。纯文本 CLI 的严格档 `unknown`
不计为通过，也不从另一种期望源的结果反推。

### 人类可读报告

每项任务跑完都会从同一份 `metrics.json` / `details.json` 生成 `report.md` 与自包含
`report.html`（内联样式，不重跑测试）：

- `smoke.yml` 的「Smoke + gate」步骤带 `--report-md` / `--report-html`；随后
  `if: always()` 的「Generate report」再用 `bun src/report.ts --from .cache/run`
  补生成——运行提前崩溃、没写出 metrics 时生成「失败占位报告」。
  报告生成失败也会使相应任务失败。
- 每项任务上传 artifact `report-<slug>`（`report.md`、`report.html`、`metrics.json`、
  `details.json`；可据此查看明细），失败任务的 artifact 同样上传。
  这些步骤只在检测判定运行时执行；`detect` 判「无变化」时，smoke 与 report 都是
  `skipped`，不会有当天的报告产物。
- `report` job（依赖 `detect` 和 `smoke`，只在检测计划要求运行时尝试汇总）下载任务报告，用
  `scripts/merge-reports.ts` 合并成一份 Markdown 摘要写进本次 run 的 **Summary** 页，
  并把 `report/index.html`（分别链接到 `report.html`）上传为 artifact
  `report-summary`；失败或缺少 metrics 的任务在汇总表里直接标出。`report` 也纳入
  `compat-gate` 的聚合。`report` 只依赖 `detect` 与 `smoke`，不依赖 `unit`；单测失败时
  报告仍会生成，但 `compat-gate` 会汇总 `unit` 的失败并让最终检查失败。
- 没有做 PR 评论：本 workflow 只有 `contents: read`，写评论需要
  `pull-requests: write`，且 fork PR 的 token 只读；step summary + artifact 已经
  覆盖「在哪看」的需求，评论等 P1 再评估。
- 本地生成、`--prev-report` 差异对比与报告内容见 README 的[「报告」一节](../README.md#报告)；单独补报告：

```bash
# 无门禁时也能出报告；delta 用上次运行的 metrics.json（或它的输出目录）
bun src/run.ts --baseline 6.0.3 --corpus /path/to/strada/tests/cases \
  --adapter tsc-cli:node_modules/typescript-6-0/bin/tsc \
  --report-out .cache/run/report --prev-report .cache/previous/metrics.json

# 跑完事后补一次：没给 --prev-report 时，与 run.ts 内直接生成的结果逐字节一致
# （两边都默认读 <from>/prev/metrics.json；run.ts 用了显式 --prev-report 时，
#  这里要传同一份才一致）
bun src/report.ts --from .cache/run --md .cache/run/report.md --html .cache/run/report.html
```

### 手动冒烟的变化检测（`scripts/detect-changes.ts`）

detect 把当前状态与「上次测试全部通过后」记录的状态（`actions/cache` 里的
`state.json`）比较，任一变化即跑测试：

| 检测项 | 怎么查 | 可查性 |
| --- | --- | --- |
| 本地输入 | `config/**`（baselines / corpora / manifest / implementations / ratchet）+ `package.json` + `bun.lock` 的内容 SHA-256 | 总能查 |
| 仓库 HEAD | 当前 `github.sha` vs 上次成功后记录的 headSha | 总能查 |
| npm pin | package.json 的 npm alias 与 implementations.json 的 npm 版本，查 registry 精确版本的 `dist.integrity`（重发布/撤包会变） | 需网络；查不到记 unavailable、按未变化处理 |
| 测试集固定提交 | `config/baselines.json` 的 `corpora.*.ref` 经 GitHub API 解析成 commit sha（tag 被移动会变） | 需网络 / GitHub API；查不到记 unavailable |
| 第三方实现 cargo git pin | `tsc-rs` / `tsz` 的 pin commit 是否仍存在；非 GitHub 地址列为「不可比对」 | 需网络 / GitHub API；查不到记 unavailable |
| 上游默认分支 HEAD | 只写进 summary 报告，不触发（pin 固定，被测输入没变） | 信息项 |

补充约定：

- 首次运行 / 缓存缺失视为有变化；只有测试**全部通过**后 record job 才更新状态，
  失败的输入下次会被重新判为有变化并重跑（不会把失败输入记成「已跑过」）；
- PR 轻量门禁不需要变化检测；手动执行默认先检测，可勾 `force` 跳过检测。
- 缓存按分支隔离：只在手动六档全部通过后保存状态。若上一次状态不可用，则视为首次运行。

本地模拟两种输入（改 config 文件即等价于「输入变化」）：

```bash
# 第一次：无状态 → run=true；不改输入复跑同一条命令 → run=false；改 config → run=true
GITHUB_EVENT_NAME=workflow_dispatch GITHUB_SHA=$(git rev-parse HEAD) bun scripts/detect-changes.ts --out .cache/smoke-detect

# 强制跑（等价于 workflow_dispatch 勾 force）；--offline 可跳过网络查询
GITHUB_EVENT_NAME=workflow_dispatch GITHUB_SHA=$(git rev-parse HEAD) bun scripts/detect-changes.ts --out .cache/smoke-detect --force
```

要把门禁真正用于「阻断合并」，需在仓库设置里把稳定聚合 job **`compat-gate`** 设为
required status check。PR 上它只接受轻量检查通过且手动任务未启动；手动执行时它检查 `detect`、`unit`、矩阵与报告均符合执行计划。分支保护在仓库设置中配置。

本地复现：

```bash
# 自比 + 零差异门禁
bun src/run.ts --baseline 6.0.3 --corpus /path/to/strada/tests/cases \
  --adapter tsc-cli:node_modules/typescript-6-0/bin/tsc --gate
```

## 适配器

`ts7-api` 是 TS7 async API 的参考／候选适配器：Bun 进程持有 API 客户端，TS7 后端是
持久子进程。它在单个 API 会话内串行处理用例，每个用例独立建 program 并 dispose，
保留 `width`、`messageChain`、`related`、`attributes` 与格式化后的 `fullText`；
没有逐案进程退出码。`--expectation-source ts7-api` 与 `--adapter ts7-api` 同时使用时，
两侧都走 API，各自建立 program。

`src/adapters/checker-cli.ts` 把检查器二进制的 `--json` 输出（字段 `file/start/end/line/col/end_line/end_col/severity/code/message`，1-based 行列）映射为测试接口：

- 跳过 `code === 0`（实现自己的 early error，不对应 tsc 错误码）与非数字码；
- 路径按用例临时目录前缀裁剪成相对路径；
- 行列转 0-based，宽度取 `end - start`；
- 超时（30s）记为 skip，异常退出/非 JSON 输出记为 crash，不静默通过。

`checker-cli` 使用固定编译选项，适合用 `--mode fixed`（固定 strict+esnext 设置）验证；
`official` 模式会打印警告并标 `verdictEligible=false`。同一个检查器若实现了
[批量选项协商](REFERENCE.md#82-ndjson-消息)，可改用 `checker-batch` 在 `official` 模式
采集已比较配置的兼容性结果。

## 当前限制

- `smoke.yml` 的六档运行纳入 `compat-gate`。手动运行 `third-party.yml` 时，仅在官方结果对照已有
  「实现 × 参考配置」回归记录且 `limit=0` 时启用门禁。
- 变化检测只覆盖上表列出的输入：范围版本、非 GitHub 获取源、无网络/API
  限流时按「未变化」处理；上游发了新版本但 pin 未改不会触发重跑（需要人工改 pin，
  走推送门禁）。无变化时当天不产出新的兼容性指标，历史指标以最近一次运行为准。
- 本地实测不等于远端 CI 通过。远端结果以对应运行的 Summary 和 artifact 为准。

## 本地 TS7 官方结果文件对照

要在 GitHub Actions 重跑默认的 28 例 RC 官方结果文件门禁，手动运行 [`smoke`](../.github/workflows/smoke.yml)
并勾选 `force`；该档的报告产物是 `report-7.1.1-rc-official`。只想跑这一档、限制用例数或换适配器时，
在仓库根目录安装依赖，并检出 [`config/baselines.json`](../config/baselines.json) 中 `ts71-rc-official` 固定提交的
测试集。下面的命令只取用例和对应的官方结果文件；后续两组命令均使用 `TS71_CASES`：

```sh
bun install --frozen-lockfile
TS71_CORPUS="$PWD/.cache/ts71-corpus"
TS71_REF=$(bun -e 'console.log(require("./config/baselines.json").corpora["ts71-rc-official"].ref)')
mkdir -p "$TS71_CORPUS"
curl -fsSL "https://codeload.github.com/microsoft/TypeScript/tar.gz/$TS71_REF" |
  tar -xz -C "$TS71_CORPUS" --strip-components=1 \
    "TypeScript-$TS71_REF/tsc/testdata/tests/cases" \
    "TypeScript-$TS71_REF/tsc/testdata/baselines/reference"
TS71_CASES="$TS71_CORPUS/tsc/testdata/tests/cases"
```

```sh
# 只复现 smoke 的 RC 官方结果文件零差异门禁；不读取或写回 Beta 回归记录
OUT=.cache/ts71-rc-official/gate
bun src/run.ts --baseline 7.1.1-rc-official --corpus "$TS71_CASES" \
  --cases config/smoke-cases-ts71-official.json --expectation-source official-baseline \
  --mode official --option-strategy aligned --adapter tsc-cli:node_modules/typescript-7-1/bin/tsc \
  --gate --out "$OUT" --report-out "$OUT"

# 自选适配器和源用例数；仅出报告，不读写回归记录或启用门禁
ADAPTER=tsc-cli:node_modules/typescript-7-1/bin/tsc  # 可改为 tsc-cli:<二进制路径> 或其他已支持的适配器
LIMIT=5
OUT=.cache/ts71-rc-official/preview
bun src/run.ts --baseline 7.1.1-rc-official --corpus "$TS71_CASES" \
  --cases config/smoke-cases-ts71-official.json --expectation-source official-baseline \
  --mode official --option-strategy aligned --adapter "$ADAPTER" \
  --limit "$LIMIT" --out "$OUT" --report-out "$OUT"
```

`--limit` 截取展开前的源用例（`meta.selectedCases`），不是展开后的配置数（`totals.cases`）。
要用自选适配器预览全部 28 例，去掉 `--limit` 即可。已登记实现也可用后面的手动第三方任务，按实现读取独立回归记录。
查看 `report.md`／`report.html` 和 `details.json`；运行提前失败时，可按上文的报告命令补生成失败占位报告。

## 第三方实现冒烟（`third-party.yml`）

手动触发，输入「实现名（config/implementations.json）× 基线 id」。默认 `7.1.1-rc-official`，也可选 `7.1.1-rc`；历史验证须显式选择 `7.1.0-beta-official` 或 `7.1.0-beta`：

- 按参考配置从 `config/baselines.json` 取得测试集引用并检出（官方结果文件使用 TS7 Go 布局，普通 7.1 使用 strada）；
- 实现按 registry 的获取方式安装：`localEnv` 指向有效路径时优先用于本地调试，否则依次选择已登记的 release、npm 或 cargo 获取方式；`scripts/install-impl.ts` 打印二进制路径；
- **cargo 路径（CI）**：workflow 按 `acquisition.cargo.git` 是否存在按需安装 Rust 1.99.1，并按登记的 git pin **浅拉取**源码到 `.tools/src/<impl>-<sha7>`，用外部 `CARGO_TARGET_DIR=.tools/target/<impl>` 构建，不写入仓库检出。`tsz` 额外通过 `cargo.env` 强制 `CI=1`（其仓库默认把 target 写进检出并改 `.git/config`）。cargo registry/git 与 `.tools/target` 走 actions/cache，job 超时 20 分钟、获取/构建步骤 15 分钟；
- 新增实现时：在 `config/implementations.json` 登记 `cargo.git.url/ref`（本地开发仍可直接用 `reference/<repo>` 检出）、构建命令、产物相对 `target/` 的路径与必要的 `env`；无需改 workflow 或 adapter；
- 批量协议实现（例如 `ts-checker` 登记项）用 `adapter: "checker-batch"` 登记；workflow 安装后通过 `CHECKER_BATCH_BIN` 接线并以 `--adapter checker-batch` 运行。`release` 获取支持默认 `format: "zip"` 与 `format: "binary"`（原始可执行文件，非 zip）；`release.repo` 可以指向本仓，资产由调用方发布到本仓 Release；
- `tsc-cli` 实现自动带 registry 里的固定 CLI 参数（如 `tsrs` 的 `--singleThreaded`）；`checker-batch` 通过逐案协议传选项，不读取该环境覆盖；
- 只有显式选择历史 `7.1.0-beta-official`，且已入库 `config/ratchet/<impl>-7.1.0-beta-official.tsv`、
  `limit=0` 时才使用对应 `--ratchet` + `--gate`；RC 没有沿用 Beta 清单，默认进入评估报告模式。
  没有记录或限制样本时也不写回 tracked 清单；
- 报告与指标作为产物上传；任务摘要标出适配器、模式、`limit`、回归记录路径及选中的源文件数。
  比较完成数须看 `totals.ran`；展开配置后它不一定等于源文件数。

当前流程通过 CLI 驱动第三方检查器，不改其源码；获取方式、阶段字段和并行开关的差异登记在
`config/implementations.json` 与 `docs/RESULTS.md`。Bun 内置检查器使用 `bun-check`
适配器，其余 TSC 兼容实现仍走 `tsc-cli:<bin>`，不把不同实现的默认参数混成一套。

本地记录中 `tsrs` 的 28/28、100% 覆盖率来自 macOS 固定版本实测，不能推出
`third-party.yml` 已在远端跑过。`tsrs` 的 npm 二进制自报的 TypeScript 提交仍是 TS7
测试集 pin，不是 tsrs 自己的源码提交；报告里的二进制 sha256 与 provenance 需要分开读。

## 候选检查器的适配器冒烟（`candidate-adapter-smoke.yml`）

同一份 TS7 官方 28 例列表也用于候选适配器的端到端验证。工作流从
`config/implementations.json` 选出支持 `7.1.1-rc-official` 的固定版本，
用各自登记的适配器逐一运行，对照 RC 提交里的官方 `.errors.txt`。候选自身版本和 upstreamPin 保持独立；
任务只手动运行，不纳入 `smoke.yml` 的 `compat-gate`。

下载／构建失败、执行崩溃／超时或所有用例都跳过会使对应任务失败。单案跳过和原因
单列（例如 Bun 1.4.x 不支持继承的 `target=es2026`），诊断差异写入报告但不阻断。
执行失败说明候选与适配器的组合出现问题，不能只凭这一步断定是哪一侧的缺陷。
每个候选在 Actions Summary 和 `adapter-smoke-<id>` artifact 留下结果，后者包含
`metrics.json`、`details.json` 和 Markdown／HTML 报告。需要评估候选兼容性时，
看后文的全量报告而不是这 28 例。

## 本地固定版本双来源对照

[`scripts/validate-compatibility.ts`](../scripts/validate-compatibility.ts) 在同一份
[固定 120 例列表](../config/official-baseline-cases-ts71.json)上，分别用现场生成的 tsc 诊断和官方
`.errors.txt` 作参考。先按[本地 TS7 官方结果文件对照](#本地-ts7-官方结果文件对照)安装依赖、获取固定测试集并设置
`TS71_CASES`。以下命令每次运行一个候选；使用有对应固定版本二进制的 Linux 或 macOS 环境：

```sh
OUT=.cache/compatibility
bun scripts/validate-compatibility.ts "$TS71_CASES" "$OUT/typescript" typescript

# Bun：改成 1.4.4 或 1.4.5，分别运行
V=1.4.4
BIN=$(bun scripts/install-impl.ts --name "bun-check-$V" --source release --dest .cache/checkers) &&
  bun scripts/validate-compatibility.ts "$TS71_CASES" "$OUT/bun-$V" "bun-$V" "$BIN"

# tsrs：安装器最后一行是二进制路径
TSRS=$(bun scripts/install-impl.ts --name tsrs --source npm --dest .cache/checkers | tail -n 1)
test -x "$TSRS" && bun scripts/validate-compatibility.ts "$TS71_CASES" "$OUT/tsrs" tsrs "$TSRS"
```

每个候选在 `tsc/` 和 `official-baseline/` 分别写出 `report.md`、`report.html`、`metrics.json`
和 `details.json`。诊断差异不作为门禁，但两次运行都必须完成清单中的全部比较：版本不符、选项不支持、
跳过或执行失败都不会被当作成功。120 例都显式指定 `target`，不能据此推断 Bun 对默认 `target=es2026`
或声明生成配置的支持。平台会影响二进制指纹和耗时；历史实测及其条件见 [RESULTS.md](RESULTS.md)。

要生成可发布的固定样本报告，使用[公开评测](#公开评测与报告目录public-evaluationyml)的 `fixed-120`；
它只对照官方结果文件。已发布结果见 [公开报告目录](https://johnhax.net/tsc-compa/)。

## TS7 全量类型检查对照（`full-compatibility.yml`）

这项评估与 `smoke.yml` 的 PR 门禁分开。只从 Actions 手动运行，不随 PR 更新。`baseline` 默认 `7.1.1-rc-official`，使用 RC 固定提交的官方 `.errors.txt`；历史验证须显式选择 `7.1.0-beta-official`。`reference=tsc` 用于独立检查官方测试框架与现场 CLI 的差异，不改变所选版本。全量对照不是速度基准。

计划任务清点 `compiler/` 和 `conformance/` 下的 `.ts`、`.tsx`、`.mts`、`.cts` 源文件。转译、IDE 和辅助文件不算作检查用例。默认每个候选 8 片，4 个候选共 32 个任务，最多同时跑 8 个。按源文件分片：同一源文件的配置不拆开；按配置数、测试源大小和估计的进程启动开销平衡负载。工作流使用固定的语料提交，只检出所需子目录，并优先直接调用原生 tsc，避免每案再启动 npm 的 JavaScript 启动器。

- `compatibility-shard-plan`：按候选共享的源文件及配置清单。
- `full-<候选>-<分片>`：该片的 `cases.json`、`metrics.json`、`details.json`。
- `full-summary`：汇总 Markdown 和 JSON，列出每个候选的完成、跳过、两档结果、诊断命中与异常。覆盖率按所有分片的命中数除以期望数，不平均各片百分比。

汇总按计划逐片核对源文件和配置记录；缺片、重计、候选二进制不一致、崩溃或超时都会标为不完整，任务失败。可采集的不兼容结果照常报告，不是工作流故障。当前不支持的配置仍按原因跳过，不能计入兼容通过。若重跑失败的任务，成功分片的产物可继续用于汇总。

## TS6 / TS7 版本差异探针（`version-probes.yml`）

`bun scripts/version-probes.ts --ts7 rc` 在同一源码、相同显式选项下，断言官方 TypeScript
`6.0.3` 和 `7.1.1-rc` 各自的逐例行为。PR 在轻量检查中直接运行这条命令，不上传工件。另可手动执行独立工作流并保存 `ts-version-probes-official` 工件，内容来自 `.cache/version-probes-rc/official`。

当前探针源码和来源见 [`config/version-probes-rc`](../config/version-probes-rc)：从两个固定官方测试集的
诊断差异里找样本，再用固定编译器在同一配置下实测。RC 保留四案，覆盖递归 mixin、诊断码、位置或条数变化；
Beta 的 `inferred-rest-binding` 在 RC 已与 TS6 一样返回零诊断，不再作为版本差异探针。
[Beta 探针](../config/version-probes)仍可用 `--ts7 beta` 显式复验，不计入 RC 结果。样本不读取外部
fixture；显式选择 ES2022 标准库、目标和模块选项，用空类型根隔离环境声明。

已有候选二进制时，可用 `config/implementations.json` 的登记名走同一套探针：

```sh
bun install --frozen-lockfile
BIN=$(bun scripts/install-impl.ts --name tsrs --dest .cache/tools --source npm)
bun scripts/version-probes.ts --ts7 rc --candidate tsrs --bin "$BIN"
```

`--bin` 也可以直接指向已有的固定版本二进制。一次运行一项候选，复用其登记的 adapter；
RC 默认把 `report.json` 和 `report.md` 写到 `.cache/version-probes-rc/<候选名>`；Beta 默认写到 `.cache/version-probes/<候选名>`，也可用 `--out`。
报告记录源码指纹、选项、工具身份、期望与实测。按用例内文件、UTF-16 行列（从 1 开始）、
严重度、诊断码比较诊断多重集，保留重复诊断，不比较顺序或措辞，也不合并等价码。
`ts6` / `ts7` 指完整指纹吻合一侧；`neither` 是实际完成、与两侧均不同，正常的空诊断也参与比较。
`unsupported` 是配置或诊断不可比较，`execution-error` 是执行或采集失败，均保留原因和已有的原始输出，
不当作空诊断。没有校准成功的探针不会给候选贴版本标签。只有官方断言失败会令命令非零退出；
候选结果供诊断，不进入兼容性门禁，也不拿几例探针推断候选的整体版本或兼容性。

## 公开评测与报告目录（`public-evaluation.yml`）

公开候选与固定版本见[候选检查器一览](CHECKERS.md)。当前默认组合是 `typescript-rc`／`full`／
`7.1.1-rc-official`。`full` 覆盖 `compiler/` 与 `conformance/` 下的 TS 源用例，按配置展开后分 8 片，
也可显式选择历史 `7.1.0-beta-official`；此时官方对照候选名应选 `typescript`，不能选 `typescript-rc`。
Bun、tsrs、ts-rust、tsz 的候选版本与 upstreamPin 保持独立，参考切到 RC 不改写候选身份。

`fixed-120` 和 `curated-difference-v1` 始终固定 Beta 语料和后端，忽略 `reference` 输入的 RC 默认值。
`typescript`、`bun-1.4.4`、`bun-1.4.5` 和 `tsrs` 可以选 `fixed-120`；`ts-rust` 和 `tsz` 不支持。
六个候选名均可选 curated-v1，但不能用 `typescript-rc` 代替其 Beta 官方对照。Bun 走 `bun-check`，其余走
`tsc-cli`；不用填写二进制地址或 adapter。

有仓库写权限的维护者在 **Actions → public-evaluation → Run workflow** 选默认分支、候选和测试集；
也可以用 CLI（下面以本仓 `main` 为例）：

```sh
gh workflow run public-evaluation.yml -R hax/tsc-compa --ref main \
  -f candidate=typescript-rc -f suite=full -f reference=7.1.1-rc-official
```

默认不勾选 `force`（`false`）：命中完全相同的已完成报告时，跳过用例和写入。
要重新执行这些用例，勾选 `force`，或运行：

```sh
gh workflow run public-evaluation.yml -R hax/tsc-compa --ref main \
  -f candidate=typescript-rc -f suite=full -f reference=7.1.1-rc-official -f force=true
```

选非默认分支时，只有勾选 `preview` 才允许运行；预演产物留在本次 Actions，永远不写公开报告分支。
要在预演中重跑用例，可同时传 `-f preview=true -f force=true`。运行摘要会说明是命中后跳过、
未命中后执行，还是启用 `force` 后执行。
公开评测 workflow 须先存在于默认分支，才能从 GitHub 手动派发。要验证分支上的改动，显式选择 `preview`；PR 不自动启动评测。

`plan` 用固定版本与可执行文件指纹、语料提交、用例清单／分片计划、参考来源、执行器代码、
平台、关键选项和结果计数规则计算请求 ID。规划与执行都校验检出的语料和官方基线字节；请求还绑定各分片的输入摘要及
TS7／tsrs 的原生发行包（包含声明库）指纹。无论是否勾选 `force`，都核对输入和二进制身份；
`force` 不参与请求 ID 计算。只有目录有效，且同一 ID 的索引、HTML 和精简 JSON 都一致，默认才会跳过用例。
执行器或 workflow 代码变更后，旧结果不再命中新指纹；已有报告仍可浏览，不需要迁移。

只有分片和配置记录全部核对，且没有参考侧、启动或基础设施故障，才保存公开报告。默认分支的非预演强制重跑通过核对后，
沿用同一请求 ID 和报告地址，在一个 Git 提交中更新精简 JSON、HTML 和索引。旧版本保留在 Git 历史中，
不同请求的报告不变。执行器和候选扩展可能为后续运行生成新的请求 ID，既有报告的 ID 和链接不变。
`src/` 下的 Markdown 和 README 不进入执行器指纹。以后换候选固定版本或参数时，在
`scripts/public-evaluation-policy.ts` 追加一代策略，不覆盖历史候选与来源。用现有数据分支验证历史报告仍可暂存和发布，再调整目录。
并行写入时，`persist` 拉取最新分支再重试；对同一请求先比较 workflow 运行编号，
同一编号再比较尝试次数，较早发起的运行不会因完成得晚而覆盖较新的已保存结果。普通运行仍不替换已有结果。
逐案候选进程崩溃或超时且证据齐全时，该配置计为失败，其他配置照常运行。报告分别列出
普通诊断不匹配、崩溃、超时和跳过；兼容与严格一致的失败总数都包含崩溃和超时。诊断命中率只按
实际比较的配置计算。全部配置都是已核实的候选执行失败时仍出报告；只有跳过时不出报告。
缺分片、参考侧执行失败、无法启动候选、进程结果无法确认或证据与计数不一致时，不新增或刷新公开报告。
公开报告列出失败配置的 ID 和简化的进程状态；含 stdout、stderr 等信息的原始明细仅保留在本次 Actions 产物。

### 精选差异样本 v1：单候选重跑与六方对照

在评测选择器或 `public-evaluation.yml` 中选择 `curated-difference-v1`，即可查看单候选报告或派发运行。
本测试集是历史 Beta 评测，固定使用 TypeScript 提交 `3e9236361fa97a9e6c685f4833ac457ae2d8c50a` 的官方 `.errors.txt`，
只跑 [#27 标记的 33 个「源文件 + 配置」](../config/curated-difference-v1/README.md)；不会执行同源的其他配置。
请求 ID 还绑定这份规范列表的 SHA-256，与 `fixed-120` 和 `full` 分开。旧报告和旧请求仍可核验；执行器变更后的新请求按原有指纹规则判断是否能复用。

```sh
# 具有仓库写权限的维护者可派发；预演只产出 Actions 报告。
gh workflow run public-evaluation.yml -R hax/tsc-compa --ref main \
  -f candidate=typescript -f suite=curated-difference-v1 -f preview=true

# 本地重跑：准备 Beta 语料和 Beta 后端；不要沿用上文的 RC TS71_CASES 或主 alias。
TS71_BETA_REF=$(bun -e 'console.log(require("./config/baselines.json").corpora["ts71-official"].ref)')
TS71_BETA_CHECKOUT=/path/to/typescript-beta
TS71_BETA_CASES="$TS71_BETA_CHECKOUT/tsc/testdata/tests/cases"
test "$(git -C "$TS71_BETA_CHECKOUT" rev-parse HEAD)" = "$TS71_BETA_REF"
OUT=.cache/curated-v1-local
mkdir -p "$OUT"
bun scripts/public-evaluation-curated.ts > "$OUT/targets.json"
TSC_COMPA_ADAPTER_ARGS='' bun src/run.ts --baseline 7.1.0-beta-official \
  --corpus "$TS71_BETA_CASES" --case-targets "$OUT/targets.json" \
  --expectation-source official-baseline --option-strategy aligned \
  --adapter tsc-cli:node_modules/typescript-7-1-beta/bin/tsc --out "$OUT" --report-out "$OUT"
```

单候选报告区分通过、差异、未确认和跳过；这组刻意选出的用例不能用来估计总体兼容率或排名。
五个 Beta 官方 TS6／TS7 校准探针不计入这 33 条，可用 `bun scripts/version-probes.ts --ts7 beta` 单独复验；当前 RC 的四条探针另用 `--ts7 rc`，两组证据不混算。
首页的六方对照页仍是固定全量运行的只读摘录（含两份只读预演）；派发单候选不会更新它。
要本地暂存六方页面，可运行 `bun scripts/curated-comparison.ts .cache/curated-web`，输出在
`reports/curated-difference-v1/index.html` 和 `comparison.json`；不会写公开数据分支或部署。

### 新增候选：全量评测顺序

1. `ts-rust`（pingdotgg）：npm `tsc-rs@0.8.0`，校验启动器包和 Linux x64 平台包的 SHA-256 与 npm SHA-512 完整性值，
   用包自己的路径解析器确认原生 CLI，保留平台包和声明库的目录结构。自报 `7.1.0-dev` 不是 npm 版本。
2. `tsz`：正式发行 `v0.1.75`（`0c0e53f`），校验发布的 `SHA256SUMS` 与 Linux x64 GNU 归档。
   只提取 `tsz` CLI（不运行同包的 LSP），强制使用二进制内置的声明库。

以上按顺序选择 `full`。合并前可在分支上用 `preview=true` 验证；合并后由有权限的维护者在
默认分支按同一顺序执行非预演，检查分片和报告后，再手动部署 Pages。预演不写公开数据。
两项都只在只读 Ubuntu 24.04 规划任务准备一次发行目录。分片只下载同一份产物，不向上游重新获取发行包。
每个分片核对候选可执行文件、发行目录、宿主动态库和固定的 CLI 参数；不一致时任务失败，不会产生可发布报告。
发行来源和 CLI 自报版本分别记录。公开发行固定策略与冒烟版本独立维护。

`tsc-rs`（kazhiramatsu）不是公开选项：其正式发行的[全量预演未完成](RESULTS.md#tsc-rs-v010-全量预演未完成)。
登记的源码快照仍用于适配器冒烟，不替代公开发行。

### 首次发布与更新

1. 在默认分支非预演运行一次 `typescript-rc` / `full` / `7.1.1-rc-official`。评测通过后，`persist` job
   用仓库 `GITHUB_TOKEN` 初始化或快进更新 `public-report-data`。不用手工创建空分支，
   也不用把仓库的默认 token 权限调为可写；组织策略若阻止该 job 推送，先检查策略。
   写入冲突时会以最新分支为基础重试，不使用强推。数据分支只保存 `reports/` 下的公开目录、
   结果索引、HTML 和精简 JSON；目录列出已支持的组合，索引只列出完成的结果。
2. 管理员在 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
   发布 workflow 不会替维护者启用 Pages；不把 `public-report-data` 设为「Deploy from a branch」。
   在 `github-pages` 部署环境的分支策略中只允许默认分支（本仓为 `main`），不需要为此改动 PR 分支保护策略。
3. 在默认分支手动运行 **Publish public reports to Pages**（`publish-public-reports.yml`）。
   它将默认分支的站点与数据分支的 `reports/` 一起部署，站点地址见部署结果。
   新增或刷新报告后需再运行该发布任务，评测不会自动部署。

### 验收

- 在独立测试仓库，选择包含 workflow 的非默认分支：不勾 `preview` 应在规划前退出；
  同时勾选 `preview` 和 `force` 后，用 `typescript-rc` / `full` / `7.1.1-rc-official` 应只生成 Actions 产物，
  不改变 `public-report-data`。另用 `typescript` / `fixed-120` 验证其仍固定 Beta。
- 默认分支首次运行当前 RC 组合：检查 8 个执行任务，`persist` 写入 1 条索引，
  `catalog.json` 登记 22 个受支持组合，但索引只含实际完成的报告。在相同输入条件下勾选 `force` 再派发：检查用例确实重跑，
  同一 ID 的索引和报告指向新运行，没有新增同 ID 的索引。最后不勾选 `force` 再派发，
  检查 `plan` 命中、不启动执行分片，数据分支不变。
- 再用另一候选的 `full`：检查只跑所选候选、总共 8 片。缺片、参考侧或基础设施故障时，检查无新增索引；
  齐全时检查计划、已比较、跳过和候选执行失败的计数，以及仅基于已比较配置的诊断命中数。
- 部署后，在 Pages 选择已运行与未运行的组合，分别看到报告入口和「未运行」。

自有检查器建议在本地或自己的仓库用 `bun src/run.ts` 生成报告，不需要运行公开评测 workflow。
检查器按协议选择 adapter：兼容 `tsc` 命令行的二进制可以用 `tsc-cli:<bin>`，
实现批量协议的可以用 `checker-batch`。自行托管结果时，只发布你确定可公开的文件。
本仓受控的 `native-suite` Release 入口仍独立运行，不接入公开评测、报告索引或 Pages。
