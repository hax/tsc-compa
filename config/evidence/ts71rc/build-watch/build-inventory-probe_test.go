package tsctests

// Read-only overlay probe for the pinned TypeScript CLI test runner.
//
// Every record is one actual Go subtest invocation: the subtest ID is the
// runner's own t.Name(), while baselineId is the older directory/scenario key.
// Several tscInput values may deliberately share one baseline ID; records are
// appended, never coalesced. Capture-capable ordinary one-shot checks also
// record the pre-execution VFS, effective cwd/argv, status/output, and direct
// zero-diagnostic evidence. Build/watch and edits are enumerated outside the
// capture set.

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"slices"
	"sort"
	"strings"
	"sync"
	"testing"

	"github.com/microsoft/TypeScript/tsc/internal/ast"
	"github.com/microsoft/TypeScript/tsc/internal/compiler"
	"github.com/microsoft/TypeScript/tsc/internal/execute/incremental"
	"github.com/microsoft/TypeScript/tsc/internal/execute/tsc"
)

const cliInventoryRunnerCommit = "75280642094620aaa7fa01077be1f456d0178655"

type cliInventoryRecord struct {
	Test             string   `json:"test"`
	Scenario         string   `json:"scenario"`
	Baseline         string   `json:"baseline"`
	BaselineID       string   `json:"baselineId"`
	InvocationID     string   `json:"id"`
	Kind             string   `json:"kind"`
	Args             []string `json:"args"`
	ArgsPresent      bool     `json:"argsPresent"`
	Cwd              string   `json:"cwd"`
	Edits            int      `json:"edits"`
	EnvKeys          []string `json:"envKeys"`
	OutputIsTTY      bool     `json:"outputIsTTY"`
	IgnoreCase       bool     `json:"ignoreCase"`
	WindowsStyleRoot string   `json:"windowsStyleRoot"`
	Restoration      string   `json:"restoration"`
	Reason           string   `json:"reason,omitempty"`
}

type cliCaptureFile struct {
	Path    string  `json:"path"`
	Content *string `json:"content,omitempty"`
	Symlink string  `json:"symlink,omitempty"`
}

type cliCaptureCase struct {
	Test        string           `json:"test"`
	ID          string           `json:"id"`
	BaselineID  string           `json:"baselineId"`
	// Build marks a capture from the build orchestrator path.
	Build       bool             `json:"build,omitempty"`
	Files       []cliCaptureFile `json:"files"`
	// PostFiles is the VFS after the build; its diff against Files is the real effect.
	PostFiles   []cliCaptureFile `json:"postFiles,omitempty"`
	Cwd         string           `json:"cwd"`
	Args        []string         `json:"args"`
	Output      string           `json:"output"`
	Status      int              `json:"status"`
	Diagnostics *int             `json:"diagnostics,omitempty"`
}

type cliProgramFile struct {
	Path   string `json:"path"`
	SHA256 string `json:"sha256"`
	Bytes  int    `json:"bytes"`
}

// cliProgramReceipt is read-only evidence of the files a real Program loaded.
// It is recorded after Program construction, before emit/diagnostic reporting,
// and never changes the compilation. `pass` distinguishes the incremental
// path (OnProgram) from the ordinary path (which does not call OnProgram).
type cliProgramReceipt struct {
	ID              string           `json:"id"`
	Pass            string           `json:"pass"`
	SourceFileCount int              `json:"sourceFileCount"`
	DefaultLibs     []cliProgramFile `json:"defaultLibs"`
	TestLibs        []cliProgramFile `json:"testLibs"`
	Reason          string           `json:"reason,omitempty"`
}

// cliSourceFile pins one upstream (or probe) file this evidence was produced
// from. Consumers re-hash the pinned checkout and the probe fixture.
type cliSourceFile struct {
	Path   string `json:"path"`
	SHA256 string `json:"sha256"`
}

type cliInventoryEvidence struct {
	RunnerCommit string               `json:"runnerCommit"`
	// Sources are the exact inputs of this observation: the patched upstream
	// files and the probe itself.
	Sources        []cliSourceFile      `json:"sources"`
	// ObservedPasses lists the official entry points actually wired by this probe.
	ObservedPasses []string             `json:"observedPasses"`
	Records        []cliInventoryRecord `json:"records"`
	Captured       []cliCaptureCase     `json:"captured"`
	Programs     []cliProgramReceipt  `json:"programs"`
}

var cliInventoryMu sync.Mutex
var cliInventoryRecords []cliInventoryRecord
var cliCaptureSeen = map[string]cliCaptureCase{}
var cliProgramSeen = map[string][]cliProgramReceipt{}
// sys -> test ID, so an OnProgram hook can attach evidence to the current
// subtest without changing tscInput or relying on goroutine-local state.
var cliSysInvocation sync.Map

// cliObserverPasses lists every official entry point this probe wires to a
// Program observer. A missing receipt is only evidence that no Program was
// created when this covers all of them.
var cliObserverPasses = []string{"non-incremental", "incremental", "build"}

func cliBaselineID(test *tscInput) string {
	return test.getBaselineSubFolder() + "/" + test.subScenario
}

func cliParentTestName(t *testing.T) string {
	name := t.Name()
	if slash := strings.IndexByte(name, '/'); slash >= 0 {
		return name[:slash]
	}
	return name
}

func recordCliInventory(t *testing.T, test *tscInput, scenario string) {
	if os.Getenv("TSC_CLI_INVENTORY_OUT") == "" {
		return
	}
	build := containsCliArg(test.commandLineArgs, "-b", "--b", "-build", "--build")
	watch := containsCliArg(test.commandLineArgs, "-w", "--w", "-watch", "--watch")
	category := "check"
	reason := ""
	switch {
	case watch:
		category = "watch"
		reason = "watch lifecycle is not a one-shot CLI invocation"
	case build:
		category = "build"
		if !buildCaptureCapable(test) {
			reason = "build case has edits or runner host controls; not replayable as one invocation"
		}
	}
	restoration := "one-shot-check-candidate"
	if category == "build" {
		if buildCaptureCapable(test) {
			restoration = "one-shot-build-candidate"
		} else {
			restoration = "not-supported"
		}
	} else if category != "check" {
		restoration = "not-supported"
	} else if len(test.edits) > 0 {
		restoration = "not-supported"
		reason = "case has edits; incremental replay is outside the one-shot CLI prototype"
	} else if len(test.env) > 0 {
		restoration = "not-supported"
		reason = "case sets environment variables; not represented by the initial one-shot fixture"
	} else if test.outputIsTTY != nil {
		restoration = "not-supported"
		reason = "case controls TTY output; not represented by the initial one-shot fixture"
	} else if test.ignoreCase {
		restoration = "not-supported"
		reason = "case requests case-insensitive host; not represented by the initial one-shot fixture"
	} else if test.windowsStyleRoot != "" {
		restoration = "not-supported"
		reason = "case uses a Windows-style virtual root; not represented by the initial one-shot fixture"
	}
	envKeys := make([]string, 0, len(test.env))
	for key := range test.env {
		envKeys = append(envKeys, key)
	}
	sort.Strings(envKeys)
	args := []string(nil)
	if test.commandLineArgs != nil {
		args = slices.Clone(test.commandLineArgs)
	}
	cliInventoryMu.Lock()
	cliInventoryRecords = append(cliInventoryRecords, cliInventoryRecord{
		Test: cliParentTestName(t), Scenario: scenario, Baseline: test.getBaselineSubFolder(), BaselineID: cliBaselineID(test),
		InvocationID: t.Name(), Kind: category, Args: args, ArgsPresent: test.commandLineArgs != nil, Cwd: test.cwd, Edits: len(test.edits),
		EnvKeys: envKeys, OutputIsTTY: test.outputIsTTY != nil, IgnoreCase: test.ignoreCase,
		WindowsStyleRoot: test.windowsStyleRoot, Restoration: restoration, Reason: reason,
	})
	cliInventoryMu.Unlock()
}

func captureCapable(test *tscInput) bool {
	return len(test.edits) == 0 && !containsCliArg(test.commandLineArgs, "-b", "--b", "-build", "--build") &&
		!containsCliArg(test.commandLineArgs, "-w", "--w", "-watch", "--watch") &&
		len(test.env) == 0 && test.outputIsTTY == nil && !test.ignoreCase && test.windowsStyleRoot == ""
}

// buildCaptureCapable is the same contract for the build orchestrator: one
// invocation, no edits, no host controls. Watch stays out of this slice.
func buildCaptureCapable(test *tscInput) bool {
	return len(test.edits) == 0 && containsCliArg(test.commandLineArgs, "-b", "--b", "-build", "--build") &&
		!containsCliArg(test.commandLineArgs, "-w", "--w", "-watch", "--watch") &&
		len(test.env) == 0 && test.outputIsTTY == nil && !test.ignoreCase && test.windowsStyleRoot == ""
}

func captureCase(test *tscInput, sys *TestSys, invocationID string) *cliCaptureCase {
	if !captureCapable(test) && !buildCaptureCapable(test) {
		return nil
	}
	files := captureFiles(sys)
	args := []string(nil)
	if test.commandLineArgs != nil {
		args = slices.Clone(test.commandLineArgs)
	}
	return &cliCaptureCase{
		Test: "captured-official-cli", ID: invocationID, BaselineID: cliBaselineID(test), Build: buildCaptureCapable(test),
		Files: files, Cwd: sys.GetCurrentDirectory().AsString(), Args: args,
	}
}

func recordCliInput(t *testing.T, test *tscInput, sys *TestSys) {
	cliSysInvocation.Store(sys, t.Name())
	base := captureCase(test, sys, t.Name())
	if base == nil {
		return
	}
	cliInventoryMu.Lock()
	if _, exists := cliCaptureSeen[base.ID]; exists {
		cliInventoryMu.Unlock()
		panic("capture: duplicate invocation ID " + base.ID)
	}
	cliCaptureSeen[base.ID] = *base
	cliInventoryMu.Unlock()
}

// captureFiles lists the current non-default-lib VFS. Used for both the
// pre-execution tree and the post-build tree.
func captureFiles(sys *TestSys) []cliCaptureFile {
	files := make([]cliCaptureFile, 0)
	var links []string
	libFiles := map[string]struct{}{}
	if sys.fs.defaultLibs != nil {
		for libPath := range sys.fs.defaultLibs.Keys() {
			libFiles[libPath.AsString()] = struct{}{}
		}
	}
	for path, file := range sys.mapFs().Entries() {
		if _, isLib := libFiles[path]; isLib {
			continue
		}
		switch {
		case file.Mode&fs.ModeSymlink != 0:
			links = append(links, path)
		case file.Mode.IsRegular():
			content := string(file.Data)
			files = append(files, cliCaptureFile{Path: path, Content: &content})
		}
	}
	// Entries holds a read lock. Resolve link targets after the iterator
	// has released it rather than reacquiring it under a waiting writer.
	for _, path := range links {
		target, ok := sys.mapFs().GetTargetOfSymlink(path)
		if !ok {
			panic("capture: unresolved symlink " + path)
		}
		files = append(files, cliCaptureFile{Path: path, Symlink: target})
	}
	return files
}

func fileReceipt(file *ast.SourceFile) cliProgramFile {
	text := file.Text()
	sum := sha256.Sum256([]byte(text))
	return cliProgramFile{Path: file.FileName().AsString(), SHA256: fmt.Sprintf("%x", sum), Bytes: len(text)}
}

func recordCliProgram(sys *TestSys, program *compiler.Program, pass string) {
	value, ok := cliSysInvocation.Load(sys)
	if !ok {
		return
	}
	id, ok := value.(string)
	if !ok || id == "" {
		return
	}
	files := program.GetSourceFiles()
	defaultLibs := make([]cliProgramFile, 0)
	testLibs := make([]cliProgramFile, 0)
	for _, file := range files {
		path := file.FileName().AsString()
		switch {
		case strings.HasPrefix(path, tscLibPath+"/"):
			defaultLibs = append(defaultLibs, fileReceipt(file))
		case strings.HasPrefix(path, "/.lib/"):
			testLibs = append(testLibs, fileReceipt(file))
		}
	}
	sort.Slice(defaultLibs, func(i, j int) bool { return defaultLibs[i].Path < defaultLibs[j].Path })
	sort.Slice(testLibs, func(i, j int) bool { return testLibs[i].Path < testLibs[j].Path })
	receipt := cliProgramReceipt{
		ID: id, Pass: pass, SourceFileCount: len(files), DefaultLibs: defaultLibs, TestLibs: testLibs,
	}
	if len(files) == 0 && len(defaultLibs) == 0 && len(testLibs) == 0 {
		// A real Program that loaded nothing is possible (the config was
		// rejected before any file or library resolved). Record that fact so a
		// fabricated empty receipt cannot be mistaken for genuine observation.
		receipt.Reason = "official Program constructed with no source files and no libraries"
	}
	cliInventoryMu.Lock()
	cliProgramSeen[id] = append(cliProgramSeen[id], receipt)
	cliInventoryMu.Unlock()
}

// OnNonIncrementalProgram is invoked from the pinned execute.performCompilation
// after compiler.NewProgram. The ordinary command-line path does not call
// CommandLineTesting.OnProgram, so this observer is required there.
func (s *TestSys) OnNonIncrementalProgram(program *compiler.Program) {
	recordCliProgram(s, program, "non-incremental")
}

// OnIncrementalProgram is invoked after the existing OnProgram call on the
// incremental path. The receipt is still read-only evidence.
func (s *TestSys) OnIncrementalProgram(program *compiler.Program) {
	recordCliProgram(s, program, "incremental")
}

// OnBuildProgram is invoked immediately after the build orchestrator's existing
// OnProgram call (execute/build/buildtask.go). It records the same read-only
// receipt so build cases are not misreported as "no Program".
func (s *TestSys) OnBuildProgram(program *incremental.Program) {
	recordCliProgram(s, program.GetProgram(), "build")
}

func recordCliOutput(t *testing.T, test *tscInput, sys *TestSys, result tsc.CommandLineResult) {
	if !captureCapable(test) && !buildCaptureCapable(test) {
		return
	}
	id := t.Name()
	cliInventoryMu.Lock()
	captured, ok := cliCaptureSeen[id]
	cliInventoryMu.Unlock()
	if !ok {
		return
	}
	captured.Output = sys.getOutput(false)
	captured.Status = int(result.Status)
	if captured.Build {
		captured.PostFiles = captureFiles(sys)
	}
	if captured.Status == 0 && captured.Output == "" {
		zero := 0
		captured.Diagnostics = &zero
	} else {
		captured.Diagnostics = nil
	}
	cliInventoryMu.Lock()
	cliCaptureSeen[id] = captured
	if len(cliProgramSeen[id]) == 0 {
		// No Program observer fired. Build orchestrations reach OnProgram via
		// BuildTask.report and must be observed now; therefore the absence is
		// only evidence of an early exit for the paths this probe wires. For a
		// build invocation it is an observation gap, not a factual claim that
		// the official runner created no Program.
		if captured.Build {
			cliProgramSeen[id] = []cliProgramReceipt{{
				ID: id, Pass: "unobserved", DefaultLibs: []cliProgramFile{}, TestLibs: []cliProgramFile{},
				Reason: "build orchestrator produced no observed Program receipt; environment unknown",
			}}
		} else {
			cliProgramSeen[id] = []cliProgramReceipt{{
				ID: id, Pass: "not-created", DefaultLibs: []cliProgramFile{}, TestLibs: []cliProgramFile{},
				Reason: "official runner returned before creating a Program",
			}}
		}
	}
	cliInventoryMu.Unlock()
}

// cliPinnedSources are the upstream files this probe reads or overlays, with
// the pinned blob hashes. A consumer re-hashes the checkout before trusting
// the receipts, so a moved upstream cannot be mistaken for the pinned runner.
var cliPinnedSources = []cliSourceFile{
	{Path: "tsc/internal/execute/tsctests/runner.go", SHA256: "c1e42441d9acab02e9ce5dad8ac7cbeac9003c4fe903ba07202b3f0fe0975ff1"},
	{Path: "tsc/internal/execute/tsctests/testmain_test.go", SHA256: "694444dc408d736fc316a6a182b44b1c2b37c51582e6dd6088d7e72f12c78800"},
	{Path: "tsc/internal/execute/tsc.go", SHA256: "8ab3abd5e48c600df143b7aba2ed1ea5e6fb7f9f7584a0559bad9bc33ff668a4"},
	{Path: "tsc/internal/execute/build/buildtask.go", SHA256: "784e4d8f1844a43cabc43809f3aa0f65a2f1c3cdc3c96af856f12fe7d0786b01"},
	// The probe's own entry is appended by the TypeScript wrapper, which can
	// hash the checked-in fixture without a circular self-reference.
}

func writeCliInventory() {
	out := os.Getenv("TSC_CLI_INVENTORY_OUT")
	if out == "" {
		return
	}
	cliInventoryMu.Lock()
	records := append([]cliInventoryRecord(nil), cliInventoryRecords...)
	captured := make([]cliCaptureCase, 0, len(cliCaptureSeen))
	for _, item := range cliCaptureSeen {
		captured = append(captured, item)
	}
	programs := make([]cliProgramReceipt, 0)
	for _, items := range cliProgramSeen {
		programs = append(programs, items...)
	}
	cliInventoryMu.Unlock()
	sort.Slice(records, func(i, j int) bool { return records[i].InvocationID < records[j].InvocationID })
	sort.Slice(captured, func(i, j int) bool { return captured[i].ID < captured[j].ID })
	sort.Slice(programs, func(i, j int) bool {
		if programs[i].ID != programs[j].ID {
			return programs[i].ID < programs[j].ID
		}
		return programs[i].Pass < programs[j].Pass
	})
	data, err := json.MarshalIndent(cliInventoryEvidence{RunnerCommit: cliInventoryRunnerCommit,
		ObservedPasses: cliObserverPasses, Sources: cliPinnedSources, Records: records, Captured: captured, Programs: programs}, "", "  ")
	if err != nil {
		panic(err)
	}
	if err := os.WriteFile(out, append(data, '\n'), 0o644); err != nil {
		panic(err)
	}
}

func containsCliArg(args []string, values ...string) bool {
	for _, arg := range args {
		for _, value := range values {
			if arg == value {
				return true
			}
		}
	}
	return false
}
