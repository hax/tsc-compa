import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { join, posix, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

export const pins = {
  '5.9.3': ['c63de15a992d37f0d6cec03ac7631872838602cb', '92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca', 317],
  '6.0.3': ['050880ce59e30b356b686bd3144efe24f875ebc8', '5f599342d964cb22e339f12f0d5f6310f7eb819646d44ab9ddbeeadb6aa890a1', 316],
};
const builtTreePins = {
  '5.9.3': '9b7caf430061f98662d06d5c96bf03c01e78ccef9792d8c4f3e283e9a848ddf5',
  '6.0.3': 'e8e59314247cf9ff19ad64cfb82a2b6d64b0ac15774b77e001710328336685f2',
};
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const bytesOf = bytes => ({ base64: bytes.toString('base64'), sha256: hash(bytes) });
export const same = isDeepStrictEqual;
export function check(ok, message) { if (!ok) throw new Error(message); }
export function decode(bytes) {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return Buffer.from(bytes.subarray(2, bytes.length - bytes.length % 2)).swap16().toString('utf16le');
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString('utf16le');
  return bytes.toString('utf8', bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0);
}
export const testsMount = '/.src/tests';
const projectPrefix = 'tests/cases/projects/';
const sourcePrefix = 'tests/cases/';
const diagnosticTitle = source => `Correct errors for ${sourcePrefix}${source}`;
export function registration(title, tests) {
  const match = /^Compiling project for .+: testcase tests\/cases\/(project\/.+\.json) \(@module: (commonjs|amd)\)$/.exec(title);
  check(match && tests.length === 4 && new Set(tests).size === 4 && tests.includes(diagnosticTitle(match[1])), `Invalid registration: ${title}`);
  const [, source, module] = match;
  return { id: `${source}#module=${module}`, source, module, diagnostic: `projects tests ${title} ${diagnosticTitle(source)}` };
}
function inside(boundary, path) { return path.startsWith(boundary + sep); }
function safePath(boundary, path) {
  check(inside(boundary, realpathSync(path)), `Escaping path: ${path}`);
  return path;
}
export function caseBytes(root, source) {
  check(source.startsWith('project/') && posix.normalize(source) === source && !source.includes('\\'), `Unsafe case path: ${source}`);
  return readFileSync(safePath(join(root, 'tests/cases/project'), join(root, sourcePrefix, source)));
}
/**
 * The pinned commit only authenticates a clean checkout. A modified or extra
 * case, config, library, or baseline would otherwise be captured and replayed
 * against itself while still carrying the pinned commit and bundle hash.
 */
export function assertCleanWorkingTree(root) {
  const git = (...args) => execFileSync('git', ['--no-optional-locks', '-C', root, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const scope = ['tests', 'built', 'package.json'];
  const dirty = git('status', '--porcelain', '--untracked-files=all', '--', ...scope) +
    git('ls-files', '--others', '--ignored', '--exclude-standard', '--', 'tests', 'package.json');
  check(!dirty.trim(), `Pinned runner checkout has modified or untracked input/reference files: ${dirty.trim().split('\n').slice(0, 10).join('; ')}`);
  const hidden = git('ls-files', '-v', '-z', '--', ...scope).split('\0').find(row => row && !row.startsWith('H '));
  check(!hidden, `Pinned runner checkout has a nonstandard index entry: ${hidden}`);
}
// Git deliberately ignores built/local, which the runner mounts as /.ts.
// Pin that tree separately so modified or injected ignored libraries cannot
// produce a self-consistent replay under an unchanged run.js hash.
export function builtTreeHash(root) {
  const base = join(root, 'built/local');
  check(lstatSync(join(root, 'built')).isDirectory() && same(readdirSync(join(root, 'built')), ['local']),
    'Expected built to contain only the pinned local tree');
  const digest = createHash('sha256');
  function visit(relative) {
    const path = join(base, relative);
    const entry = lstatSync(path);
    if (entry.isDirectory()) {
      digest.update(JSON.stringify(['directory', relative]) + '\n');
      for (const child of readdirSync(path).sort()) visit(posix.join(relative, child));
    } else {
      check(entry.isFile(), `Unsupported bundled runner path: ${path}`);
      digest.update(JSON.stringify(['file', relative, hash(readFileSync(path))]) + '\n');
    }
  }
  check(lstatSync(base).isDirectory(), 'Expected a real built/local directory');
  visit('');
  return digest.digest('hex');
}
export function authorityOf(root, version) {
  const pin = pins[version];
  check(Object.hasOwn(pins, version) && pin, `Unsupported runner: ${version}`);
  const commit = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const packageVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  const runnerSha256 = hash(readFileSync(join(root, 'built/local/run.js')));
  check(packageVersion === version && commit === pin[0] && runnerSha256 === pin[1], 'Unexpected runner commit, package version or bundle hash');
  assertCleanWorkingTree(root);
  check(builtTreeHash(root) === builtTreePins[version], 'Unexpected built/local tree hash');
  return { root, packageVersion, commit, runnerSha256 };
}
export function expectedIds(root, count) {
  const tree = join(root, 'tests/cases/project');
  const sources = [];
  function visit(path) {
    for (const entry of readdirSync(join(tree, path), { withFileTypes: true })) {
      const relative = posix.join(path, entry.name);
      if (entry.isDirectory()) visit(relative);
      else if (entry.name.endsWith('.json')) sources.push(`project/${relative}`);
    }
  }
  visit('');
  check(sources.length === count, `Expected ${count} project sources, found ${sources.length}`);
  return new Set(sources.flatMap(source => ['commonjs', 'amd'].map(module => `${source}#module=${module}`)));
}
function mountedProjectRoot(projectRoot) {
  check(typeof projectRoot === 'string', `Invalid projectRoot: ${projectRoot}`);
  // Permit the official spelling with a single trailing slash.
  const normalized = projectRoot.replace(/\/$/, '');
  check(normalized.startsWith(projectPrefix) && !normalized.includes('\\') && !normalized.includes('\0') &&
    !normalized.split('/').some(component => !component || component === '.' || component === '..'), `Unsafe projectRoot: ${projectRoot}`);
  // projectRoot is checkout-relative, while the mount source is checkout/tests.
  return posix.join(testsMount, projectRoot.slice('tests/'.length));
}
export function projectLocation(root, projectRoot) {
  const cwd = mountedProjectRoot(projectRoot);
  const projects = join(root, 'tests/cases/projects');
  const host = join(root, projectRoot);
  check(realpathSync(projects) === projects, `Project mount source is not the pinned directory: ${projects}`);
  // An absent directory is valid: ProjectRunner explicitly creates its cwd
  // inside the VFS. Check ancestors too; do not interpret ENOENT through a
  // dangling link or a non-directory component as a virtual-only project.
  let parent = projects;
  for (const part of projectRoot.slice(projectPrefix.length).split('/').filter(Boolean)) {
    const path = join(parent, part);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return { hostRoot: null, cwd };
    safePath(projects, path);
    check(statSync(path).isDirectory(), `Project path is not a directory: ${path}`);
    parent = path;
  }
  return { hostRoot: host, cwd };
}
// The resolver exposes host links as their referent kind and assigns synthetic
// mode bits. Keep host metadata separate from what the VFS actually returned.
export function projectTree(root, hostRoot, cwd, vfs) {
  if (hostRoot === null) {
    const observed = vfs?.lstatSync(cwd);
    check(!vfs || (observed?.isDirectory() && vfs.readdirSync(cwd).length === 0),
      `Virtual-only project cwd is not an empty directory: ${cwd}`);
    return [{ path: cwd, kind: 'directory', hostMode: null, hostLink: null, vfsMode: observed?.mode ?? 0o40755 }];
  }
  const out = [];
  function visit(relative, parents) {
    const host = join(hostRoot, relative);
    safePath(join(root, 'tests'), host);
    const real = realpathSync(host);
    const path = posix.join(cwd, relative);
    const link = lstatSync(host);
    const stats = statSync(host);
    const kind = stats.isDirectory() ? 'directory' : stats.isFile() ? 'file' : null;
    check(kind && !parents.includes(real), `Unreadable, unsupported or cyclic project entry: ${path}`);
    const observed = vfs?.lstatSync(path);
    check(!observed || (kind === 'directory' ? observed.isDirectory() : observed.isFile()), `VFS entry differs: ${path}`);
    const row = { path, kind, hostMode: link.mode, hostLink: link.isSymbolicLink() ? readlinkSync(host) : null,
      vfsMode: observed?.mode ?? (kind === 'directory' ? 0o40755 : 0o100644) };
    if (kind === 'file') {
      const bytes = readFileSync(host);
      const text = decode(bytes);
      const virtual = vfs ? vfs.readFileSync(path) : Buffer.from(text);
      check(virtual.equals(Buffer.from(text)), `VFS bytes differ from decoded host bytes: ${path}`);
      Object.assign(row, { hostSha256: hash(bytes), vfsSha256: hash(virtual) });
    }
    out.push(row);
    if (kind === 'directory') {
      const entries = readdirSync(host).sort();
      check(!vfs || same(entries, vfs.readdirSync(path).sort()), `VFS listing differs: ${path}`);
      for (const entry of entries) visit(posix.join(relative, entry), [...parents, real]);
    }
  }
  visit('', []);
  return out;
}
export function configBytes(root, cwd, requested) {
  check(typeof requested === 'string' && !requested.includes('\\'), 'Invalid config path');
  const path = posix.resolve(cwd, requested);
  check(path.startsWith(`${testsMount}/`), `Config path outside mounted tests: ${path}`);
  const bytes = readFileSync(safePath(join(root, 'tests'), join(root, path.slice('/.src/'.length))));
  return { path, requested, ...bytesOf(bytes) };
}

// Structural/integrity checks against the pinned checkout. The CLI's verify
// mode also replays the selected tests so self-reported events are not trusted.
export function verifyCapture(data, { authority, ids }) {
  check(data.schema === 'tsc-compa-official-js-project-capture' && (data.version === 1 || data.version === 2) && same(data.authority, authority), 'Unexpected capture schema or authority');
  check(data.selection === null || typeof data.selection === 'string', 'Invalid grep');
  const seen = new Set();
  const root = authority.root;
  const grep = data.selection === null ? null : new RegExp(data.selection);
  for (const row of data.records) {
    const { id, module, source, diagnostic } = row;
    check(ids.has(id) && !seen.has(id) && id === `${source}#module=${module}`, `Unexpected or duplicate ID: ${id}`);
    seen.add(id);
    const raw = caseBytes(root, source);
    const testCase = JSON.parse(decode(raw));
    mountedProjectRoot(testCase.projectRoot); // also check the registered but unselected cases
    const title = `Compiling project for ${testCase.scenario}: testcase ${sourcePrefix}${source} (@module: ${module})`;
    check(diagnostic === `projects tests ${title} ${diagnosticTitle(source)}`, `Incorrect diagnostic title: ${id}`);
    if (row.gap) {
      check(['selection', 'setup', 'input', 'diagnostic'].includes(row.gap.stage) && typeof row.gap.reason === 'string' && row.gap.reason.length > 0 &&
        !Object.hasOwn(row, 'reference') && !Object.hasOwn(row, 'input') &&
        (row.gap.stage === 'selection') === (grep !== null && !grep.test(diagnostic)), `Invalid gap: ${id}`);
      continue;
    }
    check(!grep || grep.test(diagnostic), `Unexpected executed ID: ${id}`);
    const input = row.input;
    const { hostRoot, cwd } = projectLocation(root, testCase.projectRoot);
    check(input.projectRoot === testCase.projectRoot && same(input.caseJson, bytesOf(raw)) && same(input.caseOptions, testCase), `Wrong case bytes or projectRoot: ${id}`);
    check(input.cwd === cwd && same(input.mount, { source: join(root, 'tests'), target: testsMount }) && input.caseSensitive === true, `Wrong cwd or test mount: ${id}`);
    check(same(input.tree, projectTree(root, hostRoot, cwd)), `Wrong project tree: ${id}`);
    const invocation = input.invocation;
    check((module === 'commonjs' ? 1 : 2) === invocation.moduleKind && Array.isArray(invocation.roots) &&
      invocation.roots.every(path => typeof path === 'string') && invocation.effectiveCompilerOptions && invocation.harnessCompilerOptions,
      `Wrong invocation: ${id}`);
    if (invocation.operation === 'project') {
      check(invocation.config && same(invocation.config, configBytes(root, cwd, invocation.config.requested)), `Wrong config bytes: ${id}`);
    } else {
      check(invocation.operation === 'inputFiles' && invocation.config === null && same(invocation.roots, testCase.inputFiles), `Wrong explicit roots: ${id}`);
    }
    if (data.version === 2) {
      check(input.defaultLibrary === '/.ts/lib.es5.d.ts' && Array.isArray(input.sources) &&
        input.sources.every(({ file, sha256 }) => typeof file === 'string' && file.length && typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256)),
        `Missing project source and default-library observation: ${id}`);
    }
    const ref = row.reference;
    check(ref && ref.methodEntered === true && (ref.result === 'passed' || ref.result === 'failed') &&
      (ref.result === 'passed' ? ref.mocha === 'pass' && ref.reason === null : ref.mocha === 'fail' && typeof ref.reason === 'string' && ref.reason.length > 0) &&
      Number.isInteger(ref.diagnostics) && ref.diagnostics >= 0 && typeof ref.baselineCompared === 'boolean' &&
      (!ref.baselineCompared || ref.diagnostics > 0) &&
      (ref.result !== 'passed' || ref.baselineCompared === (ref.diagnostics > 0)), `Diagnostic check did not run or has inconsistent evidence: ${id}`);
    if (data.version === 2) {
      const diag = (value) => value && Number.isSafeInteger(value.code) && Number.isSafeInteger(value.category) &&
        typeof value.message === 'string' && (value.file === null || typeof value.file === 'string') &&
        [value.start, value.length].every(n => n === null || Number.isSafeInteger(n) && n >= 0) && Array.isArray(value.related) && value.related.every(diag);
      check(Array.isArray(ref.items) && ref.items.length === ref.diagnostics && ref.items.every(diag), `Invalid recorded diagnostics: ${id}`);
      if (ref.baselineCompared) {
        const stem = posix.basename(source, '.json');
        const baseline = `project/${stem}/${module === 'commonjs' ? 'node' : module}/${stem}.errors.txt`;
        check(ref.baselinePath === baseline, `Wrong diagnostic baseline path: ${id}`);
        if (ref.result === 'passed') check(lstatSync(join(root, 'tests/baselines/reference', baseline)).isFile(), `Missing verified baseline: ${id}`);
      } else check(ref.baselinePath === null, `Unexpected diagnostic baseline path: ${id}`);
    }
  }
  check(seen.size === ids.size, `Missing official IDs: ${[...ids].filter(id => !seen.has(id)).join(', ')}`);
  return data;
}
