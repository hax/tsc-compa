import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import {
  FIXTURE_LIB_SCHEMA, deliverFixtureLibs, loadFixtureLibDelivery, pinnedDedent, pinnedNpmNative, readOfficialSyntheticLib,
} from "../scripts/fixture-lib-candidate.ts";

const WRAPPER_TSC = join(import.meta.dir, "..", "node_modules/typescript-7-1/bin/tsc");
const REAL_TSC = pinnedNpmNative().native.path;
const CORPUS = process.env.TSC_PINNED_CORPUS ?? "/private/tmp/ts-pinned-source";
const haveCorpus = existsSync(join(CORPUS, "tsc/internal/execute/tsctests/sys.go"));
const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

describe("pinnedDedent", () => {
  test("matches the pinned stringtestutil.Dedent shape", () => {
    expect(pinnedDedent("\n    a {\n        b\n    }\n")).toBe("a {\n    b\n}");
    expect(pinnedDedent("\n\n\tx\n")).toBe("x");
    expect(pinnedDedent("  a\n\n  b\n")).toBe("a\n\nb");
    expect(pinnedDedent("\n  first\n    second  \n\n")).toBe("first\n  second  ");
    expect(pinnedDedent("")).toBe("");
  });
});

describe.skipIf(!haveCorpus)("official synthetic lib source", () => {
  test("extracts the pinned sys.go literal, not a retyped copy", () => {
    const lib = readOfficialSyntheticLib(CORPUS);
    // Independent value: SHA-256 of the 651-byte reduced lib observed by the
    // real Program receipt fixture.
    expect(lib.sha256).toBe("7dee939514de4bde7a51760a39e2b3bfa068bfc4a2939e1dbad2bfdf2dc4662e");
    expect(lib.bytes).toBe(651);
    expect(lib.text.startsWith('/// <reference no-default-lib="true"/>')).toBe(true);
    expect(lib.text.endsWith("declare const console: { log(msg: any): void; };")).toBe(true);
    expect(lib.names).toContain("lib.d.ts");
    expect(lib.names).toContain("lib.es2026.full.d.ts");
    expect(lib.names.length).toBeGreaterThan(100);
  });

  test("delivery writes hash-verified bytes beside an unchanged native binary", () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-delivery-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      expect(createHash("sha256").update(readFileSync(delivery.bin)).digest("hex")).toBe(sha(readFileSync(REAL_TSC)));
      expect(delivery.manifest.native.wrapper.path).toBe(realpathSync(WRAPPER_TSC));
      expect(delivery.manifest.schema).toBe(FIXTURE_LIB_SCHEMA);
      expect(delivery.manifest.delivered).toHaveLength(delivery.manifest.source.libNames.count);
      expect(() => loadFixtureLibDelivery(delivery.manifestPath)).toThrow("requires TSC_PINNED_CORPUS");
      const loaded = loadFixtureLibDelivery(delivery.manifestPath, CORPUS);
      expect(loaded.syntheticLibSha256).toBe(delivery.syntheticLibSha256);
      expect(loaded.manifest.manifestSha256).toBe(delivery.manifest.manifestSha256);
      expect([...loaded.libHashes.values()].every((hash) => hash === delivery.syntheticLibSha256)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the production delivery command creates exactly the files accepted by its loader", () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-command-"));
    try {
      const command = new URL("../scripts/official-cli-fixture-libs.ts", import.meta.url).pathname;
      const child = spawnSync(process.execPath, [command, "--corpus", CORPUS, "--out", dir], { encoding: "utf8", timeout: 20_000 });
      expect(child.stderr).toBe("");
      expect(child.status).toBe(0);
      const delivery = loadFixtureLibDelivery(join(dir, "fixture-libs.json"), CORPUS);
      expect(delivery.manifest.delivered.length).toBe(116);
      writeFileSync(join(dir, "extra.json"), "{}");
      expect(() => loadFixtureLibDelivery(join(dir, "fixture-libs.json"), CORPUS)).toThrow("contains undeclared entries");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 25_000);

  test("a wrapper path or unrelated binary is refused as fixture source", () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-delivery-unrelated-"));
    try {
      expect(() => deliverFixtureLibs({ nativeBinary: WRAPPER_TSC, corpusRoot: CORPUS, directory: dir }))
        .toThrow(/not the pinned npm native path/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("delivery fails closed when the corpus literal or lib names are unavailable", () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-delivery-bad-"));
    const empty = mkdtempSync(join(tmpdir(), "fixture-lib-corpus-bad-"));
    try {
      expect(() => deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: empty, directory: dir })).toThrow();
      expect(() => loadFixtureLibDelivery(join(dir, "fixture-libs.json"))).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(empty, { recursive: true, force: true });
    }
  });

  test("a tampered lib or manifest is rejected", () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-delivery-tamper-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      const target = join(dir, "lib.es2026.full.d.ts");
      writeFileSync(target, `${readFileSync(target, "utf8")}\n// tampered\n`);
      expect(() => loadFixtureLibDelivery(delivery.manifestPath, CORPUS)).toThrow(/size mismatch|hash mismatch/);
      writeFileSync(target, readOfficialSyntheticLib(CORPUS).text);
      const manifest = JSON.parse(readFileSync(delivery.manifestPath, "utf8"));
      writeFileSync(delivery.manifestPath, JSON.stringify({ ...manifest, directory: `${dir}/elsewhere` }, null, 2));
      expect(() => loadFixtureLibDelivery(delivery.manifestPath, CORPUS)).toThrow(/manifestSha256|outside the fixture directory/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
