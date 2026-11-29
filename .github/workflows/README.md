# GitHub Actions 工作流

按要做的事选工作流。运行参数、本地复现和排错见 [CI 使用说明](../../docs/CI.md)。

| 工作流 | 什么时候用 |
| --- | --- |
| [`smoke`](smoke.yml) | 推送和 PR 的单元测试与兼容性门禁；也可定时或手动运行。 |
| [`official-project-coverage`](official-project-coverage.yml) | 按固定 TS7 官方清单分片检查 compiler/conformance，另跑可还原的真实 CLI 用例；PR 默认只跑校准。 |
| [`candidate-adapter-smoke`](candidate-adapter-smoke.yml) | 检查[已登记候选](../../config/implementations.json)能否通过适配器完成 TS7 冒烟。诊断差异用于观察，不作为兼容性门禁。 |
| [`TS version probes`](version-probes.yml) | 校准固定参考版本在 [TS6／TS7 探针](../../config/version-probes/README.md)上的诊断差异。 |
| [`third-party-impl`](third-party.yml) | 手动试跑某个已登记实现；完整官方冒烟且有对应回归记录时执行门禁，否则只出报告。 |
| [`full-compatibility`](full-compatibility.yml) | 分片评估所有内置评测候选；可选现场 tsc 作为参考。 |
| [`public-evaluation`](public-evaluation.yml) | 评测一个公开候选与测试集组合，符合保存条件的结果进入公开报告数据分支。 |
| [`Publish public reports to Pages`](publish-public-reports.yml) | 将已保存的公开报告与站点一起部署；不重跑评测。 |
| [`native-suite`](native-suite.yml) | 运行本仓受控 Release 中的检查器二进制；结果不进入公开报告目录。 |

## official-project-coverage

这是官方项目运行器的 CI 骨架，不是新的公开报告发布入口。

- **固定输入**：TypeScript 源码提交 `3e9236361fa97a9e6c685f4833ac457ae2d8c50a`、Go `1.27.4`、Bun `1.4.5`。
- **计数口径**：Summary 单列 `enumeratedInstances`、`executionGatedInstances`，以及可执行实例
  `enumeratedInstances - executionGatedInstances`；不把选项限制排除的配置算进可执行分母。
- **PR 默认**：跑 `test/fixtures/project-compatibility/calibration.json` 的五个项目校准探针，并硬性断言
  `compared == 5`、兼容 `pass == 5`、`fail == 0`、`unknown == 0`；全部未覆盖或只跑过流水线不会变绿。
  另外跑并核对一个官方真实 CLI 用例；这两份校准产物都不计入官方分片。
- **PR 全量**：仅同仓库 PR（`head.repo.full_name == github.repository`）可由维护者加 `official-project-ci`
  标签运行完整清单。使用普通 `pull_request`，不是 `pull_request_target`；权限只有 `contents: read`，
  不增加 token 权限，也不运行 fork 的代码作为全量入口。
- **手动运行清单**：`workflow_dispatch` 可指定 `shards`（1–64，默认 8）和 Program 候选 `adapter`（默认官方 TS 7.1.0-beta 的 `ts7-api`）。
- **真实 CLI**：`real-cli` 用固定官方 `tsc` 校准可还原的 `tsctests` 调用，工件 `official-real-cli-ts71` 分开保存清单及逐案结果。
- **TS 5.9／6.0 清单**：`js-inventory` 构建两版固定官方 JS 运行器、对账其注册的实例并校准官方诊断基线；这个任务不执行外部候选，不发布候选覆盖率。
- **产物布局**：每个分片上传为 `official-project-<N>`（从 1 开始），内含 `metrics.json`、`details.json`、
  `report.md` 和 `report.html`。aggregate 下载到 `shard-artifacts/official-project-<N>/`，再按清单逐案核对。
- **最终汇总**：`aggregate` job 执行
  `bun scripts/official-project-aggregate.ts <inventory.json> <artifact-root> <out> <shards> <TypeScript checkout>`；
  缺片或无效分片仍生成汇总，但 aggregate 以非零退出。最终 Markdown 写入 Actions Summary，并上传
  `official-project-summary`。
- **不做发布**：当前不连接静态 Pages，也不把结果写入公开报告数据分支；先验证分片和汇总，再迭代发布。

**覆盖口径**：Program 分片只对账 TS7.1.0-beta 的 `compiler` 和 `conformance`；真实 CLI 只执行部分可还原的 `tsctests` 调用。
构建、watch、项目用例及版本组合尚未完成对账，不能称为“完整官方测试覆盖”。报告和 Summary 会保留这个限制。

维护时以 YAML 为触发条件和权限的依据；移除或改名之前，先检查调用方、必需状态检查和历史运行。
