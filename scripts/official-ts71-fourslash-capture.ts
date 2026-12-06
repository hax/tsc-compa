// Capture a fresh RC official FourSlash run without changing test assertions.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { join, resolve } from "node:path";
import { sha256 } from "../src/provenance.ts";
import lock from "../config/official-ts71-fourslash-reference.json" with { type: "json" };
import { reconcileFourSlash, TS71RC_FOURSLASH_RUNNER_COMMIT } from "./official-ts71-fourslash.ts";

export const fourslashCaptureProbe = `package lsptestutil

import (
	"os"
	"sync"
	"testing"

	"github.com/microsoft/TypeScript/tsc/internal/json"
	"github.com/microsoft/TypeScript/tsc/internal/jsonrpc"
	"github.com/microsoft/TypeScript/tsc/internal/lsp/lsproto"
)

type fourslashCaptureKey struct {
	session int
	id      jsonrpc.ID
}

type fourslashCapturePending struct {
	test    string
	session int
	request *lsproto.RequestMessage
}

type fourslashCaptureDiagnostic struct {
	Test     string                   §json:"test"§
	Session  int                      §json:"session"§
	Method   lsproto.Method           §json:"method"§
	Request  *lsproto.RequestMessage  §json:"request"§
	Response *lsproto.ResponseMessage §json:"response"§
	Answered bool                     §json:"answered"§
}

type fourslashCaptureMethod struct {
	Test      string         §json:"test"§
	Session   int            §json:"session"§
	Method    lsproto.Method §json:"method"§
	RequestID *jsonrpc.ID    §json:"requestId"§
	Answered  bool           §json:"answered"§
}

var fourslashCaptureState = struct {
	sync.Mutex
	nextSession int
	sessions    map[*LSPClient]int
	pending     map[fourslashCaptureKey]*fourslashCapturePending
	diagnostics *os.File
	methods     *os.File
}{
	nextSession: 1,
	sessions:    make(map[*LSPClient]int),
	pending:     make(map[fourslashCaptureKey]*fourslashCapturePending),
}

func fourslashCaptureNewClient(client *LSPClient) {
	fourslashCaptureState.Lock()
	defer fourslashCaptureState.Unlock()
	if os.Getenv("TSC_FOURSLASH_REQUESTS") == "" || os.Getenv("TSC_FOURSLASH_METHODS") == "" {
		return
	}
	if fourslashCaptureState.diagnostics == nil {
		var err error
		fourslashCaptureState.diagnostics, err = os.OpenFile(os.Getenv("TSC_FOURSLASH_REQUESTS"), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o666)
		if err != nil {
			panic(err)
		}
		fourslashCaptureState.methods, err = os.OpenFile(os.Getenv("TSC_FOURSLASH_METHODS"), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o666)
		if err != nil {
			panic(err)
		}
	}
	fourslashCaptureState.sessions[client] = fourslashCaptureState.nextSession
	fourslashCaptureState.nextSession++
}

func fourslashCaptureWrite(file *os.File, value any) {
	if err := json.MarshalWrite(file, value); err != nil {
		panic(err)
	}
	if _, err := file.WriteString("\\n"); err != nil {
		panic(err)
	}
}

func fourslashCaptureFinishLocked(key fourslashCaptureKey, pending *fourslashCapturePending, response *lsproto.ResponseMessage) {
	answered := response != nil
	fourslashCaptureWrite(fourslashCaptureState.methods, fourslashCaptureMethod{
		Test: pending.test, Session: pending.session, Method: pending.request.Method,
		RequestID: pending.request.ID, Answered: answered,
	})
	if pending.request.Method == lsproto.MethodTextDocumentDiagnostic {
		fourslashCaptureWrite(fourslashCaptureState.diagnostics, fourslashCaptureDiagnostic{
			Test: pending.test, Session: pending.session, Method: pending.request.Method,
			Request: pending.request, Response: response, Answered: answered,
		})
	}
	delete(fourslashCaptureState.pending, key)
}

func fourslashCaptureStartRequest(t *testing.T, client *LSPClient, request *lsproto.RequestMessage) {
	fourslashCaptureState.Lock()
	defer fourslashCaptureState.Unlock()
	session, ok := fourslashCaptureState.sessions[client]
	if !ok || request.ID == nil {
		return
	}
	key := fourslashCaptureKey{session: session, id: *request.ID}
	if _, exists := fourslashCaptureState.pending[key]; exists {
		panic("duplicate FourSlash capture request ID")
	}
	fourslashCaptureState.pending[key] = &fourslashCapturePending{test: t.Name(), session: session, request: request}
}

func fourslashCaptureResponse(client *LSPClient, response *lsproto.ResponseMessage) {
	fourslashCaptureState.Lock()
	defer fourslashCaptureState.Unlock()
	session, ok := fourslashCaptureState.sessions[client]
	if !ok || response.ID == nil {
		return
	}
	key := fourslashCaptureKey{session: session, id: *response.ID}
	pending, ok := fourslashCaptureState.pending[key]
	if !ok {
		return
	}
	fourslashCaptureFinishLocked(key, pending, response)
}

func fourslashCaptureCloseClient(client *LSPClient) {
	fourslashCaptureState.Lock()
	defer fourslashCaptureState.Unlock()
	session, ok := fourslashCaptureState.sessions[client]
	if !ok {
		return
	}
	for key, pending := range fourslashCaptureState.pending {
		if key.session == session {
			fourslashCaptureFinishLocked(key, pending, nil)
		}
	}
	delete(fourslashCaptureState.sessions, client)
}
`.replaceAll("§", "`");

function replaceOnce(source: string, before: string, after: string) {
  if (source.split(before).length !== 2) throw new Error("FourSlash client instrumentation point differs");
  return source.replace(before, after);
}

export function instrumentFourslashClient(original: string) {
  let source = original;
  source = replaceOnce(source, "\t\tctx:             ctx,\n\t}\n", "\t\tctx:             ctx,\n\t}\n\tfourslashCaptureNewClient(client)\n");
  source = replaceOnce(source, "\treturn client, func() error {\n\t\tcancel()\n", "\treturn client, func() error {\n\t\tdefer fourslashCaptureCloseClient(client)\n\t\tcancel()\n");
  source = replaceOnce(source, "\tif ok {\n\t\tselect {\n\t\tcase respChan <- resp:\n", "\tfourslashCaptureResponse(c, resp)\n\tif ok {\n\t\tselect {\n\t\tcase respChan <- resp:\n");
  source = replaceOnce(source,
    "func (c *LSPClient) startRequestWorker(t *testing.T, req *lsproto.RequestMessage, reqID *jsonrpc.ID) chan *lsproto.ResponseMessage {\n\tresponseChan := make(chan *lsproto.ResponseMessage, 1)\n",
    "func (c *LSPClient) startRequestWorker(t *testing.T, req *lsproto.RequestMessage, reqID *jsonrpc.ID) chan *lsproto.ResponseMessage {\n\tfourslashCaptureStartRequest(t, c, req)\n\tresponseChan := make(chan *lsproto.ResponseMessage, 1)\n");
  return source;
}

function runGo(go: string, checkout: string, args: string[], env: Record<string, string | undefined> = {}) {
  const result = spawnSync(go, ["-C", join(checkout, "tsc"), ...args], {
    encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GOTELEMETRY: "off", GOTOOLCHAIN: "local", GOFLAGS: "-buildvcs=false", ...env },
  });
  if (result.error) throw result.error;
  return result;
}

export function captureRcFourSlash(checkout: string, output: string, go = "go") {
  if (execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== TS71RC_FOURSLASH_RUNNER_COMMIT ||
      execFileSync("git", ["-C", checkout, "status", "--porcelain"], { encoding: "utf8" }) !== "") {
    throw new Error("Expected a clean pinned TS 7.1 RC source checkout");
  }
  if (execFileSync(go, ["version"], { encoding: "utf8" }).trim() !== lock.rc.toolVersion) throw new Error("Go toolchain differs from the RC evidence lock");
  const clientPath = join(checkout, "tsc/internal/testutil/lsptestutil/lspclient.go");
  const probePath = join(checkout, "tsc/internal/testutil/lsptestutil/fourslashcapture.go");
  const originalBytes = readFileSync(clientPath);
  if (sha256(originalBytes) !== lock.rc.clientSha256 || sha256(fourslashCaptureProbe) !== lock.rc.probeSha256) {
    throw new Error("FourSlash capture source differs from the RC evidence lock");
  }
  const instrumented = instrumentFourslashClient(originalBytes.toString("utf8"));
  if (sha256(instrumented) !== lock.rc.instrumentedClientSha256) throw new Error("Instrumented FourSlash client differs from the RC evidence lock");
  const destination = resolve(output);
  mkdirSync(destination, { recursive: true });
  const registrationPath = join(destination, "fourslash-registered.txt");
  const executionPath = join(destination, "fourslash-go.jsonl");
  const requestsPath = join(destination, "fourslash-requests.jsonl");
  const methodsPath = join(destination, "fourslash-methods.jsonl");
  try {
    writeFileSync(clientPath, instrumented);
    writeFileSync(probePath, fourslashCaptureProbe, { flag: "wx" });
    const registration = runGo(go, checkout, ["test", "-list", ".", "./internal/fourslash/tests"]);
    writeFileSync(registrationPath, registration.stdout, { flag: "wx" });
    if (registration.status !== 0) throw new Error(`FourSlash registration failed: ${registration.stderr}`);
    const execution = runGo(go, checkout, ["test", "-json", "-count=1", "./internal/fourslash/tests"], {
      TSC_FOURSLASH_REQUESTS: requestsPath,
      TSC_FOURSLASH_METHODS: methodsPath,
    });
    writeFileSync(executionPath, execution.stdout, { flag: "wx" });
    if (execution.status !== 0) throw new Error(`FourSlash execution failed: ${execution.stderr}`);
    const report = reconcileFourSlash(registration.stdout, execution.stdout, readFileSync(requestsPath, "utf8"), execution.status ?? 1,
      { count: lock.rc.totals.registered, sha256: lock.rc.registrationIdsSha256 }, { methods: readFileSync(methodsPath, "utf8") });
    if (!report.success || !isDeepStrictEqual(report.totals, lock.rc.totals)) throw new Error("Fresh RC FourSlash evidence does not match the locked denominator");
    return report;
  } finally {
    writeFileSync(clientPath, originalBytes);
    rmSync(probePath, { force: true });
  }
}

if (import.meta.main) {
  const [checkout, output, option, extra] = process.argv.slice(2);
  if (!checkout || !output || extra !== undefined || (option !== undefined && !option.startsWith("--go="))) {
    throw new Error("Usage: official-ts71-fourslash-capture.ts <pinned-RC-checkout> <raw-output-directory> [--go=/path/to/go]");
  }
  const report = captureRcFourSlash(checkout, output, option?.slice("--go=".length) || "go");
  console.log(JSON.stringify({ totals: report.totals, requestMethods: report.requestMethods }, null, 2));
}
