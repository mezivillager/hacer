import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { runCli } from '@/cli/runCli'
import { project1DependencyOrder, project1HdlSources, project2HdlSources } from '@/core'
import { testChip, type TestReport } from '@/core/testing/testChip'
import { userPartsScenarios } from '@/scenarios/userParts'
import {
  compareOutputs,
  describeVerdict,
  differential,
  exceptionFor,
  formatDisagreement,
  GRADING_EXCEPTIONS,
  hacerGrade,
  loadReference,
  type Grader,
  type ReferenceSimulator,
  type Vector,
  type Verdict,
} from './harness'
import { BUILT, current, referenceDir } from './reference'

vi.mock('@/cli/runCli', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/cli/runCli')>()
  return { ...original, runCli: vi.fn(original.runCli) }
})

const VECTORS = path.resolve(import.meta.dirname, '../vectors')
type Project = '01' | '02'
const official = (file: string, ext: 'hdl' | 'tst' | 'cmp', project: Project = '01'): string =>
  readFileSync(path.join(VECTORS, project, `${file}.${ext}`), 'utf-8')
const vector = (chip: string, hdl: string, project: Project = '01', script = chip): Vector => ({
  script,
  chip,
  hdl,
  tst: official(script, 'tst', project),
  cmp: official(script, 'cmp', project),
})

describe('compareOutputs', () => {
  it('reports a disagreement as script, line, expected, actual', () => {
    const reference = '|  in  | out  |\n|  0   |  1   |\n|  1   |  0   |\n'
    const hacer = '|  in  | out  |\n|  0   |  1   |\n|  1   |  1   |\n'
    const found = compareOutputs('Not', reference, hacer)
    expect(found).toEqual([{ script: 'Not', line: 3, expected: '|  1   |  0   |', actual: '|  1   |  1   |' }])
    expect(found.map(formatDisagreement)).toEqual(['Not line 3: expected |  1   |  0   |, actual |  1   |  1   |'])
  })

  it('counts a line only one engine wrote as a disagreement', () => {
    expect(compareOutputs('Not', '| a |\n| 0 |\n', '| a |\n')).toEqual([{ script: 'Not', line: 2, expected: '| 0 |', actual: '(no line)' }])
  })

  it('finds nothing between two identical .out files', () => {
    expect(compareOutputs('And', official('And', 'cmp'), official('And', 'cmp'))).toEqual([])
  })
})

describe('Project 1: HACER beside the reference simulator, on the official .tst', () => {
  let reference: ReferenceSimulator
  beforeAll(async () => {
    reference = await loadReference(referenceDir)
  })

  it('covers all 15 Project-1 chips', () => {
    expect(project1DependencyOrder).toHaveLength(15)
  })

  it.each(project1DependencyOrder)('%s: both engines write the same .out, and it is the official .cmp', async (chip) => {
    const verdict = await differential(reference, vector(chip, project1HdlSources[chip]))
    expect(describeVerdict(verdict)).toBe(`AGREE ${chip}`)
  })

  it('is not vacuous: the upstream stub .hdl is rejected for every chip', async () => {
    const verdicts: Verdict[] = []
    for (const chip of project1DependencyOrder) verdicts.push(await differential(reference, vector(chip, official(chip, 'hdl'))))
    expect(verdicts.map((verdict) => `${verdict.script} ${verdict.status}`)).toEqual(project1DependencyOrder.map((chip) => `${chip} rejected`))
  })
})

describe('Project 2: all six scripts beside the reference simulator, on the official .tst', () => {
  // Each script and the chip it loads, parts first: ALU-basic.tst loads ALU.hdl.
  const scripts: [script: string, chip: string][] = [
    ['HalfAdder', 'HalfAdder'], ['FullAdder', 'FullAdder'], ['Add16', 'Add16'], ['Inc16', 'Inc16'], ['ALU', 'ALU'], ['ALU-basic', 'ALU'],
  ]
  let reference: ReferenceSimulator
  beforeAll(async () => {
    reference = await loadReference(referenceDir)
  })

  it('covers every .tst in conformance/vectors/02/, six scripts over five chips, each beside the chip it loads', () => {
    const tsts = readdirSync(path.join(VECTORS, '02')).filter((file) => file.endsWith('.tst')).map((file) => file.slice(0, -'.tst'.length))
    expect(scripts.map(([script]) => script).sort()).toEqual(tsts.sort())
    expect([...new Set(scripts.map(([, chip]) => chip))]).toEqual(Object.keys(project2HdlSources))
    for (const [script, chip] of scripts) expect(official(script, 'tst', '02').match(/^load (\S+)\.hdl,/m)?.[1], script).toBe(chip)
  })

  it.each(scripts)('%s: both engines write the same .out, and it is the official .cmp', async (script, chip) => {
    const verdict = await differential(reference, vector(chip, project2HdlSources[chip], '02', script))
    expect(describeVerdict(verdict)).toBe(`AGREE ${script}`)
  })

  it('ALU and ALU-basic, two scripts over one chip, get a verdict each', async () => {
    const verdicts: Verdict[] = []
    for (const script of ['ALU', 'ALU-basic']) verdicts.push(await differential(reference, vector('ALU', project2HdlSources.ALU, '02', script)))
    expect(verdicts.map(describeVerdict)).toEqual(['AGREE ALU', 'AGREE ALU-basic'])
  })

  it('is not vacuous: the upstream stub .hdl is rejected for every script', async () => {
    const verdicts: Verdict[] = []
    for (const [script, chip] of scripts) verdicts.push(await differential(reference, vector(chip, official(chip, 'hdl', '02'), '02', script)))
    expect(verdicts.map((verdict) => `${verdict.script} ${verdict.status}`)).toEqual(scripts.map(([script]) => `${script} rejected`))
  })
})

describe("HACER's side of a verdict is what `hacer run-tst` prints", () => {
  const reference: ReferenceSimulator = { run: async () => ({ out: '| a |\n| 0 |\n' }) }
  const not = vector('Not', project1HdlSources.Not)

  it('takes its .out from runCli, fed the vector through an in-memory reader', async () => {
    vi.mocked(runCli).mockReturnValueOnce({ exitCode: 0, stdout: '| a |\n| 1 |\n', stderr: '' })
    const verdict = await differential(reference, not)
    expect(verdict).toEqual({
      script: 'Not',
      status: 'disagree',
      disagreements: [{ script: 'Not', line: 2, expected: '| 0 |', actual: '| 1 |' }],
    })
    const [argv, read] = vi.mocked(runCli).mock.lastCall ?? []
    expect(argv).toEqual(['run-tst', 'Not.hdl', 'Not.tst'])
    expect([read?.('Not.hdl'), read?.('Not.tst')]).toEqual([not.hdl, not.tst])
    expect(() => read?.('Not.cmp')).toThrow()
  })

  it('runs a script under its own name, beside the chip it loads', async () => {
    vi.mocked(runCli).mockReturnValueOnce({ exitCode: 0, stdout: '| a |\n| 0 |\n', stderr: '' })
    const passes: Grader = () => ({ status: 'pass', chip: 'ALU', rows: null, failure: null, error: null })
    expect(await differential(reference, { script: 'ALU-basic', chip: 'ALU', hdl: 'hdl', tst: 'tst', cmp: '| a |\n| 0 |\n' }, passes)).toEqual({ script: 'ALU-basic', status: 'agree' })
    const [argv, read] = vi.mocked(runCli).mock.lastCall ?? []
    expect(argv).toEqual(['run-tst', 'ALU.hdl', 'ALU-basic.tst'])
    expect([read?.('ALU.hdl'), read?.('ALU-basic.tst')]).toEqual(['hdl', 'tst'])
  })

  it("reports runCli's stderr when it wrote no .out", async () => {
    vi.mocked(runCli).mockReturnValueOnce({ exitCode: 1, stdout: '| a |\n', stderr: 'ERROR Not: boom\n' })
    expect(await differential(reference, not)).toEqual({ script: 'Not', status: 'error', engine: 'hacer', error: 'ERROR Not: boom' })
  })
})

describe("HACER's grading beside the reference's", () => {
  const PASSING = '| a |\n| 0 |\n'
  const reference: ReferenceSimulator = { run: async () => ({ out: PASSING }) }
  const not = { ...vector('Not', project1HdlSources.Not), cmp: PASSING }
  const graded = (report: Partial<TestReport>): Grader => () => ({ status: 'pass', chip: 'Not', rows: null, failure: null, error: null, ...report })
  const failure = { row: 1, column: 'a', expected: '0', actual: '1' }
  const hacerPrints = (stdout: string): void => {
    vi.mocked(runCli).mockReturnValueOnce({ exitCode: 0, stdout, stderr: '' })
  }

  it('fails where the reference passes: the verdict carries the failing row', async () => {
    hacerPrints(PASSING)
    const verdict = await differential(reference, not, graded({ status: 'fail', failure }))
    expect(verdict).toEqual({ script: 'Not', chip: 'Not', status: 'misgraded', hacer: { status: 'fail', failure }, reference: 'pass' })
    expect(describeVerdict(verdict)).toBe('MISGRADED Not.tst on Not.hdl: the reference passes; HACER fails at row 1 on a: expected 0, actual 1')
  })

  it('errors where the reference passes: the verdict carries the error', async () => {
    hacerPrints(PASSING)
    const verdict = await differential(reference, not, graded({ status: 'error', error: 'boom' }))
    expect(verdict).toEqual({ script: 'Not', chip: 'Not', status: 'misgraded', hacer: { status: 'error', error: 'boom' }, reference: 'pass' })
    expect(describeVerdict(verdict)).toBe('MISGRADED Not.tst on Not.hdl: the reference passes; HACER errors: boom')
  })

  it('passes where the reference fails: the verdict says HACER passed', async () => {
    hacerPrints(PASSING)
    const verdict = await differential(reference, { ...not, cmp: '| a |\n| 1 |\n' }, graded({ status: 'pass' }))
    expect(verdict).toEqual({ script: 'Not', chip: 'Not', status: 'misgraded', hacer: { status: 'pass' }, reference: 'fail' })
    expect(describeVerdict(verdict)).toBe('MISGRADED Not.tst on Not.hdl: the reference fails; HACER passes')
  })

  it('hands the grader the vector as its three files, and its parts by name', async () => {
    hacerPrints(PASSING)
    const grade = vi.fn(graded({ status: 'pass' }))
    expect(await differential(reference, { ...not, parts: { MyNot: 'its hdl' } }, grade)).toEqual({ script: 'Not', status: 'agree' })
    expect(grade).toHaveBeenCalledWith({ path: 'Not.hdl', source: not.hdl }, { path: 'Not.tst', source: not.tst }, { path: 'Not.cmp', source: not.cmp }, expect.any(Function))
    const partSource = grade.mock.lastCall?.[3]
    expect([partSource?.('MyNot'), partSource?.('constructor')]).toEqual([{ path: 'MyNot.hdl', source: 'its hdl' }, null])
  })

  it('keeps an exception to its script, its HDL and the result it records', async () => {
    const [exception] = GRADING_EXCEPTIONS
    const excepted = { ...not, script: exception.script, chip: 'HalfAdder', hdl: exception.hdl }
    hacerPrints(PASSING)
    expect(await differential(reference, excepted, graded({ status: 'error', error: 'refused' }))).toMatchObject({ status: 'excepted', decisions: exception.decisions })
    hacerPrints(PASSING)
    expect(await differential(reference, excepted, graded({ status: 'fail', failure }))).toMatchObject({ status: 'misgraded' })
    hacerPrints(PASSING)
    expect(await differential(reference, { ...excepted, script: 'FullAdder' }, graded({ status: 'error', error: 'refused' }))).toMatchObject({ status: 'misgraded' })
    hacerPrints(PASSING)
    expect(await differential(reference, { ...excepted, hdl: project2HdlSources.HalfAdder }, graded({ status: 'error', error: 'refused' }))).toMatchObject({ status: 'misgraded' })
  })
})

describe('the exceptions list', () => {
  const BARE_BUILTIN_HALF_ADDER = 'CHIP HalfAdder { IN a, b; OUT sum, carry; BUILTIN; }'
  let reference: ReferenceSimulator
  beforeAll(async () => {
    reference = await loadReference(referenceDir)
  })

  it('holds one entry: a bare BUILTIN HalfAdder on HalfAdder.tst, which hacer test refuses as a stand-in', () => {
    expect(GRADING_EXCEPTIONS).toEqual([{ script: 'HalfAdder', hdl: BARE_BUILTIN_HALF_ADDER, hacer: 'error', decisions: ['R771', 'ADR-0020 §1.11 rule 4'] }])
  })

  it('holds no course-shaped or upstream-stub vector, so a grading miss on them still fails the command', () => {
    const p1 = project1DependencyOrder.flatMap((chip) => [vector(chip, project1HdlSources[chip]), vector(chip, official(chip, 'hdl'))])
    const p2 = ['HalfAdder', 'FullAdder', 'Add16', 'Inc16', 'ALU', 'ALU-basic'].flatMap((script) => {
      const chip = script === 'ALU-basic' ? 'ALU' : script
      return [vector(chip, project2HdlSources[chip], '02', script), vector(chip, official(chip, 'hdl', '02'), '02', script)]
    })
    expect([...p1, ...p2].filter((v) => exceptionFor(v) !== undefined).map((v) => v.script)).toEqual([])
  })

  it('excepts its vector: the reference and run-tst run the builtin, hacer test refuses it', async () => {
    const verdict = await differential(reference, vector('HalfAdder', BARE_BUILTIN_HALF_ADDER, '02'))
    expect(verdict).toMatchObject({ script: 'HalfAdder', chip: 'HalfAdder', status: 'excepted', hacer: { status: 'error' }, reference: 'pass', decisions: ['R771', 'ADR-0020 §1.11 rule 4'] })
    expect(describeVerdict(verdict)).toMatch(/^EXCEPTED HalfAdder\.tst on HalfAdder\.hdl \(R771, ADR-0020 §1\.11 rule 4\): the reference passes; HACER errors: /)
  })
})

describe('broken shapes a stub cannot reach: both sides fail them', () => {
  const broken = (source: string, from: string, to: string): string => {
    expect(source).toContain(from)
    return source.replace(from, to)
  }
  const report = (v: Vector): TestReport =>
    testChip({ path: `${v.chip}.hdl`, source: v.hdl }, { path: `${v.script}.tst`, source: v.tst }, { path: `${v.script}.cmp`, source: v.cmp })
  let reference: ReferenceSimulator
  beforeAll(async () => {
    reference = await loadReference(referenceDir)
  })

  it('a HalfAdder with a correct sum and a carry from And(a=a, b=a) fails at row 3 on carry', async () => {
    const halfAdder = vector('HalfAdder', broken(project2HdlSources.HalfAdder, 'And(a=a, b=b, out=carry)', 'And(a=a, b=a, out=carry)'), '02')
    expect(await differential(reference, halfAdder)).toEqual({ script: 'HalfAdder', status: 'rejected' })
    expect(report(halfAdder)).toMatchObject({ status: 'fail', failure: { row: 3, column: 'carry' } })
  })

  it('an ALU whose zr is inverted fails ALU.tst at row 1 on zr, and passes ALU-basic.tst, which lists no zr', async () => {
    const hdl = broken(project2HdlSources.ALU, 'Or(a=orlow, b=orhigh, out=nonzero);\n    Not(in=nonzero, out=zr);', 'Or(a=orlow, b=orhigh, out=zr);')
    const alu = vector('ALU', hdl, '02')
    expect(await differential(reference, alu)).toEqual({ script: 'ALU', status: 'rejected' })
    expect(report(alu)).toMatchObject({ status: 'fail', failure: { row: 1, column: 'zr' } })
    expect(await differential(reference, vector('ALU', hdl, '02', 'ALU-basic'))).toEqual({ script: 'ALU-basic', status: 'agree' })
  })
})

describe('a wire between parts, beside the reference simulator (#620)', () => {
  const C4: Vector = {
    script: 'C',
    chip: 'C',
    hdl: 'CHIP C { IN a[16]; OUT out[16]; PARTS: Not16(in=a, out[0..3]=inner, out=x); Not16(in[0..3]=inner, out=out); }',
    tst: 'load C.hdl,\noutput-list inner%B1.4.1;\nset a 0, eval, output;\n',
    cmp: '|inner |\n| 1111 |\n',
  }
  const andVia = (commands: string, cmp: string): Vector => ({
    script: 'AndVia',
    chip: 'AndVia',
    hdl: 'CHIP AndVia { IN a, b; OUT out; PARTS: Nand(a=a, b=b, out=nab); Nand(a=nab, b=nab, out=out); }',
    tst: `load AndVia.hdl,\noutput-list a b nab out;\n${commands}`,
    cmp: `| a | b |nab|out|\n${cmp}`,
  })
  let reference: ReferenceSimulator
  beforeAll(async () => {
    reference = await loadReference(referenceDir)
  })

  it.each([
    ['a 4-bit wire', C4],
    [
      'a 1-bit wire over four rows',
      andVia(
        'set a 0, set b 0, eval, output;\nset b 1, eval, output;\nset a 1, set b 0, eval, output;\nset b 1, eval, output;\n',
        '| 0 | 0 | 1 | 0 |\n| 0 | 1 | 1 | 0 |\n| 1 | 0 | 1 | 0 |\n| 1 | 1 | 0 | 1 |\n',
      ),
    ],
    [
      'a set on the wire, until the next eval',
      andVia('set a 1, set b 1, eval, output;\nset nab 1, output;\neval, output;\n', '| 1 | 1 | 0 | 1 |\n| 1 | 1 | 1 | 1 |\n| 1 | 1 | 0 | 1 |\n'),
    ],
  ])('both engines write the same .out, and it is the .cmp: %s', async (_, wire) => {
    expect(describeVerdict(await differential(reference, wire))).toBe(`AGREE ${wire.script}`)
  })

  it('a .cmp that says 0000 for the 4-bit wire is rejected by both', async () => {
    expect(await differential(reference, { ...C4, cmp: '|inner |\n| 0000 |\n' })).toEqual({ script: 'C', status: 'rejected' })
  })
})

describe("a chip built from the user's own chips, beside the reference simulator (#1124)", () => {
  const [{ chip, hdl, tst, cmp, parts }] = userPartsScenarios()
  const over = (myNot: Record<string, string>): Vector => ({ script: chip, chip, hdl, tst, cmp, parts: { ...parts, ...myNot } })
  let reference: ReferenceSimulator
  beforeAll(async () => {
    reference = await loadReference(referenceDir)
  })

  it('user-parts/Xor: both engines write the same .out, and it is the official .cmp', async () => {
    expect(describeVerdict(await differential(reference, over({})))).toBe('AGREE Xor')
  })

  it('user-parts/Xor over a wrong MyNot is rejected by both', async () => {
    const wrong = over({ MyNot: 'CHIP MyNot { IN in; OUT out; PARTS: And(a=in, b=in, out=out); }' })
    expect(await differential(reference, wrong)).toEqual({ script: 'Xor', status: 'rejected' })
  })

  it.each([
    ['reads its own OUT', 'CHIP MyNot { IN in; OUT out, o; PARTS: Not(in=in, out=out); Not(in=out, out=o); }', 'Cannot use output pin as input'],
    ['has _ in a name', 'CHIP MyNot { IN in; OUT out; PARTS: Not(in=in, out=t_1); Not(in=t_1, out=t2); Not(in=t2, out=out); }', 'Name "t_1" contains "_"'],
    ['is BUILTIN Not', 'CHIP MyNot { IN in; OUT out; BUILTIN Not; }', 'BUILTIN Not in MyNot'],
  ])('the reference refuses each part file HACER refuses: a MyNot that %s', async (_, myNot, cause) => {
    const refused = over({ MyNot: myNot })
    // The reference names a part it cannot build and one it cannot find alike, so the control shows it reads the files.
    expect(await reference.run(hdl, tst, parts)).toHaveProperty('out')
    expect(await reference.run(hdl, tst, refused.parts)).toEqual({ error: expect.stringContaining('MyNot') })
    expect(hacerGrade(testChip, refused)).toEqual({ status: 'error', error: expect.stringContaining(cause) })
  })
})

describe('a column with no fresh eval behind it, beside the reference simulator (#1137)', () => {
  const N = 'CHIP N { IN in; OUT out; PARTS: Nand(a=in, b=in, out=out); }'
  const TI = 'CHIP TI { IN time; OUT out; PARTS: Not(in=time, out=out); }'
  const on = (chip: string, hdl: string, commands: string, cmp: string): Vector => ({ script: chip, chip, hdl, tst: `load ${chip}.hdl,\n${commands}`, cmp })
  let reference: ReferenceSimulator
  beforeAll(async () => {
    reference = await loadReference(referenceDir)
  })

  it.each([
    ['an output before the first eval', on('N', N, 'output-list in out;\nset in 0, output;\n', '|in |out|\n| 0 | 1 |\n')],
    ['a set before the first eval', on('N', N, 'output-list in out;\noutput;\nset in 1, output;\neval, output;\n', '|in |out|\n| 0 | 1 |\n| 1 | 1 |\n| 1 | 0 |\n')],
    ['a set on an OUT', on('N', N, 'output-list in out;\nset in 0, eval, set out 0, output;\neval, output;\n', '|in |out|\n| 0 | 0 |\n| 0 | 1 |\n')],
    ['time beside an IN named time', on('TI', TI, 'output-list time%S1.4.1 out;\nset time 1, eval, output;\n', '| time |out|\n| 0    | 0 |\n')],
    ['a bare time', on('N', N, 'output-list time out;\nset in 1, eval, output;\n', '|  time   |out|\n| 0       | 0 |\n')],
  ])('both engines write the same .out, and it is the .cmp: %s', async (_, vector) => {
    expect(describeVerdict(await differential(reference, vector))).toBe(`AGREE ${vector.script}`)
  })

  it('a .cmp that says 0 for an output before the first eval is rejected by both', async () => {
    expect(await differential(reference, on('N', N, 'output-list in out;\nset in 0, output;\n', '|in |out|\n| 0 | 0 |\n'))).toEqual({ script: 'N', status: 'rejected' })
  })
})

describe('current: whether the cached reference can be trusted', () => {
  const made: string[] = []
  afterEach(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  const cacheWith = (provenance: string, built: readonly string[]): string => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hacer-differential-current-'))
    made.push(dir)
    writeFileSync(path.join(dir, 'provenance.json'), provenance)
    for (const file of built) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
      writeFileSync(path.join(dir, file), '')
    }
    return dir
  }
  const written = (): string => readFileSync(path.join(referenceDir, 'provenance.json'), 'utf-8')
  const beforeLockfile = (): string => {
    const { pin } = JSON.parse(written()) as { pin: unknown }
    return JSON.stringify({ pin, typeErrors: 0 })
  }

  it('trusts the cache this run just built', () => {
    expect(current()).toBe(true)
    expect(current(cacheWith(written(), BUILT))).toBe(true)
  })

  it.each(BUILT)('rebuilds when %s is gone, whatever the provenance says', (file) => {
    expect(current(cacheWith(written(), BUILT.filter((built) => built !== file)))).toBe(false)
  })

  it('rebuilds a cache whose install did not come from the pinned lockfile', () => {
    expect(current(cacheWith(beforeLockfile(), BUILT))).toBe(false)
  })
})
