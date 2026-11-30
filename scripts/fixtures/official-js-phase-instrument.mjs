// Inject observation-only taps into the already built CommonJS bundle in RAM.
// Accept only the exact function bodies examined in both pinned runners; any
// other build can still run the normal reference capture without phase proof.
import { createHash } from "node:crypto";
import Module from "node:module";
import { dirname } from "node:path";
import { phaseObserver } from "../../src/official-js-phase-observer.mjs";
import { observeJsCaseVfs } from "./official-js-vfs-observation.mjs";

function replaceOnce(source, from, to) {
  if (!source.includes(from) || source.indexOf(from) !== source.lastIndexOf(from)) throw new Error(`phase hook not unique: ${from}`);
  return source.replace(from, () => to);
}

function patch(source, name, digest, edit) {
  const start = source.indexOf(`\nfunction ${name}(`) + 1;
  const end = source.indexOf("\n}", start) + 2;
  const body = source.slice(start, end).replaceAll("\r\n", "\n");
  if (start === 0 || end <= start || createHash("sha256").update(body).digest("hex") !== digest) {
    throw new Error(`unrecognized pinned runner body: ${name}`);
  }
  return source.slice(0, start) + edit(body) + source.slice(end);
}

function observeConfigParser(source, slot) {
  const start = source.indexOf("      function makeUnitsFromTest(code, fileName, settings = extractCompilerSettings(code)) {");
  const end = source.indexOf("\n      }\n      TestCaseParser2.makeUnitsFromTest", start) + 8;
  const body = source.slice(start, end).replaceAll("\r\n", "\n");
  if (start < 0 || end <= start || createHash("sha256").update(body).digest("hex") !==
      "48a31f3109131c377a1708d6024f67b8d52820b623fa5cb6d698ea4ad1648279") {
    throw new Error("unrecognized pinned runner body: makeUnitsFromTest");
  }
  const anchor = "            tsConfigFileUnitData = data;";
  const tap = `            globalThis.${slot}.configInput(fileName, code, data.name, testUnitData, tsConfig2.fileNames);`;
  return source.slice(0, start) + replaceOnce(body, anchor, `${tap}\n${anchor}`) + source.slice(end);
}

export function loadPhaseRunner(entry, source, scratch) {
  const slot = "__tscCompaObserveJsPhases";
  let phases = { status: "uncovered", reason: "no compilerImpl phase observation" };
  let observer;
  let observing = false;
  const configInputs = new Map();
  let documents, inputObservation;
  const api = {
    localBaseline(file) {
      if (file.split(/[\\/]/).includes("..") || /^[\\/]/.test(file)) throw new Error("invalid local baseline path");
      return `${scratch}/${file}`;
    },
    configInput(fileName, source, configName, units, fileNames) {
      // This parser may run at registration, before an instance's before hook.
      // Store only identifiers and digests; never duplicate the corpus text.
      if (/(^|[\\/])tests[\\/]cases[\\/]/.test(fileName)) {
        configInputs.set(fileName.replaceAll("\\", "/"), { sourceSha256: createHash("sha256").update(source).digest("hex"),
          configName, units: units.map(({ name, content }) => ({ name, sha256: createHash("sha256").update(content).digest("hex") })),
          fileNames: [...fileNames] });
      }
    },
    begin(files) {
      documents = files;
      inputObservation = undefined;
      observing = true;
      phases = { status: "uncovered", reason: "compilerImpl did not finish a Program" };
    },
    inputs(host) {
      if (!observing || inputObservation !== undefined) return;
      try { inputObservation = observeJsCaseVfs(globalThis.ts, host.vfs, documents); }
      catch (error) { inputObservation = { error: error.message }; }
    },
    take() { observing = false; return phases; },
    call(method, ...args) {
      if (observing) try {
        if (method === "start") observer = phaseObserver(globalThis.ts);
        const result = observer[method](...args);
        if (method === "finish") { phases = result; observing = false; }
      } catch (error) {
        phases = { status: "uncovered", reason: `phase observation failed: ${error.message}` };
        observing = false;
      }
      // The observer never feeds a different value back into the compiler.
      if (method === "group") return args[2];
      if (method === "sorted") return args[1];
    },
  };
  const tap = (method, args) => `globalThis.${slot}.call(${JSON.stringify(method)}, ${args})`;
  // The official baseline equality check remains untouched. Only its local
  // output/deletion goes to scratch; even a failing baseline cannot touch pins.
  let code = replaceOnce(source, "function writeComparison(expected, actual, relativeFileName, actualFileName, opts) {",
    `function writeComparison(expected, actual, relativeFileName, actualFileName, opts) {\n` +
    `  actualFileName = globalThis.${slot}.localBaseline(relativeFileName);`);
  let unavailable;
  try {
    let patched = patch(code, "getPreEmitDiagnostics", "96fc5610a23990a92cd3af283edd9e41d69befc42dedda09b85dbbf68795dc6e", (body) => {
      for (const [name, call] of [
        ["config", "getConfigFileParsingDiagnostics()"], ["options", "getOptionsDiagnostics(cancellationToken)"],
        ["syntactic", "getSyntacticDiagnostics(sourceFile2, cancellationToken)"], ["global", "getGlobalDiagnostics(cancellationToken)"],
        ["semantic", "getSemanticDiagnostics(sourceFile2, cancellationToken)"], ["declaration", "getDeclarationDiagnostics(sourceFile2, cancellationToken)"],
      ]) body = replaceOnce(body, `program.${call}`, tap("group", `program, ${JSON.stringify(name)}, program.${call}`));
      return replaceOnce(body, "return sortAndDeduplicateDiagnostics(diagnostics || emptyArray);",
        `return ${tap("sorted", "program, sortAndDeduplicateDiagnostics(diagnostics || emptyArray)")};`);
    });
    patched = patch(patched, "compileFiles", "69d519f7b2a599f80df1a52d730a816919c33e02398a5121c8a489271a5367d7", (body) => {
      const before = (line, hook) => { body = replaceOnce(body, line, `${hook};\n  ${line}`); };
      before("const skipErrorComparison =", `globalThis.${slot}.inputs(host); ${tap("start", "!!captureSuggestions")}`);
      before("let preErrors =", tap("program", '"pre", preProgram, host'));
      before("const program = createProgram", `if (preProgram) ${tap("end", "preProgram, preErrors")}`);
      before("const emitResult =", tap("program", '"post", program, host'));
      before("let postErrors =", tap("emit", "program, emitResult, host.outputs"));
      before("const longerErrors =", tap("end", "program, postErrors"));
      before("return new CompilationResult(host, compilerOptions, program, emitResult, errors);", tap("finish", "preErrors, postErrors, errors"));
      return body;
    });
    code = patched;
    try { code = observeConfigParser(code, slot); } catch { /* older observations still have phase evidence */ }
  } catch (error) { unavailable = error.message; }
  globalThis[slot] = api;
  const mod = new Module(entry);
  mod.filename = entry;
  mod.paths = Module._nodeModulePaths(dirname(entry));
  mod._compile(code, entry);
  return { harness: mod.exports, configInput: (fileName) => configInputs.get(fileName), begin: (files) => api.begin(files), inputObservation: () => inputObservation, take: () => {
    const observation = api.take();
    return unavailable === undefined ? observation : { status: "uncovered", reason: unavailable };
  } };
}
