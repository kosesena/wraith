import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { mkdtemp, readFile, readdir, writeFile, mkdir, chmod } from 'node:fs/promises';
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

  // An explicitly empty warnings array must leave no `warnings` key (survivor: output.ts:26)
  const emptyWarn = { spec: 's', generatedAt: 'g', requirements: [{ ...req, verdict: 'untested' as const }], warnings: [] as string[] };

  it('omits an empty warnings array from the document: top-level keys are exactly spec, generatedAt, requirements [R6.2]', () => {
    const text = serializeVerdicts(emptyWarn);
    expect(Object.keys(JSON.parse(text))).toEqual(['spec', 'generatedAt', 'requirements']);
    expect(text).not.toContain('warnings');
  });

  it('writes lowercase verdict with no stray warnings key when warnings is empty [R6.3]', () => {
    const text = serializeVerdicts(emptyWarn);
    expect(JSON.parse(text).requirements[0].verdict).toBe('untested');
    expect(text).not.toContain('"warnings"');
  });

  it('writes no sample field and no warnings field for an empty warnings array [R6.4]', () => {
    const parsed = JSON.parse(serializeVerdicts(emptyWarn));
    expect(parsed).not.toHaveProperty('sample');
    expect(parsed).not.toHaveProperty('warnings');
  });

  it('ends exactly after the requirements array when warnings is empty, 2-space indented, one trailing newline [R6.6]', () => {
    const text = serializeVerdicts({ spec: 's', generatedAt: 'g', requirements: [], warnings: [] });
    expect(text).toBe('{\n  "spec": "s",\n  "generatedAt": "g",\n  "requirements": []\n}\n');
  });

  it('writes warnings last, after requirements, and omits the key for an empty array [R6.8]', () => {
    const withW = serializeVerdicts({ spec: 's', generatedAt: 'g', requirements: [], warnings: ['w1', 'w2'] });
    expect(withW).toBe('{\n  "spec": "s",\n  "generatedAt": "g",\n  "requirements": [],\n  "warnings": [\n    "w1",\n    "w2"\n  ]\n}\n');
    expect(serializeVerdicts({ spec: 's', generatedAt: 'g', requirements: [], warnings: [] })).not.toContain('warnings');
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

  it('creates a missing project root and nested .wraith directory [R6.1]', async () => {
    const base = await mkdtemp(join(tmpdir(), 'wraith-'));
    const root = join(base, 'does', 'not', 'exist');
    const path = await writeVerdictsAtomic(root, 'héllo ✓\n');
    expect(path).toBe(join(root, '.wraith', 'verdicts.json'));
    expect(await readFile(path)).toEqual(Buffer.from([0x68, 0xc3, 0xa9, 0x6c, 0x6c, 0x6f, 0x20, 0xe2, 0x9c, 0x93, 0x0a]));
  });

  it('creates a missing project root before writing, so the temp file and rename succeed [R6.7]', async () => {
    const base = await mkdtemp(join(tmpdir(), 'wraith-'));
    const root = join(base, 'a', 'b');
    await writeVerdictsAtomic(root, 'ok');
    expect(await readdir(join(root, '.wraith'))).toEqual(['verdicts.json']);
  });

  it('rethrows the original write error, not a cleanup error, when no temp file exists [R6.7]', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wraith-'));
    const dir = join(root, '.wraith');
    await mkdir(dir);
    await writeFile(join(dir, 'verdicts.json'), 'OLD');
    await chmod(dir, 0o555); // temp file cannot be created, so none exists to clean up
    try {
      await expect(writeVerdictsAtomic(root, 'NEW')).rejects.toMatchObject({ code: 'EACCES' });
    } finally {
      await chmod(dir, 0o755);
    }
    expect(await readFile(join(dir, 'verdicts.json'), 'utf8')).toBe('OLD');
  });

  it('removes the temp file when the rename fails and reports the rename error [R6.7]', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wraith-'));
    const target = join(root, '.wraith', 'verdicts.json');
    await mkdir(target, { recursive: true }); // renaming a file over a directory fails
    await writeFile(join(target, 'keep'), 'k');
    await expect(writeVerdictsAtomic(root, 'NEW')).rejects.toMatchObject({ syscall: 'rename' });
    expect(await readdir(join(root, '.wraith'))).toEqual(['verdicts.json']);
  });
});
