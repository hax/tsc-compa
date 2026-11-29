import { describe, expect, test } from "bun:test";
import {
  OFFICIAL_HARNESS_ADAPTER_ADVICE,
  OFFICIAL_HARNESS_RUNNER_COMMIT,
  OFFICIAL_HARNESS_SOURCE_EVIDENCE,
  assessOfficialCompilerConditions,
  officialDiagnosticCollectionPlan,
  officialRunnerCompilerOption,
  officialRunnerProgramOptions,
  officialProgramCompilerOptions,
} from "../src/official-harness-conditions.ts";

describe("official runner compiler conditions", () => {
  test("suppressOutputPathCheck is an in-process condition, not a real CLI argv", () => {
    const assessment = assessOfficialCompilerConditions({
      target: "es2015",
      allowjs: "true",
      suppressoutputpathcheck: "true",
    });
    expect(assessment.status).toBe("unsupported");
    expect(assessment.candidateDisposition).toBe("not-run");
    expect(assessment.blocked.map((option) => option.name)).toEqual(["suppressOutputPathCheck"]);
    expect(assessment.blocked[0]).toMatchObject({
      rawValue: "true",
      cli: { kind: "unsupported", observedCode: 5023 },
      apiProgramOption: "suppressOutputPathCheck",
      projectInputEntrypoint: "missing",
    });
    expect(assessment.reason).toContain("suppressOutputPathCheck=true");
    expect(assessment.reason).toContain("TS5023");
    expect(assessment.reason).toContain("不能作为候选配置拒绝或候选失败");
    expect(assessOfficialCompilerConditions({
      suppressoutputpathcheck: "true",
    }, { destination: "project" })).toMatchObject({ status: "unsupported", candidateDisposition: "not-run" });
  });

  test("allowNonTsExtensions has no current ProjectInput entry and is not silently dropped", () => {
    const assessment = assessOfficialCompilerConditions(new Map([
      ["target", "esnext"],
      ["allownontsextensions", "false"],
    ]));
    expect(assessment.status).toBe("unsupported");
    expect(assessment.candidateDisposition).toBe("not-run");
    expect(assessment.blocked).toMatchObject([{
      name: "allowNonTsExtensions",
      rawValue: "false",
      cli: { kind: "unsupported", observedCode: 5025 },
    }]);
  });

  test("direct-program delivery accepts extended options but never pretends they are CLI argv", () => {
    const settings = { suppressoutputpathcheck: "true", allownontsextensions: "false", nocheck: "true" };
    expect(assessOfficialCompilerConditions(settings, { destination: "direct-program" })).toMatchObject({
      status: "ok", candidateDisposition: "eligible", blocked: [], reason: null,
    });
    expect(officialRunnerProgramOptions(settings)).toEqual({
      allowNonTsExtensions: false,
      suppressOutputPathCheck: true,
      noCheck: true,
    });
    expect(assessOfficialCompilerConditions({ nocheck: "true" }, { destination: "project" }).reason).toContain("只带原始 configPath");
  });

  test("program compiler options use pinned enum numbers and keep explicit false", () => {
    expect(officialProgramCompilerOptions({
      target: "es2015", module: "commonjs", moduleresolution: "node10",
      strict: "true", strictnullchecks: "false", suppressoutputpathcheck: "true",
      noerrortruncation: "false", allowjs: "true", filename: "0.js", lib: "es5,dom",
    })).toEqual({
      newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: false,
      target: 2, module: 1, moduleresolution: 2, allowJs: true,
      strict: true, strictNullChecks: false, suppressOutputPathCheck: true,
      lib: ["lib.es5.d.ts", "lib.dom.d.ts"],
    });
    expect(officialProgramCompilerOptions({ target: "esnext", module: "preserve", moduleresolution: "bundler", jsx: "react-jsx" }))
      .toEqual({
        newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true,
        target: 99, module: 200, moduleresolution: 100, jsx: 4,
      });
    expect(officialProgramCompilerOptions({ target: "es2015", customconditions: "webpack,browser", modulesuffixes: ".native," }))
      .toEqual({
        newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true, target: 2,
        customConditions: ["webpack", "browser"], moduleSuffixes: [".native"],
      });
  });

  test("CLI-representable runner options remain eligible, including explicit false", () => {
    const noErrorTruncation = officialRunnerCompilerOption("noerrortruncation");
    expect(noErrorTruncation).toMatchObject({ cli: { kind: "cli-argv", flag: "--noErrorTruncation" }, projectInputEntrypoint: "files-args" });
    const assessment = assessOfficialCompilerConditions({
      noerrortruncation: "false",
      nocheck: "true",
    });
    expect(assessment.status).toBe("ok");
    expect(assessment.candidateDisposition).toBe("eligible");
    expect(assessment.reason).toBeNull();
    expect(assessment.matched.map((option) => [option.name, option.rawValue])).toEqual([
      ["noErrorTruncation", "false"],
      ["noCheck", "true"],
    ]);
  });
});

describe("official compileFilesWithHost diagnostic collection", () => {
  test("records exact pre/post groups and never gates semantic on syntactic", () => {
    const plan = officialDiagnosticCollectionPlan({ emitDeclarations: true, captureSuggestions: true });
    expect(plan.collectSemanticAfterSyntactic).toBe(true);
    expect(plan.cliSemanticGating).toBe(false);
    expect(plan.passes[0].groups).toEqual([
      "config-file", "program", "syntactic", "semantic", "global", "suggestion", "declaration",
    ]);
    expect(plan.passes[1].groups).toEqual([
      "config-file", "program", "syntactic", "semantic", "global", "declaration", "suggestion",
    ]);
    expect(plan).toMatchObject({
      sortAndDeduplicate: true,
      programCreation: "independent-pre-post",
      emitOn: "post-emit",
      countComparison: "sorted-deduplicated-count",
      equalCountSelection: "post-emit",
      countMismatch: "shorter-pass-plus-ad-hoc-diagnostic",
    });
    expect(plan.authority.lines).toEqual([602, 696]);
  });

  test("declarations and suggestions are opt-in by the official flags", () => {
    const plan = officialDiagnosticCollectionPlan({ emitDeclarations: false, captureSuggestions: false });
    expect(plan.passes.map((pass) => pass.groups)).toEqual([
      ["config-file", "program", "syntactic", "semantic", "global"],
      ["config-file", "program", "syntactic", "semantic", "global"],
    ]);
  });

  test("source evidence is pinned and the adapter entry advice is explicit", () => {
    expect(OFFICIAL_HARNESS_RUNNER_COMMIT).toBe("3e9236361fa97a9e6c685f4833ac457ae2d8c50a");
    expect(OFFICIAL_HARNESS_SOURCE_EVIDENCE.harnessUtil).toMatchObject({
      blobSha: "3b86a398b281b22be62989d50b91142d78f17a3d",
      extendedCompilerOptions: { lines: [287, 307] },
    });
    expect(OFFICIAL_HARNESS_ADAPTER_ADVICE).toEqual({
      minimumWiring: "assessOfficialCompilerConditions before ProjectInput; uncovered on unsupported",
      directProgramOptionsField: "programOptions",
      cliProjectionOfProgramOptions: "forbidden",
      diagnosticPolicy: "official-program",
      currentAdaptersMismatch: "syntactic errors suppress semantic diagnostics (CLI-compatible, not official-runner-compatible)",
    });
  });
});
