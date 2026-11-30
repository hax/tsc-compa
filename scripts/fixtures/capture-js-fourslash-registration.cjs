// Register the unmodified official runner with its own Mocha; never call run().
const { readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const [root, category, output, extra] = process.argv.slice(2);
const categories = ['fourslash', 'fourslash-server', 'fourslash-generated'];
if (!root || !categories.includes(category) || !output || extra !== undefined) {
  throw new Error('usage: node capture-js-fourslash-registration.cjs <checkout> <category> <output>');
}
const checkout = resolve(root), destination = resolve(output);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const entry = join(checkout, 'built/local/run.js');
const version = JSON.parse(readFileSync(join(checkout, 'package.json'), 'utf8')).version;
const pinned = {
  '5.9.3': ['c63de15a992d37f0d6cec03ac7631872838602cb', '92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca'],
  '6.0.3': ['050880ce59e30b356b686bd3144efe24f875ebc8', '5f599342d964cb22e339f12f0d5f6310f7eb819646d44ab9ddbeeadb6aa890a1'],
};
const commit = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const runnerSha256 = sha256(readFileSync(entry));
if (!Object.hasOwn(pinned, version) || pinned[version][0] !== commit || pinned[version][1] !== runnerSha256 ||
    execFileSync('git', ['-C', checkout, 'status', '--porcelain', '--untracked-files=all', '--', 'tests/cases/fourslash'], { encoding: 'utf8' }).trim() !== '') {
  throw new Error('requires the pinned runner and an unchanged FourSlash checkout');
}
// The official runner only accepts a config file; create one adjacent to the
// output, not in the upstream checkout. The caller supplies a fresh directory.
const config = { light: true, runners: [category], runUnitTests: false };
const configPath = `${destination}.config`;
writeFileSync(configPath, JSON.stringify(config) + '\n', { flag: 'wx' });
const requireFromRunner = createRequire(entry);
const Mocha = requireFromRunner('mocha');
const mocha = new Mocha();
mocha.suite.emit('pre-require', globalThis, entry, mocha);
process.argv = [process.execPath, entry, `--config=${configPath}`];
process.chdir(checkout);
requireFromRunner(entry);
function shape(suite) {
  const source = /^tests\/cases\/fourslash\/(?:[A-Za-z0-9_.@+-]+\/)*[A-Za-z0-9_.@+-]+\.tsx?$/.test(suite.title) &&
    !suite.title.split('/').some((part) => part === '.' || part === '..') ? suite.title : undefined;
  return { title: suite.title, pending: Boolean(suite.isPending()),
    ...(source === undefined ? {} : { sourceSha256: sha256(readFileSync(join(checkout, source))) }),
    tests: suite.tests.map((test) => ({ title: test.title, pending: Boolean(test.isPending()) })), suites: suite.suites.map(shape) };
}
writeFileSync(destination, JSON.stringify({ version, commit, runnerSha256, config, suite: shape(mocha.suite) }) + '\n', { flag: 'wx' });
