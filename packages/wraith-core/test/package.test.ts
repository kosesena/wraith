import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import * as api from '../src/index.js';
import { computeVerdicts } from '../src/verdicts.js';
import { parseCitations } from '../src/citations.js';
import { findTestFiles } from '../src/pipeline.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

describe('library and package', () => {
  it('exports the pipeline functions [R9.1]', () => {
    for (const name of ['parseRequirements', 'parseCitations', 'readReport', 'computeVerdicts', 'buildVerdictsFile']) {
      expect(typeof (api as Record<string, unknown>)[name]).toBe('function');
    }
  });

  it('keeps computeVerdicts pure: no I/O, clock or randomness imported or used [R9.2, R4.9]', () => {
    const text = src('verdicts.ts');
    expect(text).not.toMatch(/from 'node:|Date\.now|new Date|Math\.random|fetch\(/);
  });

  it('publishes a wraith bin for Node 22 or later [R9.3]', () => {
    expect(pkg.bin).toEqual({ wraith: 'dist/cli.js' });
    expect(pkg.engines.node).toBe('>=22');
  });

  it('keeps verdict logic out of the CLI [R9.4]', () => {
    const text = src('cli.ts');
    expect(text).not.toContain('./verdicts.js');
    expect(text).not.toMatch(/coveredBy|killedBy/);
  });

  it('has no runtime dependency on Stryker or vitest [R9.5]', () => {
    expect(Object.keys(pkg.dependencies)).toEqual(['typescript']);
    expect(Object.keys(pkg.devDependencies)).toContain('@stryker-mutator/core');
  });
});

describe('self-verification', () => {
  const testDir = new URL('./', import.meta.url);
  const files = readdirSync(testDir).filter((f) => f.endsWith('.test.ts')).map((f) => ({ path: f, text: readFileSync(new URL(f, testDir), 'utf8') }));

  it('names every wraith-core test with [R..] citations or [infra] [R10.1]', () => {
    const { citations, warnings } = parseCitations(files);
    expect(warnings).toEqual([]);
    const bare = citations.filter((c) => c.ids.length === 0 && !c.fullName.includes('[infra]')).map((c) => c.fullName);
    expect(bare).toEqual([]);
  });

  it('ships a Stryker config with perTest coverage and the json reporter [R10.2]', () => {
    const cfg = JSON.parse(readFileSync(new URL('../stryker.config.json', import.meta.url), 'utf8'));
    expect(cfg.coverageAnalysis).toBe('perTest');
    expect(cfg.reporters).toContain('json');
  });

  it('includes a hand-written fixture with one verdict of each kind [R10.4]', () => {
    const expected = JSON.parse(readFileSync(new URL('./fixtures/demo/expected-verdicts.json', import.meta.url), 'utf8'));
    expect(expected.requirements.map((r: { verdict: string }) => r.verdict)).toEqual(['guarded', 'haunted', 'untested']);
    expect(typeof computeVerdicts).toBe('function');
  });

  it('finds *.test.ts files and skips node_modules and dot folders [R2.7]', async () => {
    const root = new URL('./fixtures/demo/', import.meta.url).pathname;
    const found = (await findTestFiles(root)).map((p) => p.slice(root.length));
    expect(found).toEqual(['test/cart.test.ts']);
    const all = (await findTestFiles(new URL('../', import.meta.url).pathname)).filter((p) => p.includes('node_modules'));
    expect(all).toEqual([]);
  });
});
