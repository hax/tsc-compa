import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import coldPins from "../config/official-ts71-cli-rc-cold-incremental.json";
import { OFFICIAL_CLI_RELEASES } from "../src/official-cli-fixture.ts";
import { sha256 } from "../src/provenance.ts";
import { deliverFixtureLibs, pinnedNpmNative } from "../scripts/fixture-lib-candidate.ts";
import { coldIncrementalBuildInfo } from "../scripts/official-cli-cold-incremental.ts";
import { loadRcCliReference } from "../scripts/official-cli-evidence.ts";
import { cliProbeSource, verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { plannedOfficialCliCases } from "../scripts/official-cli-suite.ts";

const { lock, inventory, raw, compressed } = loadRcCliReference();
const replay = lock.replay!;
const dispositions = JSON.parse(readFileSync(new URL("../config/evidence/ts71rc/cli/dispositions.json", import.meta.url), "utf8")) as {
  summary: Record<string, number>;
  cases: { id: string; kind: string; disposition: string; restored: boolean; executed: boolean; comparison: string; reason: string;
    official: { programPasses: string[] } }[];
};
const details = JSON.parse(gunzipSync(readFileSync(new URL("../config/evidence/ts71rc/cli/details.json.gz", import.meta.url))).toString("utf8")) as {
  id: string;
  coverage: { result: string; restored: boolean; executed: boolean; stage?: string; reason?: string };
  comparison: { compatibility?: string; strict?: string } | null;
}[];
const coldReceipts = JSON.parse(readFileSync(new URL("../config/evidence/ts71rc/cli/cold-incremental-receipts.json", import.meta.url), "utf8")) as {
  id: string; path: string; sha256: string; version: string; resolvedPath?: string;
}[];
const checkoutCandidate = process.env.TSC_PINNED_CORPUS_RC ?? process.env.TSC_PINNED_CORPUS;
const checkoutHead = checkoutCandidate === undefined ? undefined
  : spawnSync("git", ["-C", checkoutCandidate, "rev-parse", "HEAD"], { encoding: "utf8" });
const checkout = checkoutCandidate !== undefined && checkoutHead?.status === 0 &&
  checkoutHead.stdout.trim() === OFFICIAL_CLI_RELEASES.rc.officialCorpusCommit ? checkoutCandidate : undefined;

test("RC inventory has its own runner-enumerated denominator and capture scope", () => {
  expect(inventory.runnerCommit).toBe(OFFICIAL_CLI_RELEASES.rc.officialCorpusCommit);
  expect(inventory.typescriptVersion).toBe("7.1.1-rc");
  expect(inventory.records).toHaveLength(772);
  expect(new Set(inventory.records.map(({ id }) => id)).size).toBe(772);
  expect(lock.inventory.summary).toMatchObject({
    records: 772,
    baselineIds: 747,
    captured: 217,
    programs: 3235,
    byKind: { check: 365, build: 300, watch: 107 },
    byRestoration: { "one-shot-check-candidate": 150, "one-shot-build-candidate": 67, "not-supported": 555 },
  });
  expect(lock.inventory.summary.records).not.toBe(550);
  expect(lock.provenance).toMatchObject({ kind: "local-official-go-runner", goVersion: "go1.27.4 darwin/arm64", platform: "darwin/arm64", actionsRun: null });
  expect(raw.byteLength).toBeGreaterThan(compressed.byteLength);
});

test("Beta reference bytes and the RC probe template remain distinct", () => {
  const betaBytes = gunzipSync(readFileSync(new URL("../config/evidence/ts71/cli.json.gz", import.meta.url)));
  expect(sha256(betaBytes)).toBe("99a15517ab2f9c1141d918fd74a29cfd54e27b1aaa3b4297db71710a1ac9c3f4");
  const beta = cliProbeSource("beta");
  const rc = cliProbeSource("rc");
  expect(beta.effective).toBe(beta.template);
  expect(rc.template).toBe(beta.template);
  expect(sha256(rc.template)).toBe(lock.inventory.probeTemplateSha256);
  expect(sha256(rc.effective)).toBe(lock.inventory.probeSha256);
  expect(lock.inventory.sources.find(({ path }) => path.endsWith("official-cli-inventory-probe_test.go.txt"))?.sha256)
    .toBe(lock.inventory.probeTemplateSha256);
  expect(rc.effective).toContain(OFFICIAL_CLI_RELEASES.rc.officialCorpusCommit);
  expect(rc.effective).not.toContain(`cliInventoryRunnerCommit = "${OFFICIAL_CLI_RELEASES.beta.officialCorpusCommit}"`);
  expect(verifyCliInventory(JSON.parse(raw.toString("utf8")), "rc").records).toHaveLength(772);
  expect(() => verifyCliInventory({ ...JSON.parse(raw.toString("utf8")), probeSha256: undefined }, "rc")).toThrow("effective probe");
  expect(() => verifyCliInventory(JSON.parse(raw.toString("utf8")), "beta")).toThrow("pinned beta");
});

test("every RC invocation has a non-typecheck-aware disposition", () => {
  expect(dispositions.summary).toEqual({
    records: 772,
    restored: 85,
    executed: 84,
    diagnosticCompared: 83,
    diagnosticPass: 83,
    diagnosticFail: 0,
    typecheckCompared: 76,
    typecheckPass: 76,
    typecheckFail: 0,
    commandOnly: 457,
    commandDiagnosticCompared: 7,
    runnerOnly: 13,
    publicInterfaceGap: 226,
  });
  expect(dispositions.cases).toHaveLength(772);
  expect(new Set(dispositions.cases.map(({ id }) => id)).size).toBe(772);
  expect(new Set(dispositions.cases.map(({ id }) => id))).toEqual(new Set(inventory.records.map(({ id }) => id)));
  const categoryTotal = ["typecheckCompared", "commandOnly", "runnerOnly", "publicInterfaceGap"]
    .reduce((total, key) => total + dispositions.summary[key]!, 0);
  expect(categoryTotal).toBe(772);
  for (const entry of dispositions.cases) {
    if (entry.disposition === "typecheck-compared") {
      expect(entry.kind).toBe("check");
      expect(entry.restored && entry.executed).toBe(true);
      expect(entry.comparison).toBe("pass");
      expect(entry.official.programPasses).not.toContain("not-created");
    }
    if (entry.disposition === "runner-only" || entry.disposition === "public-interface-gap") {
      expect(entry.comparison).toBe("not-compared");
    }
    if (entry.disposition === "command-only" && entry.comparison === "not-compared") expect(entry.executed).toBe(false);
    if (entry.kind === "build" || entry.kind === "watch") {
      expect(entry.disposition).toBe("command-only");
      expect(entry.comparison).toBe("not-compared");
    }
  }
  const commandDiagnostics = dispositions.cases.filter(({ disposition, comparison }) => disposition === "command-only" && comparison === "pass");
  expect(commandDiagnostics).toHaveLength(7);
  for (const entry of commandDiagnostics) expect(entry.official.programPasses).toEqual(["not-created"]);
  expect(dispositions.cases.filter(({ disposition }) => disposition === "runner-only").length).toBe(13);
  expect(dispositions.cases.some(({ disposition, reason }) => disposition === "runner-only" && reason.includes("content-mapper"))).toBe(true);
  expect(dispositions.cases.some(({ disposition, reason }) => disposition === "runner-only" && reason.includes("runner-provided library"))).toBe(true);
});

test("real RC details reconcile with compatibility, strict output and public gaps", () => {
  expect(details).toHaveLength(772);
  expect(details.filter(({ coverage }) => coverage.result === "compared")).toHaveLength(83);
  expect(details.filter(({ comparison }) => comparison?.compatibility === "pass")).toHaveLength(83);
  expect(details.filter(({ comparison }) => comparison?.compatibility === "fail")).toHaveLength(0);
  expect(replay.comparison).toEqual({ compatibility: { pass: 83, fail: 0, unknown: 0 }, strict: { pass: 29, fail: 3, unknown: 51 } });
  expect(replay.observedOutput.count).toBe(45);
  expect(replay.resolutionTrace).toMatchObject({ count: 4, matched: 4 });
  const listOnly = dispositions.cases.find(({ id }) => id === "TestTscListFilesOnly/tsc/loose_file")!;
  expect(listOnly).toMatchObject({ disposition: "public-interface-gap", restored: true, executed: true, comparison: "not-compared" });
  const casing = dispositions.cases.find(({ id }) => id === "TestForceConsistentCasingInFileNames/tsc/two_files_exist_on_disk_that_differs_only_in_casing")!;
  expect(casing).toMatchObject({ disposition: "public-interface-gap", restored: true, executed: false, comparison: "not-compared" });
});

test("cold-incremental evidence contains only portable RC receipts", () => {
  expect(Object.keys(coldPins)).toHaveLength(25);
  expect(coldReceipts).toHaveLength(22);
  expect(new Set(coldReceipts.map(({ id }) => id)).size).toBe(22);
  for (const receipt of coldReceipts) {
    expect(receipt.version).toBe("7.1.1-rc");
    expect(receipt.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(receipt.path.startsWith("/") || receipt.path.startsWith("../")).toBe(false);
    expect(receipt.resolvedPath).toBeUndefined();
    expect(dispositions.cases.find(({ id }) => id === receipt.id)).toMatchObject({ disposition: "typecheck-compared", comparison: "pass" });
  }
});

test.skipIf(checkout === undefined)("all RC cold pins and observer sources revalidate against the pinned checkout", () => {
  for (const source of lock.inventory.sources.filter(({ path }) => path.startsWith("tsc/"))) {
    expect(sha256(readFileSync(join(checkout!, source.path)))).toBe(source.sha256);
  }
  for (const id of Object.keys(coldPins)) {
    const record = inventory.records.find((entry) => entry.id === id)!;
    const capture = inventory.captured.find((entry) => entry.id === id)!;
    expect(inventory.programs?.some((entry) => entry.id === id && entry.pass === "incremental")).toBe(true);
    expect(coldIncrementalBuildInfo(record, capture, capture.files, capture.cwd, checkout, "rc")).toHaveProperty("path");
  }
  const id = "TestTscIncremental/tsc/serializing_composite_project";
  const record = inventory.records.find((entry) => entry.id === id)!;
  const capture = inventory.captured.find((entry) => entry.id === id)!;
  expect(coldIncrementalBuildInfo(record, capture, capture.files, capture.cwd, checkout, "beta")).toHaveProperty("reason");
});

test.skipIf(checkout === undefined)("the RC plan's 84 references come from actual restoration and library gates", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tsc-rc-cli-evidence-"));
  try {
    const fixture = deliverFixtureLibs({ nativeBinary: pinnedNpmNative().native.path, corpusRoot: checkout!, directory });
    const coldIncremental = new Map<string, string>();
    const cases = plannedOfficialCliCases(inventory, { fixture, checkout, coldIncremental, explainFiles: new Map(), colorCases: new Map() });
    let restored = 0, references = 0;
    for (const entry of cases) {
      const input = await entry.restore();
      if (input.status === "ok") restored++;
      const reference = await entry.reference();
      if (reference.status === "ok") references++;
    }
    expect({ restored, references, cold: coldIncremental.size }).toEqual({ restored: 85, references: 84, cold: 22 });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 20_000);
