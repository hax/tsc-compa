import { describe, expect, test } from "bun:test";
import {
  OFFICIAL_HARNESS_ADAPTER_ADVICE,
  OFFICIAL_HARNESS_RELEASE_EVIDENCE,
  OFFICIAL_HARNESS_RUNNER_COMMIT,
  OFFICIAL_HARNESS_SOURCE_EVIDENCE,
  assessOfficialCheckOrderExecution,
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
    expect(plan.authority.lines).toEqual([643, 736]);
    expect(officialDiagnosticCollectionPlan({ emitDeclarations: false }, "beta").authority).toEqual({ lines: [602, 696] });
  });

  test("declarations and suggestions are opt-in by the official flags", () => {
    const plan = officialDiagnosticCollectionPlan({ emitDeclarations: false, captureSuggestions: false });
    expect(plan.passes.map((pass) => pass.groups)).toEqual([
      ["config-file", "program", "syntactic", "semantic", "global"],
      ["config-file", "program", "syntactic", "semantic", "global"],
    ]);
  });

  test("source evidence is pinned and the adapter entry advice is explicit", () => {
    expect(OFFICIAL_HARNESS_RUNNER_COMMIT).toBe("75280642094620aaa7fa01077be1f456d0178655");
    expect(OFFICIAL_HARNESS_SOURCE_EVIDENCE).toMatchObject({
      harnessUtil: {
        blobSha: "7ef7bfdf647fe60ae491194d30a211ade2845fae",
        extendedCompilerOptions: { lines: [290, 310] },
        compileFilesWithHost: { lines: [643, 736] },
        getCheckerDiagnostics: { lines: [738, 780] },
        emitInOrder: { lines: [782, 833] },
      },
      checkOrderFuzz: { blobSha: "24b3770a055d43a1640c3223d2c7cddab307303a" },
      compilerRunner: { blobSha: "8dbdc2623cc36c1179219bb29591915b3be9f256" },
      program: { blobSha: "30dc4829048161f94bc5bc4d01d61be0f7cd7937" },
    });
    expect(OFFICIAL_HARNESS_RELEASE_EVIDENCE.beta).toMatchObject({
      runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      source: {
        harnessUtil: { blobSha: "3b86a398b281b22be62989d50b91142d78f17a3d", compileFilesWithHost: { lines: [602, 696] } },
        compilerRunner: { blobSha: "6f2712632b5b8aa0024cb84eaefe757b6f69af4a" },
        program: { blobSha: "e1bdecf7c79bdcae5cbb61bc79806d3c47108d34" },
      },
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

describe("RC checkOrder execution coverage", () => {
  test("only the proven default order is eligible", () => {
    expect(assessOfficialCheckOrderExecution(null)).toMatchObject({
      order: "default", status: "eligible", candidateDisposition: "eligible", reason: null,
    });
    expect(assessOfficialCheckOrderExecution(" DEFAULT ")).toMatchObject({
      order: "default", status: "eligible", candidateDisposition: "eligible",
    });
  });

  test("reverse, isolated, typesfirst and editorfirst retain their exact query/emit gaps", () => {
    const expected = {
      reverse: ["反向文件顺序逐文件取 semantic", "反向顺序逐文件普通 emit", "Emit(TargetSourceFiles)"],
      isolated: ["各建全新 Program", "各建全新 Program 并逐文件普通 emit", "Emit(TargetSourceFiles)"],
      typesfirst: ["type/symbol/contextual type/resolved signature", "重复相同逐节点查询", "GetTypeCheckerForFile"],
      editorfirst: ["signature help", "重复相同编辑器查询", "完整编辑器查询"],
    } as const;
    for (const [order, fragments] of Object.entries(expected)) {
      const assessment = assessOfficialCheckOrderExecution(order);
      expect(assessment).toMatchObject({ order, status: "uncovered", candidateDisposition: "not-run" });
      expect(assessment.behavior).not.toBeNull();
      for (const fragment of fragments) expect(assessment.reason).toContain(fragment);
      expect(assessment.reason).toContain("不按默认 Program 运行");
    }
  });

  test("unknown values are invalid rather than aliases for default", () => {
    expect(assessOfficialCheckOrderExecution("sideways")).toMatchObject({
      order: "invalid", status: "uncovered", candidateDisposition: "not-run", behavior: null,
    });
  });
});
