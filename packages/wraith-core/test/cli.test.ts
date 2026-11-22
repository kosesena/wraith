import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, type IO } from '../src/cli.js';
import { judgeGate, parseReqList, pickSpec, scan } from '../src/pipeline.js';
import { runStryker } from '../src/stryker.js';
import { renderTable, useColour } from '../src/table.js';
import type { VerdictsFile } from '../src/types.js';

const FIXTURE = fileURLToPath(new URL('./fixtures/demo', import.meta.url));

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'wraith-cli-'));
  await cp(FIXTURE, root, { recursive: true });
  return root;
}
function io(env: Record<string, string | undefined> = {}) {
  let out = '', err = '';
  return {
    io: { out: { write: (s: string) => { out += s; return true; }, isTTY: false }, err: { write: (s: string) => { err += s; return true; } }, env } as IO,
    get out() { return out; }, get err() { return err; },
  };
}

describe('wraith scan', () => {
  it('reads --report and does not run Stryker [R7.1]', async () => {
    const root = await project();
    let ran = false;
    const res = await scan({ root, report: 'report.json', now: () => new Date('2026-01-01T00:00:00.000Z'), stryker: async () => { ran = true; return { reportPath: '' }; } });
    expect(ran).toBe(false);
    expect(res.text).toBe(await readFile(join(FIXTURE, 'expected-verdicts.json'), 'utf8'));
  });

  it('runs Stryker when no report is given and reads its report [R7.2]', async () => {
    const root = await project();
    let ran = false;
    const res = await scan({ root, write: false, stryker: async () => { ran = true; return { reportPath: join(root, 'report.json') }; } });
    expect(ran).toBe(true);
    expect(res.file.requirements.map((r) => r.verdict)).toEqual(['guarded', 'haunted', 'untested']);
  });

  it('uses the only spec, or --spec, and lists several when ambiguous [R7.3]', async () => {
    const root = await project();
    expect(await pickSpec(root)).toBe('demo');
    expect(await pickSpec(root, 'other')).toBe('other');
    await mkdir(join(root, '.kiro', 'specs', 'beta'));
    await expect(pickSpec(root)).rejects.toThrow('several specs found, choose one with --spec: beta, demo');
    await expect(pickSpec(await mkdtemp(join(tmpdir(), 'w-')))).rejects.toThrow('no Kiro specs found');
  });

  it('prints the table, tally and survivors, and exits 0 even when haunted [R7.4, R7.5]', async () => {
    const root = await project();
    const t = io();
    expect(await main(['scan', '--root', root, '--report', 'report.json'], t.io)).toBe(0);
    expect(t.out).toContain('1.2  Haunted       1/3  1');
    expect(t.out).toContain('1 guarded · 1 haunted · 1 untested');
    expect(t.out).toContain('src/cart.ts:5  count < 10  ->  count <= 10');
    expect(JSON.parse(await readFile(join(root, '.wraith', 'verdicts.json'), 'utf8')).spec).toBe('demo');
  });

  it('exits 2 and keeps the previous verdicts.json when an input is broken [R7.7]', async () => {
    const root = await project();
    await mkdir(join(root, '.wraith'));
    await writeFile(join(root, '.wraith', 'verdicts.json'), 'PREVIOUS');
    await writeFile(join(root, 'report.json'), '{ not json');
    const t = io();
    expect(await main(['scan', '--root', root, '--report', 'report.json'], t.io)).toBe(2);
    expect(t.err).toContain('report.json: not valid JSON');
    expect(await readFile(join(root, '.wraith', 'verdicts.json'), 'utf8')).toBe('PREVIOUS');
  });

  it('exits 2 when the spec or report is missing [R7.7]', async () => {
    const root = await project();
    await rm(join(root, '.kiro', 'specs', 'demo', 'requirements.md'));
    const t = io();
    expect(await main(['scan', '--root', root, '--report', 'report.json'], t.io)).toBe(2);
    expect(t.err).toContain('requirements file not found');
    const t2 = io();
    expect(await main(['scan', '--root', await project(), '--report', 'nope.json'], t2.io)).toBe(2);
    expect(t2.err).toContain('mutation report not found');
  });

  it('prints no colour codes when not a TTY or NO_COLOR is set [R7.8]', async () => {
    expect(useColour({ isTTY: false }, {})).toBe(false);
    expect(useColour({ isTTY: true }, { NO_COLOR: '1' })).toBe(false);
    expect(useColour({ isTTY: true }, {})).toBe(true);
    const file = JSON.parse(await readFile(join(FIXTURE, 'expected-verdicts.json'), 'utf8')) as VerdictsFile;
    expect(renderTable(file.requirements, false)).not.toContain('\x1b[');
    expect(renderTable(file.requirements, true)).toContain('\x1b[32mHaunted');
  });
});

describe('runStryker', () => {
  it('reports a missing command and a run without a report [R7.6]', async () => {
    const root = await mkdtemp(join(tmpdir(), 'w-'));
    await expect(runStryker(root, { command: 'wraith-no-such-binary' })).rejects.toThrow('could not start "wraith-no-such-binary stryker run --disableBail"');
    await expect(runStryker(root, { command: process.execPath, args: ['-e', ''] })).rejects.toThrow('Stryker finished but wrote no report');
    await expect(runStryker(root, { command: process.execPath, args: ['-e', 'process.exit(3)'] })).rejects.toThrow('exited with code 3');
  });

  it('returns the report path when the run writes one [R7.2]', async () => {
    const root = await mkdtemp(join(tmpdir(), 'w-'));
    const script = "require('fs').mkdirSync('reports/mutation',{recursive:true});require('fs').writeFileSync('reports/mutation/mutation.json','{}')";
    expect(await runStryker(root, { command: process.execPath, args: ['-e', script] })).toEqual({ reportPath: join(root, 'reports', 'mutation', 'mutation.json') });
  });
});

describe('wraith gate', () => {
  async function scanned(): Promise<string> {
    const root = await project();
    await main(['scan', '--root', root, '--report', 'report.json'], io().io);
    return root;
  }

  it('checks only the listed IDs and passes when they are guarded [R8.1, R8.3]', async () => {
    const root = await scanned();
    const t = io();
    expect(await main(['gate', '--root', root, '--req', '1.1'], t.io)).toBe(0);
    expect(t.out).toBe('gate passed: 1.1 guarded\n');
  });

  it('checks every requirement when --req is omitted [R8.2, R8.4]', async () => {
    const root = await scanned();
    const t = io();
    expect(await main(['gate', '--root', root], t.io)).toBe(1);
    expect(t.out).toContain('R1.2  haunted');
    expect(t.out).toContain('src/cart.ts:5  count < 10  ->  true');
    expect(t.out).toContain('R1.3  untested');
    expect(t.out).toContain('gate failed: 2 requirement(s) not guarded');
  });

  it('fails an unknown ID [R8.5]', async () => {
    const root = await scanned();
    const t = io();
    expect(await main(['gate', '--root', root, '--req', '1.1, 9.9'], t.io)).toBe(1);
    expect(t.out).toContain('R9.9  unknown requirement');
  });

  it('exits 2 when verdicts.json is missing or invalid [R8.6]', async () => {
    const root = await project();
    const t = io();
    expect(await main(['gate', '--root', root], t.io)).toBe(2);
    expect(t.err).toContain('run wraith scan first');
    await mkdir(join(root, '.wraith'));
    await writeFile(join(root, '.wraith', 'verdicts.json'), '{"spec":1}');
    const t2 = io();
    expect(await main(['gate', '--root', root], t2.io)).toBe(2);
    expect(t2.err).toContain('is not a valid verdicts file');
  });

  it('accepts comma lists with spaces, an R prefix and duplicates [R8.7]', () => {
    expect(parseReqList('1.1, 1.2,1.1 ,R2.3,')).toEqual(['1.1', '1.2', '2.3']);
    expect(parseReqList(undefined)).toBeUndefined();
  });

  it('recomputes from --report without reading verdicts.json [R8.8]', async () => {
    const root = await project();
    const t = io();
    expect(await main(['gate', '--root', root, '--report', 'report.json', '--req', '1.1'], t.io)).toBe(0);
    expect(t.out).toBe('gate passed: 1.1 guarded\n');
  });

  it('refuses sample data [R8.9]', async () => {
    const root = await project();
    await mkdir(join(root, '.wraith'));
    await writeFile(join(root, '.wraith', 'verdicts.json'), JSON.stringify({ spec: 's', generatedAt: 'g', sample: true, requirements: [] }));
    const t = io();
    expect(await main(['gate', '--root', root], t.io)).toBe(2);
    expect(t.err).toContain('sample data, which cannot pass a gate');
  });

  // Property 12: gate passes iff every selected ID exists and is guarded
  it('property: gate exit code (P12) [R8.1, R8.2, R8.3, R8.4, R8.5]', () => {
    const v = fc.constantFrom('guarded', 'haunted', 'untested') as fc.Arbitrary<'guarded' | 'haunted' | 'untested'>;
    fc.assert(fc.property(fc.array(v, { minLength: 1, maxLength: 6 }), fc.array(fc.integer({ min: 1, max: 8 }), { maxLength: 4 }), (verdicts, pick) => {
      const file: VerdictsFile = { spec: 's', generatedAt: 'g', requirements: verdicts.map((verdict, i) => ({ id: `1.${i + 1}`, title: '', verdict, tests: [], mutants: { total: 0, killed: 0 }, survivors: [] })) };
      const ids = pick.length ? pick.map((n) => `1.${n}`) : undefined;
      const chosen = ids ?? verdicts.map((_, i) => `1.${i + 1}`);
      const ok = chosen.every((id) => verdicts[Number(id.split('.')[1]) - 1] === 'guarded');
      expect(judgeGate(file, ids).length === 0).toBe(ok);
    }));
  });

  it('passes on a fully guarded spec, as the self-check does [R10.3]', async () => {
    const root = await project();
    const t = io();
    expect(await main(['gate', '--root', root, '--report', 'report.json', '--req', 'R1.1'], t.io)).toBe(0);
  });
});

describe('usage', () => {
  it('prints usage for no command and fails an unknown one [infra]', async () => {
    const t = io();
    expect(await main([], t.io)).toBe(0);
    expect(t.out).toContain('wraith scan');
    expect(await main(['frobnicate'], io().io)).toBe(2);
    expect(await main(['scan', '--bogus'], io().io)).toBe(2);
  });
});

describe('monorepo options', () => {
  it('reads the spec from --kiro and tests from --tests [R7.3, R2.7]', async () => {
    const root = await project();
    await mkdir(join(root, 'pkg'));
    await cp(join(root, '.kiro'), join(root, 'shared-kiro'), { recursive: true });
    await rm(join(root, '.kiro'), { recursive: true });
    const res = await scan({ root, kiro: 'shared-kiro', tests: 'test', report: 'report.json', write: false });
    expect(res.file.requirements.map((r) => r.verdict)).toEqual(['guarded', 'haunted', 'untested']);
    const t = io();
    expect(await main(['gate', '--root', root, '--kiro', 'shared-kiro', '--tests', 'test', '--report', 'report.json', '--req', '1.1'], t.io)).toBe(0);
  });
});

describe('isEntry', () => {
  it('recognises the bin when node starts it through an npm symlink [infra]', async () => {
    const { mkdtemp, symlink, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { pathToFileURL } = await import('node:url');
    const { isEntry } = await import('../src/cli.js');
    const dir = await mkdtemp(join(tmpdir(), 'wraith-bin-'));
    const real = join(dir, 'cli.js'), link = join(dir, 'wraith');
    await writeFile(real, '');
    await symlink(real, link);
    expect(isEntry(link, pathToFileURL(real).href)).toBe(true);
    expect(isEntry(real, pathToFileURL(real).href)).toBe(true);
    expect(isEntry(join(dir, 'other.js'), pathToFileURL(real).href)).toBe(false);
    expect(isEntry(undefined, pathToFileURL(real).href)).toBe(false);
  });
});

describe('runStryker arguments', () => {
  it('runs stryker with --disableBail so every killing test is reported [R7.9]', async () => {
    const { mkdtemp, readFile, writeFile, chmod } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const root = await mkdtemp(join(tmpdir(), 'wraith-args-'));
    // a stand-in for npx: records its arguments and writes a report where Stryker would
    const bin = join(root, 'fake-npx');
    await writeFile(bin, `#!${process.execPath}\nconst fs = require('node:fs'); fs.writeFileSync('args.json', JSON.stringify(process.argv.slice(2))); fs.mkdirSync('reports/mutation', { recursive: true }); fs.writeFileSync('reports/mutation/mutation.json', '{}');\n`);
    await chmod(bin, 0o755);
    await runStryker(root, { command: bin });
    expect(JSON.parse(await readFile(join(root, 'args.json'), 'utf8'))).toEqual(['stryker', 'run', '--disableBail']);
  });
});
