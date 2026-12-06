import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { API } from "typescript-7-1/async";
import { createFileSystemWithLib } from "typescript-7-1/fs";
import { API as BetaAPI } from "typescript-7-1-beta/async";
import { createFileSystemWithLib as createBetaFileSystemWithLib } from "typescript-7-1-beta/fs";
import { Ts7ApiAdapter } from "../src/adapters/ts7-api.ts";
import { extractPinnedSourceFileBytes, pinnedSourceFileContentHash, pinnedTs7RawByteTransport, TS71_RAW_BYTE_LAYOUTS } from "../src/program-byte-receipt.ts";
import { verifyProgramDelivery } from "../src/program-receipt.ts";
import { projectInputEvidence, runProjectCase } from "../src/project-runner.ts";
import referenceLock from "../config/official-ts71-reference.json";
import { executableEntries, verifyOfficialInventory } from "../src/official-inventory.ts";
import { verifyProgramPhaseEvidence } from "../src/program-phase-evidence.ts";
import { programRawByteFiles, validateProjectInput, type ProjectInput } from "../src/project-input.ts";
import { sha256 } from "../src/provenance.ts";
import { officialProjectCase } from "../scripts/official-project-suite.ts";
import { createAdapter } from "../src/adapters/index.ts";

// Official ID compiler/regexInvalidUtf8WithUnicodeFlag.ts#default. Only the
// minimal fixture and its locked receipts are copied; no corpus is added.
const OFFICIAL_ID = "compiler/regexInvalidUtf8WithUnicodeFlag.ts#default";
const VIRTUAL = "/.src/regexInvalidUtf8WithUnicodeFlag.ts";
const RELATIVE = ".src/regexInvalidUtf8WithUnicodeFlag.ts";
const BYTES = Buffer.from("2f802f750a", "hex");
const BYTES_SHA256 = "35ec9883467930c4c3d91bd6cc8d20cc5c7e8a24a6e42f04678b3ba204615a32";
const REPLACEMENT_SHA256 = "1be6db08f8df6218463685bf9b23baf9f94df7bd05a740c6d631adb4ca037e33";
const SOURCE_SHA256 = "1bb19e50ff76a078d82daafe03ca22f9affd62f9a69ed75c42b996d8e138907b";
const nativeTest = test.skipIf(!["darwin-arm64", "linux-x64"].includes(`${process.platform}-${process.arch}`));
const OPTIONS = { newLine: 1, noErrorTruncation: true, skipDefaultLibCheck: true, target: 99 } as const;

function input(options: { raw?: boolean; tamperRawSha?: boolean } = {}): ProjectInput {
  const raw = options.raw !== false;
  return {
    cwd: ".src",
    files: [{ path: RELATIVE, text: BYTES.toString("utf8") }],
    invocation: { kind: "files", files: [RELATIVE], args: [] },
    program: {
      diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit", caseSensitive: true,
      compilerOptions: OPTIONS, preCompilerOptions: { ...OPTIONS, traceResolution: false },
      ...(raw ? { rawByteFiles: [{
        path: RELATIVE, contentBase64: BYTES.toString("base64"), size: BYTES.length,
        sha256: options.tamperRawSha === true ? REPLACEMENT_SHA256 : BYTES_SHA256,
      }] } : {}),
    },
  };
}

test("the pinned official invalid-UTF-8 bytes are a canonical byte input, not replacement text", () => {
  expect(sha256(Buffer.from(`// @target: esnext\n${BYTES.toString("latin1")}`, "latin1"))).toBe(SOURCE_SHA256);
  expect(sha256(BYTES)).toBe(BYTES_SHA256);
  expect(sha256(BYTES.toString("utf8"))).toBe(REPLACEMENT_SHA256);
  expect(BYTES.toString("utf8")).toBe("/\uFFFD/u\n");
  expect(validateProjectInput(input())).toEqual({ ok: true });
  // A hash for the UTF-8 replacement text cannot authorize the different bytes.
  expect(validateProjectInput(input({ tamperRawSha: true }))).toMatchObject({
    ok: false, issues: [{ code: "invalid-program-options" }],
  });
});

nativeTest("real pinned TS7: separate Program snapshots both retain the official bytes and normal phase receipts", async () => {
  const identity = pinnedTs7RawByteTransport("rc");
  expect(identity).toBeDefined();
  const adapter = new Ts7ApiAdapter({ programRoot: "/" });
  try {
    const project = input();
    const outcome = await adapter.checkProject(OFFICIAL_ID, project);
    expect(outcome.status).toBe("ok");
    expect(outcome.diagnostics).toEqual([]);
    expect(outcome.programEvidence?.delivery).toBeDefined();
    expect(outcome.programEvidence!.delivery!.pre.snapshotId).not.toBe(outcome.programEvidence!.delivery!.post.snapshotId);
    expect(verifyProgramDelivery(project, outcome.programEvidence, true)).toBeUndefined();
    for (const pass of [outcome.programEvidence!.delivery!.pre, outcome.programEvidence!.delivery!.post]) {
      expect(pass.rawByteTransport).toMatchObject({ kind: "adapter-owned-host-mount",
        sdkSha256: identity!.sdkSha256, nativeSha256: identity!.nativeSha256,
        mounts: { [VIRTUAL]: { host: true } } });
      expect(pass.rawByteReceipts).toEqual({ [VIRTUAL]: {
        sha256: BYTES_SHA256, size: BYTES.length, contentHash: expect.stringMatching(/^[a-f0-9]{32}$/),
      } });
    }
    expect(() => verifyProgramPhaseEvidence(outcome.programEvidence, outcome.diagnostics, outcome.fullText ?? "", {
      emitDeclarations: false, captureSuggestions: false, projectFiles: [RELATIVE],
    })).not.toThrow();
  } finally { await adapter.close(); }
}, 30_000);

nativeTest("real pinned TS7: tampered returned raw-byte hash and UTF-8 substitution never pass", async () => {
  const adapter = new Ts7ApiAdapter({ programRoot: "/" });
  try {
    const control = await adapter.checkProject(OFFICIAL_ID, input());
    expect(verifyProgramDelivery(input(), control.programEvidence, true)).toBeUndefined();

    // A text-only candidate path (even with the exact replacement bytes) does
    // not satisfy the raw-byte delivery gate.
    const substituted = await adapter.checkProject(`${OFFICIAL_ID}-text`, input({ raw: false }));
    expect(substituted.status).toBe("ok");
    // The text-only control is internally consistent on its own.
    expect(verifyProgramDelivery(input({ raw: false }), substituted.programEvidence)).toBeUndefined();
    // It cannot satisfy the official raw-byte input's delivery contract.
    expect(verifyProgramDelivery(input(), substituted.programEvidence, true)).toBeDefined();

    for (const mutate of [
      (p: NonNullable<typeof control.programEvidence>) => {
        (p.delivery!.pre.rawByteReceipts as Record<string, { sha256: string; size: number; contentHash?: string }>)[VIRTUAL] = { ...p.delivery!.pre.rawByteReceipts![VIRTUAL]!, sha256: REPLACEMENT_SHA256 };
      },
      (p: NonNullable<typeof control.programEvidence>) => {
        (p.delivery!.post.rawByteReceipts as Record<string, { sha256: string; size: number; contentHash?: string }>)[VIRTUAL] = { ...p.delivery!.post.rawByteReceipts![VIRTUAL]!, sha256: REPLACEMENT_SHA256 };
      },
      (p: NonNullable<typeof control.programEvidence>) => {
        p.delivery!.pre.rawByteTransport!.nativeSha256 = "0".repeat(64);
      },
      (p: NonNullable<typeof control.programEvidence>) => {
        p.delivery!.pre.rawByteTransport!.mounts = { "/.src/other.ts": { host: true } };
      },
      (p: NonNullable<typeof control.programEvidence>) => {
        (p.delivery!.pre.rawByteReceipts as Record<string, { sha256: string; size: number; contentHash?: string }>)[VIRTUAL] = { ...p.delivery!.pre.rawByteReceipts![VIRTUAL]!, contentHash: undefined };
      },
    ]) {
      const proof = structuredClone(control.programEvidence!);
      mutate(proof);
      expect(verifyProgramDelivery(input(), proof, true)).toBeDefined();
    }

    // A receipt claiming the replacement text's byte hash is rejected even if
    // the required native content hash and transport fields are present.
    const proof = structuredClone(control.programEvidence!);
    (proof.delivery!.pre.rawByteReceipts as Record<string, { sha256: string; size: number; contentHash?: string }>)[VIRTUAL] = { sha256: REPLACEMENT_SHA256, size: 7, contentHash: "0".repeat(32) };
    expect(verifyProgramDelivery(input(), proof, true)).toContain("原生 SourceFile 字节");
  } finally { await adapter.close(); }
}, 30_000);

test("nonverified SDK/backend identity fails closed before any raw-byte Program snapshot", async () => {
  let snapshots = 0;
  const fake = {
    async parseCommandLine() { return { fileNames: [], raw: {}, errors: [] }; },
    async createProgram() { throw new Error("unused"); },
    async createSnapshot() { snapshots++; throw new Error("must not run"); },
    async close() {},
  };
  const adapter = new Ts7ApiAdapter({ programRoot: "/", programApiFactory: async () => fake as never });
  try {
    const outcome = await adapter.checkProject(OFFICIAL_ID, input());
    expect(snapshots).toBe(0);
    expect(outcome).toMatchObject({ status: "skip", executed: false });
    expect(outcome.message ?? "").toContain("不是已核实");
  } finally { await adapter.close(); }
}, 30_000);

test("materialization refuses raw-byte input so unrelated CLI paths remain text-only", async () => {
  const { materializeProjectInput } = await import("../src/project-input.ts");
  const dir = mkdtempSync(join(tmpdir(), "tsc-raw-byte-cli-guard-"));
  try {
    expect(() => materializeProjectInput(dir, input())).toThrow("raw-byte");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("official receipt binds raw bytes to fixtureFiles and rejects a mismatched byte/hash pair", async () => {
  const { applyOfficialRunnerReceipt } = await import("../src/official-runner-receipt.ts");
  const base = input();
  const receipt = {
    cwd: "/.src", baseDirectory: "/.src", rootFiles: [VIRTUAL], compilerOptions: OPTIONS,
    caseSensitive: true, captureSuggestions: false,
    fixtureFiles: { [VIRTUAL]: BYTES_SHA256 }, fixtureLinks: {},
  } as const;
  const fixture = { fixtureFiles: receipt.fixtureFiles, fixtureLinks: receipt.fixtureLinks,
    fixtureBytes: { [VIRTUAL]: BYTES.toString("base64") } };
  expect(applyOfficialRunnerReceipt(base, receipt, fixture)).toMatchObject({
    status: "ok", input: { program: { rawByteFiles: [{
      path: RELATIVE, contentBase64: BYTES.toString("base64"), size: BYTES.length, sha256: BYTES_SHA256,
    }] } },
  });
  expect(applyOfficialRunnerReceipt(base, { ...receipt, fixtureFiles: { [VIRTUAL]: REPLACEMENT_SHA256 } }, {
    ...fixture, fixtureFiles: { [VIRTUAL]: REPLACEMENT_SHA256 },
  })).toMatchObject({
    status: "uncovered", reason: expect.stringContaining("raw-byte 单元摘要"),
  });
  expect(applyOfficialRunnerReceipt(base, receipt, { ...fixture, fixtureBytes: { [VIRTUAL]: Buffer.from("2fefbfbd2f750a", "hex").toString("base64") } })).toMatchObject({
    status: "uncovered", reason: expect.stringContaining("raw-byte 单元摘要"),
  });
});

nativeTest("pin-specific byte extraction rejects header mismatches and returns exact bytes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tsc-raw-byte-extract-"));
  const host = join(dir, "source");
  writeFileSync(host, BYTES);
  const api = new API({ cwd: "/.src", useCaseSensitiveFileNames: true });
  try {
    const snapshot = await api.createSnapshot({
      fileSystem: createFileSystemWithLib([], { symlinks: { [VIRTUAL]: { target: host, host: true } } }),
      createPrograms: [{ rootFiles: [VIRTUAL], compilerOptions: { newLine: 1, noErrorTruncation: true,
        skipDefaultLibCheck: true, target: 99 } as Record<string, unknown> }], ensurePrograms: true,
    });
    try {
      const program = snapshot.operation!.createdPrograms![0]!;
      const source = await program.getSourceFile(VIRTUAL);
      expect(source).toBeDefined();
      const bytes = extractPinnedSourceFileBytes(source, "rc");
      expect(Buffer.from(bytes!).toString("hex")).toBe(BYTES.toString("hex"));
      expect(sha256(bytes!)).toBe(BYTES_SHA256);
      expect(extractPinnedSourceFileBytes(source, "beta")).toBeUndefined();
      expect(pinnedSourceFileContentHash(source)).toBe("d167841e2a2607ed5ce8b361c4520839");
      // The SDK's native _decoder is WTF-8; the invalid 0x80 is not a
      // surrogate, so it still decodes to U+FFFD. Never accept this text.
      expect((source as { text: string }).text).toBe("/\uFFFD/u\n");
      const original = (source as unknown as { view: DataView }).view;
      for (const [offset, value] of [[0, 0], [24, 0], [28, original.byteLength], [32, 0], [36, 0], [40, 0]] as const) {
        const view = new DataView(original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength));
        view.setUint32(offset, value, true);
        const changed = Object.create(Object.getPrototypeOf(source), Object.getOwnPropertyDescriptors(source));
        Object.defineProperties(changed, { view: { value: view }, _sourceFile: { value: changed },
          nodes: { value: [undefined, changed] } });
        expect(extractPinnedSourceFileBytes(changed, "rc")).toBeUndefined();
      }
    } finally { await snapshot.dispose(); }
  } finally { await api.close(); rmSync(dir, { recursive: true, force: true }); }
}, 30_000);

nativeTest("Beta raw bytes retain their own explicit protocol-9/SourceFile-308 layout", async () => {
  expect(TS71_RAW_BYTE_LAYOUTS.beta).toMatchObject({ sourceFileProtocol: 9, sourceFileKind: 308 });
  expect(TS71_RAW_BYTE_LAYOUTS.rc).toMatchObject({ sourceFileProtocol: 9, sourceFileKind: 307 });
  expect(pinnedTs7RawByteTransport("beta")).toBeDefined();
  const dir = mkdtempSync(join(tmpdir(), "tsc-raw-byte-beta-extract-"));
  const host = join(dir, "source");
  writeFileSync(host, BYTES);
  const api = new BetaAPI({ cwd: "/.src", useCaseSensitiveFileNames: true });
  try {
    const snapshot = await api.createSnapshot({
      fileSystem: createBetaFileSystemWithLib([], { symlinks: { [VIRTUAL]: { target: host, host: true } } }),
      createPrograms: [{ rootFiles: [VIRTUAL], compilerOptions: { ...OPTIONS } }], ensurePrograms: true,
    });
    try {
      const source = await snapshot.operation!.createdPrograms![0]!.getSourceFile(VIRTUAL);
      expect(Buffer.from(extractPinnedSourceFileBytes(source, "beta")!).toString("hex")).toBe(BYTES.toString("hex"));
      expect(extractPinnedSourceFileBytes(source, "rc")).toBeUndefined();
    } finally { await snapshot.dispose(); }
  } finally { await api.close(); rmSync(dir, { recursive: true, force: true }); }
}, 30_000);

nativeTest("temp scratch is owned by the adapter and removed after both snapshots", async () => {
  const adapter = new Ts7ApiAdapter({ programRoot: "/" });
  try {
    const outcome = await adapter.checkProject(OFFICIAL_ID, input());
    expect(outcome.status).toBe("ok");
    // The receipt intentionally never records a host path. Only the verified
    // virtual mount exists; the per-invocation scratch is gone after return.
    expect(() => verifyProgramPhaseEvidence(outcome.programEvidence, outcome.diagnostics, outcome.fullText ?? "", {
      emitDeclarations: false, captureSuggestions: false, projectFiles: [RELATIVE],
    })).not.toThrow();
    expect(outcome.programEvidence!.delivery!.pre.rawByteTransport?.mounts).toEqual({ [VIRTUAL]: { host: true } });
  } finally { await adapter.close(); }
}, 30_000);

nativeTest("failed snapshot removes the adapter-owned raw scratch before returning", async () => {
  const { executeOfficialProgramInput } = await import("../src/adapters/project-async.ts");
  const calls: { mount?: string } = {};
  const api = {
    async createSnapshot(params: { fileSystem?: { symlinks?: Record<string, { target: string; host?: boolean }> } }) {
      calls.mount = Object.values(params.fileSystem?.symlinks ?? {}).find((link) => link.host === true)?.target;
      return {
        id: 1, operation: { createdPrograms: [] }, getProjects() { return []; }, async dispose() {},
      };
    },
    async close() {},
  } as never;
  expect(programRawByteFiles(input())).toHaveLength(1);
  const outcome = await executeOfficialProgramInput(api, "cancel", input(), { programRoot: "/", sdkLibraryFiles: [], allowRawByteTransport: true, rawByteRelease: "rc" });
  expect(outcome.status).toBe("skip");
  expect(calls.mount).toBeDefined();
  // The scratch is per invocation and must be gone after a failed snapshot.
  expect(existsSync(dirname(calls.mount!))).toBe(false);
}, 30_000);

nativeTest("official source + runner receipt end to end: restore, two passes, reference and receipts", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-raw-byte-official-"));
  const sourceId = "compiler/regexInvalidUtf8WithUnicodeFlag.ts";
  try {
    const source = Buffer.concat([Buffer.from("2f2f20407461726765743a2065736e6578740a", "hex"), BYTES]);
    const sourceFile = join(checkout, "tsc/testdata/tests/cases", sourceId);
    mkdirSync(dirname(sourceFile), { recursive: true });
    writeFileSync(sourceFile, source);
    const officialJson = gunzipSync(readFileSync(new URL("../config/evidence/ts71/program.json.gz", import.meta.url)));
    expect(sha256(officialJson)).toBe(referenceLock.program.inventorySha256);
    const inventory = verifyOfficialInventory(JSON.parse(officialJson.toString("utf8")));
    const entry = executableEntries(inventory).find(({ id }) => id === OFFICIAL_ID)!;
    expect(entry.sourceSha256).toBe(SOURCE_SHA256);
    const plan = officialProjectCase(checkout, entry, { requireRunnerInput: true });
    const restored = await plan.restore();
    expect(restored).toMatchObject({ status: "ok", input: { program: { rawByteFiles: [{
      path: RELATIVE, contentBase64: BYTES.toString("base64"), size: BYTES.length, sha256: BYTES_SHA256,
    }] } } });
    if (restored.status !== "ok") throw new Error(restored.reason);
    expect(await plan.reference()).toEqual({ status: "ok", outcome: { diagnostics: [], fullText: "" } });
    expect(projectInputEvidence(restored.input).files).toEqual([{ path: RELATIVE, sha256: BYTES_SHA256 }]);
    const reference = await plan.reference();
    const adapter = await createAdapter("ts7-api", { officialProgram: true });
    try {
      const row = await runProjectCase(entry.id, restored, reference, async (id, input) => {
        const outcome = await adapter.checkProject!(id, input);
        expect(outcome.status).toBe("ok");
        expect(verifyProgramDelivery(input, outcome.programEvidence, true)).toBeUndefined();
        expect(() => verifyProgramPhaseEvidence(outcome.programEvidence, outcome.diagnostics, outcome.fullText ?? "", {
          emitDeclarations: false, captureSuggestions: false, projectFiles: input.files.map((file) => file.path),
        })).not.toThrow();
        return outcome;
      }, undefined, true);
      expect(row).toMatchObject({ coverage: { result: "compared", restored: true, executed: true }, expected: [], actual: [] });
      writeFileSync(sourceFile, Buffer.concat([source.subarray(0, source.length - BYTES.length), Buffer.from(BYTES.toString("utf8"))]));
      expect(await officialProjectCase(checkout, entry, { requireRunnerInput: true }).restore()).toMatchObject({
        status: "uncovered", reason: expect.stringContaining("摘要不符"),
      });
    } finally { await adapter.close?.(); }
  } finally { rmSync(checkout, { recursive: true, force: true }); }
}, 30_000);
