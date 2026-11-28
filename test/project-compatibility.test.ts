import { expect, test } from "bun:test";
import { plannedProjects, readProjectPlan, type ProjectPlan } from "../scripts/project-compatibility.ts";

const plan = {
  version: 1, corpus: "pinned fixture", referenceVersion: "7.1.0-beta", cases: [{
    id: "compiler/project.ts", input: { cwd: ".", files: [{ path: "src/main.ts", text: "export {}" }],
      invocation: { kind: "cli", args: ["--strict", "false", "src/main.ts"] } },
    reference: { kind: "zero", evidence: "official runner confirmed zero diagnostics" },
  }],
} satisfies ProjectPlan;

test("project plans keep real argv and require explicit evidence for a clean reference", async () => {
  const [planned] = plannedProjects(readProjectPlan(JSON.stringify(plan)));
  expect(await planned!.restore()).toEqual({ status: "ok", input: plan.cases[0]!.input });
  expect(await planned!.reference()).toEqual({ status: "ok", outcome: { diagnostics: [], fullText: "" } });
  expect(() => readProjectPlan(JSON.stringify({ ...plan, cases: [...plan.cases, ...plan.cases] }))).toThrow("duplicate");
  expect(() => readProjectPlan(JSON.stringify({ ...plan, cases: [{ ...plan.cases[0], reference: { kind: "zero" } }] }))).toThrow("Invalid");
  const [unknown] = plannedProjects(readProjectPlan(JSON.stringify({ ...plan, cases: [{ ...plan.cases[0], reference: { kind: "baseline", text: "" } }] })));
  expect(await unknown!.reference()).toMatchObject({ status: "uncovered" });
});
