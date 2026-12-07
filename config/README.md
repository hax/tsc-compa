# 测试配置与用例列表

这里保存运行器和 CI 共同使用的测试输入，不存放上游 TypeScript 测试集或生成的报告。

- [`baselines.json`](baselines.json)：参考 tsc、测试集引用、基础选项、默认用例列表和等价诊断码。TS7 当前默认 `7.1.1-rc`／`7.1.1-rc-official`；`7.1.0-beta*` 使用独立的 `typescript-7-1-beta` 后端，保留给 curated-v1、fixed-120 和历史验证。
- [`implementations.json`](implementations.json)：供脚本读取的第三方检查器登记，包括版本、获取方式、适配器和参数。各候选的评测范围和实测记录见[候选检查器一览](../docs/CHECKERS.md)。
- 用例列表：5.9 [冒烟](smoke-cases-5.9.json)、strada [冒烟](smoke-cases.json)及[官方结果子集](official-baseline-cases.json)、TS7 [官方冒烟](smoke-cases-ts71-official.json)及[固定诊断样本](official-baseline-cases-ts71.json)。[位置差异用例](anchor-cases.json)单独保存。
- [回归记录](ratchet/README.md)按检查器与参考配置分别维护；[`ratchet-ts71-official.tsv`](ratchet-ts71-official.tsv) 是 Beta 历史官方冒烟记录，历史使用入口为 [`package.json`](../package.json) 的 `smoke:7.1-beta-official`。当前 RC `smoke` 档设置 `ratchet: ""`，不读取该 Beta 文件。
- [兼容性差异样本 v1（草案）](curated-difference-v1/README.md)：从固定 Actions 明细重建本地样本；不替换固定 120 例。
- [版本差异探针](version-probes/README.md)保留 Beta 历史校准；[RC 探针](version-probes-rc/README.md)是当前默认，独立于冒烟和全量评测。
- [`evidence/ts71rc/publication`](evidence/ts71rc/publication/index.json)保存已核实的 RC 公开快照与逐案证据。CI 回放工件用于审计，公开快照由这些版本化锁重建并保持 `producer=null`；不得把 Beta 工件或 ratchet 改名成 RC。

更新版本或测试集引用时，连同用例路径、获取方式和对应回归记录一起核对，再运行相关检查。
