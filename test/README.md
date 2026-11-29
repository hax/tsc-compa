# 自动化测试

在仓库根目录运行 `bun install --frozen-lockfile` 和 `bun test ./test`，也可单跑某个测试文件。

- [`baseline-pins.test.ts`](baseline-pins.test.ts) 核对官方测试集引用与已安装的参考编译器；[`case.test.ts`](case.test.ts) 和 [`comparison.test.ts`](comparison.test.ts) 覆盖用例与诊断比较规则。
- [`run-gate.test.ts`](run-gate.test.ts)、[`report.test.ts`](report.test.ts) 等覆盖门禁和报告；[`public-evaluation.test.ts`](public-evaluation.test.ts) 与 [`site-catalog.test.js`](site-catalog.test.js) 覆盖公开评测与站点目录。
- [`official-js-inventory.test.ts`](official-js-inventory.test.ts) 校验 TS 5.9.3 / 6.0.3 官方 JS runner 清单的注册标签、配置设置、计数与“缺基线不等于零错误”的语义；[`official-js-execution.test.ts`](official-js-execution.test.ts) 校验执行证据必须与清单逐实例对齐、基线比较失败不能成为证据；[`official-js-runner-registration.test.ts`](official-js-runner-registration.test.ts) 校验官方 suite 标题解析和参考诊断计数口径。固定版本的清单摘要见 [样本说明](fixtures/README.official-js-inventory.md)。
- [`program-phase-evidence.test.ts`](program-phase-evidence.test.ts) 校验 SDK 诊断组的摘要、数量、索引、去重、阶段选择和最终输出，包含真实 TS7 执行及最终诊断替换的回归；[`official-project-aggregate.test.ts`](official-project-aggregate.test.ts) 核验这些证据在分片聚合中的接线。
- 本地小型输入放在[测试样本目录](fixtures/README.md)或测试代码内；上游测试集由[工作流](../.github/workflows/README.md)按固定引用另行检出，不复制到这里。

修改行为时，在对应测试中增加能复现的断言，既检查正常结果，也检查失败与跳过是否被正确区分。
