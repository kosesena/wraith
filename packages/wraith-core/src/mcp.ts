// Requirement 13: WRAITH as a Model Context Protocol server (JSON-RPC 2.0, one message per line).
// Written by hand so package.json gains no dependency. Nothing here prints: serve() writes only
// protocol lines to the output it is given, and diagnostics go through ctx.log.
import { readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { judgeGate, loadVerdicts, parseReqList, scan } from './pipeline.js';
import type { ScanOptions, ScanResult } from './pipeline.js';

export interface McpContext {
  version: string;
  scan(opts: ScanOptions): Promise<ScanResult>;
  /** diagnostic text; the CLI points it at stderr */
  log(text: string): void;
}

export function packageVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  return pkg.version;
}

export function defaultContext(): McpContext {
  return { version: packageVersion(), scan, log: (t) => { process.stderr.write(t.endsWith('\n') ? t : `${t}\n`); } };
}

interface ToolDef {
  name: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, { type: 'string'; description?: string }>; required: string[] };
}

export const TOOLS: ToolDef[] = [
  {
    name: 'wraith_scan',
    description: 'Run the WRAITH scan for a project: plant bugs, run the tests that cite each requirement, write .wraith/verdicts.json. Returns the tally and one line per requirement.',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: 'project folder' },
        spec: { type: 'string', description: 'spec name, when the project has several' },
        report: { type: 'string', description: 'existing Stryker JSON report, relative to root; skips running Stryker' },
      },
      required: ['root'],
    },
  },
  {
    name: 'wraith_gate',
    description: 'Check .wraith/verdicts.json: passes only when the listed requirements (or all) are guarded.',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: 'project folder' },
        req: { type: 'string', description: 'requirement IDs separated by commas' },
      },
      required: ['root'],
    },
  },
  {
    name: 'wraith_survivors',
    description: 'List the surviving bugs of one requirement from .wraith/verdicts.json.',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: 'project folder' },
        req: { type: 'string', description: 'requirement ID' },
      },
      required: ['root', 'req'],
    },
  },
];

interface ToolResult {
  content: { type: 'text'; text: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}

const ok = (text: string, structuredContent?: unknown): ToolResult => ({ content: [{ type: 'text', text }], ...(structuredContent === undefined ? {} : { structuredContent }) });
const toolError = (text: string): ToolResult => ({ content: [{ type: 'text', text: text || 'tool failed' }], isError: true });

/** the hand check of arguments against the declared schema (13.11) */
function checkArgs(def: ToolDef, args: unknown): Record<string, string> {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) throw new Error('arguments must be an object');
  const a = args as Record<string, unknown>;
  for (const key of def.inputSchema.required) {
    if (a[key] === undefined) throw new Error(`missing argument "${key}"`);
  }
  const out: Record<string, string> = {};
  for (const key of Object.keys(def.inputSchema.properties)) {
    const v = a[key];
    if (v === undefined) continue;
    if (typeof v !== 'string') throw new Error(`argument "${key}" must be a string`);
    out[key] = v;
  }
  return out;
}

async function checkRoot(root: string): Promise<string> {
  if (root.trim() === '') throw new Error('root is not a directory: (empty)');
  const abs = resolve(root);
  let isDir = false;
  try {
    isDir = (await stat(abs)).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) throw new Error(`root is not a directory: ${root}`);
  return abs;
}

async function runTool(name: string, a: Record<string, string>, ctx: McpContext): Promise<ToolResult> {
  const root = await checkRoot(a.root as string);
  if (name === 'wraith_scan') {
    const res = await ctx.scan({ root, spec: a.spec, report: a.report });
    for (const w of res.file.warnings ?? []) ctx.log(`warning: ${w}`);
    const reqs = res.file.requirements;
    const count = (v: string) => reqs.filter((r) => r.verdict === v).length;
    const lines = [`Guarded: ${count('guarded')}, Haunted: ${count('haunted')}, Untested: ${count('untested')}`];
    for (const r of reqs) lines.push(`${r.id} ${r.verdict} ${r.mutants.killed}/${r.mutants.total}`);
    return ok(lines.join('\n'));
  }
  const file = await loadVerdicts(root);
  if (name === 'wraith_gate') {
    const fails = judgeGate(file, parseReqList(a.req));
    const blocking = fails.map((f) => ({ id: f.id, verdict: f.reason === 'unknown requirement' ? 'unknown' : f.reason }));
    const text = blocking.length === 0 ? 'gate passed' : `gate blocked by ${blocking.map((b) => `${b.id} (${b.verdict})`).join(', ')}`;
    return ok(text, { passed: blocking.length === 0, blocking });
  }
  // wraith_survivors
  if (file.sample === true) throw new Error('verdicts.json holds sample data, which proves nothing; run wraith scan');
  const id = (parseReqList(a.req) ?? [])[0];
  const r = file.requirements.find((x) => x.id === id);
  if (!r) throw new Error(`requirement ${a.req} is not in verdicts.json`);
  const survivors = r.survivors.map((s) => ({ file: s.file, line: s.line, original: s.original, mutated: s.mutated, tests: s.tests }));
  const text = survivors.length === 0 ? 'no survivors' : survivors.map((s) => `${s.file}:${s.line} ${s.original} -> ${s.mutated} [${s.tests.join(', ')}]`).join('\n');
  return ok(text, { survivors });
}

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

type Id = string | number | null;
const reply = (id: Id, result: unknown): string => JSON.stringify({ jsonrpc: '2.0', id, result });
const rpcError = (id: Id, code: number, message: string): string => JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } });

/** one line in, at most one line out; undefined means no response (a notification) */
export async function handleMessage(line: string, ctx: McpContext): Promise<string | undefined> {
  let msg: unknown;
  try {
    msg = JSON.parse(line);
  } catch {
    return rpcError(null, -32700, 'parse error');
  }
  if (typeof msg !== 'object' || msg === null || Array.isArray(msg)) return rpcError(null, -32600, 'invalid request');
  const m = msg as { id?: unknown; method?: unknown; params?: unknown };
  if (m.id === undefined) return undefined;
  if (typeof m.id !== 'string' && typeof m.id !== 'number' && m.id !== null) return rpcError(null, -32600, 'invalid request id');
  const id = m.id;
  if (typeof m.method !== 'string') return rpcError(id, -32600, 'invalid request');
  const params = typeof m.params === 'object' && m.params !== null && !Array.isArray(m.params) ? (m.params as Record<string, unknown>) : {};

  if (m.method === 'initialize') {
    const asked = params.protocolVersion;
    const protocolVersion = typeof asked === 'string' && PROTOCOLS.includes(asked) ? asked : (PROTOCOLS[0] as string);
    return reply(id, { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'wraith', version: ctx.version } });
  }
  if (m.method === 'tools/list') return reply(id, { tools: TOOLS });
  if (m.method === 'tools/call') {
    const def = typeof params.name === 'string' ? TOOLS.find((t) => t.name === params.name) : undefined;
    if (!def) return rpcError(id, -32602, `unknown tool: ${String(params.name)}`);
    try {
      return reply(id, await runTool(def.name, checkArgs(def, params.arguments ?? {}), ctx));
    } catch (err) {
      return reply(id, toolError(err instanceof Error ? err.message : String(err)));
    }
  }
  return rpcError(id, -32601, `method not found: ${m.method}`);
}

/** read lines until the input ends, answer each in order; blank lines are skipped */
export async function serve(input: Readable, output: Writable, ctx: McpContext): Promise<void> {
  const rl = createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    if (line.trim() === '') continue;
    const out = await handleMessage(line, ctx);
    if (out !== undefined) await new Promise<void>((done) => { output.write(`${out}\n`, () => done()); });
  }
}
