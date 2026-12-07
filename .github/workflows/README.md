# GitHub Actions 工作流

按要做的事选工作流。运行参数、本地复现和排错见 [CI 使用说明](../../docs/CI.md)。

| 工作流 | 什么时候用 |
| --- | --- |
| [`official-ts71-cli`](official-ts71-cli.yml) | 复用固定 TS 7.1.1-rc 官方调用清单，用 RC 发布版程序重放可核实的单次检查，逐案记录缺口。 |
| [`official-project-coverage`](official-project-coverage.yml) | 读取固定 TS 7.1.1-rc 官方 Program 清单，分片按原输入检查 `compiler`／`conformance` 并核对逐案证据。 |
| [`official-ts71-build`](official-ts71-build.yml) | 用 RC 发布版原生程序重放已有官方单次构建输入，单列诊断、文件效果和缺口。 |
| [`official-ts71-transpile`](official-ts71-transpile.yml) | 校验已留存的 RC 官方转译基线证据，不重跑官方测试或候选。 |
| [`official-js-reference`](official-js-reference.yml) | 从固定 TS 5.9.3／6.0.3 官方运行器取得 `compiler`、`conformance` 和 ProjectRunner 清单，执行并核对官方诊断；不运行候选。 |
| [`Collect official coverage evidence`](official-coverage-evidence.yml) | 默认分支手动收集同一次运行中的旧版官方参考和 RC 回放审计工件。 |
| [`Publish official coverage evidence`](publish-official-coverage.yml) | 核实生产来源和 RC 工件后，从版本化锁保存逐案证据并发布到 Pages；历史 Beta 快照加法保留。 |
| [`smoke`](smoke.yml) | PR 轻量门禁；六档兼容性冒烟仅手动运行。 |
| [`candidate-adapter-smoke`](candidate-adapter-smoke.yml) | 手动检查[已登记候选](../../config/implementations.json)能否通过适配器完成 TS7 冒烟。诊断差异用于观察，不作为兼容性门禁。 |
| [`TS version probes`](version-probes.yml) | 手动校准固定参考版本在 [TS6／TS7 探针](../../config/version-probes/README.md)上的诊断差异。 |
| [`third-party-impl`](third-party.yml) | 手动试跑某个已登记实现；完整官方冒烟且有对应回归记录时执行门禁，否则只出报告。 |
| [`full-compatibility`](full-compatibility.yml) | 手动分片评估所有内置评测候选；可选现场 tsc 作为参考。 |
| [`public-evaluation`](public-evaluation.yml) | 评测一个公开候选与测试集组合，符合保存条件的结果进入公开报告数据分支。 |
| [`Publish public reports to Pages`](publish-public-reports.yml) | 将已保存的公开报告与站点一起部署；不重跑评测。 |
| [`native-suite`](native-suite.yml) | 运行本仓受控 Release 中的检查器二进制；结果不进入公开报告目录。 |

维护时以 YAML 为触发条件和权限的依据；移除或改名之前，先检查调用方、必需状态检查和历史运行。
