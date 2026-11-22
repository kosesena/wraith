// The scan and gate flows, as library functions: read the inputs, call the pure core, return values.
// The CLI only parses arguments, calls these, prints and sets the exit code (Requirement 9.4).
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parseCitations } from './citations.js';
import { WraithError } from './errors.js';
import { buildVerdictsFile, serializeVerdicts, VERDICTS_PATH, writeVerdictsAtomic } from './output.js';
import { readReport } from './report.js';
import { parseRequirements } from './requirements.js';
import { DEFAULT_REPORT, runStryker } from './stryker.js';
import type { RequirementVerdict, VerdictsFile } from './types.js';
import { computeVerdicts } from './verdicts.js';

const toPosix = (p: string): string => p.replace(/\\/g, '/');

async function readText(path: string, what: string): Promise<string> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    throw new WraithError(`${what} not found: ${path}`);
  }
}

export async function pickSpec(root: string, name?: string, kiro = join(root, '.kiro')): Promise<string> {
  if (name) return name;
  let dirs: string[] = [];
  try {
    dirs = (await readdir(join(kiro, 'specs'), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch {
    throw new WraithError(`no Kiro specs found under ${join(kiro, 'specs')}`);
  }
  if (dirs.length === 1) return dirs[0] as string;
  if (dirs.length === 0) throw new WraithError(`no Kiro specs found under ${join(kiro, 'specs')}`);
  throw new WraithError(`several specs found, choose one with --spec: ${dirs.join(', ')}`);
}

/** every *.test.ts under root, skipping node_modules and dot folders */
export async function findTestFiles(root: string, suffix = '.test.ts'): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.name.endsWith(suffix)) out.push(p);
    }
  };
  await walk(root);
  return out.sort();
}

export interface ScanOptions {
  root: string;
  spec?: string;
  /** the .kiro folder; defaults to <root>/.kiro (a package in a monorepo can point at the repo's) */
  kiro?: string;
  /** folder to search for *.test.ts, relative to root; defaults to the whole root */
  tests?: string;
  report?: string;
  now?: () => Date;
  write?: boolean;
  stryker?: typeof runStryker;
}

export interface ScanResult {
  spec: string;
  file: VerdictsFile;
  text: string;
  written?: string;
}

export async function scan(opts: ScanOptions): Promise<ScanResult> {
  const { root } = opts;
  const kiro = opts.kiro ? join(root, opts.kiro) : join(root, '.kiro');
  const spec = await pickSpec(root, opts.spec, kiro);
  const reqPath = join(kiro, 'specs', spec, 'requirements.md');
  const reqs = parseRequirements(await readText(reqPath, 'requirements file'), reqPath);

  const testPaths = await findTestFiles(opts.tests ? join(root, opts.tests) : root);
  const files = await Promise.all(testPaths.map(async (p) => ({ path: toPosix(relative(root, p)), text: await readFile(p, 'utf8') })));
  const { citations, warnings } = parseCitations(files);

  let reportPath = opts.report ? join(root, opts.report) : '';
  if (!opts.report) reportPath = (await (opts.stryker ?? runStryker)(root)).reportPath;
  const raw = await readText(reportPath, 'mutation report');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new WraithError(`${reportPath}: not valid JSON`);
  }
  const report = readReport(json, reportPath);
  const result = computeVerdicts(reqs, citations, report);
  result.warnings = [...new Set([...warnings, ...result.warnings])].sort();
  const file = buildVerdictsFile(spec, result, (opts.now ?? (() => new Date()))());
  const text = serializeVerdicts(file);
  const written = opts.write === false ? undefined : await writeVerdictsAtomic(root, text);
  return { spec, file, text, written };
}

export interface GateFailure {
  id: string;
  reason: 'haunted' | 'untested' | 'unknown requirement';
  verdict?: RequirementVerdict;
}

export function parseReqList(list: string | undefined): string[] | undefined {
  if (list === undefined) return undefined;
  return [...new Set(list.split(',').map((s) => s.trim().replace(/^R/i, '')).filter(Boolean))];
}

export function judgeGate(file: VerdictsFile, ids?: string[]): GateFailure[] {
  if (file.sample === true) throw new WraithError('verdicts.json holds sample data, which cannot pass a gate; run wraith scan');
  const byId = new Map(file.requirements.map((r) => [r.id, r]));
  const check = ids ?? file.requirements.map((r) => r.id);
  const fails: GateFailure[] = [];
  for (const id of check) {
    const r = byId.get(id);
    if (!r) fails.push({ id, reason: 'unknown requirement' });
    else if (r.verdict !== 'guarded') fails.push({ id, reason: r.verdict, verdict: r });
  }
  return fails;
}

export async function loadVerdicts(root: string): Promise<VerdictsFile> {
  const path = join(root, VERDICTS_PATH);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new WraithError(`${path} not found; run wraith scan first`);
  }
  try {
    const file = JSON.parse(text) as VerdictsFile;
    if (!Array.isArray(file.requirements)) throw new Error('no requirements');
    return file;
  } catch {
    throw new WraithError(`${path} is not a valid verdicts file; run wraith scan first`);
  }
}

export { DEFAULT_REPORT };
