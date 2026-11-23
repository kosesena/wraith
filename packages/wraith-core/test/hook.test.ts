import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { spawn } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { main, type IO } from '../src/cli.js';
import { checkTask, parseHookInput, parseTasks, runHook, taskRequirements, type HookDeps, type HookInput } from '../src/hook.js';
import * as api from '../src/index.js';
import type { VerdictsFile } from '../src/types.js';
import { CLI, copyOf, DEMO_FIXTURE, HOOK_FIXTURE, stubStryker } from './helpers.js';

const input = async (name: string, cwd: string): Promise<HookInput> => ({
  ...JSON.parse(await readFile(join(HOOK_FIXTURE, 'inputs', `${name}.json`), 'utf8')),
  cwd,
});
// the hand-written demo verdicts: 1.1 guarded, 1.2 haunted with two survivors, 1.3 untested
const demoVerdicts = async (): Promise<VerdictsFile> => JSON.parse(await readFile(join(DEMO_FIXTURE, 'expected-verdicts.json'), 'utf8'));
function spy(file: VerdictsFile | Error) {
  const calls: unknown[][] = [];
  const deps: HookDeps = { scan: async (...args) => { calls.push(args); if (file instanceof Error) throw file; return file; } };
  return { deps, calls };
}

const HAUNTED_TEXT = [
  '1.2 haunted',
  '    src/cart.ts:5  count < 10  ->  count <= 10',
  '      missed by: cart allows a ninth item',
  '    src/cart.ts:5  count < 10  ->  true',
  '      missed by: cart allows a ninth item',
].join('\n');

describe('parseHookInput', () => {
  it('rejects empty STDIN with a one-line reason [R12.2]', () => {
    expect(() => parseHookInput('')).toThrow('hook input is empty');
    expect(() => parseHookInput('  \n')).toThrow('hook input is empty');
  });

  it('rejects invalid JSON and non-objects [R12.2]', () => {
    expect(() => parseHookInput('{ nope')).toThrow('hook input is not valid JSON');
    for (const text of ['[1]', '3', '"x"', 'null', 'true']) expect(() => parseHookInput(text)).toThrow('hook input is not a JSON object');
  });

  it('names each missing or non-string field [R12.2]', () => {
    const full: Record<string, unknown> = { hook_event_name: 'PostTaskExec', cwd: '/p', spec_name: 's', task_name: '1.1' };
    for (const key of ['hook_event_name', 'cwd', 'spec_name', 'task_name']) {
      expect(() => parseHookInput(JSON.stringify({ ...full, [key]: undefined }))).toThrow(`hook input lacks a string "${key}"`);
      expect(() => parseHookInput(JSON.stringify({ ...full, [key]: 7 }))).toThrow(`hook input lacks a string "${key}"`);
    }
  });

  it('reads the object and leaves an absent task_success undefined [R12.1, R12.4]', () => {
    const text = '{"hook_event_name":"PostTaskExec","cwd":"/p","spec_name":"s","task_name":"3.2","session_id":"x"}';
    expect(parseHookInput(text)).toEqual({ hook_event_name: 'PostTaskExec', cwd: '/p', spec_name: 's', task_name: '3.2', session_id: 'x' });
    expect(parseHookInput(text.replace('}', ',"task_success":false}')).task_success).toBe(false);
    expect(parseHookInput(text.replace('}', ',"task_success":true}')).task_success).toBe(true);
  });
});

describe('parseTasks and taskRequirements', () => {
  const tasks = async () => parseTasks(await readFile(join(HOOK_FIXTURE, '.kiro/specs/shop/tasks.md'), 'utf8'));

  it('reads task lines in order with the requirement line that follows [R12.6]', async () => {
    const t = await tasks();
    expect(t.map((e) => e.name)).toEqual(['1', '1.1', '1.2', '1.3', '2', '2.1', '3', '3.1', '3.2', '3.10', '30', '30.1', '4', '4.1', '4.2']);
    expect(t.find((e) => e.name === '1.2')).toEqual({ name: '1.2', text: 'Item limit', requirements: ['1.2'] });
    expect(t.find((e) => e.name === '3.2')?.requirements).toEqual(['1.1', '1.2']);
  });

  it('gives a sub-task its own IDs [R12.6]', async () => {
    expect(taskRequirements(await tasks(), '3.2')).toEqual(['1.1', '1.2']);
    expect(taskRequirements(await tasks(), '3.1')).toEqual(['1.1']);
  });

  it('gives a whole-number task the union of N.x without 30.1 or 3.10 mixups [R12.7]', async () => {
    expect(taskRequirements(await tasks(), '3')).toEqual(['1.1', '1.2', '1.3']);
    expect(taskRequirements(await tasks(), '30')).toEqual(['9.9']);
    expect(taskRequirements(await tasks(), '3.1')).toEqual(['1.1']);
    expect(taskRequirements(await tasks(), '3.10')).toEqual(['1.3']);
  });

  it('removes duplicate IDs [R12.7]', async () => {
    expect(taskRequirements(await tasks(), '4')).toEqual(['1.1']);
  });

  it('returns nothing for a task without a requirement line [R12.9]', async () => {
    expect(taskRequirements(await tasks(), '2.1')).toEqual([]);
    expect(taskRequirements(await tasks(), '2')).toEqual([]);
  });

  it('fails on an unknown task, and on a number that only prefixes another [R12.8]', async () => {
    expect(() => taskRequirements([], '9')).toThrow('task 9 not found in tasks.md');
    expect(() => taskRequirements(parseTasks('- [ ] 30.1 x\n  - _Requirements: 1.1_\n'), '3')).toThrow('task 3 not found');
    expect(() => taskRequirements(parseTasks('- [ ] 3.10 x\n  - _Requirements: 1.1_\n'), '3.1')).toThrow('task 3.1 not found');
  });

  it('sorts IDs numerically, not as text [R12.7]', () => {
    const t = parseTasks('- [ ] 1.1 a\n  - _Requirements: 10.1, 2.3, 2.10_\n- [ ] 1.2 b\n  - _Requirements: 2.3_\n');
    expect(taskRequirements(t, '1')).toEqual(['2.3', '2.10', '10.1']);
  });

  it('accepts a requirement line after description bullets and ignores text that is not an ID [R12.6]', () => {
    const t = parseTasks('- [x] 5.1 Do it\n  - detail line\n  - _Requirements: 1.2, abc, 7_\n  - _Requirements: 9.9_\n');
    expect(t).toEqual([{ name: '5.1', text: 'Do it', requirements: ['1.2'] }]);
  });

  // Property 15, oracle: group by the text before the first dot, written independently of the implementation
  it('resolves any generated task list as its definition says [R12.6, R12.7, R12.9]', () => {
    const idArb = fc.tuple(fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 12 })).map(([a, b]) => `${a}.${b}`);
    const entryArb = fc.record({
      major: fc.constantFrom(1, 3, 30, 31),
      minor: fc.constantFrom(1, 2, 10, 11),
      ids: fc.array(idArb, { maxLength: 4 }),
    });
    fc.assert(fc.property(fc.uniqueArray(entryArb, { selector: (e) => `${e.major}.${e.minor}`, maxLength: 12 }), fc.constantFrom(1, 3, 30, 31), (entries, whole) => {
      const md = entries.map((e) => `- [ ] ${e.major}.${e.minor} t\n${e.ids.length ? `  - _Requirements: ${e.ids.join(', ')}_\n` : ''}`).join('');
      const t = parseTasks(md);
      for (const e of entries) {
        const want = [...new Set(e.ids)].sort((x, y) => Number(x.split('.')[0]) - Number(y.split('.')[0]) || Number(x.split('.')[1]) - Number(y.split('.')[1]));
        expect(taskRequirements(t, `${e.major}.${e.minor}`)).toEqual(want);
      }
      const mine = entries.filter((e) => e.major === whole);
      if (mine.length === 0) {
        expect(() => taskRequirements(t, String(whole))).toThrow();
      } else {
        const want = [...new Set(mine.flatMap((e) => e.ids))].sort((x, y) => Number(x.split('.')[0]) - Number(y.split('.')[0]) || Number(x.split('.')[1]) - Number(y.split('.')[1]));
        expect(taskRequirements(t, String(whole))).toEqual(want);
      }
    }), { numRuns: 100 });
  });
});

describe('checkTask skip paths', () => {
  it('prints one line, exits 0 and does not scan for another event [R12.3]', async () => {
    const s = spy(await demoVerdicts());
    const r = await checkTask(await input('other-event', '/does/not/exist'), s.deps);
    expect(r).toEqual({ exit: 0, stdout: 'wraith: nothing checked, the event is PreTaskExec, not PostTaskExec\n', stderr: '' });
    expect(s.calls).toEqual([]);
  });

  it('prints one line, exits 0 and does not scan when the task failed, even with no spec files [R12.4]', async () => {
    const s = spy(await demoVerdicts());
    const r = await checkTask(await input('failed', '/does/not/exist'), s.deps);
    expect(r).toEqual({ exit: 0, stdout: 'wraith: nothing checked, task 1.2 did not succeed\n', stderr: '' });
    expect(s.calls).toEqual([]);
  });

  it('prints one line, exits 0 and does not scan when the task lists no requirements [R12.9]', async () => {
    const s = spy(await demoVerdicts());
    const r = await checkTask(await input('no-requirements', await copyOf(HOOK_FIXTURE)), s.deps);
    expect(r).toEqual({ exit: 0, stdout: 'wraith: nothing checked, task 2.1 lists no requirements\n', stderr: '' });
    expect(s.calls).toEqual([]);
  });
});

describe('checkTask errors', () => {
  it('exits 2 naming the missing tasks.md [R12.5]', async () => {
    const root = await copyOf(HOOK_FIXTURE);
    await rm(join(root, '.kiro/specs/shop/tasks.md'));
    const s = spy(await demoVerdicts());
    const r = await checkTask(await input('guarded', root), s.deps);
    expect(r).toEqual({ exit: 2, stdout: '', stderr: `wraith: tasks file not found: ${root}/.kiro/specs/shop/tasks.md\n` });
    expect(s.calls).toEqual([]);
  });

  it('exits 2 naming the missing requirements.md [R12.5]', async () => {
    const root = await copyOf(HOOK_FIXTURE);
    await rm(join(root, '.kiro/specs/shop/requirements.md'));
    const r = await checkTask(await input('guarded', root), spy(await demoVerdicts()).deps);
    expect(r).toEqual({ exit: 2, stdout: '', stderr: `wraith: requirements file not found: ${root}/.kiro/specs/shop/requirements.md\n` });
  });

  it('exits 2 for an unknown task [R12.8]', async () => {
    const root = await copyOf(HOOK_FIXTURE);
    const s = spy(await demoVerdicts());
    const r = await checkTask(await input('unknown-task', root), s.deps);
    expect(r).toEqual({ exit: 2, stdout: '', stderr: `wraith: task 99 not found in ${root}/.kiro/specs/shop/tasks.md\n` });
    expect(s.calls).toEqual([]);
  });

  it('exits 2 with the first line of a failed scan [R12.14]', async () => {
    const root = await copyOf(HOOK_FIXTURE);
    const r = await checkTask(await input('guarded', root), spy(new Error('"npx stryker" exited with code 1\nsecond line')).deps);
    expect(r).toEqual({ exit: 2, stdout: '', stderr: 'wraith: scan failed: "npx stryker" exited with code 1\n' });
  });

  it('exits 2 for unreadable STDIN through runHook, with nothing on stdout [R12.2]', async () => {
    const r = await runHook('{ nope');
    expect(r).toEqual({ exit: 2, stdout: '', stderr: 'wraith: hook input is not valid JSON\n' });
  });
});

describe('checkTask verdicts', () => {
  it('exits 0 with the table of the listed requirements when all are guarded [R12.11]', async () => {
    const root = await copyOf(HOOK_FIXTURE);
    const s = spy(await demoVerdicts());
    const r = await checkTask(await input('guarded', root), s.deps, { report: 'report.json' });
    expect(r.exit).toBe(0);
    expect(r.stderr).toBe('');
    expect(r.stdout).toBe(
      'wraith: task 1.1 of spec shop is proven, every listed requirement is guarded\n\n' +
      'ID   VERDICT   MUTANTS  TESTS\n' +
      '1.1  Guarded       3/3  1\n\n' +
      '1 guarded · 0 haunted · 0 untested\n',
    );
    expect(s.calls).toEqual([['shop', root, 'report.json']]);
  });

  it('exits 1 for a haunted requirement, with each survivor on stderr [R12.12]', async () => {
    const r = await checkTask(await input('haunted', await copyOf(HOOK_FIXTURE)), spy(await demoVerdicts()).deps);
    expect(r.exit).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe(`wraith: task 1.2 of spec shop is not proven\n${HAUNTED_TEXT}\n`);
  });

  it('exits 1 for an untested requirement [R12.12]', async () => {
    const r = await checkTask(await input('untested', await copyOf(HOOK_FIXTURE)), spy(await demoVerdicts()).deps);
    expect(r).toEqual({ exit: 1, stdout: '', stderr: 'wraith: task 1.3 of spec shop is not proven\n1.3 untested\n' });
  });

  it('reports every not-guarded requirement of a whole-number task and none that are guarded [R12.7, R12.12]', async () => {
    const r = await checkTask(await input('whole-task', await copyOf(HOOK_FIXTURE)), spy(await demoVerdicts()).deps);
    expect(r.exit).toBe(1);
    expect(r.stderr).toBe(`wraith: task 3 of spec shop is not proven\n${HAUNTED_TEXT}\n1.3 untested\n`);
  });

  it('fails an ID the verdicts do not know [R12.12]', async () => {
    const r = await checkTask(await input('unknown-id', await copyOf(HOOK_FIXTURE)), spy(await demoVerdicts()).deps);
    expect(r).toEqual({ exit: 1, stdout: '', stderr: 'wraith: task 30.1 of spec shop is not proven\n9.9 unknown requirement\n' });
  });

  // Properties 16 and 17, oracles written from the requirement text
  it('exits 1 exactly when a listed requirement is not guarded, and reports each one [R12.10, R12.11, R12.12]', async () => {
    const root = await copyOf(HOOK_FIXTURE);
    const verdictArb = fc.constantFrom('guarded', 'haunted', 'untested');
    await fc.assert(fc.asyncProperty(
      fc.array(verdictArb, { minLength: 5, maxLength: 5 }),
      fc.uniqueArray(fc.integer({ min: 1, max: 7 }), { minLength: 1, maxLength: 5 }),
      async (verdicts, picks) => {
        const listed = picks.map((n) => `5.${n}`);
        await writeFile(join(root, '.kiro/specs/shop/tasks.md'), `- [ ] 5.1 t\n  - _Requirements: ${listed.join(', ')}_\n`);
        const file: VerdictsFile = {
          spec: 'shop', generatedAt: 'x',
          requirements: verdicts.map((v, i) => ({
            id: `5.${i + 1}`, title: 't', verdict: v as 'guarded', tests: ['t'], mutants: { total: 2, killed: v === 'guarded' ? 2 : 1 },
            survivors: v === 'haunted' ? [{ file: `src/f${i}.ts`, line: i + 10, original: `orig${i}`, mutated: `mut${i}`, tests: ['t'] }] : [],
          })),
        };
        const r = await checkTask({ hook_event_name: 'PostTaskExec', cwd: root, spec_name: 'shop', task_name: '5.1' }, spy(file).deps);
        const bad = listed.filter((id) => { const v = file.requirements.find((x) => x.id === id); return !v || v.verdict !== 'guarded'; });
        expect(r.exit).toBe(bad.length === 0 ? 0 : 1);
        if (bad.length === 0) return;
        expect(r.stderr).toContain('task 5.1');
        for (const id of bad) {
          const v = file.requirements.find((x) => x.id === id);
          expect(r.stderr).toContain(`${id} ${v ? v.verdict : 'unknown requirement'}\n`);
          for (const s of v?.survivors ?? []) expect(r.stderr).toContain(`${s.file}:${s.line}  ${s.original}  ->  ${s.mutated}`);
        }
        for (const v of file.requirements) {
          if (!bad.includes(v.id)) expect(r.stderr).not.toMatch(new RegExp(`^${v.id.replace('.', '\\.')} `, 'm'));
        }
      },
    ), { numRuns: 40 });
  });
});

describe('hook with the real scan', () => {
  const ioWith = (stdin: string, env: Record<string, string | undefined> = {}) => {
    let out = '', err = '';
    const io: IO = { out: { write: (s: string) => { out += s; return true; } }, err: { write: (s: string) => { err += s; return true; } }, env, in: Readable.from([stdin]) };
    return { io, get out() { return out; }, get err() { return err; } };
  };
  const stdinFor = async (name: string, root: string) => JSON.stringify(await input(name, root));

  it('writes verdicts.json as scan does, and exits as gate does for the same IDs [R12.10, R12.13, R12.15]', async () => {
    const table: [string, number, string[]][] = [
      ['guarded', 0, ['1.1']],
      ['haunted', 1, ['1.2']],
      ['untested', 1, ['1.3']],
      ['whole-task', 1, ['1.1', '1.2', '1.3']],
      ['unknown-id', 1, ['9.9']],
    ];
    for (const [name, exit, ids] of table) {
      const root = await copyOf(HOOK_FIXTURE);
      const t = ioWith(await stdinFor(name, root));
      expect(await main(['hook', '--report', 'report.json'], t.io)).toBe(exit);
      const written = JSON.parse(await readFile(join(root, '.wraith', 'verdicts.json'), 'utf8')) as VerdictsFile;
      expect(written.spec).toBe('shop');
      expect(written.requirements.map((r) => [r.id, r.verdict])).toEqual([['1.1', 'guarded'], ['1.2', 'haunted'], ['1.3', 'untested']]);
      const g = ioWith('');
      expect(await main(['gate', '--root', root, '--req', ids.join(',')], g.io)).toBe(exit);
    }
  });

  it('prints the same survivors scan prints [R12.12]', async () => {
    const root = await copyOf(HOOK_FIXTURE);
    const t = ioWith(await stdinFor('haunted', root));
    expect(await main(['hook', '--report', 'report.json'], t.io)).toBe(1);
    expect(t.out).toBe('');
    expect(t.err).toBe(`wraith: task 1.2 of spec shop is not proven\n${HAUNTED_TEXT}\n`);
  });

  it('exports the library surface [R12.16]', () => {
    for (const name of ['parseHookInput', 'parseTasks', 'taskRequirements', 'checkTask']) expect(typeof (api as Record<string, unknown>)[name]).toBe('function');
  });
});

function run(args: string[], stdin: string, cwd: string): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(stdin);
  });
}

describe('wraith hook, built binary', () => {
  it('judges --report without Stryker, writes verdicts.json, exits 0, 1 and 2 [R12.10, R12.13, R12.15]', async () => {
    const root = await copyOf(HOOK_FIXTURE);
    const ok = await run(['hook', '--report', 'report.json'], JSON.stringify(await input('guarded', root)), root);
    expect(ok.code).toBe(0);
    expect(ok.out).toContain('1.1  Guarded       3/3  1\n');
    expect(JSON.parse(await readFile(join(root, '.wraith', 'verdicts.json'), 'utf8')).spec).toBe('shop');
    const bad = await run(['hook', '--report', 'report.json'], JSON.stringify(await input('haunted', root)), root);
    expect(bad.code).toBe(1);
    expect(bad.err).toContain('src/cart.ts:5  count < 10  ->  count <= 10');
    const broken = await run(['hook', '--report', 'report.json'], 'not json', root);
    expect(broken.code).toBe(2);
    expect(broken.err).toBe('wraith: hook input is not valid JSON\n');
    expect(broken.out).toBe('');
  });

  it('runs a stub stryker when --report is absent and keeps its stdout out of the verdict text [R12.13, R12.15]', async () => {
    const root = await copyOf(HOOK_FIXTURE);
    await stubStryker(root);
    const r = await run(['hook'], JSON.stringify(await input('guarded', root)), root);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain('STUB-STRYKER-STDOUT');
    expect(r.err).toContain('STUB-STRYKER-STDOUT');
    expect(r.out).toContain('1.1  Guarded       3/3  1\n');
  });
});
