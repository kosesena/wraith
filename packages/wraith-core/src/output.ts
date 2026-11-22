// Requirement 6: the verdicts.json the mansion viewer reads.
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RequirementVerdict, VerdictResult, VerdictsFile } from './types.js';

export function buildVerdictsFile(spec: string, result: VerdictResult, now: Date): VerdictsFile {
  const file: VerdictsFile = { spec, generatedAt: now.toISOString(), requirements: result.requirements };
  if (result.warnings.length) file.warnings = result.warnings;
  return file;
}

// stable key order, whatever order the objects were built in
function ordered(r: RequirementVerdict): RequirementVerdict {
  return {
    id: r.id,
    title: r.title,
    verdict: r.verdict,
    tests: r.tests,
    mutants: { total: r.mutants.total, killed: r.mutants.killed },
    survivors: r.survivors.map((s) => ({ file: s.file, line: s.line, original: s.original, mutated: s.mutated, tests: s.tests })),
  };
}

export function serializeVerdicts(file: VerdictsFile): string {
  const out: Record<string, unknown> = { spec: file.spec, generatedAt: file.generatedAt, requirements: file.requirements.map(ordered) };
  if (file.warnings && file.warnings.length) out.warnings = file.warnings;
  return `${JSON.stringify(out, null, 2)}\n`;
}

export const VERDICTS_PATH = join('.wraith', 'verdicts.json');

/** write to a temp file beside the target, then rename: a failed run never leaves half a file */
export async function writeVerdictsAtomic(root: string, text: string): Promise<string> {
  const dir = join(root, '.wraith');
  await mkdir(dir, { recursive: true });
  const target = join(root, VERDICTS_PATH);
  const tmp = join(dir, `.verdicts.${process.pid}.tmp`);
  try {
    // Stryker disable next-line StringLiteral: Node reads an empty encoding as utf8, so the mutant is equivalent
    await writeFile(tmp, text, 'utf8');
    await rename(tmp, target);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
  return target;
}
