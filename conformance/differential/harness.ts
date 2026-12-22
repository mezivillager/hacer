/** HACER's engine beside the reference simulator on one `.tst`. Dev-only: nothing under src/ imports it. */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { runCli } from '@/cli/runCli'
import { testChip, type PartSource, type TestReport } from '@/core/testing/testChip'

export interface Disagreement {
  script: string
  line: number
  expected: string
  actual: string
}

/** One script's case: the official `<script>.tst` / `.cmp`, and the HDL under test of the chip that `.tst` loads. */
export interface Vector {
  script: string
  chip: string
  hdl: string
  tst: string
  cmp: string
  /** The user chips `hdl` is built from, chip name to HDL. */
  parts?: Readonly<Record<string, string>>
}

/** HACER's grading of a vector: what `hacer test` and the MCP `hacer_hdl` tool report. */
export type Grader = typeof testChip

export type HacerGrade =
  | { status: 'pass' }
  | { status: 'fail'; failure: NonNullable<TestReport['failure']> }
  | { status: 'error'; error: string }

/** The reference passes a vector when its `.out` is the `.cmp`. */
export type ReferenceGrade = 'pass' | 'fail'

/** A divergence a decision records, keyed by the script and the HDL under test, with the result HACER gives on it. */
export interface GradingException {
  script: string
  hdl: string
  hacer: HacerGrade['status']
  decisions: readonly string[]
}

export const GRADING_EXCEPTIONS: readonly GradingException[] = [
  {
    script: 'HalfAdder',
    hdl: 'CHIP HalfAdder { IN a, b; OUT sum, carry; BUILTIN; }',
    hacer: 'error',
    decisions: ['R771', 'ADR-0020 §1.11 rule 4'],
  },
]

export const exceptionFor = ({ script, hdl }: Pick<Vector, 'script' | 'hdl'>): GradingException | undefined =>
  GRADING_EXCEPTIONS.find((exception) => exception.script === script && exception.hdl === hdl)

/** A script's verdict: two scripts over one chip, as `ALU.tst` and `ALU-basic.tst`, get one each. */
export type Verdict =
  | { script: string; status: 'agree' }
  | { script: string; status: 'disagree'; disagreements: Disagreement[] }
  | { script: string; status: 'rejected' }
  | { script: string; status: 'error'; engine: 'hacer' | 'reference'; error: string }
  | { script: string; chip: string; status: 'misgraded'; hacer: HacerGrade; reference: ReferenceGrade }
  | { script: string; chip: string; status: 'excepted'; hacer: HacerGrade; reference: ReferenceGrade; decisions: readonly string[] }

/** An engine's `.out`, or why it wrote none. */
export type Out = { out: string } | { error: string }

export interface ReferenceSimulator {
  run(hdl: string, tst: string, parts?: Vector['parts']): Promise<Out>
}

const MISSING = '(no line)'

const lines = (text: string): string[] => (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n')

/** Every line where HACER's `.out` (actual) differs from the reference's (expected), numbered from 1. */
export function compareOutputs(script: string, expected: string, actual: string): Disagreement[] {
  const want = lines(expected)
  const got = lines(actual)
  return Array.from({ length: Math.max(want.length, got.length) }, (_, i) => ({
    script,
    line: i + 1,
    expected: want[i] ?? MISSING,
    actual: got[i] ?? MISSING,
  })).filter(({ expected: line, actual: other }) => line !== other)
}

export const formatDisagreement = ({ script, line, expected, actual }: Disagreement): string =>
  `${script} line ${line}: expected ${expected}, actual ${actual}`

function describeGrades(hacer: HacerGrade, reference: ReferenceGrade): string {
  const side = `the reference ${reference === 'pass' ? 'passes' : 'fails'}; HACER`
  switch (hacer.status) {
    case 'pass':
      return `${side} passes`
    case 'fail': {
      const { row, column, expected, actual } = hacer.failure
      return `${side} fails at row ${row} on ${column}: expected ${expected}, actual ${actual}`
    }
    case 'error':
      return `${side} errors: ${hacer.error}`
  }
}

export function describeVerdict(verdict: Verdict): string {
  switch (verdict.status) {
    case 'agree':
      return `AGREE ${verdict.script}`
    case 'rejected':
      return `REJECTED ${verdict.script}: the reference's .out is not the official .cmp, so agreement proves nothing`
    case 'error':
      return `ERROR ${verdict.script}: ${verdict.engine} wrote no .out: ${verdict.error}`
    case 'disagree':
      return ['DISAGREE', ...verdict.disagreements.map(formatDisagreement)].join('\n')
    case 'misgraded':
      return `MISGRADED ${verdict.script}.tst on ${verdict.chip}.hdl: ${describeGrades(verdict.hacer, verdict.reference)}`
    case 'excepted':
      return `EXCEPTED ${verdict.script}.tst on ${verdict.chip}.hdl (${verdict.decisions.join(', ')}): ${describeGrades(verdict.hacer, verdict.reference)}`
  }
}

/** A vector's part files by name, a `Map` so that a part may be called `constructor`. */
const partFiles = (parts: Vector['parts'] = {}): Map<string, string> => new Map(Object.entries(parts).map(([part, hdl]) => [`${part}.hdl`, hdl]))

/** Reads `files` as Node reads a directory holding only them. */
const readerOf = (files: ReadonlyMap<string, string>) => (file: string): string => {
  const source = files.get(file)
  if (source === undefined) throw Object.assign(new Error(`${file}: not part of this vector`), { code: 'ENOENT' })
  return source
}

/** What `hacer run-tst <chip>.hdl <script>.tst` prints: the shipped command's own `runCli`, reading the vector from memory. */
function hacerOut({ script, chip, hdl, tst, parts }: Vector): Out {
  const read = readerOf(new Map([...partFiles(parts), [`${chip}.hdl`, hdl], [`${script}.tst`, tst]]))
  const { exitCode, stdout, stderr } = runCli(['run-tst', `${chip}.hdl`, `${script}.tst`], read)
  return exitCode === 0 ? { out: stdout } : { error: stderr.trim() }
}

export function hacerGrade(grade: Grader, { script, chip, hdl, tst, cmp, parts }: Vector): HacerGrade {
  const files = partFiles(parts)
  const partSource: PartSource = (part) => {
    const file = `${part}.hdl`
    const source = files.get(file)
    return source === undefined ? null : { path: file, source }
  }
  const report = grade({ path: `${chip}.hdl`, source: hdl }, { path: `${script}.tst`, source: tst }, { path: `${script}.cmp`, source: cmp }, partSource)
  if (report.status === 'pass') return { status: 'pass' }
  if (report.status === 'fail' && report.failure !== null) return { status: 'fail', failure: report.failure }
  return { status: 'error', error: report.error ?? 'the test did not pass' }
}

/**
 * Both engines on one vector. A pass needs the same `.out` line for line, the reference accepting it as the `.cmp`,
 * and HACER's grading agreeing with the reference's, unless an exception records that divergence.
 */
export async function differential(reference: ReferenceSimulator, vector: Vector, grade: Grader = testChip): Promise<Verdict> {
  const { script } = vector
  const expected = await reference.run(vector.hdl, vector.tst, vector.parts)
  if ('error' in expected) return { script, status: 'error', engine: 'reference', error: expected.error }
  const actual = hacerOut(vector)
  if ('error' in actual) return { script, status: 'error', engine: 'hacer', error: actual.error }
  const disagreements = compareOutputs(script, expected.out, actual.out)
  if (disagreements.length > 0) return { script, status: 'disagree', disagreements }
  const referenceGrade: ReferenceGrade = expected.out.trim() === vector.cmp.trim() ? 'pass' : 'fail'
  const hacer = hacerGrade(grade, vector)
  if ((hacer.status === 'pass') === (referenceGrade === 'pass')) return referenceGrade === 'pass' ? { script, status: 'agree' } : { script, status: 'rejected' }
  const misgraded = { script, chip: vector.chip, hacer, reference: referenceGrade }
  const exception = exceptionFor(vector)
  return exception?.hacer === hacer.status ? { ...misgraded, status: 'excepted', decisions: exception.decisions } : { ...misgraded, status: 'misgraded' }
}

/** jiffies' `Result`, the shape every reference call returns. */
type Result<T> = { ok: T } | { err: { message: string } }

interface ReferenceTest {
  with(chip: unknown): ReferenceTest
  run(): Promise<void>
  log(): string
}

interface ReferenceModules {
  builder: { parse(hdl: string, dir: string, name: undefined, fs: { readFile(file: string): Promise<string> }): Promise<Result<unknown>> }
  tst: { TST: { parse(tst: string): Result<unknown> } }
  chiptst: { ChipTest: { from(tst: unknown): Result<ReferenceTest> } }
}

/** The built reference under `dir`: its HDL builder and its `ChipTest`, driven the way web-ide's own runner drives them. */
export async function loadReference(dir: string): Promise<ReferenceSimulator> {
  const load = async <T>(file: string): Promise<T> => (await import(pathToFileURL(path.join(dir, 'simulator/build', file)).href)) as T
  const builder = await load<ReferenceModules['builder']>('chip/builder.js')
  const { TST } = await load<ReferenceModules['tst']>('languages/tst.js')
  const { ChipTest } = await load<ReferenceModules['chiptst']>('test/chiptst.js')
  return {
    async run(hdl, tst, parts) {
      const read = readerOf(partFiles(parts))
      const chip = await builder.parse(hdl, '.', undefined, { readFile: async (file) => read(path.basename(file)) })
      if ('err' in chip) return { error: chip.err.message }
      const script = TST.parse(tst)
      if ('err' in script) return { error: script.err.message }
      const test = ChipTest.from(script.ok)
      if ('err' in test) return { error: test.err.message }
      const run = test.ok.with(chip.ok)
      await run.run()
      return { out: run.log() }
    },
  }
}
