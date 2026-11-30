# TS 5.9.3／6.0.3：首条普通 FourSlash 诊断对照

固定语料的 `squiggleIllegalInterfaceExtension.ts` 分别在两个版本的官方普通 FourSlash 运行器中通过。保留原测试文件，以及每版运行器观察到的四次诊断请求、源码、选项、文件系统规则、实际加载的文件和诊断。

```sh
bun scripts/official-js-fourslash-replay.ts /tmp/js-fourslash-report.json
```

重放只使用锁定的 npm 发布版。虚拟宿主保留原来的路径和大小写规则；库文件只有与官方运行观察的摘要相等才能交付。5.9.3 的默认 `lib.d.ts` 路径使用官方当时交付的 `lib.es5.d.ts` 内容，6.0.3 则使用原虚拟路径下的 ES2025 库。检查两侧实际加载文件的顺序、路径与字节摘要，以及全部四次诊断的字段。这里没有编辑，不运行候选提供的脚本，不用 Go，不运行 Actions。

如果需要重新取证，使用两个固定 TypeScript 检出中已构建的官方 `built/local/run.js`：

```sh
node scripts/fixtures/capture-js-fourslash-reference.cjs \
  /path/to/clean/pinned/typescript config/evidence/js-fourslash/mocha.config.json /tmp/official-fourslash.json
```

取证脚本只对经过校验的固定运行器在内存中加观察点，原测试体及其断言不变。候选侧重放的是观察到的诊断请求，不宣称重放整个测试驱动器。尚未核实普通 FourSlash 的类型诊断分母，也未重放 Server、编辑、补全或重命名；报告标记覆盖不完整。
