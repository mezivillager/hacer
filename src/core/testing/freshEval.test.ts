import { describe, expect, it } from 'vitest'
import { registerProject1Builtins } from '../chips/builtins/project01'
import { registerProject2Builtins } from '../chips/builtins/project02'
import { createChipRegistry } from '../chips/registry'
import { hdlChipDefinition } from '../hdl/compiler'
import { parseHDL } from '../hdl/parser'
import { runTest, type TestResult } from './engine'
import { testChip } from './testChip'
import { parseTST } from './tstParser'

const N = 'CHIP N { IN in; OUT out; PARTS: Nand(a=in, b=in, out=out); }'
const M = 'CHIP M { IN in[16]; OUT out[16]; PARTS: Not16(in=in, out=out); }'
const AND_VIA = 'CHIP AndVia { IN a, b; OUT out; PARTS: Nand(a=a, b=b, out=nab); Nand(a=nab, b=nab, out=out); }'
const X = 'CHIP X { IN a, b; OUT out; PARTS: And(a=a, b=b, out=w); Not(in=w, out=out); }'
const V = 'CHIP V { IN in; OUT o; PARTS: Not(in=in, out=out); Not(in=out, out=o); }'
const U = 'CHIP U { IN a; OUT out; PARTS: Missing(in=a, out=out); }'
const TI = 'CHIP TI { IN time; OUT out; PARTS: Not(in=time, out=out); }'
const TO = 'CHIP TO { IN in; OUT time; PARTS: Not(in=in, out=time); }'
const TW = 'CHIP TW { IN a; OUT out; PARTS: Not(in=a, out=time); Not(in=time, out=out); }'

describe('a column with no fresh eval behind it (#1137)', () => {
  const grade = (hdl: string, commands: string, cmp: string) => {
    const chip = /CHIP (\w+)/.exec(hdl)?.[1] ?? ''
    return testChip({ path: `${chip}.hdl`, source: hdl }, { path: `${chip}.tst`, source: `load ${chip}.hdl,\n${commands}` }, { path: `${chip}.cmp`, source: cmp })
  }
  const pass = { status: 'pass', failure: null, error: null }

  const run = (tst: string, hdls: string[], start?: string): TestResult => {
    const registry = createChipRegistry()
    registerProject1Builtins(registry)
    registerProject2Builtins(registry)
    for (const source of hdls) {
      const parsed = parseHDL(source)
      if (!parsed.success) throw new Error(parsed.errors.map((e) => e.message).join('; '))
      registry.register(hdlChipDefinition(parsed.chip, source))
    }
    const script = parseTST(tst)
    if (!script.success) throw new Error(script.errors.map((e) => e.message).join('; '))
    return runTest(script.script, { registry, chip: start === undefined ? undefined : registry.get(start) })
  }

  it("before the first eval an output is the chip's at inputs 0", () => {
    const tst = 'output-list in out;\nset in 0, output;\n'
    expect(grade(N, tst, '|in |out|\n| 0 | 1 |\n')).toMatchObject(pass)
    expect(grade(N, tst, '|in |out|\n| 0 | 0 |\n')).toMatchObject({ status: 'fail', failure: { row: 1, column: 'out', expected: '0', actual: '1' }, error: null })
    expect(grade(M, 'output-list out%B1.16.1;\noutput;\n', '|       out        |\n| 1111111111111111 |\n')).toMatchObject(pass)
  })

  it('a chip the script does not load starts at inputs 0, a builtin included', () => {
    const tst = 'output-list in out;\noutput;\n'
    expect(run(tst, [N], 'N')).toMatchObject({ error: null, outputRows: [{ values: { in: 0, out: 1 } }] })
    expect(run(tst, [], 'Inc16')).toMatchObject({ error: null, outputRows: [{ values: { in: 0, out: 1 } }] })
  })

  it('a set before the first eval changes only its own pin', () => {
    const tst = 'output-list in out;\noutput;\nset in 1, output;\neval, output;\n'
    expect(grade(N, tst, '|in |out|\n| 0 | 1 |\n| 1 | 1 |\n| 1 | 0 |\n')).toMatchObject(pass)
  })

  it('a wire before the first eval', () => {
    const tst = 'output-list nab out;\noutput;\nset nab 0, output;\neval, output;\n'
    expect(grade(AND_VIA, tst, '|nab|out|\n| 1 | 0 |\n| 0 | 0 |\n| 1 | 0 |\n')).toMatchObject(pass)
  })

  it('a set on an OUT prints until the next eval', () => {
    const tst = 'output-list in out;\nset in 0, eval, set out 0, output;\neval, output;\n'
    expect(grade(N, tst, '|in |out|\n| 0 | 0 |\n| 0 | 1 |\n')).toMatchObject(pass)
    expect(grade(N, tst, '|in |out|\n| 0 | 1 |\n| 0 | 1 |\n')).toMatchObject({ status: 'fail', failure: { row: 1, column: 'out', expected: '1', actual: '0' }, error: null })
    const signed = 'output-list out%D1.6.1;\nset in 0, eval, set out 5, output;\nset out -2, output;\neval, output;\n'
    expect(grade(M, signed, '|  out   |\n|      5 |\n|     -2 |\n|     -1 |\n')).toMatchObject(pass)
  })

  it('loading the same chip again starts it fresh', () => {
    const tst = 'output-list a b w out;\nset a 1, set b 1, eval, output;\nload X.hdl, output;\neval, output;\n'
    expect(grade(X, tst, '| a | b | w |out|\n| 1 | 1 | 1 | 0 |\n| 0 | 0 | 0 | 1 |\n| 0 | 0 | 0 | 1 |\n')).toMatchObject(pass)
  })

  it('loading another chip starts it fresh', () => {
    const tst = 'load N.hdl,\nset in 1, eval,\nload V.hdl,\noutput-list in out o;\noutput;\n'
    expect(run(tst, [N, V])).toMatchObject({ passed: true, error: null, outputRows: [{ values: { in: 0, out: 1, o: 0 } }] })
  })

  it('a chip that does not compile is an error in a script with no eval', () => {
    expect(grade(U, 'output-list a;\noutput;\n', '| a |\n| 0 |\n')).toMatchObject({ status: 'error', failure: null, error: 'Line 1: Unknown chip-part: "Missing"' })
  })

  it.each([
    ['an IN', TI, 'output-list time%S1.4.1 out;\nset time 1, eval, output;\n', '| time |out|\n| 0    | 0 |\n'],
    ['an OUT', TO, 'output-list time%S1.4.1 in;\nset in 0, eval, output;\n', '| time |in |\n| 0    | 0 |\n'],
    ['a wire after a set on it', TW, 'output-list time%S1.4.1 out;\nset a 0, eval, set time 1, output;\n', '| time |out|\n| 0    | 0 |\n'],
  ])('a time column prints 0 whatever the chip names time: %s', (_, hdl, tst, cmp) => {
    expect(grade(hdl, tst, cmp)).toMatchObject(pass)
  })

  it.each([
    ['a chip with a pin named time', TI, 'time'],
    ['a chip with none', N, 'in'],
  ])("a bare time column is laid out as the reference's: %s", (_, hdl, input) => {
    expect(grade(hdl, `output-list time out;\nset ${input} 1, eval, output;\n`, '|  time   |out|\n| 0       | 0 |\n')).toMatchObject(pass)
  })
})
