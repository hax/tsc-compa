// Enumerate fixed official Mocha registrations without running test bodies.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { OFFICIAL_JS_CORPORA, type OfficialJsVersion } from "../src/official-js-inventory.ts";
import { sha256 } from "../src/provenance.ts";

export const fourSlashCategories = ["fourslash", "fourslash-server", "fourslash-generated"] as const;
type Category = typeof fourSlashCategories[number];
const evidenceRoot = new URL("../config/evidence/js-fourslash/", import.meta.url);
const pins = {
  "5.9.3": { runner: "92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca",
    fourslash: ["a777745ac132cf399ed31d1103031fbe9beff4c8334b0016464f0a8735ce8ca5", 6300],
    "fourslash-server": ["8553c67b953c49249d5c20bbc0ca93341be8a3d1537aeb14f696db9d441fee1b", 486],
    "fourslash-generated": ["84be2baf5472e8df78ca842c76a38f9653b42a7a2828e601dc49436301bd3149", 0] },
  "6.0.3": { runner: "5f599342d964cb22e339f12f0d5f6310f7eb819646d44ab9ddbeeadb6aa890a1",
    fourslash: ["5602d5ab8d3e7b285166da7e68af661afe249cace28780061ddb4468fc1bd47e", 6322],
    "fourslash-server": ["88126cc6d6a9abfe801cce42d1a9ee574a7e50d12da62f4b3ce922b7962972a9", 488],
    "fourslash-generated": ["62bf1b9fcc5a144ac73ab4cb1f1dd156afbb9a313677012dc24bd96bf1480644", 0] },
} as const;
const rawHash = /^[0-9a-f]{64}$/;

interface Registration {
  title: string;
  pending: boolean;
  sourceSha256?: string;
  tests: { title: string; pending: boolean }[];
  suites: Registration[];
}
interface Instance {
  id: string;
  source: string;
  sourceSha256: string;
  fullTitle: string;
  phase: "test-body" | "server-log";
  status: "registered-only" | "official-pending";
  reason: string;
}

export function readFourSlashRegistration(version: OfficialJsVersion, category: Category, bytes?: Uint8Array) {
  const [expectedHash, expectedCount] = pins[version][category];
  const raw = bytes ?? gunzipSync(readFileSync(new URL(`${version}-${category}-registration.json.gz`, evidenceRoot)), { maxOutputLength: 4 * 1024 * 1024 });
  if (sha256(raw) !== expectedHash) throw new Error(`Unexpected official ${category} registration SHA-256`);
  const source = JSON.parse(Buffer.from(raw).toString("utf8")) as {
    version: string; commit: string; runnerSha256: string; config: unknown; suite: Registration;
  };
  if (source.version !== version || source.commit !== OFFICIAL_JS_CORPORA[version].commit || source.runnerSha256 !== pins[version].runner ||
      !isDeepStrictEqual(source.config, { light: true, runners: [category], runUnitTests: false })) throw new Error("Unexpected official FourSlash runner identity");
  const { suite } = source;
  const [group] = suite.suites;
  const groupName = category === "fourslash-server" ? "fourslash-server" : "fourslash";
  if (suite.title !== "" || suite.tests.length || suite.suites.length !== 1 || group?.title !== `${groupName} tests` || group.tests.length) {
    throw new Error("Unrecognized official FourSlash root suite");
  }
  const rows: Instance[] = [], ids = new Set<string>(), files = new Set<string>();
  const prefix = category === "fourslash-server" ? "tests/cases/fourslash/server/" :
    category === "fourslash-generated" ? "tests/cases/fourslash/generated/" : "tests/cases/fourslash/";
  for (const file of group.suites) {
    const leaf = file.title.slice(prefix.length);
    if (!file.title.startsWith(prefix) || !/^[A-Za-z0-9_.@+-]+\.tsx?$/.test(leaf) || !rawHash.test(file.sourceSha256 ?? "") ||
        file.suites.length || files.has(file.title)) throw new Error(`Invalid official FourSlash source: ${file.title}`);
    files.add(file.title);
    if (leaf === "fourslash.ts" && file.tests.length === 0 && category === "fourslash") continue; // declarations, no test registered
    const names = [`${groupName} test ${posix.basename(file.title)} runs correctly`];
    if (category === "fourslash-server") names.push(`${groupName} test ${posix.basename(file.title)} tsserver log`);
    if (!isDeepStrictEqual(file.tests.map(({ title }) => title), names)) throw new Error(`Unexpected official registrations for ${file.title}`);
    for (const [index, test] of file.tests.entries()) {
      const id = `${category}/${file.title}#${test.title}`;
      if (ids.has(id)) throw new Error(`Duplicate official registration: ${id}`);
      ids.add(id);
      const pending = suite.pending || group.pending || file.pending || test.pending;
      rows.push({ id, source: file.title, sourceSha256: file.sourceSha256!, fullTitle: `${group.title} ${file.title} ${test.title}`,
        phase: index === 0 ? "test-body" : "server-log", status: pending ? "official-pending" : "registered-only",
        reason: pending ? "官方注册为暂不执行" : index === 0 ? "本登记记录未执行该用例；类型诊断断言范围待核实" : "Server 日志独立登记，尚未与候选日志比较" });
    }
  }
  if (rows.length !== expectedCount) throw new Error(`Official FourSlash registration count differs for ${category}`);
  return { category, rawSha256: expectedHash, registered: rows.length,
    testBodies: rows.filter(({ phase }) => phase === "test-body").length,
    serverLogs: rows.filter(({ phase }) => phase === "server-log").length,
    pending: rows.filter(({ status }) => status === "official-pending").length, rows };
}

export function officialJsFourSlashInventory(version: OfficialJsVersion) {
  return { version, corpus: OFFICIAL_JS_CORPORA[version].commit, runnerSha256: pins[version].runner,
    typeDiagnosticDenominatorKnown: false, coverageComplete: false,
    categories: fourSlashCategories.map((category) => readFourSlashRegistration(version, category)) };
}

if (import.meta.main) {
  const [output, extra] = process.argv.slice(2);
  if (!output || extra !== undefined) throw new Error("用法：bun scripts/official-js-fourslash-inventory.ts <report.json>");
  const inventories = (Object.keys(OFFICIAL_JS_CORPORA) as OfficialJsVersion[]).map(officialJsFourSlashInventory);
  writeFileSync(output, JSON.stringify({ schema: "tsc-compa-js-fourslash-registration", version: 1, inventories }, null, 2) + "\n", { flag: "wx" });
  console.log("覆盖不完整｜仅登记官方普通、Server、生成式 FourSlash；没有运行测试体，不定义类型诊断分母");
}
