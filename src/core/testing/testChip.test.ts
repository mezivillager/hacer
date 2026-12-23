import { describe, expect, it, vi } from 'vitest'
import { project1HdlSources } from '../hdl/project1HdlSources'
import { loadChipTest, testChip, type PartSource, type TestSource } from './testChip'

describe('a chip the registry refuses to register', () => {
  it.each([
    ['an IN and an OUT of one name', 'C', 'CHIP C { IN a; OUT a; PARTS: Not(in=a, out=a); }', 'Duplicate pin name: "a"'],
    ['an IN and an OUT of one name, no parts', 'C', 'CHIP C { IN a; OUT a; PARTS: }', 'Duplicate pin name: "a"'],
    ['two INs of one name', 'C', 'CHIP C { IN a, a; OUT o; PARTS: Not(in=a, out=o); }', 'Duplicate pin name: "a"'],
    ['two OUTs of one name', 'C', 'CHIP C { IN a; OUT o, o; PARTS: Not(in=a, out=o); }', 'Duplicate pin name: "o"'],
    ['two names each used twice', 'C', 'CHIP C { IN a, b; OUT a, b; PARTS: }', 'Duplicate pin name: "a"; Duplicate pin name: "b"'],
    ['a primitive BUILTIN as itself', 'Nand', 'CHIP Nand { IN a, b; OUT a; BUILTIN Nand; }', 'Duplicate pin name: "a"'],
  ])("is an error report naming the chip and the registry's reason, from testChip and loadChipTest: %s", (_, chip, hdl, reason) => {
    const hdlFile = { path: `${chip}.hdl`, source: hdl }
    const tstFile = { path: `${chip}.tst`, source: `load ${chip}.hdl,\neval,\n` }
    const report = { status: 'error', chip, rows: null, failure: null, error: reason }
    expect(testChip(hdlFile, tstFile, { path: `${chip}.cmp`, source: '|a|\n' })).toEqual(report)
    expect(loadChipTest(hdlFile, tstFile)).toEqual(report)
  })
})

describe("a BUILTIN body declares the builtin's own pins (#919)", () => {
  const VECTORS = import.meta.glob<string>('../../../conformance/vectors/01/Nand.{tst,cmp}', { query: '?raw', import: 'default', eager: true })
  const vector = (file: string): TestSource => ({ path: file, source: VECTORS[`../../../conformance/vectors/01/${file}`] })
  const nand = (ins: string): TestSource => ({ path: 'Nand.hdl', source: `CHIP Nand { IN ${ins}; OUT out; BUILTIN; }` })

  it.each([
    ['x, y', 'Nand declares IN x, y, but builtin Nand declares IN a, b'],
    ['a[2], b', 'Nand declares IN a[2], b, but builtin Nand declares IN a, b'],
  ])('refuses CHIP Nand { IN %s; OUT out; BUILTIN; } from testChip and loadChipTest, naming both sides', (ins, error) => {
    const report = { status: 'error', chip: 'Nand', rows: null, failure: null, error }
    expect(testChip(nand(ins), vector('Nand.tst'), vector('Nand.cmp'))).toEqual(report)
    expect(loadChipTest(nand(ins), vector('Nand.tst'))).toEqual(report)
  })

  it('passes CHIP Nand { IN b, a; OUT out; BUILTIN; }, which differs from the builtin only in order, on the course vectors', () => {
    expect(testChip(nand('b, a'), vector('Nand.tst'), vector('Nand.cmp'))).toEqual({ status: 'pass', chip: 'Nand', rows: { passed: 4, expected: 4 }, failure: null, error: null })
  })
})

describe('a .cmp header is a label, not a key', () => {
  const VECTORS = import.meta.glob<string>('../../../conformance/vectors/02/HalfAdder.{tst,cmp}', { query: '?raw', import: 'default', eager: true })
  const vector = (file: string): TestSource => ({ path: file, source: VECTORS[`../../../conformance/vectors/02/${file}`] })
  const halfAdder: TestSource = { path: 'HalfAdder.hdl', source: 'CHIP HalfAdder { IN a, b; OUT sum, carry; PARTS: Xor(a=a, b=b, out=sum); And(a=a, b=b, out=carry); }' }

  it('a correct HalfAdder passes the official HalfAdder.tst and .cmp', () => {
    expect(testChip(halfAdder, vector('HalfAdder.tst'), vector('HalfAdder.cmp'))).toEqual({ status: 'pass', chip: 'HalfAdder', rows: { passed: 4, expected: 4 }, failure: null, error: null })
  })

  it('a relabelled .cmp header reports row 0', () => {
    const relabelled = { path: 'HalfAdder.cmp', source: vector('HalfAdder.cmp').source.replace('|car|', '|cry|') }
    expect(testChip(halfAdder, vector('HalfAdder.tst'), relabelled)).toEqual({
      status: 'fail',
      chip: 'HalfAdder',
      rows: { passed: 0, expected: 4 },
      failure: { row: 0, column: 'carry', expected: 'cry', actual: 'car' },
      error: null,
    })
  })
})

describe('a Project 2 builtin is a part on the grading path, never the chip under test (#984)', () => {
  const VECTORS = import.meta.glob<string>('../../../conformance/vectors/02/{HalfAdder,FullAdder,Add16}.{tst,cmp}', { query: '?raw', import: 'default', eager: true })
  const vector = (file: string): TestSource => ({ path: file, source: VECTORS[`../../../conformance/vectors/02/${file}`] })
  const PINS = { HalfAdder: 'IN a, b; OUT sum, carry;', FullAdder: 'IN a, b, c; OUT sum, carry;', Add16: 'IN a[16], b[16]; OUT out[16];' }

  for (const [chip, pins] of Object.entries(PINS)) {
    it(`still refuses BUILTIN ${chip} in ${chip}'s own file as a stand-in once ${chip} is a builtin`, () => {
      const own = { path: `${chip}.hdl`, source: `CHIP ${chip} { ${pins} BUILTIN ${chip}; }` }
      // `hacer run-tst` loads the file on the builtin, so it is one; only grading refuses it.
      expect(loadChipTest(own, vector(`${chip}.tst`))).not.toHaveProperty('status')
      expect(testChip(own, vector(`${chip}.tst`), vector(`${chip}.cmp`))).toEqual({
        status: 'error',
        chip,
        rows: null,
        failure: null,
        error: `BUILTIN ${chip} in ${chip}: hacer test needs ${chip} built from parts; only a primitive (Nand, DFF, ARegister, DRegister, Screen, Keyboard, ROM32K) may be BUILTIN, as itself`,
      })
    })
  }
})

describe('a bare output-list name takes its width from the chip (#599)', () => {
  const mux16 = { path: 'Mux16.hdl', source: project1HdlSources.Mux16 }

  it("a bare bus name resolves to B at the pin's width with pads 1 and 1", () => {
    const loaded = loadChipTest(mux16, { path: 'Mux16.tst', source: 'load Mux16.hdl,\noutput-list a b%B1.1.1 sel out;\n' })
    if ('status' in loaded) throw new Error(loaded.error ?? loaded.status)
    const outputList = loaded.script.commands.find((cmd) => cmd.type === 'output-list')
    expect(outputList?.type === 'output-list' && outputList.columns).toEqual([
      { name: 'a', format: 'B', padLeft: 1, width: 16, padRight: 1, widthFromChip: true },
      { name: 'b', format: 'B', padLeft: 1, width: 1, padRight: 1 },
      { name: 'sel', format: 'B', padLeft: 1, width: 1, padRight: 1, widthFromChip: true },
      { name: 'out', format: 'B', padLeft: 1, width: 16, padRight: 1, widthFromChip: true },
    ])
  })

  it("reads a mismatch on a bare bus column at the pin's width", () => {
    const hdl = { path: 'Not16.hdl', source: 'CHIP Not16 { IN in[16]; OUT out[16]; PARTS: }' }
    const tst = { path: 'Not16.tst', source: 'output-list in out;\nset in %B0000000000001111,\neval,\noutput;\n' }
    const cmp = { path: 'Not16.cmp', source: '|        in        |       out        |\n| 0000000000001111 | 1111111111110000 |\n' }
    expect(testChip(hdl, tst, cmp).failure).toEqual({ row: 1, column: 'out', expected: '1111111111110000', actual: '0000000000000000' })
  })
})

describe('a .cmp line is graded as text, cell by cell, as the reference grades it (#1058)', () => {
  const src = (path: string, source: string): TestSource => ({ path, source })
  const ADDER = src('Adder.hdl', 'CHIP Adder { IN a[16], b[16]; OUT out[16]; PARTS: Add16(a=a, b=b, out=out); }')
  const INV16 = src('Inv16.hdl', 'CHIP Inv16 { IN in[16]; OUT out[16]; PARTS: Not16(in=in, out=out); }')
  const MUX2 = src('Mux2.hdl', 'CHIP Mux2 { IN a[16], b[16], sel; OUT out[16]; PARTS: Mux16(a=a, b=b, sel=sel, out=out); }')
  const TWO_LISTS = 'load Mux2.hdl,\noutput-list sel out;\nset a 1, set b 2, set sel 0, eval, output;\noutput-list sel;\nset sel 1, eval, output;\n'

  // Each .cmp is the web IDE's own .out for its script at 52611ad.
  const SHAPES = {
    'a %D cell of 10': [ADDER, 'load Adder.hdl,\noutput-list a%D1.6.1 b%D1.6.1 out%D1.6.1;\nset a 5, set b 5, eval, output;\n', '|   a    |   b    |  out   |\n|      5 |      5 |     10 |\n'],
    'a %D cell of -1': [INV16, 'load Inv16.hdl,\noutput-list in%D1.6.1 out%D1.6.1;\nset in 0, eval, output;\n', '|   in   |  out   |\n|      0 |     -1 |\n'],
    'a %B1.4.1 cell on a 16-bit pin': [INV16, 'load Inv16.hdl,\noutput-list in%B1.16.1 out%B1.4.1;\nset in %B0000000000001010, eval, output;\n', '|        in        | out  |\n| 0000000000001010 | 0101 |\n'],
    '%X cells': [INV16, 'load Inv16.hdl,\noutput-list in%X1.4.1 out%X1.4.1;\nset in %X000A, eval, output;\n', '|  in  | out  |\n| 000A | FFF5 |\n'],
    'two output-lists': [MUX2, TWO_LISTS, '|sel|       out        |\n| 0 | 0000000000000001 |\n|sel|\n| 1 |\n'],
  } as const satisfies Record<string, readonly [TestSource, string, string]>
  type Shape = keyof typeof SHAPES

  const grade = (shape: Shape, cmp: (official: string) => string = (official) => official) => {
    const [hdl, tst, official] = SHAPES[shape]
    const name = hdl.path.replace('.hdl', '')
    return testChip(hdl, src(`${name}.tst`, tst), src(`${name}.cmp`, cmp(official)))
  }
  const failsAt = (row: number, column: string, expected: string, actual: string) => ({ status: 'fail', failure: { row, column, expected, actual }, error: null })

  it.each(Object.keys(SHAPES) as Shape[])("a correct chip passes a .cmp that is the web IDE's .out: %s", (shape) => {
    expect(grade(shape)).toMatchObject({ status: 'pass', failure: null, error: null })
  })

  it('counts only the data lines of a .cmp with two output-lists as its rows', () => {
    expect(grade('two output-lists').rows).toEqual({ passed: 2, expected: 2 })
  })

  it('a wrong value fails in every format', () => {
    const wrongs = [
      ['a %D cell of 10', '|     10 |', '|     11 |', 1, 'out', '11', '10'],
      ['a %D cell of -1', '|     -1 |', '|     -2 |', 1, 'out', '-2', '-1'],
      ['a %B1.4.1 cell on a 16-bit pin', '| 0101 |', '| 0111 |', 1, 'out', '0111', '0101'],
      ['%X cells', '| FFF5 |', '| FFF6 |', 1, 'out', 'FFF6', 'FFF5'],
      ['two output-lists', '| 1 |', '| 0 |', 3, 'sel', '0', '1'],
    ] as const
    for (const [shape, right, wrong, row, column, expected, actual] of wrongs) {
      expect(grade(shape, (official) => official.replace(right, wrong)), shape).toMatchObject(failsAt(row, column, expected, actual))
    }
  })

  it('a * cell in the .cmp matches any value', () => {
    expect(grade('a %D cell of 10', (official) => official.replace('|     10 |', '|   *    |'))).toMatchObject({ status: 'pass' })
    expect(grade('%X cells', (official) => official.replace('| FFF5 |', '|**|'))).toMatchObject({ status: 'pass' })
    expect(grade('a %D cell of -1', (official) => official.replace('|   in   |', '| * |'))).toMatchObject({ status: 'pass' })
  })

  it('a .cmp padded differently from the .out fails', () => {
    expect(grade('a %D cell of 10', (official) => official.replace('|      5 |      5 |', '|  5     |      5 |'))).toMatchObject(failsAt(1, 'a', '  5     ', '      5 '))
    expect(grade('a %D cell of 10', (official) => official.replace('|   a    |', '| a      |'))).toMatchObject(failsAt(0, 'a', ' a      ', '   a    '))
    const allZeros = src('Inv16.tst', 'load Inv16.hdl,\noutput-list in%B1.16.1 out%B1.16.1;\nset in 0, eval, output;\n')
    const zeroCell = src('Inv16.cmp', '|        in        |       out        |\n| 0                | 1111111111111111 |\n')
    expect(testChip(INV16, allZeros, zeroCell)).toMatchObject(failsAt(1, 'in', '0', '0000000000000000'))
  })

  it("a later output-list's header line is graded as the first", () => {
    expect(grade('two output-lists', (official) => official.replace('|sel|\n| 1 |', '|sec|\n| 1 |'))).toMatchObject(failsAt(2, 'sel', 'sec', 'sel'))
    expect(grade('two output-lists', (official) => official.replace('|sel|\n| 1 |', '| sel|\n| 1 |'))).toMatchObject(failsAt(2, 'sel', ' sel', 'sel'))
    expect(grade('two output-lists', (official) => official.replace('|sel|\n| 1 |', '|sel|out|\n| 1 |'))).toMatchObject({
      status: 'error',
      failure: null,
      error: '.cmp line 3 has 2 columns, but the output list has 1',
    })
  })
})

describe("a part that is no builtin resolves from the caller's sources (#165)", () => {
  const VECTORS = import.meta.glob<string>('../../../conformance/vectors/01/Xor.{tst,cmp}', { query: '?raw', import: 'default', eager: true })
  const vector = (file: string): TestSource => ({ path: file, source: VECTORS[`../../../conformance/vectors/01/${file}`] })
  const TST = vector('Xor.tst')
  const CMP = vector('Xor.cmp')

  const xorOf = (parts: string): TestSource => ({ path: 'Xor.hdl', source: `CHIP Xor { IN a, b; OUT out; PARTS: ${parts} }` })
  const GATES = 'And(a=a, b=nb, out=x); And(a=na, b=b, out=y); Or(a=x, b=y, out=out);'
  const XOR = xorOf(`MyNot(in=a, out=na); MyNot(in=b, out=nb); ${GATES}`)
  const inverter = (name: string, parts: string): string => `CHIP ${name} { IN in; OUT out; PARTS: ${parts} }`
  const MY_INV = inverter('MyInv', 'Nand(a=in, b=in, out=out);')
  const MY_NOT_OVER_MY_INV = inverter('MyNot', 'MyInv(in=in, out=out);')

  const from = (parts: Record<string, string>): PartSource => {
    const sources = new Map(Object.entries(parts).map(([chip, source]) => [chip, { path: `${chip}.hdl`, source }]))
    return (chip) => sources.get(chip) ?? null
  }
  const grade = (parts: Record<string, string>, xor = XOR) => testChip(xor, TST, CMP, from(parts))
  const refusal = (error: string) => ({ status: 'error', chip: 'Xor', rows: null, failure: null, error })
  const expectRefused = (parts: Record<string, string>, error: string, xor = XOR): void => {
    expect(testChip(xor, TST, CMP, from(parts))).toEqual(refusal(error))
    expect(loadChipTest(xor, TST, from(parts))).toEqual(refusal(error))
  }
  const passed = { status: 'pass', chip: 'Xor', rows: { passed: 4, expected: 4 }, failure: null, error: null }

  it('passes Xor over a user MyNot, and over a MyNot built from a user MyInv', () => {
    expect(grade({ MyNot: inverter('MyNot', 'Nand(a=in, b=in, out=out);') })).toEqual(passed)
    expect(grade({ MyNot: MY_NOT_OVER_MY_INV, MyInv: MY_INV })).toEqual(passed)
  })

  it('fails at the row a wrong user MyNot gets wrong', () => {
    expect(grade({ MyNot: inverter('MyNot', 'And(a=in, b=in, out=out);') })).toEqual({
      status: 'fail',
      chip: 'Xor',
      rows: { passed: 1, expected: 4 },
      failure: { row: 2, column: 'out', expected: '1', actual: '0' },
      error: null,
    })
  })

  it('asks for a part once, and never for a builtin or the chip under test', () => {
    const over = vi.fn(from({ MyNot: MY_NOT_OVER_MY_INV, MyInv: MY_INV }))
    expect(testChip(XOR, TST, CMP, over)).toEqual(passed)
    expect(over.mock.calls).toEqual([['MyNot'], ['MyInv']])

    const back = vi.fn(from({ Foo: 'CHIP Foo { IN a, b; OUT out; PARTS: Xor(a=a, b=b, out=out); }' }))
    testChip(xorOf('Foo(a=a, b=b, out=out);'), TST, CMP, back)
    expect(back.mock.calls).toEqual([['Foo']])
  })

  it('a part the caller has no source for is still Unknown chip-part', () => {
    expect(grade({}).error).toBe('Line 1: Unknown chip-part: "MyNot"; Line 1: Unknown chip-part: "MyNot"')
    expect(grade({ MyNot: MY_NOT_OVER_MY_INV }).error).toBe('Xor › MyNot: Line 1: Unknown chip-part: "MyInv"')
  })

  it.each([
    ['a syntax error', 'CHIP MyNot {\n  IN in\n  OUT out;', "MyNot.hdl:3:3: Expected ';' but got 'OUT'"],
    ['a part that reads its own OUT', 'CHIP MyNot { IN in; OUT out, o; PARTS: Not(in=in, out=out); Not(in=out, out=o); }', 'MyNot.hdl: Line 1: Cannot use output pin as input'],
    ['a _ in a name', inverter('MyNot', 'Not(in=in, out=t_1); Not(in=t_1, out=t2); Not(in=t2, out=out);'), 'MyNot.hdl: Line 1: Name "t_1" contains "_": a name is a letter, then letters and digits'],
    ['a pin declared twice', 'CHIP MyNot { IN in, in; OUT out; PARTS: Not(in=in, out=out); }', 'MyNot.hdl: Duplicate pin name: "in"'],
    ['a CHIP name other than the one asked for', inverter('Foo', 'Not(in=in, out=out);'), 'MyNot.hdl: Wrong chip name: MyNot holds CHIP Foo'],
  ])('refuses a part file the grading path would refuse as the chip under test: %s', (_, myNot, error) => {
    expectRefused({ MyNot: myNot }, error)
  })

  it('refuses a part file below another user part the same way', () => {
    expectRefused({ MyNot: MY_NOT_OVER_MY_INV, MyInv: inverter('MyInv', 'Not(in=in, out=t_1); Not(in=t_1, out=t2); Not(in=t2, out=out);') }, 'MyInv.hdl: Line 1: Name "t_1" contains "_": a name is a letter, then letters and digits')
  })

  it('refuses any BUILTIN body in a part file', () => {
    const builtin = (name: string, body: string): string => `CHIP ${name} { IN in; OUT out; ${body} }`
    expectRefused({ MyNot: builtin('MyNot', 'BUILTIN Not;') }, "MyNot.hdl: BUILTIN Not in MyNot: a part's own file must be built from parts")
    const overDff = xorOf(`DFF(in=a, out=na); DFF(in=b, out=nb); ${GATES}`)
    expectRefused({ DFF: builtin('DFF', 'BUILTIN;') }, "DFF.hdl: BUILTIN DFF in DFF: a part's own file must be built from parts", overDff)
  })

  it('refuses a part that uses the chip under test', () => {
    const two = (name: string, part: string): string => `CHIP ${name} { IN a, b; OUT out; PARTS: ${part}(a=a, b=b, out=out); }`
    const overFoo = xorOf('Foo(a=a, b=b, out=out);')
    expect(grade({ Foo: two('Foo', 'Xor') }, overFoo).error).toBe('Line 1: Cannot use chip Xor to implement itself through Foo')
    expect(grade({ Foo: two('Foo', 'Bar'), Bar: two('Bar', 'Foo') }, overFoo).error).toBe('Line 1: Cannot use chip Foo to implement itself through Bar')
  })

  it("reports the chip under test's own refusal first, then the part files' in the order they were read", () => {
    const broken = { MyNot: inverter('MyNot', 'MyInv(in=in, out=t_1); Not(in=t_1, out=out);'), MyInv: inverter('Foo', 'Not(in=in, out=out);') }
    const underscore = 'MyNot.hdl: Line 1: Name "t_1" contains "_": a name is a letter, then letters and digits'
    expectRefused(broken, 'Line 1: Cannot use output pin as input', xorOf(`MyNot(in=a, out=na); MyNot(in=out, out=nb); ${GATES}`))
    expectRefused(broken, underscore)
    expectRefused({ ...broken, MyNot: MY_NOT_OVER_MY_INV }, 'MyInv.hdl: Wrong chip name: MyInv holds CHIP Foo')
  })

  describe('every refusal is reported in that order, whatever makes it', () => {
    const UNDERSCORE = inverter('MyNot', 'Not(in=in, out=t_1); Not(in=t_1, out=t2); Not(in=t2, out=out);')
    const SYNTAX = 'CHIP MyNot {\n  IN in\n  OUT out;'
    const WRONG_NAME = inverter('Foo', 'Not(in=in, out=out);')
    const TWO_INS = 'CHIP MyNot { IN in, in; OUT out; PARTS: Not(in=in, out=out); }'
    const unconnected = (part: string): string => `Line 1: Part "${part}" input pin "in" is not connected: the nand2tetris simulator reads it as 0; bind in=false to do the same`
    const noPin = (part: string): string => `Line 1: Part "${part}" has no pin "inn"`
    const noInn = (part: string): string => `${noPin(part)}; ${unconnected(part)}`

    it.each([
      ['a pin the part does not have', UNDERSCORE, 'MyNot(inn=a, out=na); MyNot(in=b, out=nb);', noInn('MyNot')],
      ['a part with no source', UNDERSCORE, 'MyNot(in=a, out=na); Zzz(in=b, out=nb);', 'Line 1: Unknown chip-part: "Zzz"'],
      ['itself as a part', UNDERSCORE, 'MyNot(in=a, out=na); Xor(a=b, b=b, out=nb);', 'Line 1: Cannot use chip Xor to implement itself'],
      ['an input it leaves unconnected', UNDERSCORE, 'MyNot(out=na); MyNot(in=b, out=nb);', unconnected('MyNot')],
      ['a signal it drives twice', UNDERSCORE, 'MyNot(in=a, out=na); MyNot(in=b, out=na);', 'Line 1: Signal "na" is driven by more than one part'],
      ['a signal no part drives, beside a pin declared twice', TWO_INS, 'MyNot(in=a, out=na); MyNot(in=b, out=na);', 'Line 1: Signal "nb" is read by part "And" but no part produces it'],
      ['a part with no source, beside a file that does not parse', SYNTAX, 'MyNot(in=a, out=na); Zzz(in=b, out=nb);', 'Line 1: Unknown chip-part: "Zzz"'],
      ['another part miswired, beside a file that does not parse', SYNTAX, 'MyNot(in=a, out=na); Not(inn=b, out=nb);', noInn('Not')],
      ['a read of its own OUT, beside a file that does not parse', SYNTAX, 'MyNot(in=a, out=na); Not(in=out, out=nb);', 'Line 1: Cannot use output pin as input'],
      ['another part miswired, beside a file of another chip', WRONG_NAME, 'MyNot(in=a, out=na); Not(inn=b, out=nb);', noInn('Not')],
    ])('the chip under test before a broken part file: %s', (_, myNot, inverters, error) => {
      expectRefused({ MyNot: myNot }, error, xorOf(`${inverters} ${GATES}`))
    })

    const declaring = (name: string, pins: string): string => `CHIP ${name} { ${pins} PARTS: Not(in=in, out=out); }`
    it.each([
      ['as an IN and an OUT', 'IN in, out; OUT out;', 'out'],
      ['at two widths', 'IN in[2], in; OUT out;', 'in'],
    ])('a part file with a pin declared twice, not the wires to it: %s', (_, pins, pin) => {
      expectRefused({ MyNot: declaring('MyNot', pins) }, `MyNot.hdl: Duplicate pin name: "${pin}"`)
    })

    it('a pin declared twice two files down, not the correct part file above it', () => {
      expectRefused({ MyNot: MY_NOT_OVER_MY_INV, MyInv: declaring('MyInv', 'IN in, out; OUT out;') }, 'MyInv.hdl: Duplicate pin name: "out"')
    })

    it('a signal only an unparsed part file drives, by the name the chip gives it', () => {
      const sliced = xorOf('Not(inn=b, out=nb); MyNot(in=a, out=na); And(a=na[0..3], b=b, out=out);')
      expectRefused({ MyNot: SYNTAX }, `${noInn('Not')}; Line 1: Part "And" pin "a" width 1 != slice "na[0..3]" width 4`, sliced)
    })

    it.each([
      ['refused for a name', inverter('MyInv', 'Not(in=in, out=t_1); Not(in=t_1, out=out);')],
      ['that does not parse', SYNTAX],
    ])('a miswired part file before one read later %s', (_, myInv) => {
      const myNot = inverter('MyNot', 'MyInv(in=in, out=q); Not(inn=q, out=out);')
      expectRefused({ MyNot: myNot, MyInv: myInv }, `Xor › MyNot: ${noPin('Not')}; Xor › MyNot: ${unconnected('Not')}`)
    })

    it('two miswired part files in the order read, not the order evaluated', () => {
      const unknown = (chain: string): string => `${chain}: Line 1: Unknown chip-part: "Zzz"`
      const myOr = 'CHIP MyOr { IN a, b; OUT out; PARTS: Zzz(a=a, b=b, out=out); }'
      const orFirst = xorOf('MyOr(a=x, b=y, out=out); MyNot(in=a, out=na); MyNot(in=b, out=nb); And(a=a, b=nb, out=x); And(a=na, b=b, out=y);')
      expectRefused({ MyOr: myOr, MyNot: inverter('MyNot', 'Zzz(in=in, out=out);') }, unknown('Xor › MyOr'), orFirst)

      const notFirst = xorOf('MyNot(in=a, out=na); MyNot(in=b, out=nb); And(a=a, b=nb, out=x); And(a=na, b=b, out=y); MyOr(a=x, b=y, out=out);')
      const myInv = inverter('MyInv', 'Zzz(in=in, out=out);')
      expectRefused({ MyNot: MY_NOT_OVER_MY_INV, MyOr: myOr, MyInv: myInv }, unknown('Xor › MyOr'), notFirst)
      expectRefused({ MyNot: MY_NOT_OVER_MY_INV, MyInv: myInv }, unknown('Xor › MyNot › MyInv'))
    })
  })
})

describe('a name that is a member of Object.prototype (#1154)', () => {
  it.each(['__proto__', '__defineGetter__'])('%s is refused for its "_", as any other name', (name) => {
    const hdl = { path: 'Foo.hdl', source: `CHIP Foo { IN in; OUT out; PARTS: Not(in=in, out=${name}); Not(in=${name}, out=out); }` }
    expect(testChip(hdl, { path: 'Foo.tst', source: 'output;' }, { path: 'Foo.cmp', source: '| in |' }).error).toBe(
      `Line 1: Name "${name}" contains "_": a name is a letter, then letters and digits`,
    )
  })

  const NAMES = ['constructor', 'toString', 'valueOf', 'hasOwnProperty']
  const foo = (source: string, commands: string, cmp: string, half?: string) =>
    testChip({ path: 'Foo.hdl', source }, { path: 'Foo.tst', source: `load Foo.hdl,\n${commands}` }, { path: 'Foo.cmp', source: cmp }, (chip) =>
      chip === 'Half' && half !== undefined ? { path: 'Half.hdl', source: half } : null,
    )

  it.each(NAMES)('an OUT called %s that no part drives prints 0', (name) => {
    const hdl = `CHIP Foo { IN in; OUT out, ${name}; PARTS: Not(in=in, out=out); }`
    expect(foo(hdl, `output-list ${name}%S1.16.1;\nset in 0, eval, output;\n`, '|*|\n| 0                |\n')).toMatchObject({ status: 'pass', failure: null, error: null })
  })

  it.each(NAMES)("a wire called %s fed by a part's undriven OUT of that name carries 0", (name) => {
    const half = `CHIP Half { IN in[16]; OUT out[16], ${name}[16]; PARTS: Not16(in=in, out=out); }`
    const hdl = `CHIP Foo { IN in[16]; OUT out[16]; PARTS: Half(in=in, ${name}=${name}); Add16(a=${name}, b=in, out=out); }`
    expect(foo(hdl, 'output-list out%D1.6.1;\nset in 5, eval, output;\n', '|*|\n|      5 |\n', half)).toMatchObject({ status: 'pass', failure: null, error: null })
  })
})
