import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectHostFiles } from '../scripts/official-js-project-replay.ts';
import { assertCleanWorkingTree, builtTreeHash, bytesOf, expectedIds, pins, projectLocation, projectTree, registration, testsMount, verifyCapture } from '../scripts/official-js-project-capture-schema.mjs';

const withScratch = (run: (root: string) => void) => {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'project-capture-test-')));
  try { run(scratch); }
  finally { rmSync(scratch, { recursive: true, force: true }); }
};

test('project evidence reconciles all official IDs and rejects bad authority, paths, bytes and diagnostic claims', () => {
  withScratch(root => {
    const source = 'project/example.json';
    const projectRoot = 'tests/cases/projects/example';
    const caseOptions = { scenario: 'fixture', projectRoot, inputFiles: ['a.ts', 'b.ts'] };
    const original = Buffer.from(JSON.stringify(caseOptions));
    mkdirSync(join(root, 'tests/cases/project'), { recursive: true });
    mkdirSync(join(root, projectRoot), { recursive: true });
    writeFileSync(join(root, 'tests/cases', source), original);
    writeFileSync(join(root, projectRoot, 'a.ts'), 'let a = 1;');
    writeFileSync(join(root, projectRoot, 'b.ts'), 'let b = 2;');
    symlinkSync('a.ts', join(root, projectRoot, 'link.ts'));
    const { hostRoot, cwd } = projectLocation(root, projectRoot);
    expect(projectLocation(root, `${projectRoot}/`).cwd).toBe(`${cwd}/`);
    expect(hostRoot).not.toBeNull();
    if (hostRoot === null) throw new Error("Expected fixture project directory");
    const tree = projectTree(root, hostRoot, cwd);
    expect(tree.find(entry => entry.path.endsWith('link.ts'))?.hostLink).toBe('a.ts');
    const authority = { root, packageVersion: 'fixture', commit: 'test commit', runnerSha256: 'test hash' };
    const context = { authority, ids: expectedIds(root, 1) };
    const diagnostic = `Correct errors for tests/cases/${source}`;
    const titles = [diagnostic, 'resolution', 'emit', 'declarations'];
    const title = (module: string) => `Compiling project for fixture: testcase tests/cases/${source} (@module: ${module})`;
    expect(() => registration(title('amd'), ['resolution'])).toThrow('Invalid registration');
    const input = { projectRoot, caseJson: bytesOf(original), caseOptions, cwd, caseSensitive: true,
      mount: { source: join(root, 'tests'), target: testsMount }, tree,
      invocation: { operation: 'inputFiles', config: null, moduleKind: 1, roots: [...caseOptions.inputFiles],
        harnessCompilerOptions: { module: 1 }, effectiveCompilerOptions: { module: 1 } } };
    const reference = { methodEntered: true, diagnostics: 0, baselineCompared: false, mocha: 'pass', result: 'passed', reason: null };
    const data = { schema: 'tsc-compa-official-js-project-capture', version: 1, authority, selection: null,
      records: [{ ...registration(title('commonjs'), titles), input, reference },
        { ...registration(title('amd'), titles), gap: { stage: 'setup', reason: 'Fixture setup failed' } }] };
    expect(verifyCapture(data, context)).toBe(data);
    const reject = (mutate: (copy: any) => void, reason: string) => {
      const copy = structuredClone(data);
      mutate(copy);
      expect(() => verifyCapture(copy, context)).toThrow(reason);
    };
    reject(copy => copy.records.pop(), 'Missing official IDs');
    reject(copy => copy.records.push(copy.records[0]), 'Unexpected or duplicate ID');
    reject(copy => { copy.records[1].id = 'project/extra.json#module=amd'; }, 'Unexpected or duplicate ID');
    reject(copy => { copy.authority.commit = 'wrong'; }, 'authority');
    reject(copy => { copy.authority.packageVersion = 'wrong'; }, 'authority');
    reject(copy => { copy.records[0].input.caseJson.base64 = ''; }, 'Wrong case bytes');
    reject(copy => { copy.records[0].input.caseJson.sha256 = 'wrong'; }, 'Wrong case bytes');
    reject(copy => { copy.records[0].input.projectRoot = 'tests/cases/../../'; }, 'projectRoot');
    reject(copy => { copy.records[0].input.tree[1].path = '/outside'; }, 'Wrong project tree');
    reject(copy => copy.records[0].input.invocation.roots.reverse(), 'Wrong explicit roots');
    reject(copy => { copy.records[0].reference.methodEntered = false; }, 'Diagnostic check did not run');
    reject(copy => { copy.records[0].reference.diagnostics = 1; }, 'Diagnostic check did not run');
    reject(copy => { copy.records[1].reference = reference; }, 'Invalid gap');
    expect(() => projectLocation(root, 'tests/cases/projects/../project')).toThrow('Unsafe projectRoot');
    symlinkSync('missing', join(hostRoot, 'missing.ts'));
    expect(() => verifyCapture(data, context)).toThrow();
    rmSync(join(hostRoot, 'missing.ts'));
    symlinkSync(root, join(hostRoot, 'escape'));
    expect(() => verifyCapture(data, context)).toThrow('Escaping path');
  });
});

test('pinned input and reference trees must be clean, so a modified checkout cannot authenticate itself', () => {
  withScratch(root => {
    mkdirSync(join(root, 'tests/cases'), { recursive: true });
    writeFileSync(join(root, 'tests/cases/a.ts'), 'export {};\n');
    execFileSync('git', ['-C', root, 'init', '-q', '--template=']);
    execFileSync('git', ['-C', root, 'add', 'tests']);
    execFileSync('git', ['-C', root, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'fixture']);
    expect(() => assertCleanWorkingTree(root)).not.toThrow();
    writeFileSync(join(root, 'tests/cases/a.ts'), 'export const changed = 1;\n');
    expect(() => assertCleanWorkingTree(root)).toThrow('modified or untracked');
    writeFileSync(join(root, 'tests/cases/a.ts'), 'export {};\n');
    writeFileSync(join(root, 'tests/cases/extra.ts'), 'export {};\n');
    expect(() => assertCleanWorkingTree(root)).toThrow('extra.ts');
    rmSync(join(root, 'tests/cases/extra.ts'));
    mkdirSync(join(root, '.git/info'), { recursive: true });
    writeFileSync(join(root, '.git/info/exclude'), '/tests/cases/hidden.ts\n/built/\n');
    writeFileSync(join(root, 'tests/cases/hidden.ts'), 'export {};\n');
    expect(() => assertCleanWorkingTree(root)).toThrow('hidden.ts');
    rmSync(join(root, 'tests/cases/hidden.ts'));
    mkdirSync(join(root, 'built/local'), { recursive: true });
    writeFileSync(join(root, 'built/local/run.js'), '');
    writeFileSync(join(root, 'built/local/lib.es5.d.ts'), '');
    expect(() => assertCleanWorkingTree(root)).not.toThrow();
    const bundled = builtTreeHash(root);
    writeFileSync(join(root, 'built/local/lib.es5.d.ts'), 'declare const changed: 1;');
    expect(builtTreeHash(root)).not.toBe(bundled);
    writeFileSync(join(root, 'built/local/lib.es5.d.ts'), '');
    writeFileSync(join(root, 'built/local/extra.d.ts'), '');
    expect(builtTreeHash(root)).not.toBe(bundled);
    execFileSync('git', ['-C', root, 'update-index', '--assume-unchanged', 'tests/cases/a.ts']);
    expect(() => assertCleanWorkingTree(root)).toThrow('nonstandard index entry');
  });
}, 20_000);

test('official project host preserves case and an empty cwd without changing checked-out files', () => {
  withScratch(root => {
    const dir = join(root, 'tests/cases/projects/Ex');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'A.ts'), 'export {};');
    const fs = projectHostFiles(root, '/.src/tests/cases/projects/Ex');
    expect(fs.read('A.ts')).toBe('export {};');
    expect(fs.read('a.ts')).toBeUndefined();
    expect(fs.children('.')).toEqual({ files: ['A.ts'], directories: [] });
    fs.write('A.ts', 'generated');
    expect(fs.read('A.ts')).toBe('generated');
    expect(readFileSync(join(dir, 'A.ts'), 'utf8')).toBe('export {};');
    const missing = projectLocation(root, 'tests/cases/projects/Missing');
    expect(projectTree(root, missing.hostRoot, missing.cwd)).toMatchObject([{ kind: 'directory', hostMode: null }]);
    expect(projectHostFiles(root, missing.cwd).children('.')).toEqual({ files: [], directories: [] });
    const outsideMount = join(root, 'outside-mount');
    mkdirSync(outsideMount);
    symlinkSync(outsideMount, join(dir, 'escaped'));
    expect(() => fs.kind('escaped')).toThrow('escapes its root');
  });
});

const probe = fileURLToPath(new URL('../scripts/fixtures/official-js-project-capture.mjs', import.meta.url));
for (const [version, defaultRoot] of [['5.9.3', '/private/tmp/ts-js-runner-5.9.3-git'], ['6.0.3', '/private/tmp/ts-js-runner-source']] as const) {
  const override = process.env[`TSC_PROJECT_RUNNER_${version.replaceAll('.', '_')}`];
  const root = override ?? defaultRoot;
  const realTest = override || existsSync(join(root, 'built/local/run.js')) ? test : test.skip;
  realTest(`captures and replays real ProjectRunner ${version} project, explicit and missing inputs`, () => {
    withScratch(scratch => {
      const evidence = join(scratch, 'evidence.json');
      const run = (mode: string, args: string[] = []) => execFileSync('node', [probe, mode, version, root, evidence, ...args],
        { encoding: 'utf8', timeout: 35_000, stdio: 'pipe' });
      const selected = '(projectOptionTest|declareVariableCollision|invalidRootFile)\\.json';
      const official = Number(pins[version][2]) * 2;
      expect(run('capture', ['--grep', selected])).toContain(`6 complete, ${official - 6} unselected, 0 selected gaps`);
      expect(run('verify')).toContain(`6 complete, ${official - 6} unselected, 0 selected gaps`);
      const data = JSON.parse(readFileSync(evidence, 'utf8'));
      expect(data.records.length).toBe(official);
      expect(data.version).toBe(2);
      expect(data.records.filter((row: any) => row.reference).every((row: any) => row.input.sources.length > 0 && row.reference.items.length === row.reference.diagnostics)).toBeTrue();
      expect(data.authority.runnerSha256).toBe(pins[version][1]);
      const complete = data.records.filter((row: any) => !row.gap);
      expect(complete.map((row: any) => row.id).sort()).toEqual(['declareVariableCollision', 'invalidRootFile', 'projectOptionTest'].flatMap(source =>
        ['amd', 'commonjs'].map(module => `project/${source}.json#module=${module}`)));
      for (const { input, reference, id } of complete) {
        if (id.includes('invalidRootFile')) {
          expect(input.cwd).toBe('/.src/tests/cases/projects/InvalidRootFile');
          expect(input.tree).toEqual([{ path: input.cwd, kind: 'directory', hostMode: null, hostLink: null, vfsMode: 0o40755 }]);
          expect(input.invocation).toMatchObject({ operation: 'inputFiles', config: null, roots: ['a', 'a.t', 'a.ts'] });
          expect(reference).toMatchObject({ diagnostics: version === '5.9.3' ? 3 : id.endsWith('commonjs') ? 4 : 5,
            baselineCompared: true, result: 'passed' });
          continue;
        }
        const config = id.includes('projectOptionTest');
        expect(input.mount).toEqual({ source: join(realpathSync(root), 'tests'), target: '/.src/tests' });
        expect(input.cwd).toBe(`/.src/tests/cases/projects/${config ? 'projectOption' : 'declareVariableCollision'}`);
        expect(input.invocation.roots).toEqual(config ? ['Test/a.ts'] : ['decl.d.ts', 'in1.d.ts', 'in2.d.ts']);
        expect(input.invocation.moduleKind).toBe(id.endsWith('commonjs') ? 1 : 2);
        expect(input.invocation.operation).toBe(config ? 'project' : 'inputFiles');
        expect(input.tree.length).toBe(config ? 75 : 4);
        expect(reference.result).toBe('passed');
        expect(reference.baselineCompared).toBe(!config || version === '6.0.3');
        if (config) {
          expect(input.invocation.config).toMatchObject({ requested: 'Test/tsconfig.json', ...bytesOf(Buffer.from('{ "files": [ "a.ts" ] }')) });
          expect(input.invocation.harnessCompilerOptions.project).toBe('Test');
        } else {
          expect(input.invocation.config).toBeNull();
          expect(reference.diagnostics).toBeGreaterThan(0);
        }
      }
      const replayOutput = join(scratch, 'replay.json');
      execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/official-js-project-replay.ts', import.meta.url)),
        version, root, evidence, replayOutput], { encoding: 'utf8', timeout: 35_000, stdio: 'pipe' });
      const replay = JSON.parse(readFileSync(replayOutput, 'utf8'));
      expect(replay.coverage.compared).toBe(6);
      for (const row of replay.rows.filter((row: any) => row.id.includes('invalidRootFile'))) {
        expect(row).toMatchObject({ coverage: { result: 'compared', restored: true, executed: true }, equal: true,
          delivery: { defaultLibrary: '/.ts/lib.es5.d.ts', roots: ['a', 'a.t', 'a.ts'].map(file =>
            ({ file, path: `/.src/tests/cases/projects/InvalidRootFile/${file}`, loaded: false })) } });
        expect(row.actual).toEqual(row.expected);
        expect(row.actual.length).toBeGreaterThan(0);
      }
      if (version === '5.9.3') {
        // This edited result is internally consistent. Only replay against the
        // pinned runner can reject the invented diagnostic body.
        complete.find((row: any) => row.id.includes('declareVariableCollision')).reference.items[0].message += ' forged';
        writeFileSync(evidence, JSON.stringify(data));
        expect(() => run('verify')).toThrow('Fresh official runner replay did not match capture');
      }
    });
  }, 75_000);
}


test('an absent host project root is distinct from a dangling link or an existing tree', () => {
  withScratch(root => {
    const projects = join(root, 'tests/cases/projects');
    mkdirSync(projects, { recursive: true });
    const location = projectLocation(root, 'tests/cases/projects/only-in-vfs');
    expect(location.hostRoot).toBeNull();
    expect(projectTree(root, location.hostRoot, location.cwd)).toEqual([
      { path: location.cwd, kind: 'directory', hostMode: null, hostLink: null, vfsMode: 0o40755 },
    ]);
    symlinkSync('missing', join(projects, 'dangling'));
    expect(() => projectLocation(root, 'tests/cases/projects/dangling/child')).toThrow();
    writeFileSync(join(projects, 'afile'), '');
    expect(() => projectLocation(root, 'tests/cases/projects/afile/child')).toThrow('not a directory');
  });
});
