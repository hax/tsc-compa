import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { officialJsFourSlashInventory, readFourSlashRegistration } from "../scripts/official-js-fourslash-inventory.ts";

for (const [version, native, server] of [["5.9.3", 6300, 243], ["6.0.3", 6322, 244]] as const) {
  test(`${version}: ordinary tests, server tests and server log assertions retain distinct IDs`, () => {
    const report = officialJsFourSlashInventory(version);
    expect(report.typeDiagnosticDenominatorKnown).toBe(false);
    expect(report.coverageComplete).toBe(false);
    expect(report.categories.map(({ category, registered, testBodies, serverLogs, pending }) => [category, registered, testBodies, serverLogs, pending]))
      .toEqual([["fourslash", native, native, 0, 0], ["fourslash-server", 2 * server, server, server, 0], ["fourslash-generated", 0, 0, 0, 0]]);
    const [ordinary, serverChecks] = report.categories;
    const rows = report.categories.flatMap(({ rows }) => rows);
    expect(new Set(rows.map(({ id }) => id)).size).toBe(native + 2 * server);
    expect(rows.every(({ status, reason }) => status === "registered-only" && reason.length > 0)).toBe(true);
    expect(ordinary!.rows.some(({ source }) => source === "tests/cases/fourslash/fourslash.ts")).toBe(false);
    expect(serverChecks!.rows[0]!.source).toBe(serverChecks!.rows[1]!.source);
    expect(serverChecks!.rows[0]!.id).not.toBe(serverChecks!.rows[1]!.id);
    for (const suffix of ["", "-edit"]) {
      const observed = JSON.parse(gunzipSync(readFileSync(new URL(`../config/evidence/js-fourslash/${version}${suffix}.json.gz`, import.meta.url))).toString("utf8"));
      expect(ordinary!.rows.filter(({ fullTitle }) => fullTitle === observed.passes[0])).toHaveLength(1);
      expect(observed.runnerSha256).toBe(report.runnerSha256);
    }
  });
}

test("a changed or wrong-version registration cannot change the denominator", () => {
  const raw = gunzipSync(readFileSync(new URL("../config/evidence/js-fourslash/5.9.3-fourslash-server-registration.json.gz", import.meta.url)));
  expect(() => readFourSlashRegistration("6.0.3", "fourslash-server", raw)).toThrow("registration SHA-256");
  const changed = Buffer.from(raw.toString("utf8").replace(" runs correctly", " skipped"));
  expect(() => readFourSlashRegistration("5.9.3", "fourslash-server", changed)).toThrow("registration SHA-256");
});
