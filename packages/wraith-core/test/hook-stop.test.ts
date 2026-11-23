import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { spawn } from 'node:child_process';
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { main, type IO } from '../src/cli.js';
import {
  checkTask, clearPending, parseHookInput, readPending, recheckPending, recordPending, runHook, writePending,
  type HookDeps, type HookInput, type PendingEntry,
} from '../src/hook.js';
import * as api from '../src/index.js';
import type { VerdictsFile } from '../src/types.js';
import { CLI, copyOf, DEMO_FIXTURE, stubStryker } from './helpers.js';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const STOP = fileURLToPath(new URL('./fixtures/hook-stop', import.meta.url));
const PENDING = '.wraith/hook-pending.json';
const SEND_BACK = 'wraith: strengthen the tests for the requirements above, then stop again\n';

// hand-written demo verdicts: 1.1 guarded, 1.2 haunted (two survivors), 1.3 untested
const demo = async (): Promise<VerdictsFile> => JSON.parse(await readFile(join(DEMO_FIXTURE, 'expected-verdicts.json'), 'utf8'));
const fixedOf = (f: VerdictsFile): VerdictsFile => ({
  ...f,
  requirements: f.requirements.map((r) => (r.id === '1.2' ? { ...r, verdict: 'guarded', mutants: { total: 3, killed: 3 }, survivors: [] } : r)),
});
function spy(files: Record<string, VerdictsFile | Error>) {
  const calls: unknown[][] = [];
  const deps: HookDeps = {
    scan: async (...args) => {
      calls.push(args);
      const f = files[args[0]];
      if (f === undefined) throw new Error(`no stub for ${args[0]}`);
      if (f instanceof Error) throw f;
      return f;
    },
  };
  return { deps, calls };
}
const stop = (cwd: string): HookInput => ({ hook_event_name: 'Stop', cwd });
const post = (cwd: string, task: string, extra: Partial<HookInput> = {}): HookInput => ({ hook_event_name: 'PostTaskExec', cwd, spec_name: 'shop', task_name: task, ...extra });
const entry = (spec: string, task: string, requirements: string[], attempts = 0): PendingEntry => ({ spec, task, requirements, attempts });
const exists = (p: string) => access(p).then(() => true, () => false);
const readText = (root: string) => readFile(join(root, PENDING), 'utf8');
async function withPending(name: string): Promise<string> {
  const root = await copyOf(STOP);
  await mkdir(join(root, '.wraith'), { recursive: true });
  await writeFile(join(root, PENDING), await readFile(join(STOP, 'pending', `${name}.json`), 'utf8'));
  return root;
}
const HAUNTED_12 = [
  'wraith: task 1.2 of spec shop is not proven',
  '1.2 haunted',
  '    src/cart.ts:5  count < 10  ->  count <= 10',
  '      missed by: cart allows a ninth item',
  '    src/cart.ts:5  count < 10  ->  true',
  '      missed by: cart allows a ninth item',
  '',
].join('\n');
const UNTESTED_13 = 'wraith: task 1.3 of spec shop is not proven\n1.3 untested\n';

describe('parseHookInput with Stop', () => {
  it('needs only hook_event_name and cwd [R12.2]', () => {
    expect(parseHookInput('{"hook_event_name":"Stop","cwd":"/p","session_id":"s"}')).toEqual({ hook_event_name: 'Stop', cwd: '/p', session_id: 's' });
  });

  it('exits 2 for a Stop input without cwd or hook_event_name [R12.2]', async () => {
    expect(() => parseHookInput('{"hook_event_name":"Stop"}')).toThrow('hook input lacks a string "cwd"');
    expect(() => parseHookInput('{"cwd":"/p"}')).toThrow('hook input lacks a string "hook_event_name"');
    expect(await runHook('{"hook_event_name":"Stop"}')).toEqual({ exit: 2, stdout: '', stderr: 'wraith: hook input lacks a string "cwd"\n' });
  });

  it('still needs spec_name and task_name for PostTaskExec and for other events [R12.2]', () => {
    for (const ev of ['PostTaskExec', 'PreTaskExec', 'stop']) {
      expect(() => parseHookInput(JSON.stringify({ hook_event_name: ev, cwd: '/p', task_name: '1' }))).toThrow('hook input lacks a string "spec_name"');
      expect(() => parseHookInput(JSON.stringify({ hook_event_name: ev, cwd: '/p', spec_name: 's' }))).toThrow('hook input lacks a string "task_name"');
    }
  });

  it('keeps a spec_name and task_name given with Stop [R12.2]', () => {
    expect(parseHookInput('{"hook_event_name":"Stop","cwd":"/p","spec_name":"s","task_name":"2"}')).toEqual({ hook_event_name: 'Stop', cwd: '/p', spec_name: 's', task_name: '2' });
  });
});

describe('other events', () => {
  it('prints one line, reads nothing and writes nothing for an event that is neither PostTaskExec nor Stop [R12.3]', async () => {
    const root = await copyOf(STOP);
    await mkdir(join(root, '.wraith'));
    await writeFile(join(root, PENDING), '{ broken');
    const s = spy({});
    const r = await checkTask({ hook_event_name: 'PreTaskExec', cwd: root, spec_name: 'shop', task_name: '1.2' }, s.deps);
    expect(r).toEqual({ exit: 0, stdout: 'wraith: nothing checked, the event is PreTaskExec, not PostTaskExec\n', stderr: '' });
    expect(s.calls).toEqual([]);
    expect(await readText(root)).toBe('{ broken');
    expect(await readdir(join(root, '.wraith'))).toEqual(['hook-pending.json']);
  });

  it('does not skip Stop [R12.3]', async () => {
    const root = await withPending('one');
    const s = spy({ shop: await demo() });
    const r = await checkTask(stop(root), s.deps);
    expect(r.exit).toBe(1);
    expect(s.calls).toEqual([['shop', root, undefined]]);
  });
});

describe('pending file functions', () => {
  it('readPending gives [] for a missing file and for no entries [R12.17]', async () => {
    expect(await readPending(await copyOf(STOP))).toEqual([]);
    expect(await readPending(await withPending('empty'))).toEqual([]);
  });

  it('readPending reads every field of a valid file in order [R12.17]', async () => {
    expect(await readPending(await withPending('two-specs'))).toEqual([
      entry('shop', '1.2', ['1.2']), entry('bakery', '1.2', ['1.2']), entry('shop', '1.3', ['1.3']),
    ]);
    expect(await readPending(await withPending('attempts-3'))).toEqual([entry('shop', '1.2', ['1.2'], 3)]);
  });

  it('readPending names the file for a file that is not JSON [R12.26]', async () => {
    const root = await withPending('malformed');
    await expect(readPending(root)).rejects.toThrow(`pending file ${root}/.wraith/hook-pending.json is not valid JSON`);
  });

  it('readPending names the file for the wrong shape [R12.26]', async () => {
    const root = await withPending('wrong-shape');
    await expect(readPending(root)).rejects.toThrow(`pending file ${root}/.wraith/hook-pending.json has no entries array`);
    const bad = ['{"entries":[{"task":"1","requirements":[],"attempts":0}]}', '{"entries":[{"spec":"s","requirements":[],"attempts":0}]}',
      '{"entries":[{"spec":"s","task":"1","attempts":0}]}', '{"entries":[{"spec":"s","task":"1","requirements":[]}]}',
      '{"entries":[{"spec":"s","task":"1","requirements":[1],"attempts":0}]}', '{"entries":[{"spec":"s","task":"1","requirements":[],"attempts":1.5}]}',
      '{"entries":[{"spec":"s","task":"1","requirements":[],"attempts":-1}]}', '{"entries":[{"spec":"s","task":"1","requirements":[],"attempts":"0"}]}',
      '{"entries":[null]}', '{"entries":{}}', 'null', '[]', ''];
    for (const text of bad) {
      await writeFile(join(root, PENDING), text);
      await expect(readPending(root)).rejects.toThrow(`pending file ${root}/.wraith/hook-pending.json`);
    }
  });

  it('readPending fails when the path is a folder [R12.26]', async () => {
    const root = await copyOf(STOP);
    await mkdir(join(root, PENDING), { recursive: true });
    await expect(readPending(root)).rejects.toThrow(`pending file ${root}/.wraith/hook-pending.json cannot be read`);
  });

  it('recordPending appends a new task and replaces an old one in place with attempts 0 [R12.17, R12.18]', () => {
    const list = [entry('shop', '1.2', ['1.2'], 2), entry('shop', '1.3', ['1.3'], 1)];
    expect(recordPending(list, 'bakery', '1.2', ['1.1'])).toEqual([...list, entry('bakery', '1.2', ['1.1'])]);
    expect(recordPending(list, 'shop', '1.2', ['1.1', '1.2'])).toEqual([entry('shop', '1.2', ['1.1', '1.2']), entry('shop', '1.3', ['1.3'], 1)]);
    expect(list[0]).toEqual(entry('shop', '1.2', ['1.2'], 2));
  });

  it('recordPending matches on spec and task together [R12.18]', () => {
    const list = [entry('shop', '1', ['1.1']), entry('bakery', '2', ['1.2'])];
    expect(recordPending(list, 'shop', '2', ['1.3'])).toHaveLength(3);
    expect(recordPending(list, 'bakery', '1', ['1.3'])).toHaveLength(3);
  });

  it('clearPending removes only the entry of that spec and task [R12.19]', () => {
    const list = [entry('shop', '1', ['1.1']), entry('bakery', '1', ['1.1']), entry('shop', '2', ['1.1'])];
    expect(clearPending(list, 'shop', '1')).toEqual([entry('bakery', '1', ['1.1']), entry('shop', '2', ['1.1'])]);
    expect(clearPending(list, 'shop', '3')).toEqual(list);
  });

  it('writePending creates .wraith and writes the file, then deletes it for an empty list [R12.17, R12.19]', async () => {
    const root = await copyOf(STOP);
    expect(await exists(join(root, '.wraith'))).toBe(false);
    await writePending(root, [entry('shop', '1.2', ['1.2'])]);
    expect(await readText(root)).toBe('{\n  "entries": [\n    {\n      "spec": "shop",\n      "task": "1.2",\n      "requirements": [\n        "1.2"\n      ],\n      "attempts": 0\n    }\n  ]\n}\n');
    await writePending(root, []);
    expect(await exists(join(root, PENDING))).toBe(false);
    await writePending(root, []);
  });

  it('writePending leaves no temporary file behind [R12.17]', async () => {
    const root = await copyOf(STOP);
    await writePending(root, [entry('shop', '1.2', ['1.2'])]);
    await writePending(root, [entry('shop', '1.2', ['1.2'], 1)]);
    expect(await readdir(join(root, '.wraith'))).toEqual(['hook-pending.json']);
  });

  it('writePending does not clobber the file when the write cannot finish [R12.26]', async () => {
    const root = await copyOf(STOP);
    await writePending(root, [entry('shop', '1.2', ['1.2'])]);
    const before = await readText(root);
    await mkdir(join(root, '.wraith', `hook-pending.json.${process.pid}.tmp`));
    await expect(writePending(root, [entry('shop', '1.3', ['1.3'])])).rejects.toThrow();
    expect(await readText(root)).toBe(before);
  });
});

describe('checkTask and the pending file', () => {
  it('creates the entry with spec, task, IDs and attempts 0 on a failed check [R12.17]', async () => {
    const root = await copyOf(STOP);
    const r = await checkTask(post(root, '3'), spy({ shop: await demo() }).deps);
    expect(r.exit).toBe(1);
    expect(await readPending(root)).toEqual([entry('shop', '3', ['1.1', '1.2', '1.3'])]);
  });

  it('replaces the entry of the same task in place with attempts 0, and appends another task [R12.18]', async () => {
    const root = await withPending('two-one-spec');
    await writeFile(join(root, PENDING), JSON.stringify({ entries: [entry('shop', '1.2', ['1.2'], 2), entry('shop', '1.3', ['1.3'], 1)] }));
    const s = spy({ shop: await demo() });
    await checkTask(post(root, '1.2'), s.deps);
    expect(await readPending(root)).toEqual([entry('shop', '1.2', ['1.2']), entry('shop', '1.3', ['1.3'], 1)]);
    await checkTask(post(root, '3.2'), s.deps);
    expect(await readPending(root)).toEqual([entry('shop', '1.2', ['1.2']), entry('shop', '1.3', ['1.3'], 1), entry('shop', '3.2', ['1.1', '1.2'])]);
  });

  it('removes the entry of a passing task and deletes the file when it was the last [R12.19]', async () => {
    const root = await copyOf(STOP);
    await mkdir(join(root, '.wraith'));
    await writeFile(join(root, PENDING), JSON.stringify({ entries: [entry('shop', '1.1', ['1.1']), entry('shop', '1.3', ['1.3'])] }));
    const s = spy({ shop: await demo() });
    expect((await checkTask(post(root, '1.1'), s.deps)).exit).toBe(0);
    expect(await readPending(root)).toEqual([entry('shop', '1.3', ['1.3'])]);
    await writeFile(join(root, PENDING), JSON.stringify({ entries: [entry('shop', '1.1', ['1.1'])] }));
    expect((await checkTask(post(root, '1.1'), s.deps)).exit).toBe(0);
    expect(await exists(join(root, PENDING))).toBe(false);
  });

  it('creates no file for a passing check with no pending file [R12.19]', async () => {
    const root = await copyOf(STOP);
    expect((await checkTask(post(root, '1.1'), spy({ shop: await demo() }).deps)).exit).toBe(0);
    expect(await exists(join(root, '.wraith'))).toBe(false);
  });

  it('creates no file for a passing check on a different spec than the entry [R12.19]', async () => {
    const root = await withPending('one');
    const before = await readText(root);
    await checkTask({ ...post(root, '1.1'), spec_name: 'bakery' }, spy({ bakery: await demo() }).deps);
    expect(await readText(root)).toBe(before);
  });

  it('leaves the pending file byte-identical on the skip paths and on exit 2 [R12.20]', async () => {
    const root = await withPending('two-specs');
    const before = await readText(root);
    const s = spy({ shop: await demo() });
    expect((await checkTask({ ...post(root, '1.2'), hook_event_name: 'Other' }, s.deps)).exit).toBe(0);
    expect((await checkTask(post(root, '1.2', { task_success: false }), s.deps)).exit).toBe(0);
    expect((await checkTask(post(root, '2.1'), s.deps)).exit).toBe(0);
    expect((await checkTask(post(root, '99'), s.deps)).exit).toBe(2);
    expect((await checkTask(post(root, '1.2'), spy({ shop: new Error('boom') }).deps)).exit).toBe(2);
    await rm(join(root, '.kiro/specs/shop/tasks.md'));
    expect((await checkTask(post(root, '1.2'), s.deps)).exit).toBe(2);
    expect(await readText(root)).toBe(before);
  });

  it('creates no file on a skip path or on exit 2 when there was none [R12.20]', async () => {
    const root = await copyOf(STOP);
    const s = spy({ shop: await demo() });
    await checkTask(post(root, '1.2', { task_success: false }), s.deps);
    await checkTask(post(root, '99'), s.deps);
    await checkTask(post(root, '2.1'), s.deps);
    expect(await exists(join(root, '.wraith'))).toBe(false);
  });

  it('exits 2 naming the file and leaves it unchanged when it is malformed on a failed or a passing check [R12.31]', async () => {
    const root = await withPending('malformed');
    const before = await readText(root);
    const s = spy({ shop: await demo() });
    const expected = { exit: 2, stdout: '', stderr: `wraith: pending file ${root}/.wraith/hook-pending.json is not valid JSON\n` };
    expect(await checkTask(post(root, '1.2'), s.deps)).toEqual(expected);
    expect(await checkTask(post(root, '1.1'), s.deps)).toEqual(expected);
    expect(await readText(root)).toBe(before);
  });
});

describe('Stop with nothing pending', () => {
  it('prints one line, exits 0, does not scan and writes no file when there is no file [R12.21]', async () => {
    const root = await copyOf(STOP);
    const s = spy({});
    expect(await recheckPending(stop(root), s.deps)).toEqual({ exit: 0, stdout: 'wraith: nothing checked, nothing is pending\n', stderr: '' });
    expect(s.calls).toEqual([]);
    expect(await exists(join(root, '.wraith'))).toBe(false);
  });

  it('prints one line, exits 0 and does not scan for a file with no entries, and leaves it as it is [R12.21]', async () => {
    const root = await withPending('empty');
    const before = await readText(root);
    const s = spy({});
    expect(await recheckPending(stop(root), s.deps)).toEqual({ exit: 0, stdout: 'wraith: nothing checked, nothing is pending\n', stderr: '' });
    expect(s.calls).toEqual([]);
    expect(await readText(root)).toBe(before);
  });
});

describe('Stop re-check', () => {
  it('scans once per distinct spec in order of first appearance and passes --report on [R12.22, R12.28]', async () => {
    const root = await withPending('two-specs');
    const s = spy({ shop: await demo(), bakery: await demo() });
    await recheckPending(stop(root), s.deps, { report: 'r.json' });
    expect(s.calls).toEqual([['shop', root, 'r.json'], ['bakery', root, 'r.json']]);
  });

  it('gates each entry on its stored IDs without reading tasks.md [R12.22]', async () => {
    const root = await withPending('one');
    await rm(join(root, '.kiro/specs/shop/tasks.md'));
    const r = await recheckPending(stop(root), spy({ shop: await demo() }).deps);
    expect(r).toEqual({ exit: 1, stdout: '', stderr: `${HAUNTED_12}${SEND_BACK}` });
  });

  it('judges a spec by its own verdicts, not by those of another spec [R12.22]', async () => {
    const root = await withPending('two-specs');
    const r = await recheckPending(stop(root), spy({ shop: fixedOf(await demo()), bakery: await demo() }).deps);
    expect(r.stderr).toBe(HAUNTED_12.replace('of spec shop', 'of spec bakery') + UNTESTED_13 + SEND_BACK);
  });

  it('removes a passing entry and keeps a failing one with attempts raised by 1 [R12.22, R12.24]', async () => {
    const root = await withPending('two-one-spec');
    await recheckPending(stop(root), spy({ shop: fixedOf(await demo()) }).deps);
    expect(await readPending(root)).toEqual([entry('shop', '1.3', ['1.3'], 1)]);
  });

  it('prints the table of the requirements of every task, deletes the file and exits 0 when all pass [R12.23]', async () => {
    const root = await withPending('two-specs');
    await writeFile(join(root, PENDING), JSON.stringify({ entries: [entry('shop', '1.2', ['1.1', '1.2']), entry('bakery', '1.2', ['1.2', '1.1'], 2)] }));
    const r = await recheckPending(stop(root), spy({ shop: fixedOf(await demo()), bakery: fixedOf(await demo()) }).deps);
    expect(r).toEqual({
      exit: 0,
      stderr: '',
      stdout:
        'wraith: every pending task is proven, every listed requirement is guarded\n\n' +
        'ID   VERDICT   MUTANTS  TESTS\n' +
        '1.1  Guarded       3/3  1\n' +
        '1.2  Guarded       3/3  1\n' +
        '1.2  Guarded       3/3  1\n' +
        '1.1  Guarded       3/3  1\n\n' +
        '4 guarded · 0 haunted · 0 untested\n',
    });
    expect(await exists(join(root, PENDING))).toBe(false);
  });

  it('sends back with the task name, each non-guarded requirement and each survivor, entries in file order [R12.24]', async () => {
    const root = await withPending('two-one-spec');
    const r = await recheckPending(stop(root), spy({ shop: await demo() }).deps);
    expect(r).toEqual({ exit: 1, stdout: '', stderr: HAUNTED_12 + UNTESTED_13 + SEND_BACK });
    expect(await readPending(root)).toEqual([entry('shop', '1.2', ['1.2'], 1), entry('shop', '1.3', ['1.3'], 1)]);
  });

  it('prints unknown requirement for an ID the verdicts lack, and nothing for a passing entry [R12.24]', async () => {
    const root = await withPending('one');
    await writeFile(join(root, PENDING), JSON.stringify({ entries: [entry('shop', '1.1', ['1.1']), entry('shop', '30.1', ['9.9']), entry('shop', '3', ['1.1', '1.3'])] }));
    const r = await recheckPending(stop(root), spy({ shop: await demo() }).deps);
    expect(r.exit).toBe(1);
    expect(r.stderr).toBe('wraith: task 30.1 of spec shop is not proven\n9.9 unknown requirement\n' + 'wraith: task 3 of spec shop is not proven\n1.3 untested\n' + SEND_BACK);
    expect(await readPending(root)).toEqual([entry('shop', '30.1', ['9.9'], 1), entry('shop', '3', ['1.1', '1.3'], 1)]);
  });

  it('sends back entries with attempts 0, 1 and 2 before the run [R12.24, R12.25]', async () => {
    for (const before of [0, 1, 2]) {
      const root = await withPending('one');
      await writeFile(join(root, PENDING), JSON.stringify({ entries: [entry('shop', '1.2', ['1.2'], before)] }));
      const r = await recheckPending(stop(root), spy({ shop: await demo() }).deps);
      expect(r).toEqual({ exit: 1, stdout: '', stderr: HAUNTED_12 + SEND_BACK });
      expect(await readPending(root)).toEqual([entry('shop', '1.2', ['1.2'], before + 1)]);
    }
  });

  it('does not send back an entry with attempts 3 before the run: stdout line, entry kept at 4, exit 0 [R12.24, R12.25]', async () => {
    const root = await withPending('attempts-3');
    const r = await recheckPending(stop(root), spy({ shop: await demo() }).deps);
    expect(r).toEqual({ exit: 0, stdout: 'wraith: task 1.2 of spec shop is still not proven after three rounds, a person must decide\n', stderr: '' });
    expect(await readPending(root)).toEqual([entry('shop', '1.2', ['1.2'], 4)]);
  });

  it('keeps an entry above 3 and says so again on each later Stop [R12.25]', async () => {
    const root = await withPending('attempts-4');
    const r = await recheckPending(stop(root), spy({ shop: await demo() }).deps);
    expect(r.exit).toBe(0);
    expect(r.stderr).toBe('');
    expect(r.stdout).toBe('wraith: task 1.2 of spec shop is still not proven after three rounds, a person must decide\n');
    expect(await readPending(root)).toEqual([entry('shop', '1.2', ['1.2'], 5)]);
  });

  it('with one sendable and one exhausted entry exits 1 and writes only the sendable one to stderr [R12.24, R12.25]', async () => {
    const root = await withPending('one');
    await writeFile(join(root, PENDING), JSON.stringify({ entries: [entry('shop', '1.2', ['1.2'], 3), entry('shop', '1.3', ['1.3'], 1)] }));
    const r = await recheckPending(stop(root), spy({ shop: await demo() }).deps);
    expect(r.exit).toBe(1);
    expect(r.stderr).toBe(UNTESTED_13 + SEND_BACK);
    expect(r.stdout).toBe('wraith: task 1.2 of spec shop is still not proven after three rounds, a person must decide\n');
    expect(await readPending(root)).toEqual([entry('shop', '1.2', ['1.2'], 4), entry('shop', '1.3', ['1.3'], 2)]);
  });

  it('exits 0 for a passing entry beside an exhausted one, and keeps only the exhausted one [R12.24, R12.25]', async () => {
    const root = await withPending('one');
    await writeFile(join(root, PENDING), JSON.stringify({ entries: [entry('shop', '1.1', ['1.1']), entry('shop', '1.3', ['1.3'], 3)] }));
    const r = await recheckPending(stop(root), spy({ shop: await demo() }).deps);
    expect(r).toEqual({ exit: 0, stdout: 'wraith: task 1.3 of spec shop is still not proven after three rounds, a person must decide\n', stderr: '' });
    expect(await readPending(root)).toEqual([entry('shop', '1.3', ['1.3'], 4)]);
  });
});

describe('Stop faults', () => {
  it('exits 2 with one line naming the file, empty stdout, no scan, file unchanged, for a bad pending file [R12.26]', async () => {
    for (const name of ['malformed', 'wrong-shape']) {
      const root = await withPending(name);
      const before = await readText(root);
      const s = spy({ shop: await demo() });
      const r = await recheckPending(stop(root), s.deps);
      expect(r.exit).toBe(2);
      expect(r.stdout).toBe('');
      expect(r.stderr).toMatch(new RegExp(`^wraith: pending file ${root.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}/\\.wraith/hook-pending\\.json [^\\n]+\\n$`));
      expect(s.calls).toEqual([]);
      expect(await readText(root)).toBe(before);
    }
  });

  it('exits 2 with one line and leaves the file unchanged when the scan fails, even for a later spec [R12.27]', async () => {
    const root = await withPending('two-specs');
    const before = await readText(root);
    const r = await recheckPending(stop(root), spy({ shop: await demo(), bakery: new Error('"npx stryker" exited with code 1\nmore') }).deps);
    expect(r).toEqual({ exit: 2, stdout: '', stderr: 'wraith: scan failed: "npx stryker" exited with code 1\n' });
    expect(await readText(root)).toBe(before);
  });

  it('exits 2 for a pending spec with no requirements.md, with the real scan, file unchanged [R12.27]', async () => {
    const root = await withPending('two-specs');
    const before = await readText(root);
    await rm(join(root, '.kiro/specs/bakery/requirements.md'));
    const r = await runHook(JSON.stringify(stop(root)), undefined, { report: 'report.json' });
    expect(r.exit).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe(`wraith: scan failed: requirements file not found: ${root}/.kiro/specs/bakery/requirements.md\n`);
    expect(await readText(root)).toBe(before);
  });

  it('exits 2 when the report is missing, file unchanged [R12.27]', async () => {
    const root = await withPending('one');
    const before = await readText(root);
    const r = await runHook(JSON.stringify(stop(root)), undefined, { report: 'nope.json' });
    expect(r).toEqual({ exit: 2, stdout: '', stderr: `wraith: scan failed: mutation report not found: ${root}/nope.json\n` });
    expect(await readText(root)).toBe(before);
  });

  it('exits 2 when the verdicts are sample data, file unchanged [R12.27]', async () => {
    const root = await withPending('one');
    const before = await readText(root);
    const r = await recheckPending(stop(root), spy({ shop: { ...(await demo()), sample: true } }).deps);
    expect(r.exit).toBe(2);
    expect(r.stdout).toBe('');
    expect(await readText(root)).toBe(before);
  });
});

describe('exit codes', () => {
  it('uses 0, 1 and 2 for Stop and for PostTaskExec [R12.15]', async () => {
    const s = spy({ shop: await demo() });
    expect((await checkTask(stop(await copyOf(STOP)), s.deps)).exit).toBe(0); // nothing pending
    expect((await checkTask(stop(await withPending('attempts-3')), s.deps)).exit).toBe(0); // exhausted only
    expect((await checkTask(stop(await withPending('one')), s.deps)).exit).toBe(1); // may be sent back
    expect((await checkTask(stop(await withPending('malformed')), s.deps)).exit).toBe(2);
    expect((await checkTask(post(await copyOf(STOP), '1.1'), s.deps)).exit).toBe(0);
    expect((await checkTask(post(await copyOf(STOP), '1.2'), s.deps)).exit).toBe(1);
    expect((await checkTask(post(await copyOf(STOP), '99'), s.deps)).exit).toBe(2);
  });
});

// Properties, with oracles written from the requirement text
const idArb = fc.constantFrom('1.1', '1.2', '1.3', '2.1');
const entryArb = fc.record({
  spec: fc.constantFrom('shop', 'bakery'),
  task: fc.constantFrom('1', '1.1', '1.2', '2'),
  requirements: fc.uniqueArray(idArb, { minLength: 1, maxLength: 3 }),
  attempts: fc.integer({ min: 0, max: 6 }),
});
const listArb = fc.uniqueArray(entryArb, { selector: (e) => `${e.spec}/${e.task}`, minLength: 1, maxLength: 5 });
const verdictsArb = fc.array(fc.constantFrom('guarded', 'haunted', 'untested'), { minLength: 4, maxLength: 4 }).map((vs): VerdictsFile => ({
  spec: 'x', generatedAt: 'x',
  requirements: ['1.1', '1.2', '1.3', '2.1'].map((id, i) => ({
    id, title: 't', verdict: vs[i] as 'guarded', tests: ['t'], mutants: { total: 2, killed: vs[i] === 'guarded' ? 2 : 1 },
    survivors: vs[i] === 'haunted' ? [{ file: `src/f${i}.ts`, line: i + 10, original: `orig${i}`, mutated: `mut${i}`, tests: ['t'] }] : [],
  })),
}));

describe('Stop properties', () => {
  // Property 22
  it('keeps one entry per task, with attempts 0, over any sequence of PostTaskExec checks [R12.17, R12.18, R12.19, R12.20]', async () => {
    const root = await copyOf(STOP);
    await writeFile(join(root, '.kiro/specs/shop/tasks.md'), '- [ ] 1.1 a\n  - _Requirements: 1.1_\n- [ ] 1.2 b\n  - _Requirements: 1.2_\n- [ ] 1.3 c\n  - _Requirements: 1.3_\n- [ ] 1.4 d\n');
    await fc.assert(fc.asyncProperty(
      fc.array(fc.record({ task: fc.constantFrom('1.1', '1.2', '1.3', '1.4', '9.9'), pass: fc.boolean(), success: fc.boolean() }), { maxLength: 8 }),
      async (steps) => {
        await rm(join(root, '.wraith'), { recursive: true, force: true });
        const model = new Map<string, string>();
        for (const st of steps) {
          const id = st.task === '1.1' ? '1.1' : st.task === '1.2' ? '1.2' : '1.3';
          const file: VerdictsFile = { spec: 'shop', generatedAt: 'x', requirements: [{ id, title: 't', verdict: st.pass ? 'guarded' : 'untested', tests: [], mutants: { total: 0, killed: 0 }, survivors: [] }] };
          const bytes = await exists(join(root, PENDING)) ? await readText(root) : undefined;
          const r = await checkTask(post(root, st.task, { task_success: st.success }), spy({ shop: file }).deps);
          const judged = st.success && ['1.1', '1.2', '1.3'].includes(st.task);
          if (judged) {
            expect(r.exit).toBe(st.pass ? 0 : 1);
            if (st.pass) model.delete(st.task); else model.set(st.task, id);
          } else {
            expect(await exists(join(root, PENDING)) ? await readText(root) : undefined).toBe(bytes);
          }
          const got = (await exists(join(root, PENDING))) ? await readPending(root) : [];
          expect(got.map((e) => e.task).sort()).toEqual([...model.keys()].sort());
          for (const e of got) {
            expect(e.attempts).toBe(0);
            expect(e.requirements).toEqual([model.get(e.task)]);
          }
          expect(await exists(join(root, PENDING))).toBe(model.size > 0);
        }
      },
    ), { numRuns: 25 });
  });

  // Property 23
  it('does nothing for a missing file and for a file with no entries [R12.21]', async () => {
    for (const root of [await copyOf(STOP), await withPending('empty')]) {
      const s = spy({});
      const r = await recheckPending(stop(root), s.deps);
      expect([r.exit, r.stderr, r.stdout.split('\n').length]).toEqual([0, '', 2]);
      expect(s.calls).toEqual([]);
    }
  });

  // Property 24
  it('rechecks any pending file as the requirement says [R12.22, R12.23, R12.24, R12.25]', async () => {
    const root = await copyOf(STOP);
    await mkdir(join(root, '.wraith'), { recursive: true });
    await fc.assert(fc.asyncProperty(listArb, verdictsArb, async (list, file) => {
      await writeFile(join(root, PENDING), JSON.stringify({ entries: list }));
      const s = spy({ shop: file, bakery: file });
      const r = await recheckPending(stop(root), s.deps);
      const bad = (e: PendingEntry) => e.requirements.filter((id) => file.requirements.find((x) => x.id === id)?.verdict !== 'guarded');
      expect(s.calls.map((c) => c[0])).toEqual([...new Set(list.map((e) => e.spec))]);
      const failing = list.filter((e) => bad(e).length > 0).map((e) => ({ ...e, attempts: e.attempts + 1 }));
      const after = (await exists(join(root, PENDING))) ? await readPending(root) : [];
      expect(after).toEqual(failing);
      const sendable = failing.filter((e) => e.attempts <= 3);
      expect(r.exit).toBe(sendable.length > 0 ? 1 : 0);
      for (const e of failing) {
        const head = `wraith: task ${e.task} of spec ${e.spec} is not proven\n`;
        const said = r.stderr.includes(head);
        expect(said).toBe(e.attempts <= 3);
        expect(r.stdout.includes(`task ${e.task} of spec ${e.spec} is still not proven after three rounds`)).toBe(e.attempts > 3);
      }
      const order = sendable.map((e) => r.stderr.indexOf(`wraith: task ${e.task} of spec ${e.spec} is not proven\n`));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      for (const e of sendable) {
        for (const id of bad(e)) {
          const v = file.requirements.find((x) => x.id === id) as VerdictsFile['requirements'][number];
          expect(r.stderr).toContain(`${id} ${v.verdict}\n`);
          for (const sv of v.survivors) expect(r.stderr).toContain(`${sv.file}:${sv.line}  ${sv.original}  ->  ${sv.mutated}`);
        }
      }
      expect(r.stderr.endsWith(SEND_BACK)).toBe(sendable.length > 0);
      if (failing.length === 0) expect(r.stdout).toContain('every pending task is proven');
    }), { numRuns: 60 });
  });

  // Property 25
  it('exits 1 exactly three times for an entry that keeps failing, then 0 with the entry kept [R12.24, R12.25]', async () => {
    const root = await withPending('one');
    const s = spy({ shop: await demo() });
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await recheckPending(stop(root), s.deps)).exit);
    expect(codes).toEqual([1, 1, 1, 0, 0, 0]);
    expect(await readPending(root)).toEqual([entry('shop', '1.2', ['1.2'], 6)]);
  });

  // Property 26
  it('exits 2 and changes nothing for any bad pending file or failing scan [R12.26, R12.27]', async () => {
    const root = await copyOf(STOP);
    await mkdir(join(root, '.wraith'), { recursive: true });
    const badText = fc.oneof(
      fc.string().filter((t) => { try { const j = JSON.parse(t); return !(j && typeof j === 'object' && Array.isArray(j.entries)); } catch { return true; } }),
      fc.constantFrom('{"entries":[{"spec":"s"}]}', '{"entries":[1]}', '{"entries":"x"}', '[]'),
    );
    await fc.assert(fc.asyncProperty(badText, async (text) => {
      await writeFile(join(root, PENDING), text);
      const s = spy({ shop: await demo() });
      const r = await recheckPending(stop(root), s.deps);
      expect([r.exit, r.stdout, s.calls.length]).toEqual([2, '', 0]);
      expect(r.stderr).toContain('hook-pending.json');
      expect(r.stderr.split('\n').length).toBe(2);
      expect(await readText(root)).toBe(text);
    }), { numRuns: 40 });
    await fc.assert(fc.asyncProperty(listArb, async (list) => {
      const text = JSON.stringify({ entries: list });
      await writeFile(join(root, PENDING), text);
      const r = await recheckPending(stop(root), spy({ shop: new Error('x'), bakery: new Error('x') }).deps);
      expect([r.exit, r.stdout]).toEqual([2, '']);
      expect(await readText(root)).toBe(text);
    }), { numRuns: 20 });
  });

  // Property 16, Stop part
  it('exits 2 only for a bad file or scan, 0 when nothing may be sent back, 1 otherwise [R12.15]', async () => {
    const root = await copyOf(STOP);
    await mkdir(join(root, '.wraith'), { recursive: true });
    await fc.assert(fc.asyncProperty(listArb, verdictsArb, async (list, file) => {
      await writeFile(join(root, PENDING), JSON.stringify({ entries: list }));
      const r = await checkTask(stop(root), spy({ shop: file, bakery: file }).deps);
      const mayReturn = list.some((e) => e.requirements.some((id) => file.requirements.find((x) => x.id === id)?.verdict !== 'guarded') && e.attempts + 1 <= 3);
      expect(r.exit).toBe(mayReturn ? 1 : 0);
    }), { numRuns: 40 });
  });
});

function ioWith(stdin: string) {
  let out = '', err = '';
  const io: IO = { out: { write: (s: string) => { out += s; return true; } }, err: { write: (s: string) => { err += s; return true; } }, env: {}, in: Readable.from([stdin]) };
  return { io, get out() { return out; }, get err() { return err; } };
}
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
const inputText = async (name: string, root: string) =>
  JSON.stringify({ ...JSON.parse(await readFile(join(STOP, 'inputs', `${name}.json`), 'utf8')), cwd: root });

describe('wraith hook on Stop, built binary', () => {
  it('sends the agent back after a failing task, then clears the file once the report is guarded [R12.22, R12.23, R12.24]', async () => {
    const root = await copyOf(STOP);
    const post1 = await run(['hook', '--report', 'report.json'], await inputText('post-haunted', root), root);
    expect(post1.code).toBe(1);
    expect(await readPending(root)).toEqual([entry('shop', '1.2', ['1.2'])]);
    const s1 = await run(['hook', '--report', 'report.json'], await inputText('stop', root), root);
    expect(s1.code).toBe(1);
    expect(s1.out).toBe('');
    expect(s1.err).toBe(HAUNTED_12 + SEND_BACK);
    expect(await readPending(root)).toEqual([entry('shop', '1.2', ['1.2'], 1)]);
    const s2 = await run(['hook', '--report', 'report-fixed.json'], await inputText('stop', root), root);
    expect(s2.code).toBe(0);
    expect(s2.out).toBe('wraith: every pending task is proven, every listed requirement is guarded\n\nID   VERDICT   MUTANTS  TESTS\n1.2  Guarded       3/3  1\n\n1 guarded · 0 haunted · 0 untested\n');
    expect(s2.err).toBe('');
    expect(await exists(join(root, PENDING))).toBe(false);
  });

  it('exits 1 three times and 0 the fourth for a task that keeps failing [R12.24, R12.25]', async () => {
    const root = await copyOf(STOP);
    await run(['hook', '--report', 'report.json'], await inputText('post-haunted', root), root);
    const codes: (number | null)[] = [];
    let last = { out: '', err: '' };
    for (let i = 0; i < 4; i++) {
      const r = await run(['hook', '--report', 'report.json'], await inputText('stop', root), root);
      codes.push(r.code);
      last = r;
    }
    expect(codes).toEqual([1, 1, 1, 0]);
    expect(last).toMatchObject({ err: '', out: 'wraith: task 1.2 of spec shop is still not proven after three rounds, a person must decide\n' });
    expect((await readPending(root))[0]?.attempts).toBe(4);
  });

  it('prints one line and exits 0 when nothing is pending [R12.21]', async () => {
    const root = await copyOf(STOP);
    const r = await run(['hook', '--report', 'report.json'], await inputText('stop', root), root);
    expect([r.code, r.out, r.err]).toEqual([0, 'wraith: nothing checked, nothing is pending\n', '']);
  });

  it('exits 2 for a malformed pending file and prints nothing to stdout [R12.26]', async () => {
    const root = await withPending('malformed');
    const r = await run(['hook', '--report', 'report.json'], await inputText('stop', root), root);
    expect([r.code, r.out]).toEqual([2, '']);
    expect(r.err).toBe(`wraith: pending file ${root}/.wraith/hook-pending.json is not valid JSON\n`);
  });

  it('runs the stub stryker for the re-check without --report, and never with it [R12.22, R12.28]', async () => {
    const root = await withPending('one');
    await stubStryker(root);
    const withStub = await run(['hook'], await inputText('stop', root), root);
    expect(withStub.code).toBe(1);
    expect(withStub.err).toContain('STUB-STRYKER-STDOUT');
    expect(withStub.err).toContain('src/cart.ts:5  count < 10  ->  count <= 10');
    const root2 = await withPending('one');
    await stubStryker(root2);
    const withReport = await run(['hook', '--report', 'report.json'], await inputText('stop', root2), root2);
    expect(withReport.code).toBe(1);
    expect(withReport.err).not.toContain('STUB-STRYKER-STDOUT');
  });

  it('routes Stop through main with the same result [R12.29]', async () => {
    const root = await withPending('one');
    const t = ioWith(await inputText('stop', root));
    expect(await main(['hook', '--report', 'report.json'], t.io)).toBe(1);
    expect(t.err).toBe(HAUNTED_12 + SEND_BACK);
    expect(t.out).toBe('');
  });
});

// Stryker copies the package alone into a sandbox, where the repository folders are absent
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const inRepo = existsSync(join(REPO, 'skeleton', '.kiro', 'hooks'));

describe('library surface and hook files', () => {
  it('exports the pending functions and the re-check [R12.29]', () => {
    for (const name of ['recheckPending', 'readPending', 'writePending', 'recordPending', 'clearPending']) expect(typeof (api as Record<string, unknown>)[name]).toBe('function');
  });

  it('adds no runtime dependency [R12.29]', async () => {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    expect(Object.keys(pkg.dependencies)).toEqual(['typescript']);
  });

  it.skipIf(!inRepo)('ships both hooks, the same text, in the skeleton and in every app [R12.30]', async () => {
    const repo = REPO;
    const apps = (await readdir(join(repo, 'apps'), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    expect(apps).toEqual(['invoice-reminders', 'lantern-night']);
    const paths = ['skeleton', ...apps.map((a) => `apps/${a}`)].map((d) => join(repo, d, '.kiro/hooks/wraith-gate.json'));
    const texts = await Promise.all(paths.map((p) => readFile(p, 'utf8')));
    for (const text of texts) {
      const hooks = JSON.parse(text).hooks;
      expect(hooks.map((h: { name: string }) => h.name)).toEqual(['wraith-gate-on-task', 'wraith-gate-on-stop']);
      expect(hooks[0]).toMatchObject({ trigger: 'PostTaskExec', action: { type: 'command', command: 'npx wraith hook' }, timeout: 900 });
      expect(hooks[1]).toMatchObject({ trigger: 'Stop', action: { type: 'command', command: 'npx wraith hook' }, timeout: 900 });
      expect(text).toBe(texts[0]);
    }
  });
});
