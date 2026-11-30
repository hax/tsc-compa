import type ts from "typescript-6-0";
import type { JsPhaseDiagnostic, JsPhasesObserved } from "./official-js-phases.ts";

type Compiler = Pick<typeof ts, "flattenDiagnosticMessageText"> & { getEmitDeclarations(options: ts.CompilerOptions): boolean };
export function diagnosticOf(compiler: Compiler, diagnostic: ts.Diagnostic | ts.DiagnosticRelatedInformation): JsPhaseDiagnostic;
export function phaseObserver(compiler: Compiler): {
  start(suggestions: boolean): void;
  program(name: "pre" | "post", program: ts.Program, host: ts.CompilerHost): void;
  group<T extends readonly ts.Diagnostic[]>(program: ts.Program, name: string, diagnostics: T): T;
  sorted<T extends readonly ts.Diagnostic[]>(program: ts.Program, diagnostics: T): T;
  end(program: ts.Program, diagnostics: readonly ts.Diagnostic[]): void;
  emit(program: ts.Program, result: ts.EmitResult, outputs: readonly { file: string; text: string }[]): void;
  finish(pre: readonly ts.Diagnostic[] | undefined, post: readonly ts.Diagnostic[], selected: readonly ts.Diagnostic[]): JsPhasesObserved;
};
