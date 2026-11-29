# 固定 TS 7.1 CLI Watch 调用清单

`official-ts71-watch-invocations.jsonl` 来自 `3e9236361fa97a9e6c685f4833ac457ae2d8c50a` 的独立官方 CLI `tscInput.run` 枚举；只包含其 42 个 `tscWatch` 和 65 个 `tsbuildWatch` 记录。它固定了分母，不能用筛选后的观测或帮助文档替代。可用 `official-cli-inventory.ts` 生成该提交的完整清单，再只取 `kind == "watch"` 的 `id,baseline,scenario,baselineId,cwd,args,edits,envKeys,outputIsTTY,ignoreCase,windowsStyleRoot` 字段，按 `id` 排序。核对所有结果路径确实存在于固定提交的参考基线后，才可更新。
