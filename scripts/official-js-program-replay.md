# 旧版 TypeScript Program 的诊断阶段校准

这个本地入口用 npm 发行版的 **JavaScript 编译器**重放 5.9.3／6.0.3 的 compiler 用例。不使用 TS7 的诊断收集顺序、枚举或默认库。

- 官方捕捉记录真正的 `getPreEmitDiagnostics` 调用：配置、选项、语法、全局、语义，再按条件取声明诊断；先排序去重，再按需追加建议诊断。记录两个 Program 的创建顺序、post Program 上的 emit、两遍诊断与最终选择。`skipLibCheck && declaration` 或至少 100 个入口时，官方不创建 pre Program。
- `--phases` 需要 `--grep`，最多选 50 个实例，用 Node 在内存中为已构建的 `run.js` 加观察点。不改变诊断或基线比较，基线的本地输出重定向到临时目录。若构建产物的关键函数体无法识别，仅保留普通输入和参考证据，并为诊断阶段标记缺口。
- 测试器按旧版官方运行器的规则翻译 `@` 指令，比如允许 `@composite: true`；这不是命令行参数。枚举和列表用候选本身的选项定义解析，不复制参考编译器已解析的值。`@typeScriptVersion` 作为单独的 Program 测试输入，用于验证弃用诊断，不切换二进制。先在同版本检查设置的传递方式没有改写官方选项，再让候选自己解析。解析错误保留原始诊断，不继续建立 Program。两个 Program 和 emit 共享同一个隔离文件系统及同一个宿主；文件树及官方宿主挂载按哈希验证，不从候选的 npm 包换入默认库文件。
- 有 `tsconfig.json`／`jsconfig.json` 时，额外记录官方配置解析时的原始单元顺序和文件哈希。候选从同一虚拟文件集解析原始配置、选出入口，再由适配器按旧版官方运行器规则施加测试设置。官方保留两个不同的配置文件名：`parseJsonText(data.name, …)` 的 AST 保留测试单元拼写，可能为相对路径；传给 `parseJsonSourceFileConfigFileContent` 的 `configFileName` 另为 `/.src` 基准的绝对路径。配置诊断先按 AST 拼写产生；官方 `CompilerTest` 随后把 `configFile.fileName` 改为该绝对路径，再建立两次 Program。适配器必须保留这两个阶段，不能用绝对文件名重解析 AST，也不能为相对配置伪造一次成功的继承解析。解析得到的配置语法树保留给两次 Program；配置仅在解析阶段可见，不伪装成 Program 文件树中的写入。没有原始解析输入的历史捕捉不用于配置重放。
- 编译阶段的虚拟文件系统按官方大小写规则查找文件，支持虚拟符号链接，不借用真实系统的路径规则。含链接的用例须核对官方虚拟目录中实际出现的链接及其目标；只知道 `@link` 声明不足以判定还原成功。
- 当编译器发现相同包身份，并把一个声明文件重定向到另一份声明的语法树时，记录原路径字节和实际解析目标，不把它们误当作同一文件。诊断位置以实际解析文本为准。
- 逐案核对官方运行清单、基线和两侧的阶段及已读取文件。阶段和输入符合后，交给通用诊断比较器。两侧诊断不必相同才进入比较；emit 输出哈希仅供检查，不计入诊断分数。没有可比较的完整输出流，因此不把这些校准结果标为严格一致。

## 复现小样本

在仓库根目录运行。`inventory` 必须是同一固定 runner 独立生成的执行清单，`ROOT` 不需要重建。

```sh
V=6.0.3
ROOT=/private/tmp/ts-js-runner-source
INVENTORY=/private/tmp/js-replay-work/inventory-$V.json
# 5.9.3 改用 V=5.9.3 和 ROOT=/private/tmp/ts-js-runner-5.9.3-git
PATTERN='Correct errors for .*/(circularGetAccessor|ambientRequireFunction|pathsValidation1|configFileExtendsAsList|pathMappingInheritedBaseUrl|pathMappingWithoutBaseUrl2|tsconfigExtendsPackageJsonExportsWildcard|overshifts|declarationEmitPrivatePromiseLikeInterface|caseInsensitiveFileSystemWithCapsImportTypeDeclarations|sourceMapWithNonCaseSensitiveFileNames|sourceMapWithNonCaseSensitiveFileNamesAndOutDir|symbolLinkDeclarationEmitModuleNamesImportRef)\.ts$'
if [ "$V" = 6.0.3 ]; then
  PATTERN='Correct errors for .*/(circularGetAccessor|ambientRequireFunction|pathsValidation1|configFileExtendsAsList|pathMappingInheritedBaseUrl|pathMappingWithoutBaseUrl2|tsconfigExtendsPackageJsonExportsWildcard|overshifts|declarationEmitPrivatePromiseLikeInterface|constructorWithIncompleteTypeAnnotation|caseInsensitiveFileSystemWithCapsImportTypeDeclarations|sourceMapWithNonCaseSensitiveFileNames|sourceMapWithNonCaseSensitiveFileNamesAndOutDir|symbolLinkDeclarationEmitModuleNamesImportRef)\.ts$'
fi
bun scripts/official-js-program.ts capture "$V" "$ROOT" "out/phases/$V.json" --phases "--grep=$PATTERN"
bun scripts/official-js-candidate-replay.ts --checkout "$ROOT" --inventory "$INVENTORY" \
  --captures "out/phases/$V.json" --out "out/phases/$V-replay" --limit 20
```

`phases.json` 保存选中实例的两侧阶段记录和不比较的原因；`scope.json` 逐案列出官方清单和参考状态，含没有捕捉和筛选未选中的实例。`report.md` 区分比较覆盖和诊断命中率。

固定的 5.9.3 和 6.0.3 发行包均在本地完成 15 条兼容比较，诊断全部匹配。该样本包括配置文件内的 TS5063、数组形式的 `extends`、跨目录继承和从包 `exports` 继承配置。另外各重放了 4 条不区分大小写的用例，其中有 1 条同时包含 2 个跨目录符号链接。无配置的诊断阶段样本：`circularGetAccessor` 的两组配置各取到一条 `TS2502`；`ambientRequireFunction` 两组各确认零诊断；`overshifts` 取到建议诊断；`declarationEmitPrivatePromiseLikeInterface` 没有 pre Program，post 上取到三条 `TS7056`。固定 6.0.3 的 `constructorWithIncompleteTypeAnnotation` 也单独跑通：发布版与官方两遍分别都有 93、94 条诊断，两遍各自比较均匹配。`TS-1` 是运行器附注，保留在原记录里，不当作编译器诊断；`phases.json` 额外列出两遍各自的比较；任何一遍有差异都不能靠短列表判为通过。诊断命中率仍按官方选择的列表统计，不重复计数。

当前无法核实有重复或大小写冲突的配置输入、存在多个候选配置入口、非 ASCII 路径的大小写折叠、UNC 路径、没有实测记录的符号链接、未核实的宿主库入口、无法保真传递的设置、不同的已加载文件集合。参考结果仍保留。该入口不是全量覆盖或 TS7／第三方兼容性结论。

### Windows 虚拟盘符

`A:/`、`B:/` 在虚拟文件系统里是独立根，在 macOS/Linux 上也不改写为宿主目录。盘符不区分大小写，目录和文件名仍服从用例的大小写规则。诊断跨盘时保留绝对虚拟路径。
5.9.3、6.0.3 各实测 25 个相关配置并与官方匹配，其中 23 个此前因盘符路径无法捕捉最终文件树。样本包含跨盘输出、反斜杠三斜线引用、继承与路径映射；不是全量覆盖。

## 按官方清单分片

给捕捉和重放传同一份已执行的官方清单、相同的分片编号，不能再加 `--grep` 或在重放时截断。
每片最多 50 个配置。5.9.3 可分成 280 片，6.0.3 可分成 300 片；这里演示只跑第一片，不触发 GitHub Actions。

```sh
SHARDS=300 # 5.9.3 使用 280
bun scripts/official-js-program.ts capture "$V" "$ROOT" out/shard-1.json \
  --phases "--inventory=$INVENTORY" "--shard=1/$SHARDS"
bun scripts/official-js-candidate-replay.ts --checkout "$ROOT" --inventory "$INVENTORY" \
  --captures out/shard-1.json --out out/shard-1 --shard "1/$SHARDS"
bun scripts/aggregate-official-js-program.ts "$INVENTORY" "$SHARDS" out/coverage.json out/shard-1/scope.json
```

单片 `scope.json` 只记录它负责的 ID。报告首屏列出官方清单大小、本片覆盖和其他分片在本报告之外的实例数。汇总核对清单、官方运行器与候选摘要、每片的精确 ID 和顺序；整片没跑时，为片内每个 ID 记一条缺口，不缩小分母。本地汇总只核对各分片的结果记录；诊断原文及阶段仍在各片的 `phases.json`，该命令不发布公开报告。


同一分片只遍历并核对共享官方库目录一次；单案进程只读取自己实际用到的文件，每次首次读取仍核对字节摘要。所有源码、链接、编译器实例和输出仍逐案隔离，不共享写入状态。

### 本地连续运行和续跑

显式指定这次最多跑几个**新**分片。从第一个缺少结果的分片开始，已完成的分片会核对文件摘要后复用：

```sh
bun scripts/run-official-js-program-shards.ts --checkout "$ROOT" --inventory "$INVENTORY" \
  --out "out/program-$V" --shards "$SHARDS" --count 4
```

每完成一片就更新 `coverage.json`，未执行的官方 ID 仍逐条记为未覆盖。保留原始捕捉、诊断、阶段和错误记录，体积较大的文件无损压缩。同一输出目录只能续跑相同的清单、运行器、候选、测试器提交和运行环境；输出校验失败时停下，不覆写原始证据。运行前要求至少有 5 GiB 可用磁盘空间。若进程被强制终止，先确认 `.batch-lock` 中的 PID 已退出，再清理该锁；不要把残留的 `.working-*` 当成完成的分片。
