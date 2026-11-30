# 旧版 TypeScript Program 的诊断阶段校准

这个本地入口用 npm 发行版的 **JavaScript 编译器**重放 5.9.3／6.0.3 的 compiler 用例。不使用 TS7 的诊断收集顺序、枚举或默认库。

- 官方捕捉记录真正的 `getPreEmitDiagnostics` 调用：配置、选项、语法、全局、语义，再按条件取声明诊断；先排序去重，再按需追加建议诊断。记录两个 Program 的创建顺序、post Program 上的 emit、两遍诊断与最终选择。`skipLibCheck && declaration` 或至少 100 个入口时，官方不创建 pre Program。
- `--phases` 需要 `--grep`，最多选 50 个实例，用 Node 在内存中为已构建的 `run.js` 加观察点。不改变诊断或基线比较，基线的本地输出重定向到临时目录。若构建产物的关键函数体无法识别，仅保留普通输入和参考证据，并为诊断阶段标记缺口。
- 候选解析测试设置，不接收参考编译器解析出来的选项。先在同版本检查设置的传递方式没有改写官方选项，再让候选自己解析。解析错误保留原始诊断，不继续建立 Program。两个 Program 和 emit 共享同一个隔离文件系统及同一个宿主；文件树及官方宿主挂载按哈希验证，不从候选的 npm 包换入默认库文件。
- 逐案核对官方运行清单、基线和两侧的阶段及已读取文件。阶段和输入符合后，交给通用诊断比较器。两侧诊断不必相同才进入比较；emit 输出哈希仅供检查，不计入诊断分数。没有可比较的完整输出流，因此不把这些校准结果标为严格一致。

## 复现小样本

在仓库根目录运行。`inventory` 必须是同一固定 runner 独立生成的执行清单，`ROOT` 不需要重建。

```sh
V=6.0.3
ROOT=/private/tmp/ts-js-runner-source
INVENTORY=/private/tmp/js-replay-work/inventory-$V.json
# 5.9.3 改用 V=5.9.3 和 ROOT=/private/tmp/ts-js-runner-5.9.3-git
PATTERN='Correct errors for .*/(circularGetAccessor|ambientRequireFunction|pathsValidation1|overshifts|declarationEmitPrivatePromiseLikeInterface)\.ts$'
if [ "$V" = 6.0.3 ]; then
  PATTERN='Correct errors for .*/(circularGetAccessor|ambientRequireFunction|pathsValidation1|overshifts|declarationEmitPrivatePromiseLikeInterface|constructorWithIncompleteTypeAnnotation)\.ts$'
fi
bun scripts/official-js-program.ts capture "$V" "$ROOT" "out/phases/$V.json" --phases "--grep=$PATTERN"
bun scripts/official-js-candidate-replay.ts --checkout "$ROOT" --inventory "$INVENTORY" \
  --captures "out/phases/$V.json" --out "out/phases/$V-replay" --limit 8
```

`phases.json` 保存选中实例的两侧阶段记录和不比较的原因；`scope.json` 逐案列出官方清单和参考状态，含没有捕捉和筛选未选中的实例。`report.md` 区分比较覆盖和诊断命中率。

本地校准的共同样本：`circularGetAccessor` 的两组配置各取到一条 `TS2502`；`ambientRequireFunction` 两组各确认零诊断；`overshifts` 取到建议诊断；`declarationEmitPrivatePromiseLikeInterface` 没有 pre Program，post 上取到三条 `TS7056`。固定 6.0.3 还捕捉 `constructorWithIncompleteTypeAnnotation` 的 `93 → 94` 选择分支及原始 `TS-1` 附注，不按普通诊断评分。

当前不比较含原始项目配置的用例（如 `pathsValidation1`）、大小写折叠和符号链接、显式宿主库入口、无法保真传递的设置、不同的已加载文件集合，以及 `TS-1` 分支。参考结果仍保留。该入口不是全量覆盖或 TS7／第三方兼容性结论。
