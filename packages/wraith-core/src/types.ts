// Data models shared by every stage of the pipeline (design.md, "Data models").

export type Verdict = 'guarded' | 'haunted' | 'untested';

export interface Requirement {
  id: string;
  title: string;
}

export interface TestCitation {
  /** test file path, relative to the project root, forward slashes */
  file: string;
  /** describe titles and the test title joined by single spaces, as Stryker reports it */
  fullName: string;
  /** cited requirement IDs, de-duplicated, numeric order */
  ids: string[];
}

export interface CitationResult {
  citations: TestCitation[];
  warnings: string[];
}

export type MutantStatus =
  | 'Killed'
  | 'Survived'
  | 'NoCoverage'
  | 'Timeout'
  | 'CompileError'
  | 'RuntimeError'
  | 'Ignored'
  | 'Pending';

export interface Position {
  line: number;
  column: number;
}

export interface Mutant {
  id: string;
  file: string;
  mutator: string;
  status: MutantStatus;
  replacement: string;
  original: string;
  start: Position;
  end: Position;
  coveredBy: string[];
  killedBy: string[];
}

export interface ReportTest {
  name: string;
  file: string;
  failed: boolean;
}

export interface MutationReport {
  mutants: Mutant[];
  tests: Map<string, ReportTest>;
}

export interface Survivor {
  file: string;
  line: number;
  original: string;
  mutated: string;
  tests: string[];
}

export interface RequirementVerdict {
  id: string;
  title: string;
  verdict: Verdict;
  tests: string[];
  mutants: { total: number; killed: number };
  survivors: Survivor[];
}

export interface VerdictResult {
  requirements: RequirementVerdict[];
  warnings: string[];
}

export interface VerdictsFile {
  spec: string;
  generatedAt: string;
  sample?: boolean;
  requirements: RequirementVerdict[];
  warnings?: string[];
}
