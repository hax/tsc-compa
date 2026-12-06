# TS6／TS7 RC 版本差异探针

这里保存 TypeScript 7.1.1-rc 的独立探针清单、源码和诊断指纹。探针源码与
[`config/version-probes`](../version-probes) 的 Beta 样本对应，但上游提交和 `ts7` 指纹单独校准；
修改这里不会改变 Beta 的 expected points、锚点或证据。RC 清单保留四案；Beta 的
`inferred-rest-binding` 在 RC 已与 TS6 一样返回零诊断，不能再作为版本差异探针，因此不在此清单中。

运行 `bun scripts/version-probes.ts --ts7 rc` 校准 TypeScript 6.0.3 与 7.1.1-rc。
默认报告写到 `.cache/version-probes-rc/official`；入库证据位于
`config/evidence/ts71rc/samples/version-probes`。候选仍用 `--candidate <登记名> --bin <可执行文件>`，
单次观察不能用于判断整体兼容性。
