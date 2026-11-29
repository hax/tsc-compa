import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { caseSuites, diagnosticCountInText } from "../scripts/official-js-inventory.ts";
import { baselineStem } from "../src/official-js-inventory.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/official-js-runner-summary.sample.json", import.meta.url), "utf8"));

describe("official JS runner registration parsing", () => {
  test("reads the suite/source/label tuple from the runner's own title", () => {
    const probe = {
      runner: { root: "/r", packageVersion: "6.0.3", sha256: null },
      config: {},
      registration: { describeCalls: 0, itCalls: 0, errors: [] },
      loadError: null,
      suite: {
        title: "<root>",
        tests: [],
        suites: fixture.suites.map((entry: { suite: string; source: string; label: string }) => ({
          title: `${entry.suite} tests for ${entry.source}${entry.label ? ` (${entry.label})` : ""}`,
          tests: ["Correct errors for " + entry.source],
          suites: [],
        })),
      },
    };
    expect(caseSuites(probe as never)).toEqual([
      { suite: "compiler", source: "compiler/A.ts", label: "" },
      { suite: "compiler", source: "compiler/A.ts", label: "@target: es5" },
      { suite: "compiler", source: "compiler/B.ts", label: "@module: commonjs, @target: esnext" },
      { suite: "conformance", source: "conformance/C.tsx", label: "" },
    ]);
  });

  test("accepts camelCase setting names the official runner registers", () => {
    const probe = {
      runner: { root: "/r", packageVersion: "5.9.3", sha256: null },
      config: {},
      registration: { describeCalls: 0, itCalls: 0, errors: [] },
      loadError: null,
      suite: {
        title: "<root>",
        tests: [],
        suites: [{
          title: "conformance tests for tests/cases/conformance/autoAccessor6.ts (@target: esnext, @useDefineForClassFields: true)",
          tests: [], suites: [],
        }],
      },
    };
    expect(caseSuites(probe as never)).toEqual([{
      suite: "conformance", source: "conformance/autoAccessor6.ts", label: "@target: esnext, @useDefineForClassFields: true",
    }]);
  });

  test("ignores capitalised setting names that would not come from a configuration", () => {
    expect(baselineStem("compiler/A.ts", "@target: es5, @module: esnext")).toBe("A(module=esnext,target=es5)");
  });

  test("counts locationless, per-file, and library-placeholder diagnostics", () => {
    expect(diagnosticCountInText("a.ts(2,3): error TS2322: first\na.ts(4,3): error TS2322: second\n==== a.ts (2 errors) ====\n")).toBe(2);
    expect(diagnosticCountInText("error TS5107: deprecated option\n==== a.ts (0 errors) ====\n")).toBe(1);
    expect(diagnosticCountInText("lib.es5.d.ts(--,--): error TS2411: library\na.ts(3,2): error TS2411: project\n==== a.ts (1 error) ====\n")).toBe(2);
  });
});
