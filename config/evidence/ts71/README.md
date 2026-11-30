# TS 7.1.0-beta 官方测试清单与参考记录

这些压缩文件固定的是 **已有官方运行器观察**，不是 TypeScript 发布包的一部分，也不是新运行结果。
原始 Actions 运行 ID、Artifact ID、ZIP 摘要和解压后的原文件摘要见
[`official-ts71-reference.json`](../../official-ts71-reference.json)。将原文件压缩入库是为了不依赖 Actions 的工件保留期；不会重新构建 Go。

- `program.json.gz`：官方 `compiler`／`conformance` 清单及运行器参考记录。与纯编译器发布版分开。
- `cli.json.gz`：单次检查、构建与 watch 官方调用清单。导入单次检查时舍弃原生产者无法证明的构建 Program 记录，不删除用例。
- `build.json.gz`：含构建输入、结果和部分官方环境记录。原记录中有一个 ID 的空 Program 缺少解释；导入时舍弃该 ID 的环境记录，保留它的用例。
- `transpile.json.gz`：已有的 41 条官方输出基线核对，未执行候选。
- `watch-exact-phases.json.gz`：历史 Watch／BuildWatch 的 107 条官方模拟调用、399 个阶段；只读参考，未执行候选。原始 JSON SHA-256 与压缩 SHA-256 见 `config/official-ts71-watch-reference.json`。

[`reuse-official-ts71-reference.ts`](../../../scripts/reuse-official-ts71-reference.ts) 先校验原始字节，再做结构验证和必要的安全投影，并输出逐案舍弃记录与摘要。更新版本时，必须重新独立核对证据来源和范围；缺证据的用例按缺口记账。

`fourslash-*.gz` 固定的是本地历史官方 FourSlash 运行的三份原始记录：Go 注册清单、Go 执行事件及官方客户端的文档诊断请求／响应。来源与原始摘要见 [`official-ts71-fourslash-reference.json`](../../official-ts71-fourslash-reference.json)。[校验入口](../../../scripts/official-ts71-fourslash.ts) 重新从原始记录对账，不使用旧汇总、不启动 Go，不把任何参考结果算作候选覆盖。
