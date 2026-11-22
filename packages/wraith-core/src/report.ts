// Requirement 3: read a StrykerJS report (mutation-testing-report-schema) produced with perTest coverage.
import { WraithError } from './errors.js';
import type { Mutant, MutantStatus, MutationReport, ReportTest } from './types.js';

export const SUPPORTED_SCHEMA_MAJOR = 1;
const NEEDS_COVERAGE = new Set<MutantStatus>(['Killed', 'Survived', 'Timeout', 'RuntimeError']);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const toPosix = (p: string): string => p.replace(/\\/g, '/');

/** the source between two 1-based, end-exclusive positions */
export function sliceSource(source: string, start: { line: number; column: number }, end: { line: number; column: number }): string {
  const lines = source.split('\n');
  if (start.line === end.line) return (lines[start.line - 1] ?? '').slice(start.column - 1, end.column - 1);
  const parts = [(lines[start.line - 1] ?? '').slice(start.column - 1)];
  for (let l = start.line + 1; l < end.line; l++) parts.push(lines[l - 1] ?? '');
  parts.push((lines[end.line - 1] ?? '').slice(0, end.column - 1));
  return parts.join('\n');
}

export function readReport(json: unknown, path: string): MutationReport {
  if (!isObj(json)) throw new WraithError(`${path}: not a mutation report (expected a JSON object)`);
  const version = String(json.schemaVersion ?? '');
  const major = Number(version.split('.')[0]);
  if (!version || major !== SUPPORTED_SCHEMA_MAJOR) {
    throw new WraithError(`${path}: unsupported schemaVersion "${version}"; supported major version is ${SUPPORTED_SCHEMA_MAJOR}`);
  }
  if (!isObj(json.files)) throw new WraithError(`${path}: report has no "files"`);

  const tests = new Map<string, ReportTest>();
  if (isObj(json.testFiles)) {
    for (const [tfile, entry] of Object.entries(json.testFiles)) {
      if (!isObj(entry) || !Array.isArray(entry.tests)) continue;
      for (const t of entry.tests) {
        if (!isObj(t) || t.id === undefined) continue;
        tests.set(String(t.id), { name: String(t.name ?? ''), file: toPosix(tfile), failed: t.status === 'Failed' });
      }
    }
  }

  const mutants: Mutant[] = [];
  for (const [file, entry] of Object.entries(json.files)) {
    if (!isObj(entry) || !Array.isArray(entry.mutants)) continue;
    const source = typeof entry.source === 'string' ? entry.source : '';
    for (const m of entry.mutants) {
      if (!isObj(m) || !isObj(m.location)) continue;
      const loc = m.location as Obj;
      const start = loc.start as { line: number; column: number };
      const end = loc.end as { line: number; column: number };
      const status = String(m.status) as MutantStatus;
      if (NEEDS_COVERAGE.has(status) && !Array.isArray(m.coveredBy)) {
        throw new WraithError(`${path}: mutant ${String(m.id)} has no coveredBy data; run Stryker with coverageAnalysis: "perTest"`);
      }
      mutants.push({
        id: String(m.id),
        file: toPosix(file),
        mutator: String(m.mutatorName ?? ''),
        status,
        replacement: String(m.replacement ?? ''),
        original: sliceSource(source, start, end),
        start: { line: start.line, column: start.column },
        end: { line: end.line, column: end.column },
        coveredBy: Array.isArray(m.coveredBy) ? m.coveredBy.map(String) : [],
        killedBy: Array.isArray(m.killedBy) ? m.killedBy.map(String) : [],
      });
    }
  }
  return { mutants, tests };
}
