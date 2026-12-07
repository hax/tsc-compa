import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("Pages deployment is default-branch-only and stages durable official coverage", () => {
  const workflow = read(".github/workflows/publish-public-reports.yml");
  expect(workflow).toContain("github.ref == format('refs/heads/{0}', github.event.repository.default_branch)");
  expect(workflow).toContain("refs/heads/public-report-data");
  expect(workflow).toContain("stage-public-reports.ts data _site/reports");
  expect(workflow).toContain("_site/official-coverage/index.html");
  expect(workflow).toContain("_site/official-coverage/index.json");
  expect(workflow).not.toContain("pull_request_target");
  expect(workflow).not.toContain("actions/artifacts");
  expect(workflow).not.toContain("gh run download");
});

test("the official coverage publisher is default-branch-only and does not hold the Pages lock", () => {
  const workflow = read(".github/workflows/publish-official-coverage.yml");
  expect(workflow).toContain("workflows: [\"Collect official coverage evidence\"]");
  expect(workflow).toContain("github.event.workflow_run.event == 'workflow_dispatch'");
  expect(workflow).toContain(".path == \".github/workflows/official-coverage-evidence.yml\"");
  expect(workflow).toContain("head_branch == $branch");
  expect(workflow).toContain("conclusion == \"success\"");
  expect(workflow).toContain("uses: ./.github/workflows/publish-public-reports.yml");
  // A workflow-level concurrency group would deadlock the reusable child.
  expect(workflow).not.toMatch(/^concurrency:/m);
  const calls = workflow.match(/uses: \.\/\.github\/workflows\/publish-public-reports\.yml/g) ?? [];
  expect(calls).toHaveLength(1);
  expect(workflow).not.toContain("pull_request_target");
});

test("publisher downloads fixed producer artifacts by ID, never a PR artifact URL", () => {
  const workflow = read(".github/workflows/publish-official-coverage.yml");
  expect(workflow).toContain('gh run download "$RUN_ID" -n "official-js-inventory-$version"');
  expect(workflow).toContain('gh run download "$RUN_ID" -n official-project-summary');
  expect(workflow).toContain('gh run download "$RUN_ID" -n official-real-cli-ts71');
  expect(workflow).toContain("bun scripts/publish-official-coverage.ts");
  expect(workflow).toContain("bun scripts/stage-public-reports-official.ts incoming validation/site");
  expect(workflow).toContain("refs/heads/public-report-data");
  expect(workflow).not.toContain("github.com/hax/tsc-compa/actions/runs");
});


test("the trusted producer reuses cached TS7 evidence without a Go build", () => {
  const workflow = read(".github/workflows/official-coverage-evidence.yml");
  expect(workflow).toContain("name: Collect official coverage evidence");
  expect(workflow).not.toContain("pull_request");
  expect(workflow).not.toContain("secrets:");
  expect(workflow).not.toContain("write");
  const children = ["official-js-reference", "official-ts71-cli", "official-project-coverage", "official-ts71-build", "official-ts71-transpile"];
  for (const child of children) {
    expect(workflow).toContain(`uses: ./.github/workflows/${child}.yml`);
    expect(read(`.github/workflows/${child}.yml`)).toMatch(/^  workflow_call:/m);
  }
  expect(workflow.match(/github.ref == format/g)).toHaveLength(5);
  expect(workflow).toContain("uses: ./.github/workflows/official-ts71-transpile.yml");
  const transpile = read(".github/workflows/official-ts71-transpile.yml");
  expect(transpile).toContain("--transpile=7.1.1-rc config/evidence/ts71rc/transpile/inventory.json.gz");
  expect(transpile).not.toMatch(/setup-go|go test/);
  expect(workflow).toContain("adapter: ts7-api");
  expect(workflow).not.toContain("inputs.adapter");
  const cli = read(".github/workflows/official-ts71-cli.yml");
  expect(cli).toContain("--release rc");
  expect(cli).toContain("($official | length) == 772");
  expect(cli).toContain("official-cli/report/observed-output.json");
  expect(cli).not.toContain("length == 7");
});


test("data writes compare with the current tip on every optimistic push retry", () => {
  const workflow = read(".github/workflows/publish-official-coverage.yml");
  const write = workflow.split("for attempt in 1 2 3 4; do")[1]!;
  expect(workflow).toContain("group: official-coverage-data-write");
  expect(workflow).toContain("check_attempt");
  const fetch = write.indexOf("remote_git fetch");
  const merge = write.indexOf('stage-public-reports-official.ts merge incoming "$data" "$merged"');
  const push = write.indexOf("remote_git push");
  expect(fetch).toBeGreaterThanOrEqual(0);
  expect(merge).toBeGreaterThan(fetch);
  expect(push).toBeGreaterThan(merge);
  expect(write.slice(0, merge)).toContain("check_attempt");
  expect(write.slice(merge, push)).toContain("check_attempt");
  expect(workflow).toContain(".run_attempt == 1");
  expect(write.slice(0, push)).not.toContain("cp -R official-coverage");
});


test("the publisher requires RC audit artifacts and publishes only versioned RC evidence", () => {
  const workflow = read(".github/workflows/publish-official-coverage.yml");
  expect(workflow).toContain('gh run download "$RUN_ID" -n official-ts71-transpile -D artifacts/transpile');
  expect(workflow).toContain('gh run download "$RUN_ID" -n official-build-ts71 -D artifacts/build');
  expect(workflow).toContain('--transpile=5.9.3 artifacts/js-5.9.3/transpile-inventory.json');
  expect(workflow).toContain('--transpile=6.0.3 artifacts/js-6.0.3/transpile-inventory.json');
  expect(workflow).toContain('test -f "artifacts/js-$version/transpile-inventory.json"');
  expect(workflow).toContain('--rc-local=7.1.1-rc config/evidence/ts71rc');
  expect(workflow).toContain('.coverage.records == 14118');
  expect(workflow).toContain('.meta.coverage.records == 772');
  expect(workflow).toContain("RC snapshots are rebuilt from the repository's versioned local evidence");
  expect(workflow).not.toContain('--program=7.1.0-beta');
  expect(workflow).not.toContain('--cli-fixture=7.1.0-beta');
  expect(workflow).not.toContain('--transpile=7.1.0-beta');
  expect(workflow).not.toContain('--gap=7.1.0-beta');
  expect(workflow).not.toContain("official-js-transpile");
});
