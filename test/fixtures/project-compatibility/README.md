# 项目级校准用例

`calibration.json` 是项目输入适配器的五个小型探针，不计入官方用例总数。参考结果用固定的 TypeScript
7.1.0-beta CLI 核实：按各案的 `cwd` 和 `invocation` 执行，同时对项目调用加 `--pretty false` 以便采集诊断。

这五案覆盖省略与显式设置 `strict`、真实命令行覆盖、原始项目的 `extends` 和 `include`、包解析和符号链接，
以及配置和源码诊断同时存在时不会丢失。async API 无法执行真实命令行覆盖；该探针应记为该入口未覆盖。
