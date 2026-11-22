// Requirement 7.4 / 7.8: the console table, tally line and survivors.
import type { RequirementVerdict } from './types.js';

const COLOURS = { guarded: '\x1b[33m', haunted: '\x1b[32m', untested: '\x1b[90m', reset: '\x1b[0m', dim: '\x1b[2m' };
const LABEL = { guarded: 'Guarded', haunted: 'Haunted', untested: 'Untested' } as const;

export function useColour(stream: { isTTY?: boolean }, env: Record<string, string | undefined>): boolean {
  return Boolean(stream.isTTY) && env.NO_COLOR === undefined;
}

export function renderSurvivors(r: RequirementVerdict, colour: boolean): string[] {
  const dim = (s: string) => (colour ? `${COLOURS.dim}${s}${COLOURS.reset}` : s);
  return r.survivors.flatMap((s) => [
    `    ${s.file}:${s.line}  ${s.original}  ->  ${s.mutated}`,
    dim(`      missed by: ${s.tests.join(', ')}`),
  ]);
}

export function renderTable(reqs: RequirementVerdict[], colour: boolean): string {
  const paint = (v: RequirementVerdict['verdict'], s: string) => (colour ? `${COLOURS[v]}${s}${COLOURS.reset}` : s);
  const idW = Math.max(2, ...reqs.map((r) => r.id.length));
  const rows = [`${'ID'.padEnd(idW)}  ${'VERDICT'.padEnd(8)}  ${'MUTANTS'.padStart(7)}  TESTS`];
  for (const r of reqs) {
    const m = `${r.mutants.killed}/${r.mutants.total}`;
    rows.push(`${r.id.padEnd(idW)}  ${paint(r.verdict, LABEL[r.verdict].padEnd(8))}  ${m.padStart(7)}  ${r.tests.length}`);
  }
  const count = (v: RequirementVerdict['verdict']) => reqs.filter((r) => r.verdict === v).length;
  rows.push('', `${count('guarded')} guarded · ${count('haunted')} haunted · ${count('untested')} untested`);
  const haunted = reqs.filter((r) => r.verdict === 'haunted');
  if (haunted.length) {
    rows.push('');
    for (const r of haunted) rows.push(`${paint('haunted', `R${r.id}`)} ${r.title}`, ...renderSurvivors(r, colour));
  }
  return `${rows.join('\n')}\n`;
}
