# 测试样本

这里保存测试直接读取的小型固定输入。[`tsz-extended-diagnostics.txt`](tsz-extended-diagnostics.txt)
供 [`tsc-cli.test.ts`](../tsc-cli.test.ts) 验证如何区分统计输出与诊断，不是兼容性评测结果。

[`batch-options-worker.ts`](batch-options-worker.ts) 是批量协议的合成进程，供
[`batch-options-contract.test.ts`](../batch-options-contract.test.ts) 测试；协商接入时可复用[验收用例](batch-options-acceptance.md)。

[`official-nodeNextPackageSelfNameWithOutDir.txt`](official-nodeNextPackageSelfNameWithOutDir.txt)
逐字节取自固定提交 `3e9236361fa97a9e6c685f4833ac457ae2d8c50a` 的
`tsc/testdata/tests/cases/compiler/nodeNextPackageSelfNameWithOutDir.ts`，供
[`case-model.test.ts`](../case-model.test.ts) 校准官方文件树、cwd 和 files 入口。

[`official-nodeNextPackageSelfNameWithOutDirDeclDirComposite.txt`](official-nodeNextPackageSelfNameWithOutDirDeclDirComposite.ts)
同样取自该提交的 `compiler/nodeNextPackageSelfNameWithOutDirDeclDirComposite.ts`，
覆盖原始 `tsconfig.json`、`package.json` 和 `index.ts` 的 project 输入形态。

[`official-missingArgument1.txt`](official-missingArgument1.txt) 和
[`official-interfaceNaming1.txt`](official-interfaceNaming1.txt) 取自同一固定提交的两个 compiler 用例，
供 [`project-async.test.ts`](../project-async.test.ts) 核对真实 SDK 的 Program 两遍收集：有语法错误时仍保留语义诊断。

[`official-cli-composite.json`](official-cli-composite.json) 是固定提交
`tsc/internal/execute/tsctests/tsc_test.go::TestTscComposite` 中「when setting composite false on
command line」一例的显式转录，供 [`official-cli-fixture.test.ts`](../official-cli-fixture.test.ts)
校准真实 CLI 调用。它记录原始用例字段、`cwd`、argv、官方基线的单条诊断与摘要；它是单例校准，
不是官方 CLI 全套清单，也不代表尚不存在的运行器枚举接口。

[`official-cli-inventory.sample.json`](official-cli-inventory.sample.json) 是真实 Go runner
探针输出的三条代表性记录（编辑型 check、build、普通 one-shot check），每条以 Go 子测试名
为 invocation ID、另带 `baselineId`，供
[`official-cli-inventory.test.ts`](../official-cli-inventory.test.ts) 校验证据 schema、
分类和汇总；它不是全量清单，也不替换生成的 `.cache` 产物。

[`official-cli-batch1/batch1.json`](official-cli-batch1/batch1.json) 是固定 TS7 官方 runner 捕获并经真实 CLI
复现的首批 17 个干净 one-shot 用例：只含执行前 VFS、实际 cwd、原 argv 和官方输出/状态，不含 build、watch、
编辑回放或生成文件。`id` 保留 Go 子测试名，`baselineId` 仅作关联；供
[`official-cli-batch1.test.ts`](../official-cli-batch1.test.ts) 验证可复用输入。它不是官方 CLI 全套清单；
其余 123 个捕获候选仍按策略标为未覆盖。

[`official-cli-diagnostics.json`](official-cli-diagnostics.json) 是固定 TS7 官方 runner 捕获的 6 条纯文本诊断
one-shot 用例，覆盖配置解析和项目引用；每条都保存执行前文件树、原 argv、实际 stdout 与结构化诊断。
供 [`official-cli-diagnostics.test.ts`](../official-cli-diagnostics.test.ts) 用真实 CLI 逐字复现并走项目比较。
ANSI/pretty、help、build/watch、编辑回放和捕获缺失的用例不在此文件中，仍逐案列为未覆盖。
`TSC_OFFICIAL_CLI_CAPTURE` 指向未提交的 capture 时，[`official-cli-dispositions.test.ts`](../official-cli-dispositions.test.ts)
会核对全部 550 条 invocation 的逐案去向；否则该环境依赖测试跳过。

新增或修改样本时注明读取它的测试及要覆盖的行为，只保留测试所需的内容。
上游测试集、临时输出和完整运行报告不放在这里。
