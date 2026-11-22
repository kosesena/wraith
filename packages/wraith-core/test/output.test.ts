import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { mkdtemp, readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildVerdictsFile, serializeVerdicts, writeVerdictsAtomic } from '../src/output.js';
import type { RequirementVerdict, VerdictResult } from '../src/types.js';

const req: RequirementVerdict = { id: '1.1', title: 't', verdict: 'guarded', tests: ['a [R1.1]'], mutants: { total: 2, killed: 2 }, survivors: [] };
const NOW = new Date('2026-01-01T00:00:00.000Z');

describe('buildVerdictsFile and serializeVerdicts', () => {
  it('builds spec, generatedAt from the injected clock, and requirements [R6.2, R6.5]', () => {
    const f = buildVerdictsFile('demo', { requirements: [req], warnings: [] }, NOW);
    expect(f).toEqual({ spec: 'demo', generatedAt: '2026-01-01T00:00:00.000Z', requirements: [req] });
  });

  it('never writes a sample field [R6.4]', () => {
    const text = serializeVerdicts(buildVerdictsFile('demo', { requirements: [req], warnings: [] }, NOW));
    expect(text).not.toContain('sample');
  });

  it('writes 2-space JSON, stable key order and a trailing newline [R6.6]', () => {
    const scrambled = { survivors: [], mutants: { killed: 1, total: 1 }, tests: [], verdict: 'guarded', title: 'x', id: '2.1' } as unknown as RequirementVerdict;
    const text = serializeVerdicts({ generatedAt: 'g', requirements: [scrambled], spec: 's' });
    expect(text).toBe('{\n  "spec": "s",\n  "generatedAt": "g",\n  "requirements": [\n    {\n      "id": "2.1",\n      "title": "x",\n      "verdict": "guarded",\n      "tests": [],\n      "mutants": {\n        "total": 1,\n        "killed": 1\n      },\n      "survivors": []\n    }\n  ]\n}\n');
  });

  it('writes verdicts in lowercase [R6.3]', () => {
    const text = serializeVerdicts(buildVerdictsFile('d', { requirements: [{ ...req, verdict: 'haunted' }], warnings: [] }, NOW));
    expect(text).toContain('"verdict": "haunted"');
  });

  it('adds a warnings array only when there are warnings [R6.8]', () => {
    const r: VerdictResult = { requirements: [req], warnings: ['w1'] };
    expect(JSON.parse(serializeVerdicts(buildVerdictsFile('d', r, NOW))).warnings).toEqual(['w1']);
    expect(JSON.parse(serializeVerdicts(buildVerdictsFile('d', { requirements: [req], warnings: [] }, NOW)))).not.toHaveProperty('warnings');
  });

  it('matches the hand-written expected file for the demo fixture shape [R6.2]', async () => {
    const expected = await readFile(new URL('./fixtures/demo/expected-verdicts.json', import.meta.url), 'utf8');
    const parsed = JSON.parse(expected);
    expect(serializeVerdicts(parsed)).toBe(expected);
  });

  // Property 13: what is serialised parses back equal
  it('property: serialisation round trip (P13) [R6.2, R6.3, R6.6]', () => {
    const verdict = fc.constantFrom('guarded', 'haunted', 'untested') as fc.Arbitrary<RequirementVerdict['verdict']>;
    const r = fc.record({ id: fc.string(), title: fc.string(), verdict, tests: fc.array(fc.string()), mutants: fc.record({ total: fc.nat(), killed: fc.nat() }), survivors: fc.constant([]) });
    fc.assert(fc.property(fc.string(), fc.array(r), (spec, reqs) => {
      const file = { spec, generatedAt: 'g', requirements: reqs };
      expect(JSON.parse(serializeVerdicts(file))).toEqual(file);
    }));
  });
});

describe('writeVerdictsAtomic', () => {
  it('creates .wraith and writes verdicts.json under the root [R6.1]', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wraith-'));
    const path = await writeVerdictsAtomic(root, 'X\n');
    expect(path).toBe(join(root, '.wraith', 'verdicts.json'));
    expect(await readFile(path, 'utf8')).toBe('X\n');
    expect(await readdir(join(root, '.wraith'))).toEqual(['verdicts.json']);
  });

  it('leaves the previous file whole and no temp file when the write fails [R6.7]', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wraith-'));
    await mkdir(join(root, '.wraith'));
    await writeFile(join(root, '.wraith', 'verdicts.json'), 'OLD');
    // a directory where the temp file should go makes the write fail
    await mkdir(join(root, '.wraith', `.verdicts.${process.pid}.tmp`));
    await expect(writeVerdictsAtomic(root, 'NEW')).rejects.toThrow();
    expect(await readFile(join(root, '.wraith', 'verdicts.json'), 'utf8')).toBe('OLD');
  });
});
