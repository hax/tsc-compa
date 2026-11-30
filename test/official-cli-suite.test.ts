import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parsePrettyDiagnostics } from "../src/adapters/pretty-diagnostics.ts";
import { assessCliAssertions, resolutionVerdict, normalizeCandidateAbsolutePaths, normalizeCandidateOutcome, normalizeCapturedReferencePaths, plannedOfficialCliCases, preparedHasExplainFiles } from "../scripts/official-cli-suite.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { OFFICIAL_CLI_RUNNER_COMMIT } from "../src/official-cli-fixture.ts";
import { tscProjectParse } from "../src/adapters/tsc-cli.ts";
import { compareDiagnostics } from "../src/comparison.ts";
import { runProjectCase } from "../src/project-runner.ts";

const cwd = "/work/project";
const args = ["--noEmit", "src/main.ts"];
const oneShot = { test: "TestCheck", scenario: "main", baseline: "tsc", id: "TestCheck/tsc/main", baselineId: "tsc/main", kind: "check", args, argsPresent: true,
  cwd, edits: 0, envKeys: [], outputIsTTY: false, ignoreCase: false, windowsStyleRoot: "", restoration: "one-shot-check-candidate" };
const capture = { test: "captured-official-cli", id: oneShot.id, baselineId: oneShot.baselineId, cwd, args, files: [{ path: `${cwd}/src/main.ts`, content: "export {};" }],
  output: "", status: 0, diagnostics: 0 };

/** Test input for parser/integration checks, independent of the real Program receipt. */
const noDefaultLibProgram = (id: string) => ({ id, pass: "non-incremental", sourceFileCount: 1, defaultLibs: [], testLibs: [] });

function plan(records: readonly unknown[], captured: readonly unknown[] = [capture], programs: readonly unknown[] = records.map((entry) => noDefaultLibProgram((entry as { id: string }).id))) {
  // Declare the observers this synthetic evidence is meant to represent; a
  // build record backed by a receipt requires the build observer.
  return plannedOfficialCliCases(verifyCliInventory({ runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records, captured, programs,
    observedPasses: ["non-incremental", "incremental", "build"] }));
}

test("CLI suite preserves captured argv and trees; reports unsupported IDs individually", async () => {
  const build = { ...oneShot, baseline: "tsbuild", id: "tsbuild/main", kind: "build", args: ["--build"], restoration: "not-supported", reason: "build not restored" };
  const missingCapture = { ...oneShot, id: "tsc/without-receipt" };
  const cases = plan([oneShot, build, missingCapture]);
  expect(cases.map(({ id }) => id)).toEqual([oneShot.id, build.id, missingCapture.id]);
  expect(await cases[0]!.restore()).toEqual({ status: "ok", input: {
    cwd: ".", invocation: { kind: "cli", args }, files: [{ path: "src/main.ts", text: "export {};" }],
  } });
  expect(await cases[0]!.reference()).toMatchObject({ status: "ok", outcome: { diagnostics: [], fullText: "", exitCode: 0 } });
  expect(await cases[1]!.restore()).toEqual({ status: "uncovered", reason: "build not restored" });
  expect(await cases[2]!.restore()).toMatchObject({ status: "uncovered" });
});

test("calls sharing one baseline remain separate; absent zero evidence is not a comparison", async () => {
  const other = { ...oneShot, id: "OtherTest/tsc/main", test: "OtherTest" };
  expect(plan([oneShot, other]).map(({ id }) => id)).toEqual([oneShot.id, other.id]);
  const [withoutConfirmation] = plan([oneShot], [{ ...capture, diagnostics: undefined }]);
  expect(await withoutConfirmation!.restore()).toMatchObject({ status: "ok" });
  expect(await withoutConfirmation!.reference()).toMatchObject({ status: "uncovered" });
});

test("diagnostic fixture is used only when the current capture matches its bytes, call and output", async () => {
  const diagnostic = { id: oneShot.id, baselineId: oneShot.baselineId, test: oneShot.test, cwd: "." as const,
    sourceCwd: cwd, args, files: [{ path: "src/main.ts", text: "export {};" }],
    expected: { status: 2, stdout: "src/main.ts(1,1): error TS2322: Example.\n", diagnostics: [] } };
  const evidence = { ...capture, output: diagnostic.expected.stdout, status: 2, diagnostics: undefined };
  const inventoryFor = (changed: typeof evidence) => verifyCliInventory({ runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [oneShot], captured: [changed],
    programs: [noDefaultLibProgram(oneShot.id)] });
  const [matched] = plannedOfficialCliCases(inventoryFor(evidence));
  expect(await matched!.restore()).toMatchObject({ status: "ok", input: { invocation: { kind: "cli", args } } });
  expect(await matched!.reference()).toMatchObject({ status: "ok", outcome: { exitCode: 2, diagnostics: [{ code: 2322 }] } });
  const [mismatch] = plannedOfficialCliCases(inventoryFor({ ...evidence, output: evidence.output.replace("Example.", "Changed.") }));
  expect(await mismatch!.restore()).toMatchObject({ status: "ok" });
  expect(await mismatch!.reference()).toMatchObject({ status: "ok", outcome: { diagnostics: [{ message: "Changed." }] } });
});

test("relative project invocations and default argv produce the captured tree", async () => {
  const projectArgs = ["-p", "tsconfig.json"];
  const projectRecord = { ...oneShot, id: "TestProject/tsc/config", baselineId: "tsc/config", args: projectArgs };
  const projectCapture = { ...capture, id: projectRecord.id, baselineId: projectRecord.baselineId, args: projectArgs,
    files: [{ path: `${cwd}/tsconfig.json`, content: '{"files":["src/main.ts"]}' }, { path: `${cwd}/src/main.ts`, content: "export {};" }] };
  const [project] = plan([projectRecord], [projectCapture]);
  expect(await project!.restore()).toEqual({ status: "ok", input: {
    cwd: ".", invocation: { kind: "cli", args: projectArgs },
    files: [{ path: "src/main.ts", text: "export {};" }, { path: "tsconfig.json", text: '{"files":["src/main.ts"]}' }],
  } });
  expect(await project!.reference()).toMatchObject({ status: "ok" });

  const defaultRecord = { ...oneShot, id: "TestProject/tsc/default", baselineId: "tsc/default", args: [], argsPresent: true };
  const defaultCapture = { ...projectCapture, id: defaultRecord.id, baselineId: defaultRecord.baselineId, args: [] };
  expect(await plan([defaultRecord], [defaultCapture])[0]!.restore()).toMatchObject({ status: "ok", input: { invocation: { kind: "cli", args: [] } } });
});

test("sibling config directories and workspace links are delivered under a shared root", async () => {
  const siblingArgs = ["--explainFiles"];
  const configCwd = "/home/src/projects/myproject";
  const configRecord = { ...oneShot, id: "TestTscExtends/tsc/configDir_template", baselineId: "tsc/configDir template", cwd: configCwd, args: siblingArgs };
  const configCapture = { ...capture, id: configRecord.id, baselineId: configRecord.baselineId, cwd: configCwd, args: siblingArgs,
    files: [
      { path: "/home/src/projects/configs/first/tsconfig.json", content: '{"extends":"../second/tsconfig.json"}' },
      { path: "/home/src/projects/configs/second/tsconfig.json", content: '{"files":["${configDir}/main.ts"]}' },
      { path: `${configCwd}/tsconfig.json`, content: '{"extends":"../configs/first/tsconfig.json"}' },
      { path: `${configCwd}/main.ts`, content: "export {};" },
    ], output: "" };
  const restored = await plan([configRecord], [configCapture])[0]!.restore();
  expect(restored).toEqual({ status: "ok", input: {
    cwd: "myproject",
    invocation: { kind: "cli", args: siblingArgs },
    files: [
      { path: "configs/first/tsconfig.json", text: '{"extends":"../second/tsconfig.json"}' },
      { path: "configs/second/tsconfig.json", text: '{"files":["${configDir}/main.ts"]}' },
      { path: "myproject/main.ts", text: "export {};" },
      { path: "myproject/tsconfig.json", text: '{"extends":"../configs/first/tsconfig.json"}' },
    ],
  } });

  const workspaceCwd = "/home/src/projects/component-type-checker/packages/app";
  const workspaceArgs = ["--traceResolution"];
  const workspaceRecord = { ...oneShot, id: "TestWorkspace/tsc/captured_layout", baselineId: "tsc/captured layout", cwd: workspaceCwd, args: workspaceArgs };
  const workspaceCapture = { ...capture, id: workspaceRecord.id, baselineId: workspaceRecord.baselineId, cwd: workspaceCwd, args: workspaceArgs,
    files: [
      { path: "/home/src/projects/component-type-checker/node_modules/.pnpm/pkg/package.json", content: "{}" },
      { path: `${workspaceCwd}/tsconfig.json`, content: '{"files":["src/app.ts"]}' },
      { path: `${workspaceCwd}/src/app.ts`, content: "export {};" },
      { path: `${workspaceCwd}/node_modules/pkg`, symlink: "../../../node_modules/.pnpm/pkg" },
    ], output: "" };
  expect(await plan([workspaceRecord], [workspaceCapture])[0]!.restore()).toMatchObject({
    status: "ok", input: { cwd: "packages/app", invocation: { kind: "cli", args: workspaceArgs },
      files: [
        { path: "node_modules/.pnpm/pkg/package.json", text: "{}" },
        { path: "packages/app/node_modules/pkg", kind: "symlink", target: "../../../node_modules/.pnpm/pkg" },
        { path: "packages/app/src/app.ts", text: "export {};" },
        { path: "packages/app/tsconfig.json", text: '{"files":["src/app.ts"]}' },
      ] },
  });
});

test.each([
  ["TestTscExtends/tsc/resolves_the_symlink_path", "/users/user/projects/myproject", "/users/user/projects/myconfigs"],
  ["TestTscModuleResolution/tsc/pnpm_style_layout", "/home/src/projects/component-type-checker/packages/app", "/home/src/projects/component-type-checker"],
])("historical capture %s cannot run without its original links", async (id, capturedCwd, siblingRoot) => {
  const projectArgs = ["-p", "tsconfig.json"];
  const record = { ...oneShot, id, cwd: capturedCwd, args: projectArgs };
  const [entry] = plan([record], [{ ...capture, id, cwd: capturedCwd, args: projectArgs, files: [
    { path: `${capturedCwd}/tsconfig.json`, content: "{}" },
    { path: `${siblingRoot}/node_modules/dep/index.ts`, content: "export {};" },
  ] }]);
  const restored = await entry!.restore();
  const reference = await entry!.reference();
  expect(restored).toMatchObject({ status: "uncovered", reason: expect.stringContaining("symlink") });
  if (restored.status !== "uncovered") throw new Error("incomplete capture must stay uncovered");
  expect(reference).toEqual(restored);
  let calls = 0;
  const row = await runProjectCase(id, restored, reference, async (caseId) => {
    calls++;
    return { id: caseId, status: "ok", diagnostics: [] };
  });
  expect(calls).toBe(0);
  expect(row.coverage).toMatchObject({ result: "uncovered", stage: "input", restored: false, executed: false });
});

test("runner library captures cannot silently become project inputs", async () => {
  const lib = "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts";
  const [entry] = plan([oneShot], [{ ...capture, files: [...capture.files, { path: lib, content: "declare const lib: true;" }] }]);
  expect(await entry!.restore()).toMatchObject({ status: "uncovered", reason: expect.stringContaining("runner-provided library") });
});

test("absolute project paths, escaping file paths and build are not substituted", async () => {
  for (const [id, badArgs] of [
    ["TestProject/tsc/absolute", ["-p", `${cwd}/tsconfig.json`]],
    ["TestProject/tsc/escape", ["--noEmit", "../missing.ts"]],
    ["TestProject/tsc/build", ["--build"]],
  ] as const) {
    const record = { ...oneShot, id, baselineId: `tsc/${id.split("/").at(-1)}`, args: badArgs };
    const [entry] = plan([record], [{ ...capture, id, baselineId: record.baselineId, args: badArgs }]);
    expect(await entry!.restore()).toMatchObject({ status: "uncovered" });
    expect(await entry!.reference()).toMatchObject({ status: "uncovered" });
  }
});

test("a missing explicit root is delivered as original argv, not filled in or skipped", async () => {
  const rawArgs = ["--noEmit", "missing.ts"];
  const record = { ...oneShot, args: rawArgs };
  const missing = { ...capture, args: rawArgs, files: [], diagnostics: undefined, status: 2,
    output: "error TS6053: File 'missing.ts' not found.\n" };
  const expectedInput = { cwd: ".", invocation: { kind: "cli" as const, args: rawArgs }, files: [] };
  const [withReceipt] = plan([record], [missing]);
  expect(await withReceipt!.restore()).toEqual({ status: "ok", input: expectedInput });
  expect(await withReceipt!.reference()).toMatchObject({ status: "ok", outcome: { diagnostics: [{ code: 6053 }] } });
  const [withoutReceipt] = plan([record], [missing], []);
  expect(await withoutReceipt!.restore()).toEqual({ status: "ok", input: expectedInput });
  expect(await withoutReceipt!.reference()).toMatchObject({ status: "uncovered", reason: expect.stringContaining("没有记录 Program") });
});

test("unverified response files are not delivered to the host CLI, even with an empty capture", async () => {
  for (const path of ["@options.rsp", "@../options.rsp", "@/options.rsp"]) {
    const rawArgs = ["--noEmit", path];
    const [entry] = plan([{ ...oneShot, args: rawArgs }], [{ ...capture, args: rawArgs, files: [] }]);
    expect(await entry!.restore()).toEqual({ status: "uncovered", reason: "argv contains an unverified response file" });
    expect(await entry!.reference()).toMatchObject({ status: "uncovered" });
  }
});

test("strict plaintext references require positioned and unpositioned diagnostics to be complete", async () => {
  const output = "src/main.ts(1,1): error TS2322: Example.\nerror TS18003: No inputs were found.\n";
  const record = { ...oneShot, id: "TestProject/tsc/mixed", baselineId: "tsc/mixed" };
  const [entry] = plan([record], [{ ...capture, id: record.id, baselineId: record.baselineId, output, status: 2, diagnostics: undefined }]);
  expect(await entry!.reference()).toMatchObject({ status: "ok", outcome: { diagnostics: [
    { file: "src/main.ts", code: 2322 }, { code: 18003, location: null },
  ] } });
});

test("expanded root normalizes official and candidate paths against the same project root", async () => {
  const officialCwd = "/home/src/projects/myproject";
  const sibling = "/home/src/projects/configs/first/tsconfig.json";
  const rawArgs = ["-p", "tsconfig.json"];
  const record = { ...oneShot, id: "TestSiblingRoot/tsc/same_normalization", baselineId: "tsc/same normalization", cwd: officialCwd, args: rawArgs };
  const siblingCapture = { ...capture, id: record.id, baselineId: record.baselineId, cwd: officialCwd, args: rawArgs,
    files: [
      { path: sibling, content: "{}" },
      { path: `${officialCwd}/tsconfig.json`, content: "{}" },
    ],
    output: `${sibling}(1,1): error TS2322: Example.\n`, status: 2, diagnostics: undefined };
  const [entry] = plan([record], [siblingCapture]);
  const restored = await entry!.restore();
  const reference = await entry!.reference();
  if (restored.status !== "ok" || reference.status !== "ok") {
    throw new Error(`expected same-root reference, got restore=${JSON.stringify(restored)} reference=${JSON.stringify(reference)}`);
  }
  expect(reference.outcome.diagnostics).toMatchObject([{ file: "configs/first/tsconfig.json", code: 2322 }]);
  expect(normalizeCapturedReferencePaths(`${sibling}(1,1): error TS2322: Example.`, "/home/src/projects"))
    .toEqual({ status: "ok", text: "configs/first/tsconfig.json(1,1): error TS2322: Example." });

  const host = "/private/tmp/tsc-compa-project-SiblingRoot";
  const stdout = `${host}/configs/first/tsconfig.json(1,1): error TS2322: Example.\n`;
  const parsed = tscProjectParse(host, `${host}/myproject`, stdout, "", 2);
  if (parsed.status !== "ok") throw new Error("candidate fixture did not parse");
  const normalized = normalizeCandidateOutcome({ id: record.id, ...parsed, rawOutput: { stdout, stderr: "" } }, restored.input, true);
  expect(normalized.diagnostics.map(({ raw: _raw, ...diagnostic }) => diagnostic)).toEqual(reference.outcome.diagnostics);
  expect(compareDiagnostics(reference.outcome.diagnostics, normalized.diagnostics, {
    expectedOutput: reference.outcome.fullText, actualOutput: normalized.fullText,
  }).fields).toMatchObject({ location: "equal", message: "equal", output: "equal" });
  const compared = await runProjectCase(record.id, restored, reference, async (id) => ({ ...normalized, id }));
  expect(compared.coverage).toEqual({ result: "compared", restored: true, executed: true });
  expect(compared.comparison?.compatibility).toBe("pass");
});

test("parenthesized filename at nested cwd does not match its project-root namesake", async () => {
  const projectRoot = "/home/src/projects/workspace";
  const officialCwd = `${projectRoot}/packages/app`;
  const path = "src/gen(main).ts";
  const rawArgs = ["-p", "tsconfig.json"];
  const record = { ...oneShot, cwd: officialCwd, args: rawArgs };
  const host = "/private/tmp/tsc-compa-project-SiblingRoot";
  const hostCwd = `${host}/packages/app`;
  for (const header of [path, `${officialCwd}/${path}`]) {
    const output = `${header}(1,1):  error  TS2322: Example.\n`;
    const [entry] = plan([record], [{ ...capture, cwd: officialCwd, args: rawArgs, files: [
      { path: `${projectRoot}/${path}`, content: "" },
      { path: `${officialCwd}/${path}`, content: "" },
      { path: `${officialCwd}/tsconfig.json`, content: "{}" },
    ], output, status: 2, diagnostics: undefined }]);
    const restored = await entry!.restore();
    const reference = await entry!.reference();
    if (restored.status !== "ok" || reference.status !== "ok") throw new Error("expected comparable reference");
    expect(reference.outcome.diagnostics).toMatchObject([{ file: `packages/app/${path}`, code: 2322 }]);
    expect(reference.outcome.rawOutput?.stdout).toBe(output);
    const compare = (file: string) => runProjectCase(record.id, restored, reference, async (id, input) => {
      const stdout = `${file}(1,1): error TS2322: Example.\n`;
      const parsed = tscProjectParse(host, hostCwd, stdout, "", 2);
      if (parsed.status !== "ok") throw new Error("expected comparable candidate");
      return normalizeCandidateOutcome({ id, ...parsed, rawOutput: { stdout, stderr: "" } }, input, true);
    });
    expect(await compare(path)).toMatchObject({ coverage: { result: "compared" }, comparison: { compatibility: "pass", fields: { output: "equal" } } });
    expect(await compare(`${host}/${path}`)).toMatchObject({ coverage: { result: "compared" }, comparison: { compatibility: "fail" } });
  }
});

test("URLs in plaintext messages and continuations remain prose on both sides", async () => {
  const host = "/private/tmp/tsc-compa-project-UrlProse";
  const url = `https://aka.ms/ts6?path=${host}/src/main.ts`;
  const advice = "Visit https://aka.ms/ts6 for migration information.";
  const output = `src/main.ts(1,1): error TS2322: See ${url} for details.\n  ${advice}\n`;
  const [entry] = plan([oneShot], [{ ...capture, output, status: 2, diagnostics: undefined }]);
  const restored = await entry!.restore();
  const reference = await entry!.reference();
  if (restored.status !== "ok" || reference.status !== "ok") throw new Error("URL prose must remain comparable");
  expect(reference.outcome.fullText).toBe(output.trimEnd());
  const parsed = tscProjectParse(host, host, output, "", 2);
  if (parsed.status !== "ok") throw new Error("expected candidate to parse");
  const row = await runProjectCase(oneShot.id, restored, reference, async (id, input) =>
    normalizeCandidateOutcome({ id, ...parsed, rawOutput: { stdout: output, stderr: "" } }, input, true));
  expect(row).toMatchObject({ coverage: { result: "compared" }, comparison: { compatibility: "pass", fields: { message: "equal", output: "equal" } } });
});

test("capture and candidate absolute paths are rebased only from their owned roots", () => {
  expect(normalizeCapturedReferencePaths("tsconfig.json(1,1): error TS1: x", cwd)).toEqual({ status: "ok", text: "tsconfig.json(1,1): error TS1: x" });
  expect(normalizeCapturedReferencePaths(`${cwd}/src/main.ts(1,1): error TS1: x`, cwd)).toEqual({ status: "ok", text: "src/main.ts(1,1): error TS1: x" });
  expect(normalizeCapturedReferencePaths("/external/src/main.ts(1,1): error TS1: x", cwd)).toMatchObject({ status: "unsupported" });
  expect(normalizeCandidateAbsolutePaths("/private/tmp/tsc-compa-project-Abc/src/main.ts(1,1): error TS1: x"))
    .toEqual({ status: "ok", text: "src/main.ts(1,1): error TS1: x" });
  expect(normalizeCandidateAbsolutePaths("/private/tmp/tsc-compa-project-Abc"))
    .toEqual({ status: "ok", text: "." });
  expect(normalizeCandidateAbsolutePaths("/external/src/main.ts")).toMatchObject({ status: "unsupported" });
});

test("candidate continuation paths outside the harness root keep diagnostics but withdraw strict text", () => {
  const input = { files: [{ path: "src/main.ts", text: "export {};" }], cwd: ".", invocation: { kind: "cli" as const, args: ["--noEmit", "src/main.ts"] } };
  const outcome = normalizeCandidateOutcome({ id: "TestProject/tsc/candidate", status: "ok", diagnostics: [{
    file: "/private/tmp/tsc-compa-project-Abc/src/main.ts", line: 0, col: 0, code: 1, severity: "error", message: "x",
    fullText: "src/main.ts(1,1): error TS1: x\n  /sdk/lib/lib.d.ts",
  }], fullText: "src/main.ts(1,1): error TS1: x\n  /sdk/lib/lib.d.ts" }, input);
  expect(outcome).toMatchObject({ status: "ok", diagnostics: [{ file: "src/main.ts", code: 1 }] });
  expect(outcome.fullText).toBeUndefined();
});

test("--project is handled like -p and capture bytes remain the raw reference", async () => {
  const projectArgs = ["--project", "./tsconfig.json"];
  const record = { ...oneShot, id: "TestProject/tsc/long", baselineId: "tsc/long", args: projectArgs };
  const projectCapture = { ...capture, id: record.id, baselineId: record.baselineId, args: projectArgs,
    files: [{ path: `${cwd}/tsconfig.json`, content: '{"files":["src/main.ts"]}' }, { path: `${cwd}/src/main.ts`, content: "export {};" }],
    output: "src/main.ts(1,1): error TS2322: Example.\n", status: 2, diagnostics: undefined };
  const [entry] = plan([record], [projectCapture]);
  expect(await entry!.restore()).toMatchObject({ status: "ok", input: { invocation: { kind: "cli", args: projectArgs } } });
  expect(await entry!.reference()).toMatchObject({ status: "ok", outcome: { rawOutput: { stdout: projectCapture.output, stderr: "" } } });
});


test("captured pretty diagnostics parse into diagnostics and keep raw stdout bytes", async () => {
  const stdout = [
    "\u001b[96msrc/main.ts\u001b[0m:\u001b[93m1\u001b[0m:\u001b[93m7\u001b[0m - \u001b[91merror\u001b[0m\u001b[90m TS2322: \u001b[0mType 'string' is not assignable to type 'number'.",
    "",
    "\u001b[7m1\u001b[0m const x: number = \"s\";",
    "\u001b[7m \u001b[0m \u001b[91m      ~\u001b[0m",
    "",
    "  \u001b[96mtsconfig.json\u001b[0m:\u001b[93m2\u001b[0m:\u001b[93m3\u001b[0m - The expected type comes from here.",
    "    \u001b[7m2\u001b[0m {}",
    "    \u001b[7m \u001b[0m \u001b[96m  ~\u001b[0m",
    "",
    "",
    "Found 1 error in src/main.ts\u001b[90m:1\u001b[0m",
    "",
  ].join("\n");
  const [entry] = plan([oneShot], [{ ...capture, output: stdout, status: 2, diagnostics: undefined }]);
  const reference = await entry!.reference();
  expect(reference).toMatchObject({ status: "ok", outcome: {
    diagnostics: [{ file: "src/main.ts", line: 0, col: 6, code: 2322, related: [{ file: "tsconfig.json", line: 1, col: 2 }] }],
    rawOutput: { stdout },
    exitCode: 2,
  } });
  expect(reference.status === "ok" && reference.outcome.fullText).not.toContain("\u001b[");
  expect(reference.status === "ok" && reference.outcome.fullText).not.toContain("const x: number");
});

test("pretty references reject unknown stdout and summary/count disagreement", async () => {
  const valid = [
    "\u001b[96msrc/main.ts\u001b[0m:\u001b[93m1\u001b[0m:\u001b[93m7\u001b[0m - \u001b[91merror\u001b[0m\u001b[90m TS2322: \u001b[0mbad.",
    "\u001b[7m1\u001b[0m x",
    "\u001b[7m \u001b[0m \u001b[91m~\u001b[0m",
    "",
    "Found 1 error in src/main.ts\u001b[90m:1\u001b[0m",
    "",
  ].join("\n");
  for (const stdout of [
    `${valid.split("\n")[0]}\n`,
    valid.replace("bad.", "bad.\nunknown trace line"),
    valid.replace("Found 1 error", "Found 2 errors"),
    valid.replace(/Found .*\n/, "Found 1 error: fatal compiler worker aborted unexpectedly; output incomplete\n"),
    valid.replace("src/main.ts\u001b[90m:1", "src/main.ts\u001b[90m:99"),
    valid.replace("\u001b[7m1\u001b[0m x", "\u001b[7m1\u001b[0m x\u001b[2J"),
    valid.replace("Found 1 error", "  99 fatal compiler worker aborted unexpectedly\n  ~\nFound 1 error"),
    valid.replace("Found 1 error", "\u001b[7m99\u001b[0m unknown worker message\n\u001b[7m  \u001b[0m \u001b[91m~\u001b[0m\nFound 1 error"),
    valid.replace("\u001b[91merror\u001b[0m", "\u001b[91msomething-else\u001b[0m"),
    valid + "Errors  Files\n     2  src/main.ts:1\n",
  ]) {
    const [entry] = plan([oneShot], [{ ...capture, output: stdout, status: 2, diagnostics: undefined }]);
    expect(await entry!.reference()).toMatchObject({ status: "uncovered", reason: expect.stringContaining("pretty") });
  }
});

test("real pretty reference and candidate rebase every path field against their own root and preserve external prose", async () => {
  const fixture = JSON.parse(readFileSync(new URL("./fixtures/official-cli-pretty.actual.json", import.meta.url), "utf8"));
  const { capture: missing, record } = fixture.cases[1];
  const external = `${missing.cwd}-other/outside.ts`;
  const edit = (root: string) => missing.output
    .replace(`${missing.cwd}/src/`, `${root}/src/`)
    .replace(" not found.", ` not found. Alternate location: '${external}'.`);
  const [entry] = plan([record], [{ ...missing, output: edit(missing.cwd) }]);
  const reference = await entry!.reference();
  const restored = await entry!.restore();
  const host = "/private/tmp/tsc-compa-project-rebase-test";
  const stdout = edit(host);
  const parsed = tscProjectParse(host, host, stdout, "", missing.status);
  if (reference.status !== "ok" || restored.status !== "ok" || parsed.status !== "ok") throw new Error("relative diagnostic fixture did not parse");
  const compared = normalizeCandidateOutcome({ id: missing.id, ...parsed, rawOutput: { stdout, stderr: "" } }, restored.input, true);
  expect(reference.outcome.diagnostics[0]!.message).toContain("'src/");
  expect(reference.outcome.diagnostics[0]!.message).toContain(external);
  expect(reference.outcome.diagnostics[0]!.fullText).toContain(external);
  expect(compared.diagnostics).toEqual(reference.outcome.diagnostics);
  expect(compared.fullText).toBe(reference.outcome.fullText);
  expect(compareDiagnostics(reference.outcome.diagnostics, compared.diagnostics, {
    expectedOutput: reference.outcome.fullText, actualOutput: compared.fullText,
  }).fields).toMatchObject({ message: "equal", output: "equal" });
});


test("recorded TS7 pretty fixture is hash-bound and yields the captured diagnostics", async () => {
  const raw = readFileSync(new URL("./fixtures/official-cli-pretty.actual.json", import.meta.url), "utf8");
  const fixture = JSON.parse(raw) as {
    schema: string; version: number; runnerCommit: string; sourceSha256: string;
    cases: { record: Record<string, unknown>; capture: Record<string, unknown> & { output: string; id: string }; outputSha256: string }[];
  };
  expect(fixture).toMatchObject({ schema: "tsc-compa-official-cli-pretty-capture", version: 1, runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT });
  expect(fixture.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(fixture.cases.map(({ capture }) => capture.id)).toEqual([
    "TestForceConsistentCasingInFileNames/tsc/two_files_exist_on_disk_that_differs_only_in_casing",
    "TestTscMissingFiles/tsc/file_in_tsconfig_does_not_exist",
    "TestTscContentMapperFailures/tsc/mapper_is_disabled_after_repeated_failures",
  ]);
  for (const entry of fixture.cases) {
    expect(createHash("sha256").update(entry.capture.output).digest("hex")).toBe(entry.outputSha256);
    expect(entry.capture.output).toContain("\u001b[");
    const parsed = parsePrettyDiagnostics(entry.capture.output);
    expect(parsed.status).toBe("ok");
    if (parsed.status === "ok") {
      expect(parsed.diagnostics.length).toBe(parsed.headers);
      expect(parsed.rendered).not.toContain("\u001b[");
    }
  }

  const [forceCasing, missingFile, mapperFailure] = fixture.cases;
  const forceParsed = parsePrettyDiagnostics(forceCasing!.capture.output);
  expect(forceParsed).toMatchObject({ status: "ok", headers: 1, errors: 1, related: 1 });
  if (forceParsed.status === "ok") {
    expect(forceParsed.diagnostics[0]).toMatchObject({
      file: "c.ts", line: 0, col: 16, code: 1261,
      related: [{ file: "tsconfig.json", line: 1, col: 22 }],
    });
  }
  const missingParsed = parsePrettyDiagnostics(missingFile!.capture.output);
  expect(missingParsed).toMatchObject({ status: "ok", headers: 1, errors: 1 });
  const mapperParsed = parsePrettyDiagnostics(mapperFailure!.capture.output);
  expect(mapperParsed).toMatchObject({ status: "ok", headers: 6, errors: 6 });
  if (mapperParsed.status === "ok") {
    expect(mapperParsed.diagnostics.filter((d) => d.location === null)).toHaveLength(1);
    expect(mapperParsed.diagnostics.filter((d) => d.file !== undefined)).toHaveLength(5);
  }

  const cases = plannedOfficialCliCases(verifyCliInventory({
    runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT,
    records: fixture.cases.map(({ record }) => record),
    captured: fixture.cases.map(({ capture }) => capture),
    programs: fixture.cases.map(({ record }) => noDefaultLibProgram((record as { id: string }).id)),
  }));
  const forceReference = await cases[0]!.reference();
  expect(forceReference).toMatchObject({ status: "ok", outcome: {
    diagnostics: [{ file: "c.ts", code: 1261, message: expect.stringContaining("differs from file name") }],
    rawOutput: { stdout: forceCasing!.capture.output },
  } });
  expect(forceReference.status === "ok" && forceReference.outcome.fullText).toContain("The file is in the program because:");
  expect(forceReference.status === "ok" && forceReference.outcome.fullText).toContain("tsconfig.json:2:23 - File is matched");
  expect(forceReference.status === "ok" && forceReference.outcome.fullText).not.toContain("\u001b[");
  const missingReference = await cases[1]!.reference();
  expect(missingReference).toMatchObject({ status: "ok", outcome: {
    diagnostics: [{ location: null, code: 6053, related: [{ file: "tsconfig.json", line: 1, col: 30 }] }],
  } });
});


test("contradictory not-created receipt cannot clear the default-lib gap", () => {
  // Independent review counterexample: take a genuine created-Program receipt
  // with a real reduced default lib and only relabel it `not-created`. If the
  // validator accepts it, the comparability gate would clear the gap and
  // produce a false pass against a different bundled-lib environment.
  const genuine = {
    id: oneShot.id, pass: "non-incremental", sourceFileCount: 2,
    defaultLibs: [{ path: "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts",
      sha256: "7dee939514de4bde7a51760a39e2b3bfa068bfc4a2939e1dbad2bfdf2dc4662e", bytes: 651 }],
    testLibs: [],
  };
  const contradictory = { ...genuine, pass: "not-created", reason: "claimed early exit" };
  const verify = (programs: readonly unknown[]) => verifyCliInventory({
    runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [oneShot], captured: [capture], programs,
  });
  expect(() => verify([contradictory])).toThrow("not-created receipt cannot");
  expect(() => verify([{ ...contradictory, sourceFileCount: 0, defaultLibs: [genuine.defaultLibs[0]] }]))
    .toThrow("cannot carry loaded libraries");
  expect(() => verify([{ ...contradictory, sourceFileCount: 0, defaultLibs: [] }, { ...genuine }]))
    .toThrow("mix not-created with an observed Program");
  expect(() => verify([
    { ...contradictory, sourceFileCount: 0, defaultLibs: [] },
    { ...contradictory, sourceFileCount: 0, defaultLibs: [] },
  ])).toThrow("duplicate not-created receipt");
  // A consistent single no-Program claim remains valid.
  expect(() => verify([{ ...contradictory, sourceFileCount: 0, defaultLibs: [] }])).not.toThrow();
  // Multiple created-Program receipts (a case with edits) remain valid.
  expect(() => verify([{ ...genuine }, { ...genuine, pass: "incremental" }])).not.toThrow();
});

test("Program receipt controls comparability: no libs comparable, reduced default libs and incremental are explicit gaps", async () => {
  const stdout = [
    "\u001b[96msrc/main.ts\u001b[0m:\u001b[93m1\u001b[0m:\u001b[93m7\u001b[0m - \u001b[91merror\u001b[0m\u001b[90m TS2322: \u001b[0mbad.",
    "\u001b[7m1\u001b[0m x",
    "\u001b[7m \u001b[0m \u001b[91m~\u001b[0m",
    "",
    "Found 1 error in src/main.ts\u001b[90m:1\u001b[0m",
    "",
  ].join("\n");
  const inventoryFor = (programs: readonly unknown[]) => verifyCliInventory({
    runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [oneShot],
    captured: [{ ...capture, output: stdout, status: 2, diagnostics: undefined }], programs,
  });
  const lib = { path: "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts", sha256: "a".repeat(64), bytes: 651 };
  const gapFor = async (programs: readonly unknown[]) => {
    const [entry] = plannedOfficialCliCases(inventoryFor(programs));
    const reference = await entry!.reference();
    return reference.status === "ok" ? undefined : reference.reason;
  };
  expect(await gapFor([{ id: oneShot.id, pass: "non-incremental", sourceFileCount: 1, defaultLibs: [], testLibs: [] }])).toBeUndefined();
  expect(await gapFor([{ id: oneShot.id, pass: "non-incremental", sourceFileCount: 2, defaultLibs: [lib], testLibs: [] }]))
    .toContain("synthetic reduced");
  expect(await gapFor([{ id: oneShot.id, pass: "incremental", sourceFileCount: 1, defaultLibs: [], testLibs: [] }]))
    .toContain("incremental");
  expect(await gapFor([{ id: oneShot.id, pass: "not-created", sourceFileCount: 0, defaultLibs: [], testLibs: [], reason: "early exit" }]))
    .toBeUndefined();
  expect(await gapFor([])).toContain("没有记录 Program");
  expect(await gapFor([
    { id: oneShot.id, pass: "non-incremental", sourceFileCount: 1, defaultLibs: [], testLibs: [] },
    { id: oneShot.id, pass: "incremental", sourceFileCount: 1, defaultLibs: [], testLibs: [] },
  ])).toContain("无法确定");
});

test("an official --explainFiles capture carries its file explanation into the reference", async () => {
  const args = ["--noEmit", "--explainFiles", "src/main.ts"];
  const record = { ...oneShot, args };
  const explainCapture = {
    ...capture, args, output: [
      "src/main.ts(1,1): error TS2322: Example.",
      "src/main.ts",
      "   Part of 'files' list in tsconfig.json",
      "",
    ].join("\n"), diagnostics: undefined, status: 2,
  };
  const [entry] = plannedOfficialCliCases(
    verifyCliInventory({ runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [record], captured: [explainCapture],
      programs: [noDefaultLibProgram(record.id)] }),
    { explainFiles: new Map() },
  );
  expect(await entry!.restore()).toMatchObject({ status: "ok", input: { invocation: { kind: "cli", args } } });
  expect(await entry!.reference()).toMatchObject({ status: "ok", outcome: { diagnostics: [{ code: 2322 }],
    fileExplanation: { files: [{ file: "src/main.ts", reasons: ["Part of 'files' list in tsconfig.json"] }] } } });
});

test("prepared argv binding accepts only an actual --explainFiles flag", () => {
  expect(preparedHasExplainFiles({ args: ["--noEmit", "--explainFiles", "a.ts"] })).toBe(true);
  expect(preparedHasExplainFiles({ args: ["--noEmit", "--explainfiles=false", "a.ts"] })).toBe(false);
  expect(preparedHasExplainFiles({ args: ["--noEmit", "a.ts"] })).toBe(false);
  expect(preparedHasExplainFiles(undefined)).toBe(false);
});

test("a file listing is never zero type diagnostics even when the CLI exits successfully", async () => {
  const argv = ["src/main.ts", "--listFilesOnly"];
  const [listed] = plan([{ ...oneShot, args: argv }], [{ ...capture, args: argv, output: "/work/project/src/main.ts\n", diagnostics: undefined }]);
  expect(await listed!.restore()).toMatchObject({ status: "ok", input: { invocation: { args: argv } } });
  expect(await listed!.reference()).toMatchObject({ status: "uncovered", reason: expect.stringContaining("independently verify that list and the diagnostics") });
  const enabled = ["src/main.ts", "--listFilesOnly", "false"];
  const [checked] = plan([{ ...oneShot, args: enabled }], [{ ...capture, args: enabled }]);
  expect(await checked!.reference()).toMatchObject({ status: "ok" });
});


test("known output failure cannot pass and a missing assertion is not full comparison", async () => {
  const reference = { status: "ok" as const, outcome: { diagnostics: [], fullText: "", exitCode: 0 } };
  const restoration = { status: "ok" as const, input: { files: [{ path: "a.ts", text: "export {};" }], cwd: ".",
    invocation: { kind: "cli" as const, args: ["a.ts"] } } };
  const base = await runProjectCase("extra-assertions", restoration, reference,
    async (id) => ({ id, status: "ok", diagnostics: [], fullText: "", exitCode: 0 }));
  expect(assessCliAssertions(base, { pipeColor: "different" })).toMatchObject({ coverage: { result: "compared" },
    comparison: { compatibility: "fail", strict: "fail" },
    assertions: { diagnostics: "pass", pipeColor: "different", verdict: "fail", complete: true } });
  expect(assessCliAssertions(base, { pipeColor: "different", moduleResolution: "uncovered" })).toMatchObject({
    coverage: { result: "uncovered", stage: "diagnostics", executed: true }, status: "skip",
    assertions: { diagnostics: "pass", pipeColor: "different", moduleResolution: "uncovered", verdict: "fail", complete: false } });
  expect(assessCliAssertions(base, { moduleResolution: "uncovered" })).toMatchObject({
    coverage: { result: "uncovered" }, assertions: { verdict: "unknown", complete: false } });
  expect(assessCliAssertions(base, { moduleResolution: "equal" })).toMatchObject({
    coverage: { result: "compared" }, assertions: { verdict: "pass", complete: true } });
});

test("module results compare independently of trace lines but require a completed candidate trace", () => {
  const official = [{ module: "pkg", from: "a.ts", resolved: "pkg/index.d.ts", packageId: "pkg@1", lines: ["official"] }];
  expect(resolutionVerdict(official, [{ ...official[0]!, lines: ["different fixture root"] }])).toBe("equal");
  expect(resolutionVerdict(official, [{ ...official[0]!, resolved: null }])).toBe("different");
  expect(resolutionVerdict(official, [])).toBe("uncovered");
  expect(resolutionVerdict(official)).toBe("uncovered");
});
