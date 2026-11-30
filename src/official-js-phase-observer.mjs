import { createHash } from "node:crypto";

const hash = (text) => createHash("sha256").update(text).digest("hex");
const chain = (part) => ({ text: part.messageText, code: part.code, category: part.category,
  ...(part.next?.length ? { children: part.next.map(chain) } : {}) });

export function diagnosticOf(ts, d) {
  return { code: d.code, category: d.category, file: d.file?.fileName ?? null,
    start: d.start ?? null, length: d.length ?? null,
    message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
    messageChain: typeof d.messageText === "object" ? chain(d.messageText) : null,
    ...(d.canonicalHead ? { canonicalHead: { code: d.canonicalHead.code, message: d.canonicalHead.messageText } } : {}),
    attributes: Object.fromEntries(["source", "reportsUnnecessary", "reportsDeprecated"].flatMap((key) =>
      d[key] === undefined ? [] : [[key, d[key]]])),
    related: (d.relatedInformation ?? []).map((item) => diagnosticOf(ts, item)) };
}

export function phaseObserver(ts) {
  const passes = new Map();
  const events = [];
  const diagnostics = (items) => items.map((d) => diagnosticOf(ts, d));
  let captureSuggestions;
  const getPass = (program) => {
    const pass = passes.get(program);
    if (!pass) throw new Error("phase event from an unregistered Program");
    return pass;
  };
  return {
    start(value) { captureSuggestions = value; events.length = 0; passes.clear(); },
    program(name, program, host) {
      if (!program) return;
      if (passes.has(program) || [...passes.values()].some((pass) => pass.name === name)) {
        throw new Error("each phase requires its own Program");
      }
      const options = program.getCompilerOptions();
      passes.set(program, { name, cwd: program.getCurrentDirectory(), roots: [...program.getRootFileNames()],
        traceResolution: options.traceResolution ?? null,
        ...(options.configFile === undefined ? {} : { configSource: { file: options.configFile.fileName, sha256: hash(options.configFile.text) } }),
        options: Object.fromEntries(Object.entries(options).filter(([key, value]) => key !== "configFile" && value !== undefined)),
        declarations: ts.getEmitDeclarations(options),
        defaultLib: host.getDefaultLibLocation(),
        sources: program.getSourceFiles().map((f) => {
          // An equal package identity can make a SourceFile inherit another
          // file's parsed text. Retain both the bytes at its own path and the
          // exact native redirection, rather than guessing from equal hashes.
          const redirect = f.redirectInfo;
          return { file: f.fileName, sha256: hash(f.text), ...(redirect ? { redirect: {
            target: redirect.redirectTarget.fileName, ownFile: redirect.unredirected.fileName,
            ownSha256: hash(redirect.unredirected.text),
          } } : {}) };
        }), groups: [] });
      events.push(name);
    },
    group(program, name, items) {
      getPass(program).groups.push({ name, diagnostics: diagnostics(items ?? []) });
      return items;
    },
    sorted(program, items) {
      getPass(program).sorted = diagnostics(items);
      return items;
    },
    end(program, items) {
      const pass = getPass(program);
      if (captureSuggestions) pass.groups.push({ name: "suggestion", diagnostics: diagnostics(items.slice(pass.sorted.length)) });
      pass.diagnostics = diagnostics(items);
      events.push(`${pass.name}-diagnostics`);
    },
    emit(program, result, outputs) {
      const pass = getPass(program);
      if (pass.name !== "post" || pass.emit !== undefined || pass.diagnostics !== undefined) throw new Error("emit must belong to the live post Program");
      pass.emit = { skipped: result.emitSkipped, diagnostics: diagnostics(result.diagnostics),
        files: outputs.map(({ file, text }) => ({ file, sha256: hash(text) })) };
      events.push("emit");
    },
    finish(pre, post, selected) {
      const prePass = [...passes.values()].find((pass) => pass.name === "pre");
      const postPass = [...passes.values()].find((pass) => pass.name === "post");
      return { status: "observed", version: 1, captureSuggestions, events: [...events], pre: prePass ?? null, post: postPass,
        selection: selected === post ? "post" : pre.length < post.length ? "pre-plus-note" : "post-plus-note",
        diagnostics: diagnostics(selected) };
    },
  };
}
