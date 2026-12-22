import { describe, expect, it } from 'vitest'
import { registerProject1Builtins } from '../chips/builtins/project01'
import { createChipRegistry, type ChipRegistry } from '../chips/registry'
import { hdlChipDefinition } from '../hdl/compiler'
import { parseHDL } from '../hdl/parser'
import { runTest } from './engine'
import { testChip } from './testChip'
import { parseTST } from './tstParser'

const C4 = 'CHIP C { IN a[16]; OUT out[16]; PARTS: Not16(in=a, out[0..3]=inner, out=x); Not16(in[0..3]=inner, out=out); }'
const AND_VIA = 'CHIP AndVia { IN a, b; OUT out; PARTS: Nand(a=a, b=b, out=nab); Nand(a=nab, b=nab, out=out); }'
const SLICES = 'CHIP S { IN a[16]; OUT out[16]; PARTS: Not16(in=a, out[4..11]=mid, out[3]=bit, out=out); }'
const TIME = 'CHIP T { IN a; OUT out; PARTS: Not(in=a, out=time); Not(in=time, out=out); }'
const INN = 'CHIP Inn { IN a; OUT out; PARTS: Not(in=a, out=w); Not(in=w, out=out); }'
const OUTER = 'CHIP Outer { IN a; OUT out; PARTS: Inn(a=a, out=w); Inn(a=w, out=out); }'
const OTHER = 'CHIP Other { IN a; OUT out; PARTS: Inn(a=a, out=v); Inn(a=v, out=out); }'
const TAKES_NAB = 'CHIP TakesNab { IN nab; OUT out; PARTS: Not(in=nab, out=out); }'

describe('an output-list column naming a wire between parts (#620)', () => {
  const grade = (hdl: string, commands: string, cmp: string) => {
    const chip = /CHIP (\w+)/.exec(hdl)?.[1] ?? ''
    return testChip({ path: `${chip}.hdl`, source: hdl }, { path: `${chip}.tst`, source: `load ${chip}.hdl,\n${commands}` }, { path: `${chip}.cmp`, source: cmp })
  }
  const pass = { status: 'pass', failure: null, error: null }

  const registryOf = (...sources: string[]): ChipRegistry => {
    const registry = createChipRegistry()
    registerProject1Builtins(registry)
    for (const source of sources) {
      const parsed = parseHDL(source)
      if (!parsed.success) throw new Error(parsed.errors.map((e) => e.message).join('; '))
      registry.register(hdlChipDefinition(parsed.chip, source))
    }
    return registry
  }
  const run = (source: string, registry: ChipRegistry) => {
    const parsed = parseTST(source)
    if (!parsed.success) throw new Error(parsed.errors.map((e) => e.message).join('; '))
    return runTest(parsed.script, { registry })
  }

  it.each([
    ['a bare 4-bit wire', C4, 'output-list inner;\nset a 0, eval, output;\n', '|inner |\n', '| 0000 |\n', '| 1111 |\n', 'inner'],
    ['%B1.4.1', C4, 'output-list inner%B1.4.1;\nset a 0, eval, output;\n', '|inner |\n', '| 0000 |\n', '| 1111 |\n', 'inner'],
    ['a 1-bit wire', AND_VIA, 'output-list nab;\nset a 0, set b 0, eval, output;\n', '|nab|\n', '| 0 |\n', '| 1 |\n', 'nab'],
  ])('a .cmp that is wrong on a wire fails, and the right one passes: %s', (_, hdl, tst, header, wrong, right, column) => {
    const cell = (line: string): string => line.replace(/[|\s]/g, '')
    expect(grade(hdl, tst, header + wrong)).toMatchObject({ status: 'fail', failure: { row: 1, column, expected: cell(wrong), actual: cell(right) }, error: null })
    expect(grade(hdl, tst, header + right)).toMatchObject(pass)
  })

  it("prints a wire's value at every eval", () => {
    const tst = 'output-list a b nab out;\nset a 0, set b 0, eval, output;\nset b 1, eval, output;\nset a 1, set b 0, eval, output;\nset b 1, eval, output;\n'
    const cmp = '| a | b |nab|out|\n| 0 | 0 | 1 | 0 |\n| 0 | 1 | 1 | 0 |\n| 1 | 0 | 1 | 0 |\n| 1 | 1 | 0 | 1 |\n'
    expect(grade(AND_VIA, tst, cmp)).toMatchObject(pass)
  })

  it('prints a wire fed by a slice of a part pin', () => {
    expect(grade(SLICES, 'output-list mid%B1.8.1;\nset a %B0000101001010000, eval, output;\n', '|   mid    |\n| 01011010 |\n')).toMatchObject(pass)
    expect(grade(SLICES, 'output-list bit;\nset a 0, eval, output;\nset a 8, eval, output;\n', '|bit|\n| 1 |\n| 0 |\n')).toMatchObject(pass)
  })

  it('prints a wire in each format', () => {
    const tst = 'output-list inner%D1.6.1 inner%X1.4.1 x%D1.6.1;\nset a 0, eval, output;\n'
    expect(grade(C4, tst, '| inner  |inner |   x    |\n|     15 | 000F |     -1 |\n')).toMatchObject(pass)
  })

  it('a set on a wire prints until the next eval', () => {
    const tst = 'output-list nab;\nset a 1, set b 1, eval, output;\nset nab 1, output;\neval, output;\n'
    expect(grade(AND_VIA, tst, '|nab|\n| 0 |\n| 1 |\n| 0 |\n')).toMatchObject(pass)
  })

  it('an input set after an eval prints the new input', () => {
    const tst = 'output-list a nab out;\nset a 1, set b 1, eval, set a 0, output;\n'
    expect(grade(AND_VIA, tst, '| a |nab|out|\n| 0 | 0 | 1 |\n')).toMatchObject(pass)
  })

  it('a wire named time still prints 0', () => {
    expect(grade(TIME, 'output-list time%B1.4.1;\nset a 0, eval, output;\n', '| time |\n| 0000 |\n')).toMatchObject(pass)
  })

  it("a nested chip's wire does not replace one of the same name", () => {
    const registry = registryOf(INN, OUTER, OTHER)
    const outer = run('load Outer.hdl,\noutput-list w;\nset a 1, eval, output;\n', registry)
    expect(outer).toMatchObject({ passed: true, error: null, outputRows: [{ values: { w: 1 } }] })
    const other = run('load Other.hdl,\noutput-list w;\nset a 1, eval, output;\n', registry)
    expect(other.error).toContain('output-list names pin "w", but chip Other has no such pin')
  })

  it("a chip loaded after an eval does not print the earlier chip's wire", () => {
    const tst = 'load AndVia.hdl,\nset a 0, set b 0, eval,\nload TakesNab.hdl,\noutput-list nab;\noutput;\n'
    expect(run(tst, registryOf(AND_VIA, TAKES_NAB))).toMatchObject({ passed: true, error: null, outputRows: [{ values: { nab: 0 } }] })
  })
})
