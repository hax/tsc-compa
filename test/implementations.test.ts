import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "bun:test";
import { ensureReleaseBinary } from "../scripts/install-impl.ts";

const REPO_ROOT = join(import.meta.dir, "..");

interface Registry {
  schemaVersion: number;
  implementations: Record<
    string,
    {
      displayName: string;
      adapter: string;
      kind?: string;
      tsVersion?: string;
      acquisition: {
        npm?: { package: string; version: string; bin: string };
        cargo?: { repo: string; command: string; bin: string };
        release?: { repo: string; version: string; tag: string; format?: "zip" | "binary"; url: string; bin: string; fallbackBin?: string };
        localEnv?: string;
      };
      cliArgs?: string[];
      baselines: string[];
      phaseMetrics?: { flag: string; checkField: string };
      notes?: string;
    }
  >;
}

function loadRegistry(): Registry {
  return JSON.parse(readFileSync(join(REPO_ROOT, "config", "implementations.json"), "utf8")) as Registry;
}

function baselineIds(): Set<string> {
  const config = JSON.parse(readFileSync(join(REPO_ROOT, "config", "baselines.json"), "utf8")) as {
    baselines: Array<{ id: string }>;
  };
  return new Set(config.baselines.map((b) => b.id));
}

describe("config/implementations.json", () => {
  test("登记表结构合法，基线引用都存在", () => {
    const registry = loadRegistry();
    const ids = baselineIds();
    expect(registry.schemaVersion).toBe(1);
    const names = Object.keys(registry.implementations);
    expect(names.length).toBeGreaterThan(0);
    for (const [name, impl] of Object.entries(registry.implementations)) {
      expect(name.length).toBeGreaterThan(0);
      // TSC 兼容实现通过公开 CLI 驱动；Bun 内置检查器与批量协议实现使用专用 adapter。
      expect(["tsc-cli", "bun-check", "checker-batch"]).toContain(impl.adapter);
      if (impl.adapter === "bun-check" || impl.adapter === "checker-batch") expect(impl.kind).toBe("native");
      else expect(impl.kind ?? "tsc-compatible").toBe("tsc-compatible");
      const { npm, cargo, release, localEnv } = impl.acquisition;
      expect(npm !== undefined || cargo !== undefined || release !== undefined || localEnv !== undefined).toBe(true);
      if (npm !== undefined) {
        expect(npm.package.length).toBeGreaterThan(0);
        expect(npm.version.length).toBeGreaterThan(0);
        expect(npm.bin.length).toBeGreaterThan(0);
      }
      if (cargo !== undefined) {
        expect(cargo.repo.length).toBeGreaterThan(0);
        expect(cargo.command.length).toBeGreaterThan(0);
        expect(cargo.bin.length).toBeGreaterThan(0);
      }
      if (release !== undefined) {
        expect(release.repo.length).toBeGreaterThan(0);
        expect(release.version.length).toBeGreaterThan(0);
        expect(release.tag).toContain(release.version);
        expect(release.url).toContain("{platform}");
        expect(release.bin).toContain("{platform}");
        expect(["zip", "binary", undefined]).toContain(release.format);
        if (release.repo === "oven-sh/bun") expect(release.format ?? "zip").toBe("zip");
        else expect(release.format).toBe("binary");
      }
      expect(impl.baselines.length).toBeGreaterThan(0);
      for (const id of impl.baselines) expect(ids.has(id)).toBe(true);
      // cliArgs 是扁平参数表（如 ["--checkers", "1"]），只校验都是非空字符串。
      for (const arg of impl.cliArgs ?? []) expect(arg.length).toBeGreaterThan(0);
    }
  });

  test("Bun 1.4.4 / 1.4.5 登记为 native 检查器而非运行器版本", () => {
    for (const [name, tag] of [["bun-check-1.4.4", "bun-v1.4.4"], ["bun-check-1.4.5", "bun-v1.4.5"]] as const) {
      const impl = loadRegistry().implementations[name];
      expect(impl).toBeDefined();
      expect(impl!.adapter).toBe("bun-check");
      expect(impl!.kind).toBe("native");
      expect(impl!.tsVersion).toBe("7.0.2 (embedded)");
      expect(impl!.acquisition.release?.tag).toBe(tag);
      expect(impl!.acquisition.localEnv).toBe("BUN_CHECK_BIN");
      expect(impl!.phaseMetrics?.flag).toBe("--timing");
    }
    const impl = loadRegistry().implementations["bun-check-1.4.5"];
    expect(impl).toBeDefined();
    expect(impl!.adapter).toBe("bun-check");
    expect(impl!.kind).toBe("native");
    expect(impl!.tsVersion).toBe("7.0.2 (embedded)");
    expect(impl!.acquisition.release?.tag).toBe("bun-v1.4.5");
    expect(impl!.acquisition.localEnv).toBe("BUN_CHECK_BIN");
    expect(impl!.phaseMetrics?.flag).toBe("--timing");
  });

  test("ts-checker 登记为 checker-batch 原生实现，release 指向本仓中性资产", () => {
    const impl = loadRegistry().implementations["ts-checker"];
    expect(impl).toBeDefined();
    expect(impl!.displayName).toBe("ts-checker");
    expect(impl!.adapter).toBe("checker-batch");
    expect(impl!.kind).toBe("native");
    expect(impl!.tsVersion).toBe("7.1.0-beta");
    expect(impl!.acquisition.release).toMatchObject({
      repo: "hax/tsc-compa",
      version: "d2ab431",
      tag: "binary-zig-checker-d2ab431-linux-x64",
      format: "binary",
    });
    const release = impl!.acquisition.release!;
    expect(release.url.replaceAll("{platform}", "linux-x64")).toBe(
      "https://github.com/hax/tsc-compa/releases/download/binary-zig-checker-d2ab431-linux-x64/zig-checker-d2ab431-linux-x64",
    );
    expect(release.bin.replaceAll("{platform}", "linux-x64")).toBe("zig-checker-d2ab431-linux-x64");
    expect(impl!.acquisition.localEnv).toBe("TS_CHECKER_BIN");
    expect(impl!.baselines).toEqual(["7.1.1-rc-official", "7.1.1-rc", "7.1.0-beta-official", "7.1.0-beta"]);
    expect(impl!.notes).toContain("supportsOptions");
    expect(impl!.notes).toContain("837ae33c6c4563196b9f1ae835bda0d29aebae6d5679183af90c48e07fb51fc8");
  });

  test("原始 Release 二进制按字节安装、赋予执行位并复用本地副本", () => {
    const dir = mkdtempSync(join(tmpdir(), "tsc-compa-release-install-"));
    try {
      const source = join(dir, "source-checker");
      const bytes = "#!/bin/sh\nexit 0\n";
      writeFileSync(source, bytes);
      const release = {
        repo: "example/checker",
        version: "abc1234",
        tag: "binary-checker-abc1234-linux-x64",
        format: "binary" as const,
        url: pathToFileURL(source).href,
        bin: "checker",
      };
      const installed = ensureReleaseBinary("test-checker", release, join(dir, "installed"));
      expect(readFileSync(installed, "utf8")).toBe(bytes);
      expect(statSync(installed).mode & 0o111).toBeGreaterThan(0);
      rmSync(source);
      expect(ensureReleaseBinary("test-checker", release, join(dir, "installed"))).toBe(installed);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("中断下载不会留下可复用残件，重试会重新请求完整二进制", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tsc-compa-release-retry-"));
    const bytes = "#!/bin/sh\nexit 0\n";
    let requests = 0;
    const server = createServer((_request, response) => {
      requests++;
      response.writeHead(200, { "Content-Length": requests === 1 ? 100 : bytes.length, "Connection": "close" });
      response.end(requests === 1 ? "#!/bin/" : bytes);
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    try {
      const address = server.address();
      if (address === null || typeof address === "string") throw new Error("missing test server address");
      const dest = join(dir, "installed");
      const release = {
        repo: "example/checker",
        version: "abc1234",
        tag: "binary-checker-abc1234-linux-x64",
        format: "binary" as const,
        url: `http://127.0.0.1:${address.port}/checker`,
        bin: "checker",
      };
      const installer = pathToFileURL(join(REPO_ROOT, "scripts/install-impl.ts")).href;
      const source = `import { ensureReleaseBinary } from ${JSON.stringify(installer)}; ensureReleaseBinary("test-checker", ${JSON.stringify(release)}, ${JSON.stringify(dest)});`;
      const runInstall = () => Bun.spawn([process.execPath, "-e", source], { stdout: "ignore", stderr: "ignore" }).exited;
      const binPath = join(dest, "bun", release.version, release.bin);

      const firstExit = await runInstall();
      const finalExistsAfterFailure = existsSync(binPath);
      const secondExit = await runInstall();
      expect(firstExit).not.toBe(0);
      expect(finalExistsAfterFailure).toBe(false);
      expect(secondExit).toBe(0);
      expect(requests).toBe(2);
      expect(readFileSync(binPath, "utf8")).toBe(bytes);
      expect(statSync(binPath).mode & 0o111).toBeGreaterThan(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("tsrs 登记了 npm 获取方式与相位字段", () => {
    const impl = loadRegistry().implementations["tsrs"];
    expect(impl).toBeDefined();
    expect(impl!.acquisition.npm?.package).toBe("tsrs");
    expect(impl!.phaseMetrics?.checkField).toBe("Check time");
  });

  test("RC 参考可用性不改写候选自身版本、上游 pin 或官方参考身份", () => {
    const registry = loadRegistry();
    expect(registry.implementations["tsrs"]).toMatchObject({
      tsVersion: "7.1.0-beta",
      upstreamPin: "microsoft/TypeScript@3e9236361fa9",
      acquisition: { npm: { version: "0.25.0-ts7.1.0-beta" } },
    });
    expect(registry.implementations["ts-rust"]).toMatchObject({
      tsVersion: "7.1.0-beta",
      upstreamPin: "microsoft/TypeScript@3e9236361fa9",
      acquisition: { npm: { version: "0.8.0" } },
    });
    expect(registry.implementations["tsc-rs"]).toMatchObject({
      tsVersion: "7.1.0-dev",
      upstreamPin: "microsoft/TypeScript@aa8149273b23401f0a79a5f0384c42de51888693",
    });
    expect(registry.implementations.typescript).toBeUndefined();
    for (const impl of Object.values(registry.implementations)) {
      expect(impl.baselines).toContain("7.1.1-rc-official");
      expect(impl.baselines).toContain("7.1.0-beta-official");
    }
  });
});
