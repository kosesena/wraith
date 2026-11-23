// Requirement 12: the gate on every finished spec task. Reads the hook input, resolves the task's
// requirements, runs scan then gate and composes the text. No printing and no process.exit here.
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WraithError } from './errors.js';
import { judgeGate, scan } from './pipeline.js';
import { compareIds } from './requirements.js';
import { renderSurvivors, renderTable } from './table.js';
import type { RequirementVerdict, VerdictsFile } from './types.js';

export interface HookInput {
  hook_event_name: string;
  cwd: string;
  /** absent for a Stop event */
  spec_name?: string;
  /** absent for a Stop event */
  task_name?: string;
  task_success?: boolean;
  session_id?: string;
}

export interface TaskEntry {
  name: string;
  text: string;
  requirements: string[];
}

/** one task that failed its PostTaskExec check and waits for the Stop re-check (Requirement 12.17) */
export interface PendingEntry {
  spec: string;
  task: string;
  requirements: string[];
  attempts: number;
}

export interface HookDeps {
  scan(spec: string, root: string, report?: string): Promise<VerdictsFile>;
}

export interface HookResult {
  exit: 0 | 1 | 2;
  stdout: string;
  stderr: string;
}

export const defaultHookDeps: HookDeps = {
  scan: async (spec, root, report) => (await scan({ root, spec, report })).file,
};

const oneLine = (s: string): string => (s.split('\n').find((l) => l.trim() !== '') ?? s).trim();

export function parseHookInput(stdin: string): HookInput {
  if (stdin.trim() === '') throw new WraithError('hook input is empty');
  let json: unknown;
  try {
    json = JSON.parse(stdin);
  } catch {
    throw new WraithError('hook input is not valid JSON');
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new WraithError('hook input is not a JSON object');
  const o = json as Record<string, unknown>;
  const stop = o.hook_event_name === 'Stop';
  for (const key of stop ? ['hook_event_name', 'cwd'] : ['hook_event_name', 'cwd', 'spec_name', 'task_name']) {
    if (typeof o[key] !== 'string') throw new WraithError(`hook input lacks a string "${key}"`);
  }
  const input: HookInput = { hook_event_name: o.hook_event_name as string, cwd: o.cwd as string };
  if (typeof o.spec_name === 'string') input.spec_name = o.spec_name;
  if (typeof o.task_name === 'string') input.task_name = o.task_name;
  if (typeof o.task_success === 'boolean') input.task_success = o.task_success;
  if (typeof o.session_id === 'string') input.session_id = o.session_id;
  return input;
}

const TASK_LINE = /^\s*- \[[ xX]\] (\d+(?:\.\d+)*)\.?\s+(.*)$/;
const REQ_LINE = /^\s*(?:[-*]\s+)?_Requirements:\s*(.+?)_\s*$/;

/** task entries in document order; a task's IDs come from the first requirement line before the next task line */
export function parseTasks(markdown: string): TaskEntry[] {
  const entries: TaskEntry[] = [];
  let current: TaskEntry | undefined;
  let seen = false;
  for (const line of markdown.split(/\r?\n/)) {
    const t = TASK_LINE.exec(line);
    if (t) {
      current = { name: t[1] as string, text: (t[2] as string).trim(), requirements: [] };
      entries.push(current);
      seen = false;
      continue;
    }
    if (!current || seen) continue;
    const r = REQ_LINE.exec(line);
    if (r) {
      seen = true;
      current.requirements = (r[1] as string).split(',').map((s) => s.trim()).filter((s) => /^\d+\.\d+$/.test(s));
    }
  }
  return entries;
}

/** the task's requirement IDs: de-duplicated, numeric order. A whole number N covers N and every N.x */
export function taskRequirements(tasks: TaskEntry[], name: string): string[] {
  const whole = !name.includes('.');
  const hits = tasks.filter((t) => t.name === name || (whole && t.name.startsWith(`${name}.`)));
  if (hits.length === 0) throw new WraithError(`task ${name} not found in tasks.md`);
  return [...new Set(hits.flatMap((t) => t.requirements))].sort(compareIds);
}

const fail = (reason: string): HookResult => ({ exit: 2, stdout: '', stderr: `wraith: ${oneLine(reason)}\n` });
const skip = (reason: string): HookResult => ({ exit: 0, stdout: `wraith: nothing checked, ${reason}\n`, stderr: '' });

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const PENDING_REL = join('.wraith', 'hook-pending.json');
export const pendingPath = (cwd: string): string => join(cwd, PENDING_REL);
const MAX_ROUNDS = 3;

/** the entries of <cwd>/.wraith/hook-pending.json; a missing file gives []. Throws WraithError naming the file otherwise (12.26) */
export async function readPending(cwd: string): Promise<PendingEntry[]> {
  const path = pendingPath(cwd);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new WraithError(`pending file ${path} cannot be read`);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new WraithError(`pending file ${path} is not valid JSON`);
  }
  const entries = typeof json === 'object' && json !== null ? (json as Record<string, unknown>).entries : undefined;
  if (!Array.isArray(entries)) throw new WraithError(`pending file ${path} has no entries array`);
  const out: PendingEntry[] = [];
  for (const e of entries as unknown[]) {
    const o = typeof e === 'object' && e !== null ? (e as Record<string, unknown>) : {};
    const ok =
      typeof o.spec === 'string' &&
      typeof o.task === 'string' &&
      Array.isArray(o.requirements) &&
      o.requirements.every((r) => typeof r === 'string') &&
      typeof o.attempts === 'number' &&
      Number.isInteger(o.attempts) &&
      o.attempts >= 0;
    if (!ok) throw new WraithError(`pending file ${path} holds an entry without spec, task, requirements and attempts`);
    out.push({ spec: o.spec as string, task: o.task as string, requirements: [...(o.requirements as string[])], attempts: o.attempts as number });
  }
  return out;
}

/** write the entries atomically (temp file, then rename); an empty list deletes the file (12.19) */
export async function writePending(cwd: string, entries: PendingEntry[]): Promise<void> {
  const path = pendingPath(cwd);
  if (entries.length === 0) {
    await rm(path, { force: true });
    return;
  }
  await mkdir(join(cwd, '.wraith'), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify({ entries }, null, 2)}\n`);
  await rename(tmp, path);
}

/** a new list: the task's entry replaced in place with attempts 0, or appended (12.17, 12.18) */
export function recordPending(entries: PendingEntry[], spec: string, task: string, requirements: string[]): PendingEntry[] {
  const entry: PendingEntry = { spec, task, requirements: [...requirements], attempts: 0 };
  const at = entries.findIndex((e) => e.spec === spec && e.task === task);
  if (at === -1) return [...entries, entry];
  return entries.map((e, i) => (i === at ? entry : e));
}

/** a new list without the task's entry (12.19) */
export function clearPending(entries: PendingEntry[], spec: string, task: string): PendingEntry[] {
  return entries.filter((e) => !(e.spec === spec && e.task === task));
}

/** the text 12.12 requires for a task that is not proven */
function failureText(task: string, spec: string, fails: ReturnType<typeof judgeGate>): string {
  let text = `wraith: task ${task} of spec ${spec} is not proven\n`;
  for (const f of fails) {
    text += `${f.id} ${f.reason}\n`;
    if (f.verdict && f.reason === 'haunted') text += renderSurvivors(f.verdict, false).map((l) => `${l}\n`).join('');
  }
  return text;
}

export async function checkTask(input: HookInput, deps: HookDeps = defaultHookDeps, opts: { report?: string } = {}): Promise<HookResult> {
  if (input.hook_event_name === 'Stop') return recheckPending(input, deps, opts);
  if (input.hook_event_name !== 'PostTaskExec') return skip(`the event is ${input.hook_event_name}, not PostTaskExec`);
  const { spec_name: spec, task_name: task } = input;
  if (spec === undefined || task === undefined) return fail('hook input lacks a spec_name or task_name');
  if (input.task_success === false) return skip(`task ${task} did not succeed`);

  const specDir = join(input.cwd, '.kiro', 'specs', spec);
  const tasksPath = join(specDir, 'tasks.md');
  const reqPath = join(specDir, 'requirements.md');
  let tasksText: string;
  try {
    tasksText = await readFile(tasksPath, 'utf8');
  } catch {
    return fail(`tasks file not found: ${tasksPath}`);
  }
  if (!(await exists(reqPath))) return fail(`requirements file not found: ${reqPath}`);

  let ids: string[];
  try {
    ids = taskRequirements(parseTasks(tasksText), task);
  } catch (err) {
    return fail(err instanceof Error ? err.message.replace('tasks.md', tasksPath) : String(err));
  }
  if (ids.length === 0) return skip(`task ${task} lists no requirements`);

  let file: VerdictsFile;
  try {
    file = await deps.scan(spec, input.cwd, opts.report);
  } catch (err) {
    return fail(`scan failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  let fails;
  try {
    fails = judgeGate(file, ids);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  // 12.17 to 12.19, 12.31: record the failure or clear the entry, after the verdict
  let result: HookResult;
  let update: (entries: PendingEntry[]) => PendingEntry[];
  if (fails.length === 0) {
    const listed = ids.map((id) => file.requirements.find((r) => r.id === id)).filter((r): r is RequirementVerdict => r !== undefined);
    result = {
      exit: 0,
      stdout: `wraith: task ${task} of spec ${spec} is proven, every listed requirement is guarded\n\n${renderTable(listed, false)}`,
      stderr: '',
    };
    update = (entries) => clearPending(entries, spec, task);
  } else {
    result = { exit: 1, stdout: '', stderr: failureText(task, spec, fails) };
    update = (entries) => recordPending(entries, spec, task, ids);
  }
  try {
    const before = await readPending(input.cwd);
    const after = update(before);
    // a pass with nothing to remove must not create or touch the file
    if (fails.length > 0 || after.length !== before.length) await writePending(input.cwd, after);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
  return result;
}

/** the Stop event (12.21 to 12.27): re-check every pending task, send the agent back while it may be */
export async function recheckPending(input: HookInput, deps: HookDeps = defaultHookDeps, opts: { report?: string } = {}): Promise<HookResult> {
  let pending: PendingEntry[];
  try {
    pending = await readPending(input.cwd);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
  if (pending.length === 0) return { exit: 0, stdout: 'wraith: nothing checked, nothing is pending\n', stderr: '' };

  const files = new Map<string, VerdictsFile>();
  for (const spec of new Set(pending.map((e) => e.spec))) {
    try {
      files.set(spec, await deps.scan(spec, input.cwd, opts.report));
    } catch (err) {
      return fail(`scan failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const kept: PendingEntry[] = [];
  const passed: RequirementVerdict[] = [];
  let stderr = '';
  let stdout = '';
  let sendBack = false;
  for (const entry of pending) {
    const file = files.get(entry.spec) as VerdictsFile;
    let fails;
    try {
      fails = judgeGate(file, entry.requirements);
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
    if (fails.length === 0) {
      for (const id of entry.requirements) {
        const v = file.requirements.find((r) => r.id === id);
        if (v && !passed.includes(v)) passed.push(v);
      }
      continue;
    }
    const attempts = entry.attempts + 1;
    kept.push({ ...entry, attempts });
    if (attempts > MAX_ROUNDS) {
      stdout += `wraith: task ${entry.task} of spec ${entry.spec} is still not proven after three rounds, a person must decide\n`;
    } else {
      sendBack = true;
      stderr += failureText(entry.task, entry.spec, fails);
    }
  }

  try {
    await writePending(input.cwd, kept);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
  if (kept.length === 0) {
    return { exit: 0, stdout: `wraith: every pending task is proven, every listed requirement is guarded\n\n${renderTable(passed, false)}`, stderr: '' };
  }
  if (!sendBack) return { exit: 0, stdout, stderr: '' };
  return { exit: 1, stdout, stderr: `${stderr}wraith: strengthen the tests for the requirements above, then stop again\n` };
}

/** parse then check: every failure becomes an exit-2 result */
export async function runHook(stdin: string, deps: HookDeps = defaultHookDeps, opts: { report?: string } = {}): Promise<HookResult> {
  let input: HookInput;
  try {
    input = parseHookInput(stdin);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
  return checkTask(input, deps, opts);
}
