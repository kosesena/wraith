// Requirements 4 and 5: one deterministic verdict per requirement. Pure: no I/O, clock or randomness.
import { WraithError } from './errors.js';
import type { Mutant, MutationReport, Requirement, RequirementVerdict, Survivor, TestCitation, VerdictResult } from './types.js';

const COUNTED = new Set(['Killed', 'Survived', 'Timeout']);
export const MAX_CODE = 120;

export function truncate(code: string): string {
  return code.length > MAX_CODE ? `${code.slice(0, MAX_CODE - 1)}…` : code;
}

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const PLACEHOLDER = /%[sdifjoOp#%]|\$[A-Za-z_][\w.]*/g;
/** a `test.each` title as written in the source: a pattern for its expanded names, or null (4.12) */
export function templatePattern(name: string): RegExp | null {
  if (!PLACEHOLDER.test(name)) return null;
  PLACEHOLDER.lastIndex = 0;
  let src = '', last = 0;
  for (const m of name.matchAll(PLACEHOLDER)) {
    src += name.slice(last, m.index).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    src += m[0] === '%%' ? '%' : '.+?';
    last = (m.index ?? 0) + m[0].length;
  }
  src += name.slice(last).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${src}$`, 's');
}

function bySurvivorOrder(a: Mutant, b: Mutant): number {
  return byName(a.file, b.file) || a.start.line - b.start.line || a.start.column - b.start.column || byName(a.id, b.id);
}

export function computeVerdicts(reqs: Requirement[], cites: TestCitation[], report: MutationReport): VerdictResult {
  const warnings: string[] = [];
  const known = new Set(reqs.map((r) => r.id));

  // report test id -> test name, and (file, name) -> report test ids
  const idsByKey = new Map<string, string[]>();
  const idsByName = new Map<string, string[]>();
  for (const [id, t] of report.tests) {
    const key = `${t.file}\u0000${t.name}`;
    idsByKey.set(key, [...(idsByKey.get(key) ?? []), id]);
    idsByName.set(t.name, [...(idsByName.get(t.name) ?? []), id]);
  }

  // requirement -> citing test names and their report ids; and every report test that cites any
  // requirement of the spec. A mutant killed by any spec-backed test counts as caught: only tests that
  // cite no requirement ([infra], uncited) are no evidence (Requirement 4.6).
  const citing = new Map<string, { names: Set<string>; ids: Set<string> }>();
  const specBacked = new Set<string>();
  for (const c of cites) {
    for (const id of c.ids) {
      if (!known.has(id)) {
        warnings.push(`${c.file}: test "${c.fullName}" cites unknown requirement ${id}`);
        continue;
      }
      const entry = citing.get(id) ?? { names: new Set<string>(), ids: new Set<string>() };
      entry.names.add(c.fullName);
      let reportIds = idsByKey.get(`${c.file}\u0000${c.fullName}`) ?? idsByName.get(c.fullName) ?? [];
      if (reportIds.length === 0) {
        const pattern = templatePattern(c.fullName);
        if (pattern) reportIds = [...report.tests].filter(([, t]) => t.file === c.file && pattern.test(t.name)).map(([tid]) => tid);
      }
      if (reportIds.length === 0) warnings.push(`${c.file}: citing test "${c.fullName}" not found in report`);
      for (const rid of reportIds) {
        if (report.tests.get(rid)?.failed) throw new WraithError(`citing test "${c.fullName}" failed in the mutation report; fix it before judging`);
        entry.ids.add(rid);
        specBacked.add(rid);
      }
      citing.set(id, entry);
    }
  }

  const requirements: RequirementVerdict[] = reqs.map((r) => {
    const c = citing.get(r.id);
    if (!c || c.names.size === 0) {
      return { id: r.id, title: r.title, verdict: 'untested', tests: [], mutants: { total: 0, killed: 0 }, survivors: [] };
    }
    const tests = [...c.names].sort(byName);
    const covered = report.mutants.filter((m) => COUNTED.has(m.status) && m.coveredBy.some((t) => c.ids.has(t)));
    const killed = covered.filter((m) => m.status === 'Timeout' || m.killedBy.some((t) => specBacked.has(t)));
    const killedIds = new Set(killed.map((m) => m.id));
    const lost = covered.filter((m) => !killedIds.has(m.id)).sort(bySurvivorOrder);
    if (covered.length === 0) warnings.push(`requirement ${r.id}: no mutants covered`);
    const survivors: Survivor[] = lost.map((m) => ({
      file: m.file,
      line: m.start.line,
      original: truncate(m.original),
      mutated: truncate(m.replacement),
      tests: [...new Set(m.coveredBy.filter((t) => c.ids.has(t)).map((t) => report.tests.get(t)?.name ?? t))].sort(byName),
    }));
    return {
      id: r.id,
      title: r.title,
      verdict: survivors.length ? 'haunted' : 'guarded',
      tests,
      mutants: { total: covered.length, killed: killed.length },
      survivors,
    };
  });

  return { requirements, warnings: [...new Set(warnings)].sort(byName) };
}
