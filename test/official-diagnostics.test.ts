import { expect, test } from "bun:test";
import { readOfficialDiagnostics } from "../src/official-diagnostics.ts";

test("reference summaries retain configuration, global, syntax and suggestion diagnostics in order", () => {
  const input = [
    "error TS2209: Ambiguous project root.",
    "tsconfig.json(2,7): error TS5023: Unknown option 'xyz'.",
    "src\\a.ts(1,4): error TS1005: ';' expected.",
    "  More context.",
    "src/a.ts(2,1): suggestion TS80001: An optional refactoring.",
    "",
    "!!! error TS2209: Ambiguous project root.",
    "==== src/a.ts (2 errors) ====",
  ].join("\r\n");
  const result = readOfficialDiagnostics(input);
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.diagnostics.map(({ file, code, category, location }) => [file, code, category, location])).toEqual([
    [undefined, 2209, 1, null], ["tsconfig.json", 5023, 1, undefined], ["src/a.ts", 1005, 1, undefined], ["src/a.ts", 80001, 2, undefined],
  ]);
  expect(result.fullText).toContain("src/a.ts(1,4): error TS1005: ';' expected.\n  More context.");
  expect(result.fullText).not.toContain("!!!");
});

test("empty, pretty and partly unrecognized reference summaries are not evidence of zero diagnostics", () => {
  for (const input of ["", "a.ts:1:1 - \x1b[31merror\x1b[0m TS1005: text", "a.ts(1,1): error TS1005: text\nunknown output"])
    expect(readOfficialDiagnostics(input).status).toBe("unsupported");
});


test("old JS runner's TS-1 phase note is an opt-in baseline record", () => {
  const note = "error TS-1: Pre-emit (1) and post-emit (2) diagnostic counts do not match!";
  const input = `${note}\na.ts(1,1): error TS2322: mismatch\n\n!!! ${note}\n!!! related TS-1: The excess diagnostics are:\n`;
  expect(readOfficialDiagnostics(input).status).toBe("unsupported");
  const legacy = readOfficialDiagnostics(input, undefined, { legacyJsPhaseNote: true });
  expect(legacy).toMatchObject({ status: "ok", diagnostics: [{ code: -1, category: 1, location: null }, { code: 2322, line: 0, col: 0 }] });
  expect(readOfficialDiagnostics("error TS-1: unrelated", undefined, { legacyJsPhaseNote: true }).status).toBe("unsupported");
});


test("only the legacy JS reference accepts the colored related location, snippet, and following message", () => {
  const color = (n: number, text: string) => `\x1b[${n}m${text}\x1b[0m`;
  const loc = (file: string) => `${color(96, file)}:${color(93, "1")}:${color(93, "2")}`;
  const content = [
    `${loc("a.js")} - ${color(91, "error")}${color(90, " TS2300: ")}Duplicate.`,
    `${color(7, "1")} Foo`, `${color(7, " ")} ${color(91, " ~")}`,
    `  ${loc("b.js")}`, `    ${color(7, "1")} Foo`, `    ${color(7, " ")} ${color(96, " ~")}`,
    "    Other declaration.", "", "==== a.js (1 errors) ====", "    Foo", "Found 1 error."
  ];
  const read = (lines: string[]) => readOfficialDiagnostics(lines.join("\r\n"), undefined, { legacyJsPretty: true });
  expect(read(content)).toMatchObject({ status: "ok", diagnostics: [{ file: "a.js", code: 2300,
    related: [{ file: "b.js", line: 0, col: 1, message: "Other declaration." }] }] });
  expect(readOfficialDiagnostics(content.join("\n"))).toMatchObject({ status: "unsupported" });
  expect(read(content.filter((line) => !line.includes("Other declaration.")))).toMatchObject({ status: "unsupported" });
  expect(read(content.slice(0, 7))).toMatchObject({ status: "unsupported" });
});


test("old JS built-in-library placeholders preserve known fields without supplying a position", () => {
  const input = "a.ts(1,1): error TS2300: duplicate\r\nlib.es5.d.ts(--,--): error TS2300: duplicate\r\n==== a.ts (1 errors) ====\r\n";
  const old = (text: string) => readOfficialDiagnostics(text, undefined, { legacyJsLibPosition: true });
  expect(readOfficialDiagnostics(input).status).toBe("unsupported");
  const parsed = old(input);
  expect(parsed).toMatchObject({ status: "ok", diagnostics: [{ code: 2300, line: 0, col: 0 }, { file: "lib.es5.d.ts", code: 2300, message: "duplicate" }] });
  if (parsed.status !== "ok") return;
  expect(parsed.diagnostics[1]).not.toHaveProperty("line");
  expect(parsed.diagnostics[1]).not.toHaveProperty("col");
  expect(parsed.diagnostics[1]).not.toHaveProperty("location");
  expect(old(input.replace("lib.es5.d.ts", "src/a.ts")).status).toBe("unsupported");
  expect(old(input.replace("--,--", "0,--")).status).toBe("unsupported");
});
