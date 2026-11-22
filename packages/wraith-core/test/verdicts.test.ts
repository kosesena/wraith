import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { computeVerdicts, templatePattern, truncate } from '../src/verdicts.js';
import { readReport } from '../src/report.js';
import type { Mutant, MutationReport, Requirement, TestCitation } from '../src/types.js';

const fixture = readReport(JSON.parse(readFileSync(new URL('./fixtures/demo/report.json', import.meta.url), 'utf8')), 'report.json');
const reqs: Requirement[] = [
  { id: '1.1', title: 'add' },
  { id: '1.2', title: 'limit' },
  { id: '1.3', title: 'show' },
];
const cites: TestCitation[] = [
  { file: 'test/cart.test.ts', fullName: 'cart adds a price to the total [R1.1]', ids: ['1.1'] },
  { file: 'test/cart.test.ts', fullName: 'cart allows a ninth item', ids: ['1.2'] },
  { file: 'test/cart.test.ts', fullName: 'cart module loads [infra]', ids: [] },
];

// a small model builder for hand-made cases
const mut = (id: string, status: Mutant['status'], coveredBy: string[], killedBy: string[], line = 1, file = 'src/a.ts', column = 1): Mutant => ({
  id, file, mutator: 'm', status, replacement: `r${id}`, original: `o${id}`, start: { line, column }, end: { line, column: column + 1 }, coveredBy, killedBy,
});
const report = (mutants: Mutant[], names: Record<string, string>): MutationReport => ({
  mutants, tests: new Map(Object.entries(names).map(([id, name]) => [id, { name, file: 't.ts', failed: false }])),
});
const cite = (fullName: string, ids: string[]): TestCitation => ({ file: 't.ts', fullName, ids });

describe('computeVerdicts on the demo fixture', () => {
  const res = computeVerdicts(reqs, cites, fixture);

  it('gives a requirement no test cites the untested verdict [R4.1]', () => {
    expect(res.requirements[2]).toEqual({ id: '1.3', title: 'show', verdict: 'untested', tests: [], mutants: { total: 0, killed: 0 }, survivors: [] });
  });

  it('guards a requirement whose covered mutants are all killed by its tests [R4.2]', () => {
    expect(res.requirements[0]?.verdict).toBe('guarded');
    expect(res.requirements[0]?.mutants).toEqual({ total: 3, killed: 3 });
  });

  it('haunts a requirement with a surviving covered mutant [R4.3]', () => {
    expect(res.requirements[1]?.verdict).toBe('haunted');
    expect(res.requirements[1]?.mutants).toEqual({ total: 3, killed: 1 });
  });

  it('assigns exactly one verdict per requirement, in document order [R4.4]', () => {
    expect(res.requirements.map((r) => [r.id, r.verdict])).toEqual([['1.1', 'guarded'], ['1.2', 'haunted'], ['1.3', 'untested']]);
  });

  it('counts a mutant killed only by a non-citing test as a survivor [R4.6]', () => {
    expect(res.requirements[1]?.survivors.map((s) => s.mutated)).toEqual(['count <= 10', 'true']);
  });

  it('lists survivors with file, line, original, mutated and citing tests [R5.1, R5.2, R5.3]', () => {
    expect(res.requirements[1]?.survivors[0]).toEqual({ file: 'src/cart.ts', line: 5, original: 'count < 10', mutated: 'count <= 10', tests: ['cart allows a ninth item'] });
  });

  it('keeps survivors empty for guarded and untested requirements [R5.5]', () => {
    expect(res.requirements[0]?.survivors).toEqual([]);
    expect(res.requirements[2]?.survivors).toEqual([]);
  });

  it('reports no warnings for the clean fixture [R4.8]', () => {
    expect(res.warnings).toEqual([]);
  });
});

describe('computeVerdicts edge cases', () => {
  it('counts Timeout as killed and leaves Ignored, CompileError, RuntimeError and NoCoverage out [R4.5]', () => {
    const r = computeVerdicts([{ id: '1.1', title: 't' }], [cite('a', ['1.1'])], report([
      mut('1', 'Timeout', ['0'], []),
      mut('2', 'Ignored', ['0'], []),
      mut('3', 'CompileError', ['0'], []),
      mut('4', 'RuntimeError', ['0'], []),
      mut('5', 'NoCoverage', [], []),
      mut('6', 'Killed', ['0'], ['0']),
    ], { 0: 'a' }));
    expect(r.requirements[0]).toMatchObject({ verdict: 'guarded', mutants: { total: 2, killed: 2 } });
  });

  it('counts a mutant killed by another requirement\'s test as caught, not a survivor [R4.6]', () => {
    const r = computeVerdicts([{ id: '1.1', title: 'a' }, { id: '1.2', title: 'b' }], [cite('x', ['1.1']), cite('y', ['1.2'])], report([
      mut('1', 'Killed', ['0', '1'], ['1']),
    ], { 0: 'x', 1: 'y' }));
    expect(r.requirements.map((q) => [q.verdict, q.mutants.total, q.mutants.killed])).toEqual([['guarded', 1, 1], ['guarded', 1, 1]]);
  });

  it('counts a mutant shared by two requirements once for each [R4.7]', () => {
    const r = computeVerdicts([{ id: '1.1', title: 'a' }, { id: '1.2', title: 'b' }], [cite('x', ['1.1']), cite('y', ['1.2'])], report([
      mut('1', 'Survived', ['0', '1'], []),
    ], { 0: 'x', 1: 'y' }));
    expect(r.requirements.map((q) => [q.verdict, q.mutants.total, q.survivors.length])).toEqual([['haunted', 1, 1], ['haunted', 1, 1]]);
  });

  it('guards a cited requirement with no covered mutants and warns [R4.8]', () => {
    const r = computeVerdicts([{ id: '1.1', title: 't' }], [cite('a', ['1.1'])], report([mut('1', 'Killed', ['9'], ['9'])], { 0: 'a', 9: 'other' }));
    expect(r.requirements[0]).toMatchObject({ verdict: 'guarded', mutants: { total: 0, killed: 0 } });
    expect(r.warnings).toEqual(['requirement 1.1: no mutants covered']);
  });

  it('warns about a citing test missing from the report [R4.8]', () => {
    const r = computeVerdicts([{ id: '1.1', title: 't' }], [cite('ghost', ['1.1'])], report([], {}));
    expect(r.warnings).toEqual(['requirement 1.1: no mutants covered', 't.ts: citing test "ghost" not found in report']);
  });

  it('warns about an unknown cited ID and gives it no verdict [R2.6]', () => {
    const r = computeVerdicts([{ id: '1.1', title: 't' }], [cite('a', ['9.9'])], report([], { 0: 'a' }));
    expect(r.requirements.map((q) => q.id)).toEqual(['1.1']);
    expect(r.requirements[0]?.verdict).toBe('untested');
    expect(r.warnings).toEqual(['t.ts: test "a" cites unknown requirement 9.9']);
  });

  it('refuses to judge when a citing test failed [R4.11]', () => {
    const rep = report([mut('1', 'Survived', ['0'], [])], { 0: 'a' });
    rep.tests.set('0', { name: 'a', file: 't.ts', failed: true });
    expect(() => computeVerdicts([{ id: '1.1', title: 't' }], [cite('a', ['1.1'])], rep)).toThrow('citing test "a" failed in the mutation report; fix it before judging');
  });

  it('matches a citation by file and name, falling back to the name alone [R2.5]', () => {
    const rep: MutationReport = { mutants: [mut('1', 'Survived', ['0'], [])], tests: new Map([['0', { name: 'a', file: 'other/path.ts', failed: false }]]) };
    const r = computeVerdicts([{ id: '1.1', title: 't' }], [cite('a', ['1.1'])], rep);
    expect(r.requirements[0]?.verdict).toBe('haunted');
  });

  it('sorts survivors by file, line, column, then id [R5.4]', () => {
    const r = computeVerdicts([{ id: '1.1', title: 't' }], [cite('a', ['1.1'])], report([
      mut('9', 'Survived', ['0'], [], 3, 'src/b.ts'),
      mut('8', 'Survived', ['0'], [], 7, 'src/a.ts'),
      mut('7', 'Survived', ['0'], [], 3, 'src/a.ts', 5),
      mut('6', 'Survived', ['0'], [], 3, 'src/a.ts', 2),
      mut('5', 'Survived', ['0'], [], 3, 'src/a.ts', 2),
    ], { 0: 'a' }));
    expect(r.requirements[0]?.survivors.map((s) => `${s.file}:${s.line}:${s.original}`)).toEqual(['src/a.ts:3:o5', 'src/a.ts:3:o6', 'src/a.ts:3:o7', 'src/a.ts:7:o8', 'src/b.ts:3:o9']);
  });

  it('sorts citing test names alphabetically [R5.3]', () => {
    const r = computeVerdicts([{ id: '1.1', title: 't' }], [cite('zeta', ['1.1']), cite('alpha', ['1.1'])], report([mut('1', 'Survived', ['1', '0'], [])], { 0: 'zeta', 1: 'alpha' }));
    expect(r.requirements[0]?.tests).toEqual(['alpha', 'zeta']);
    expect(r.requirements[0]?.survivors[0]?.tests).toEqual(['alpha', 'zeta']);
  });

  it('truncates long code to 120 characters with an ellipsis, in the output only [R5.6]', () => {
    const long = 'x'.repeat(130);
    expect(truncate(long)).toBe(`${'x'.repeat(119)}…`);
    expect(truncate('x'.repeat(120))).toBe('x'.repeat(120));
    const m = { ...mut('1', 'Survived', ['0'], []), original: long, replacement: long };
    const r = computeVerdicts([{ id: '1.1', title: 't' }], [cite('a', ['1.1'])], report([m], { 0: 'a' }));
    expect(r.requirements[0]?.survivors[0]?.original).toHaveLength(120);
    expect(r.requirements[0]?.verdict).toBe('haunted');
  });

  it('is deterministic: the same inputs give identical output [R4.9, R4.10]', () => {
    const a = JSON.stringify(computeVerdicts(reqs, cites, fixture));
    const b = JSON.stringify(computeVerdicts(reqs, [...cites].reverse(), { mutants: [...fixture.mutants].reverse(), tests: fixture.tests }));
    expect(b).toBe(a);
  });
});

// ---- properties with an independent oracle: the generator plants each mutant's fate itself ----
interface Planted { cited: number[]; fate: 'own' | 'foreign' | 'none' | 'timeout' | 'excluded' }
const plan = fc.record({
  nReq: fc.integer({ min: 1, max: 4 }),
  muts: fc.array(fc.record({ cited: fc.uniqueArray(fc.integer({ min: 0, max: 3 }), { maxLength: 3 }), fate: fc.constantFrom<Planted['fate']>('own', 'foreign', 'none', 'timeout', 'excluded') }), { maxLength: 12 }),
  citedReqs: fc.uniqueArray(fc.integer({ min: 0, max: 3 }), { maxLength: 4 }),
});

function build(p: { nReq: number; muts: Planted[]; citedReqs: number[] }) {
  const reqs = Array.from({ length: p.nReq }, (_, i) => ({ id: `1.${i + 1}`, title: `r${i}` }));
  const live = p.citedReqs.filter((i) => i < p.nReq);
  // test i cites requirement i; test 9 cites nothing
  const cites = [...live.map((i) => cite(`t${i}`, [`1.${i + 1}`])), cite('t9', [])];
  const names: Record<string, string> = { 9: 't9' };
  for (const i of live) names[String(i)] = `t${i}`;
  const mutants = p.muts.map((m, k) => {
    const covered = m.cited.filter((i) => live.includes(i)).map(String);
    const status = m.fate === 'timeout' ? 'Timeout' : m.fate === 'excluded' ? 'CompileError' : m.fate === 'own' || m.fate === 'foreign' ? 'Killed' : 'Survived';
    const killedBy = m.fate === 'own' ? covered : m.fate === 'foreign' ? ['9'] : [];
    return mut(String(k), status, [...covered, '9'], killedBy, k + 1);
  });
  return { reqs, cites, rep: report(mutants, names), live };
}

// the oracle never calls computeVerdicts: it reads the plan
function expectedVerdict(p: { muts: Planted[] }, live: number[], i: number): string {
  if (!live.includes(i)) return 'untested';
  const mine = p.muts.filter((m) => m.cited.includes(i) && m.fate !== 'excluded');
  return mine.some((m) => m.fate === 'foreign' || m.fate === 'none') ? 'haunted' : 'guarded';
}

describe('verdict properties', () => {
  it('property: one verdict per requirement, in order (P1) [R4.4, R1.7]', () => {
    fc.assert(fc.property(plan, (p) => {
      const { reqs, cites, rep } = build(p);
      expect(computeVerdicts(reqs, cites, rep).requirements.map((r) => r.id)).toEqual(reqs.map((r) => r.id));
    }));
  });

  it('property: untested exactly when nothing cites it; guarded exactly when no planted survivor (P2, P3, P8) [R4.1, R4.2, R4.3, R4.5]', () => {
    fc.assert(fc.property(plan, (p) => {
      const { reqs, cites, rep, live } = build(p);
      const got = computeVerdicts(reqs, cites, rep).requirements.map((r) => r.verdict);
      expect(got).toEqual(reqs.map((_, i) => expectedVerdict(p, live, i)));
    }));
  });

  it('property: foreign kills never protect (P4) [R4.6]', () => {
    fc.assert(fc.property(plan, (p) => {
      const foreign = { ...p, muts: p.muts.map((m) => (m.fate === 'own' ? { ...m, fate: 'foreign' as const } : m)) };
      const { reqs, cites, rep, live } = build(foreign);
      const got = computeVerdicts(reqs, cites, rep).requirements;
      got.forEach((r, i) => {
        const touched = foreign.muts.some((m) => m.cited.includes(i) && m.fate !== 'excluded' && m.fate !== 'timeout');
        if (live.includes(i) && touched) expect(r.verdict).toBe('haunted');
      });
    }));
  });

  it('property: survivors are exactly total minus killed (P7) [R5.1, R5.3]', () => {
    fc.assert(fc.property(plan, (p) => {
      const { reqs, cites, rep } = build(p);
      for (const r of computeVerdicts(reqs, cites, rep).requirements) expect(r.survivors.length).toBe(r.mutants.total - r.mutants.killed);
    }));
  });

  it('property: shuffling inputs never changes the output (P6) [R4.9, R4.10, R5.4]', () => {
    fc.assert(fc.property(plan, fc.integer(), (p, seed) => {
      const { reqs, cites, rep } = build(p);
      const shuffled = [...rep.mutants].sort((a, b) => ((Number(a.id) * 7919 + seed) % 97) - ((Number(b.id) * 7919 + seed) % 97));
      expect(JSON.stringify(computeVerdicts(reqs, [...cites].reverse(), { mutants: shuffled, tests: rep.tests })))
        .toBe(JSON.stringify(computeVerdicts(reqs, cites, rep)));
    }));
  });
});

describe('test.each templates', () => {
  const R: Requirement[] = [{ id: '8.1', title: 'invalid dates throw' }];

  it('credits a kill by an expanded test.each case to its templated citation [R4.12]', () => {
    const rep = report([mut('1', 'Killed', ['0', '1'], ['1'])], { 0: 'dates invalid due date "2025-1-01" throws [R8.1]', 1: 'dates invalid due date "2025-02-30" throws [R8.1]' });
    const v = computeVerdicts(R, [cite('dates invalid due date %j throws [R8.1]', ['8.1'])], rep);
    expect(v.requirements[0]).toMatchObject({ verdict: 'guarded', mutants: { total: 1, killed: 1 } });
    expect(v.warnings).toEqual([]);
  });

  it('matches $name interpolation and keeps other text literal [R4.12]', () => {
    expect(templatePattern('stage $stage at $days days (x.y) [R1.1]')!.test('stage first at 7 days (x.y) [R1.1]')).toBe(true);
    expect(templatePattern('stage $stage at $days days (x.y) [R1.1]')!.test('stage first at 7 days (xzy) [R1.1]')).toBe(false);
    expect(templatePattern('case %# of %s')!.test('case 3 of a')).toBe(true);
    expect(templatePattern('100%% sure %s')!.test('100% sure yes')).toBe(true);
    expect(templatePattern('plain name [R1.1]')).toBeNull();
  });

  it('only matches report tests in the citing file [R4.12]', () => {
    const rep: MutationReport = { mutants: [mut('1', 'Killed', ['0'], ['0'])], tests: new Map([['0', { name: 'bad %j case 1', file: 'elsewhere.ts', failed: false }]]) };
    rep.tests.set('0', { name: 'bad 1 [R8.1]', file: 'elsewhere.ts', failed: false });
    const v = computeVerdicts(R, [cite('bad %j [R8.1]', ['8.1'])], rep);
    expect(v.requirements[0]?.mutants.total).toBe(0);
    expect(v.warnings).toEqual(['requirement 8.1: no mutants covered', 't.ts: citing test "bad %j [R8.1]" not found in report']);
  });
});
