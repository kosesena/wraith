// Requirement 12: the gate on every finished spec task. Reads the hook input, resolves the task's
// requirements, runs scan then gate and composes the text. No printing and no process.exit here.
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WraithError } from './errors.js';
import { judgeGate, scan } from './pipeline.js';
import { compareIds } from './requirements.js';
import { renderSurvivors, renderTable } from './table.js';
import type { RequirementVerdict, VerdictsFile } from './types.js';

export interface HookInput {
  hook_event_name: string;
  cwd: string;
  spec_name: string;
  task_name: string;
  task_success?: boolean;
  session_id?: string;
}

export interface TaskEntry {
  name: string;
  text: string;
  requirements: string[];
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
  for (const key of ['hook_event_name', 'cwd', 'spec_name', 'task_name']) {
    if (typeof o[key] !== 'string') throw new WraithError(`hook input lacks a string "${key}"`);
  }
  const input: HookInput = {
    hook_event_name: o.hook_event_name as string,
    cwd: o.cwd as string,
    spec_name: o.spec_name as string,
    task_name: o.task_name as string,
  };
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

export async function checkTask(input: HookInput, deps: HookDeps = defaultHookDeps, opts: { report?: string } = {}): Promise<HookResult> {
  if (input.hook_event_name !== 'PostTaskExec') return skip(`the event is ${input.hook_event_name}, not PostTaskExec`);
  if (input.task_success === false) return skip(`task ${input.task_name} did not succeed`);

  const specDir = join(input.cwd, '.kiro', 'specs', input.spec_name);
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
    ids = taskRequirements(parseTasks(tasksText), input.task_name);
  } catch (err) {
    return fail(err instanceof Error ? err.message.replace('tasks.md', tasksPath) : String(err));
  }
  if (ids.length === 0) return skip(`task ${input.task_name} lists no requirements`);

  let file: VerdictsFile;
  try {
    file = await deps.scan(input.spec_name, input.cwd, opts.report);
  } catch (err) {
    return fail(`scan failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  let fails;
  try {
    fails = judgeGate(file, ids);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
  if (fails.length === 0) {
    const listed = ids.map((id) => file.requirements.find((r) => r.id === id)).filter((r): r is RequirementVerdict => r !== undefined);
    return {
      exit: 0,
      stdout: `wraith: task ${input.task_name} of spec ${input.spec_name} is proven, every listed requirement is guarded\n\n${renderTable(listed, false)}`,
      stderr: '',
    };
  }
  let text = `wraith: task ${input.task_name} of spec ${input.spec_name} is not proven\n`;
  for (const f of fails) {
    text += `${f.id} ${f.reason}\n`;
    if (f.verdict && f.reason === 'haunted') text += renderSurvivors(f.verdict, false).map((l) => `${l}\n`).join('');
  }
  return { exit: 1, stdout: '', stderr: text };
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
