# TS 5.9.3／6.0.3：普通 FourSlash 诊断与编辑对照

固定语料的 `squiggleIllegalInterfaceExtension.ts` 分别在两个版本的官方普通 FourSlash 运行器中通过。保留原测试文件，以及每版运行器观察到的四次诊断请求、源码、选项、文件系统规则、实际加载的文件和诊断。

```sh
bun scripts/official-js-fourslash-replay.ts /tmp/js-fourslash-report.json
```

重放只使用锁定的 npm 发布版。虚拟宿主保留原来的路径和大小写规则；库文件只有与官方运行观察的摘要相等才能交付。5.9.3 的默认 `lib.d.ts` 路径使用官方当时交付的 `lib.es5.d.ts` 内容，6.0.3 则使用原虚拟路径下的 ES2025 库。检查两侧实际加载文件的顺序、路径与字节摘要，以及全部四次诊断的字段。重放不执行用例里的测试脚本，也不需要 Go 或 Actions。

第二条 `unreachableStatementNodeReuse.ts` 在同一个语言服务实例中重放两次诊断请求、中间的一次空编辑和一次空格插入，保留实际脚本版本 `1 → 2 → 3`。检查器实际读取了版本 1 到 3 的增量变更范围；两版均在编辑前报 TS2304，编辑后不报诊断。每次请求都核对实际加载的文件。

如果需要重新取证，使用两个固定 TypeScript 检出中已构建的官方 `built/local/run.js`：

```sh
node scripts/fixtures/capture-js-fourslash-reference.cjs \
  /path/to/clean/pinned/typescript config/evidence/js-fourslash/mocha.config.json /tmp/official-fourslash.json
```

加 `--edit` 可取证第二条用例。

取证脚本只对经过校验的固定运行器在内存中加观察点，原测试体及其断言不变。候选侧重放的是观察到的诊断请求，不宣称重放整个测试驱动器。尚未核实普通 FourSlash 的类型诊断分母，也未重放 Server、复杂编辑、补全或重命名；报告标记覆盖不完整。

## 两版官方登记清单

`*-registration.json.gz` 是固定检出的官方 `run.js` 向自身的 Mocha 注册的测试树，捕获时没有启动 Mocha 执行。普通、Server、生成式三类分开取证，原始记录包含官方提交、运行器摘要和源文件摘要。

| 版本 | 普通测试体 | Server 测试体 | 独立 Server 日志测试 | 生成式（固定检出中登记） |
| --- | ---: | ---: | ---: | ---: |
| TS 5.9.3 | 6,300 | 243 | 243 | 0 |
| TS 6.0.3 | 6,322 | 244 | 244 | 0 |

清单保留每个实际测试的 ID。普通类的 `fourslash.ts` 只是类型声明，未登记测试，不计入。登记总数包含补全等编辑器功能，不能当作类型诊断分母；上面已经重放的两个用例另有各自的执行证据，不用登记记录推断通过。

```sh
bun scripts/official-js-fourslash-inventory.ts /tmp/js-fourslash-inventory.json
# 用固定检出中已构建的官方 JS 运行器重新登记一类，不执行测试：
node scripts/fixtures/capture-js-fourslash-registration.cjs /path/to/clean/pinned/typescript fourslash /tmp/js-fourslash-raw.json
```

第二条命令也接受 `fourslash-server` 或 `fourslash-generated`。报告只对账这些固定运行器的注册；要确定类型检查范围，仍需逐例核对实际断言。

`local-diagnostic-replay.json.gz` 固定 `b037fb5` 的两版发布包本地对照报告。Pages 将它与两版官方登记、TS 7.1 历史官方参考分别发布，不在部署时启动编译器。
