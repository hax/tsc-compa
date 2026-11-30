// Observe the hash-pinned bundle with V8 conditional breakpoints. No bundle
// rewriting, second compilation, or replacement of compiler/diagnostic logic.
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector';
import { createRequire } from 'node:module';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { authorityOf, bytesOf, caseBytes, check, configBytes, decode, expectedIds, pins, projectLocation,
  projectTree, registration, same, testsMount, verifyCapture } from '../official-js-project-capture-schema.mjs';

const [mode, version, rootArg, outputArg, ...selection] = process.argv.slice(2);
check(['capture', 'verify'].includes(mode) && rootArg && outputArg && (selection.length === 0 ||
  (mode === 'capture' && selection.length === 2 && selection[0] === '--grep')), 'Usage: node official-js-project-capture.mjs capture|verify <version> <checkout> <output.json> [--grep <regex>]');
const root = realpathSync(rootArg);
const output = resolve(outputArg);
check(output !== root && !output.startsWith(root + sep) && !realpathSync(resolve(output, '..')).startsWith(root + sep) &&
  realpathSync(resolve(output, '..')) !== root, 'Evidence must be written outside the runner checkout');
const authority = authorityOf(root, version);
const ids = expectedIds(root, pins[version][2]);
const expected = mode === 'verify' ? verifyCapture(JSON.parse(readFileSync(output, 'utf8')), { authority, ids }) : null;
const pattern = mode === 'verify' ? expected.selection : selection[1] ?? null;
const grep = pattern === null ? null : new RegExp(pattern);
const entry = join(root, 'built/local/run.js');
const require = createRequire(entry);
const Mocha = require('mocha');
const mocha = new Mocha({ reporter: Mocha.reporters.Base, timeout: 120_000 });
const scratch = mkdtempSync(join(tmpdir(), 'tsc-js-project-capture-'));
const session = new Session();
const symbol = 'tsc-compa.project-capture';
const sourceLines = readFileSync(entry, 'utf8').split('\n');
const breakpointIds = [];
const mounts = new WeakMap();
const cases = new Map();
const states = new Map();
let active, runningDiagnostic;
const errorText = error => String(error?.message ?? error);
const jsonOptions = options => JSON.parse(JSON.stringify({ ...options, configFile: undefined }));
const diagnosticOf = d => ({ file: d.file?.fileName ?? null, start: d.start ?? null, length: d.length ?? null,
  code: d.code, category: d.category, message: globalThis.ts.flattenDiagnosticMessageText(d.messageText, '\n'),
  related: (d.relatedInformation ?? []).map(diagnosticOf) });
const observer = {
  registered(path, text) { cases.set(path, text); return false; },
  mount(vfs, source, target) {
    if (target === testsMount) mounts.set(vfs, { source, target });
    return false;
  },
  options(options, moduleKind, vfs) {
    if (active) Object.assign(active, { harnessCompilerOptions: jsonOptions(options), moduleKind, projectVfs: vfs });
    return false;
  },
  config(requested, result) {
    if (active) active.config = { requested, text: result.text };
    return false;
  },
  program(program, options, host) {
    if (!active || active.captured || active.inputError) return false;
    try {
      const { row } = active;
      const raw = caseBytes(root, row.source);
      const text = decode(raw);
      check(cases.get(`tests/cases/${row.source}`) === text, 'Case bytes do not match the text read during official registration');
      const testCase = JSON.parse(text);
      const { projectRoot } = testCase;
      const { hostRoot, cwd } = projectLocation(root, projectRoot);
      const vfs = host.sys.vfs;
      // System shadows the readonly configuration VFS. Require the compiler
      // VFS to inherit from that exact mounted object, not an unrelated mount
      // observed earlier. projectTree below also checks listings and bytes
      // through the compiler's own shadow, where overrides would be visible.
      const projectVfs = active.projectVfs;
      const mount = mounts.get(projectVfs);
      let ancestor = vfs;
      while (ancestor && ancestor !== projectVfs) ancestor = ancestor.shadowRoot;
      check(ancestor && same(mount, { source: join(root, 'tests'), target: testsMount }),
        'Compiler VFS did not inherit the observed ProjectRunner tests mount');
      const mounted = projectVfs.statSync(testsMount);
      const effectiveMount = vfs.statSync(testsMount);
      check(Number.isInteger(mounted.dev) && Number.isInteger(mounted.ino) &&
        mounted.dev === effectiveMount.dev && mounted.ino === effectiveMount.ino &&
        host.getCurrentDirectory() === cwd && vfs.cwd() === cwd, 'Compiler VFS mount identity or cwd did not match');
      const config = active.config ? configBytes(root, cwd, active.config.requested) : null;
      check(config === null || decode(Buffer.from(config.base64, 'base64')) === active.config.text, 'Config bytes do not match the original config read by ProjectRunner');
      const roots = program.getRootFileNames();
      check(Array.isArray(roots) && active.harnessCompilerOptions, 'Missing actual compile arguments');
      check(config || same(roots, testCase.inputFiles), 'No primary config read or matching explicit inputFiles were observed');
      const sources = program.getSourceFiles().map(file => ({ file: file.fileName, sha256: bytesOf(Buffer.from(file.text)).sha256 }));
      active.captured = { caseJson: bytesOf(raw), caseOptions: testCase, projectRoot, cwd, mount,
        caseSensitive: !vfs.ignoreCase, tree: projectTree(root, hostRoot, cwd, vfs), sources,
        defaultLibrary: host.getDefaultLibFileName(options),
        invocation: { operation: config ? 'project' : 'inputFiles', config, roots: [...roots], moduleKind: active.moduleKind,
          harnessCompilerOptions: active.harnessCompilerOptions, effectiveCompilerOptions: jsonOptions(options) } };
    } catch (error) { active.inputError = errorText(error); }
    return false;
  },
  compared(name) {
    if (runningDiagnostic && name.endsWith('.errors.txt')) {
      runningDiagnostic.baselineCompared = true;
      runningDiagnostic.baselinePath = name;
    }
    return false;
  },
  diagnostics(items) {
    if (runningDiagnostic) {
      runningDiagnostic.diagnostics = items.length;
      runningDiagnostic.items = items.map(diagnosticOf);
    }
    return false;
  },
};
// Inspector callbacks are synchronous for same-thread sessions. Breakpoints
// have false conditions, so execution never pauses. Bind by exact source line
// in the pinned bundle, and fail closed if a binding is absent.
function post(command, params) {
  let result, failure;
  session.post(command, params, (err, response) => { failure = err; result = response; });
  if (failure) throw failure;
  check(result, `Inspector did not answer ${command}`);
  return result;
}
function bind(predicate, expression) {
  const lineNumber = sourceLines.findIndex(predicate);
  check(lineNumber >= 0 && sourceLines.findIndex((line, n) => n > lineNumber && predicate(line, n)) < 0, `Ambiguous probe point ${expression}`);
  // Install before loading and verify resolution once the bundle loads.
  const { breakpointId } = post('Debugger.setBreakpointByUrl', { lineNumber, urlRegex: '/built/local/run\\.js$',
    condition: `globalThis[Symbol.for(${JSON.stringify(symbol)})].${expression}` });
  breakpointIds.push(breakpointId);
}
try {
  const config = join(scratch, 'config.json');
  writeFileSync(config, JSON.stringify({ light: true, runners: ['project'], runUnitTests: false }));
  globalThis[Symbol.for(symbol)] = observer;
  session.connect();
  post('Debugger.enable');
  const resolved = new Set();
  session.on('Debugger.breakpointResolved', ({ params }) => resolved.add(params.breakpointId));
  const projectClass = sourceLines.findIndex(line => line.includes('ProjectTestCase = class {'));
  bind((line, n) => n > projectClass && line.includes('testCase = JSON.parse(testFileText)'), 'registered(testCaseFileName, testFileText)');
  bind((_, n) => sourceLines[n - 1]?.includes('mountSync(source, target, resolver) {'), 'mount(this, source, target)');
  bind((line, n) => n > projectClass && line.includes('this.sys = new System'), 'options(this.compilerOptions, moduleKind, vfs2)');
  bind((line, n) => n > projectClass && line.includes('configFileSourceFiles.push(result);'), 'config(configFileName, result)');
  bind((_, n) => n > projectClass && sourceLines[n - 1]?.includes('verifyDiagnostics() {'), 'diagnostics(this.compilerResult.errors)');
  bind(line => line.includes('if (expected !== encodedActual) {'), 'compared(relativeFileName)');
  // Read back the ordered roots of the actual Program without invoking the
  // runner's inputFiles callback a second time.
  bind((_, n) => n > projectClass && sourceLines[n - 1]?.includes('const program = createProgram(getInputFiles()'),
    'program(program, compilerOptions, compilerHost)');
  mocha.suite.emit('pre-require', globalThis, entry, mocha);
  process.chdir(root);
  process.argv = [process.execPath, entry, `--config=${config}`];
  const Harness = require(entry);
  check(breakpointIds.every(id => resolved.has(id)), 'A runner probe point did not resolve');
  check(mocha.suite.suites.length === 1, 'Unexpected official runner suite count');
  const [parsed] = mocha.suite.suites;
  check(parsed.title === 'projects tests' && parsed.tests.length === 0, 'Unexpected official ProjectRunner suite');
  check(parsed.suites.length === ids.size && cases.size * 2 === ids.size, `Official registration count did not reconcile: ${parsed.suites.length} suites, ${cases.size} reads`);
  const tests = new Set();
  for (const suite of parsed.suites) {
    const row = registration(suite.title, suite.tests.map(test => test.title));
    check(ids.has(row.id) && !states.has(row.id) && suite.suites.length === 0 && suite._beforeAll.length === 1, `Unexpected suite ${row.id}`);
    const state = { row };
    states.set(row.id, state);
    if (grep && !grep.test(row.diagnostic)) {
      row.gap = { stage: 'selection', reason: 'Not selected by --grep' };
      continue;
    }
    const hook = suite._beforeAll[0];
    const originalHook = hook.fn;
    hook.fn = function () {
      active = state;
      try { return originalHook.call(this); }
      catch (error) { state.setupError = errorText(error); throw error; }
      finally { active = null; }
    };
    const test = suite.tests.find(item => item.fullTitle() === row.diagnostic);
    check(test, `Missing diagnostic test: ${row.id}`);
    tests.add(row.diagnostic);
    const originalTest = test.fn;
    test.fn = function () {
      runningDiagnostic = state;
      try { return originalTest.call(this); }
      finally { runningDiagnostic = null; }
    };
    state.test = test;
  }
  // Only redirect writable local baseline artifacts. The runner's reference
  // reads, comparison, errors and VFS mounts remain pointed at the checkout.
  const local = join(root, 'tests/baselines/local');
  const redirect = path => {
    const absolute = resolve(path);
    if (absolute === local || absolute.startsWith(local + sep)) return join(scratch, 'local', absolute.slice(local.length));
    return path;
  };
  for (const method of ['fileExists', 'directoryExists', 'writeFile', 'createDirectory', 'deleteFile']) {
    const original = Harness.IO[method];
    Harness.IO[method] = function (path, ...args) {
      const target = redirect(path);
      if (['writeFile', 'createDirectory', 'deleteFile'].includes(method)) check(target !== path, `Refused runner write outside local baselines: ${path}`);
      return original.call(this, target, ...args);
    };
  }
  const selected = new Map([...states.values()].filter(state => state.test).map(state => [state.test, state]));
  // Exact title match, independent of diagnostic substrings in the scenario.
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  mocha.grep(tests.size ? new RegExp(`^(?:${[...tests].map(escape).join('|')})$`) : /(?!)/);
  await new Promise(done => {
    const runner = mocha.run(done);
    runner.on('pass', test => { const state = selected.get(test); if (state) state.mocha = 'pass'; });
    runner.on('fail', (test, error) => {
      const state = selected.get(test);
      if (state) Object.assign(state, { mocha: 'fail', reason: errorText(error) });
    });
  });
  const records = [...states.values()].map(state => {
    const { row } = state;
    if (row.gap) return row;
    if (state.setupError) return { ...row, gap: { stage: 'setup', reason: state.setupError } };
    if (state.inputError || !state.captured) return { ...row, gap: { stage: 'input', reason: state.inputError ?? 'No official createProgram call observed' } };
    if (!state.mocha || state.diagnostics === undefined ||
      (state.mocha === 'pass' && (state.baselineCompared === true) !== (state.diagnostics > 0))) {
      return { ...row, gap: { stage: 'diagnostic', reason: 'Official diagnostic entry, comparison and Mocha result did not reconcile' } };
    }
    return { ...row, input: state.captured, reference: { methodEntered: true, diagnostics: state.diagnostics,
      baselineCompared: state.baselineCompared === true, baselinePath: state.baselinePath ?? null, items: state.items, mocha: state.mocha,
      result: state.mocha === 'pass' ? 'passed' : 'failed', reason: state.reason ?? null } };
  });
  const data = verifyCapture({ schema: 'tsc-compa-official-js-project-capture', version: 2, authority, selection: pattern, records }, { authority, ids });
  if (mode === 'verify') check(same(data, expected), 'Fresh official runner replay did not match capture');
  else writeFileSync(output, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx' });
  console.log(`${mode}: ${records.filter(row => !row.gap).length} complete, ${records.filter(row => row.gap?.stage === 'selection').length} unselected, ${records.filter(row => row.gap && row.gap.stage !== 'selection').length} selected gaps`);
} finally {
  session.disconnect();
  delete globalThis[Symbol.for(symbol)];
  rmSync(scratch, { recursive: true, force: true });
}
