import { createRequire } from "node:module";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { ChildProcess } from "node:child_process";
import type { Writable } from "node:stream";
import { REPO_ROOT } from "../src/baselines.ts";
import { Ts7ApiAdapter } from "../src/adapters/ts7-api.ts";
import { createTsrsAsyncAdapter } from "../src/adapters/tsrs-async.ts";
import { ProjectAsyncAdapter, terminateApiTransport, type ProjectApiClientLike } from "../src/adapters/project-async.ts";
import type { ProjectInput } from "../src/project-input.ts";

const input: ProjectInput = {
  cwd: ".", invocation: { kind: "project", configPath: "tsconfig.json" },
  files: [
    { path: "tsconfig.json", text: '{"compilerOptions":{"noEmit":true,"types":[]}}' },
    { path: "a.ts", text: "export const a = 1;" },
  ],
};
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface SdkClient {
  process?: ChildProcess;
  connectViaSpawn(options: unknown): Promise<void>;
}

// Each probe is a separate host process, with the actual pinned SDK and adapter
// factory. A passing in-process assertion would miss an unhandled rejection
// reported only at host exit. There is deliberately no global error handler.
async function writerProbe(sdk: string, delayedError: boolean) {
  const module = sdk === "TS7" ? await import("typescript-7-1/async")
    : await import(createRequire(realpathSync(join(REPO_ROOT, "config/tsrs-async/node_modules/tsrs/package.json"))).resolve("tsrs/async")) as typeof import("typescript-7-1/async");
  const { API } = module;
  const original = API.prototype.createSnapshot;
  const sessions: InstanceType<typeof API>[] = [];
  const children: ChildProcess[] = [];
  let release = () => {};
  let entered!: () => void;
  const ready = new Promise<void>((resolve) => { entered = resolve; });
  API.prototype.createSnapshot = async function (...args: Parameters<typeof original>) {
    if (!sessions.includes(this)) {
      sessions.push(this);
      if (sessions.length === 1) {
        const client = (this as unknown as { client: SdkClient }).client;
        const holdHeader = (stream: Writable) => {
          const write = stream.write.bind(stream);
          let first = true;
          stream.write = ((...writeArgs: any[]) => {
            if (first) {
              first = false;
              const callback = writeArgs[writeArgs.length - 1];
              if (typeof callback === "function") {
                writeArgs[writeArgs.length - 1] = (...result: any[]) => {
                  release = () => {
                    release = () => {};
                    const error = new Error("retired OS write failed");
                    callback(...(delayedError ? [error] : result));
                    if (delayedError) stream.emit("error", error);
                  };
                  entered();
                };
              }
            }
            return write(...writeArgs as Parameters<Writable["write"]>);
          }) as Writable["write"];
        };
        if (delayedError) {
          // Inject the callback failure at the raw pipe, below the owner's
          // guard, just before the real SDK installs its JSON-RPC writer.
          const descriptor = Object.getOwnPropertyDescriptor(client, "process")!;
          let child = client.process;
          Object.defineProperty(client, "process", {
            configurable: true, enumerable: descriptor.enumerable,
            get: () => descriptor.get ? descriptor.get.call(client) : child,
            set(next: ChildProcess | undefined) {
              if (next?.stdin) holdHeader(next.stdin);
              if (descriptor.set) descriptor.set.call(client, next);
              else child = next;
            },
          });
        }
        const connect = client.connectViaSpawn.bind(client);
        client.connectViaSpawn = async (options) => {
          await connect(options);
          children.push(client.process!);
          // Reviewer reproduction holds the SDK's header callback above the
          // pipe. On resumption, the body write reaches a retired stream.
          if (!delayedError) holdHeader(client.process!.stdin!);
        };
      }
    }
    return original.apply(this, args);
  };
  // Timeout only while the first real header callback is held; give the fresh
  // backend sufficient startup budget on slower CI machines.
  const adapter = sdk === "TS7" ? new Ts7ApiAdapter({ timeoutMs: 2_000, closeGraceMs: 10 })
    : await createTsrsAsyncAdapter({ timeoutMs: 2_000, closeGraceMs: 10 });
  try {
    const first = adapter.checkProject!("first", input);
    await ready;
    console.log("HEADER-CALLBACK-HELD", sdk);
    console.log("RESULT", sdk, JSON.stringify(await first));
    release();
    await sleep(100);
    console.log("NEXT", sdk, JSON.stringify(await adapter.checkProject!("next", input)));
    await adapter.close!();
    for (const child of children) {
      for (let attempt = 0; attempt < 200 && child.exitCode === null && child.signalCode === null; attempt++) await sleep(5);
      if (child.exitCode === null && child.signalCode === null) throw new Error("Retired backend still running");
    }
    await sleep(100);
    console.log("DONE", sdk, "sessions=" + sessions.length);
  } finally {
    release();
    API.prototype.createSnapshot = original;
    for (const session of sessions) terminateApiTransport(session as unknown as ProjectApiClientLike);
    await adapter.close!();
  }
}

if (process.argv[2] === "--writer-probe") {
  await writerProbe(process.argv[3]!, process.argv[4] === "delayed-error");
} else {
  const { describe, test, expect } = await import("bun:test");
  const { spawnSync } = await import("node:child_process");
  describe("retired async transport writers", () => {
    for (const sdk of ["TS7", "TSRS"]) {
      for (const mode of ["header-then-body", "delayed-error"]) {
        test.skipIf(sdk === "TSRS" && process.env.TSC_COMPA_TEST_TSRS_ASYNC !== "1")(`${sdk}: ${mode} stays in the retired session; next case ok and host exit 0`, () => {
          const run = spawnSync(process.execPath, [import.meta.path, "--writer-probe", sdk, mode], {
            cwd: REPO_ROOT, env: { ...process.env, TSRS_BINARY: "" }, encoding: "utf8", timeout: 15_000,
          });
          expect(run.error).toBeUndefined();
          expect(run.signal).toBeNull();
          expect(run.stderr).toBe("");
          expect(run.status).toBe(0);
          expect(run.stdout).toContain(`HEADER-CALLBACK-HELD ${sdk}`);
          const result = run.stdout.split("\n").find((line) => line.startsWith(`RESULT ${sdk} `))!;
          const next = run.stdout.split("\n").find((line) => line.startsWith(`NEXT ${sdk} `))!;
          expect(JSON.parse(result.slice(`RESULT ${sdk} `.length))).toMatchObject({ id: "first", status: "timeout", executed: true });
          expect(JSON.parse(next.slice(`NEXT ${sdk} `.length))).toMatchObject({ id: "next", status: "ok", executed: true, diagnostics: [] });
          expect(run.stdout).toContain(`DONE ${sdk} sessions=2`);
        }, 20_000);
      }
    }

    test("a live transport still delivers write errors to its request", async () => {
      const { Writable } = await import("node:stream");
      const error = new Error("live write failed");
      const stream = new Writable({ write(_chunk, _encoding, callback) { callback(error); } });
      const received: Error[] = [];
      stream.on("error", (error) => received.push(error));
      const api: ProjectApiClientLike & { client: { process: { stdin: Writable } } } = {
        client: { process: { stdin: stream } },
        async createSnapshot() {
          await new Promise<void>((resolve, reject) => stream.write("header", (error) => error ? reject(error) : resolve()));
          throw new Error("failed write incorrectly succeeded");
        },
        async parseCommandLine() { throw new Error("unused"); },
        async createProgram() { throw new Error("unused"); },
        close() {},
      };
      const adapter = new ProjectAsyncAdapter({ api });
      try {
        expect(await adapter.checkProject("live", input)).toMatchObject({ status: "skip", message: "live write failed" });
        expect(received).toEqual([error]);
      } finally { await adapter.close(); stream.destroy(); }
    });
  });
}
