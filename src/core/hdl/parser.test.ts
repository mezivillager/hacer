import { describe, it, expect } from 'vitest'
import { parseHDL } from './parser'
import { project1HdlFixtures } from './project1HdlFixtures'

// ---------------------------------------------------------------------------
// Canonical Project 1 fixtures
// ---------------------------------------------------------------------------

const {
  Nand: NAND_HDL,
  Not: NOT_HDL,
  And: AND_HDL,
  Mux4Way16: MUX4WAY16_HDL,
  Mux8Way16: MUX8WAY16_HDL,
  DMux8Way: DMUX8WAY_HDL,
} = project1HdlFixtures

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('HDL Parser', () => {
  describe('basic parsing', () => {
    it('parses Nand BUILTIN declaration', () => {
      const result = parseHDL(NAND_HDL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.name).toBe('Nand')
      expect(result.chip.inputs).toEqual([
        { name: 'a', width: 1 },
        { name: 'b', width: 1 },
      ])
      expect(result.chip.outputs).toEqual([{ name: 'out', width: 1 }])
      expect(result.chip.builtin).toBe('Nand')
      expect(result.chip.parts).toEqual([])
    })

    it('parses Not stub (empty PARTS)', () => {
      const result = parseHDL(NOT_HDL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.name).toBe('Not')
      expect(result.chip.inputs).toEqual([{ name: 'in', width: 1 }])
      expect(result.chip.outputs).toEqual([{ name: 'out', width: 1 }])
      expect(result.chip.parts).toEqual([])
    })

    it('parses And stub with IN, OUT, PARTS', () => {
      const result = parseHDL(AND_HDL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.name).toBe('And')
      expect(result.chip.inputs).toEqual([
        { name: 'a', width: 1 },
        { name: 'b', width: 1 },
      ])
      expect(result.chip.outputs).toEqual([{ name: 'out', width: 1 }])
    })

    it('rejects chip missing OUT after IN (grammar)', () => {
      const result = parseHDL(`CHIP Bad {
        IN a;
        PARTS:
      }`)
      expect(result.success).toBe(false)
    })

    it('rejects chip missing PARTS section', () => {
      const result = parseHDL(`CHIP Bad {
        IN a;
        OUT b;
      }`)
      expect(result.success).toBe(false)
    })

    it('parses Mux4Way16 with bus widths and multi-bit sel', () => {
      const result = parseHDL(MUX4WAY16_HDL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.name).toBe('Mux4Way16')
      expect(result.chip.inputs).toHaveLength(5)
      expect(result.chip.inputs[0]).toEqual({ name: 'a', width: 16 })
      expect(result.chip.inputs[4]).toEqual({ name: 'sel', width: 2 })
      expect(result.chip.outputs).toEqual([{ name: 'out', width: 16 }])
    })

    it('parses Mux8Way16 with multi-line IN declaration', () => {
      const result = parseHDL(MUX8WAY16_HDL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.name).toBe('Mux8Way16')
      expect(result.chip.inputs).toHaveLength(9)
      expect(result.chip.inputs[7]).toEqual({ name: 'h', width: 16 })
      expect(result.chip.inputs[8]).toEqual({ name: 'sel', width: 3 })
    })

    it('parses DMux8Way with many output pins', () => {
      const result = parseHDL(DMUX8WAY_HDL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.name).toBe('DMux8Way')
      expect(result.chip.outputs).toHaveLength(8)
      expect(result.chip.outputs.map((p) => p.name)).toEqual([
        'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h',
      ])
    })
  })

  describe('parts and connections', () => {
    it('parses a chip with parts and connections', () => {
      const hdl = `CHIP Not {
        IN in;
        OUT out;
        PARTS:
        Nand(a=in, b=in, out=out);
      }`
      const result = parseHDL(hdl)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts).toHaveLength(1)
      expect(result.chip.parts[0].name).toBe('Nand')
      expect(result.chip.parts[0].connections).toEqual([
        { internal: 'a', external: 'in' },
        { internal: 'b', external: 'in' },
        { internal: 'out', external: 'out' },
      ])
    })

    it('parses multiple parts', () => {
      const hdl = `CHIP And {
        IN a, b;
        OUT out;
        PARTS:
        Nand(a=a, b=b, out=nandOut);
        Not(in=nandOut, out=out);
      }`
      const result = parseHDL(hdl)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts).toHaveLength(2)
      expect(result.chip.parts[0].name).toBe('Nand')
      expect(result.chip.parts[0].connections).toEqual([
        { internal: 'a', external: 'a' },
        { internal: 'b', external: 'b' },
        { internal: 'out', external: 'nandOut' },
      ])
      expect(result.chip.parts[1].name).toBe('Not')
      expect(result.chip.parts[1].connections).toEqual([
        { internal: 'in', external: 'nandOut' },
        { internal: 'out', external: 'out' },
      ])
    })

    it('parses sub-bus connections', () => {
      const hdl = `CHIP Test {
        IN in[16];
        OUT out[8];
        PARTS:
        Foo(a=in[0..7], out=out);
      }`
      const result = parseHDL(hdl)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts[0].connections[0]).toEqual({
        internal: 'a', external: 'in', externalSlice: { start: 0, end: 7 },
      })
    })

    it('parses single-bit sub-bus', () => {
      const hdl = `CHIP Test {
        IN in[16];
        OUT out;
        PARTS:
        Not(in=in[3], out=out);
      }`
      const result = parseHDL(hdl)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts[0].connections[0]).toEqual({
        internal: 'in', external: 'in', externalSlice: { start: 3, end: 3 },
      })
    })

    it('parses true/false literal connections', () => {
      const hdl = `CHIP Test {
        IN in;
        OUT out;
        PARTS:
        Nand(a=in, b=true, out=out);
      }`
      const result = parseHDL(hdl)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts[0].connections[1]).toEqual({
        internal: 'b', external: 'true',
      })
    })

    it('parses false literal connections', () => {
      const hdl = `CHIP Test {
        IN in;
        OUT out;
        PARTS:
        Or(a=in, b=false, out=out);
      }`
      const result = parseHDL(hdl)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts[0].connections[1]).toEqual({
        internal: 'b', external: 'false',
      })
    })
  })

  describe('comments', () => {
    it('ignores line comments', () => {
      const hdl = `// This is a comment
      CHIP Not {
        IN in; // input
        OUT out;
        PARTS:
        // implementation
      }`
      const result = parseHDL(hdl)
      expect(result.success).toBe(true)
    })

    it('ignores block comments', () => {
      const hdl = `/* block */
      CHIP Not { /* name */
        IN in; OUT out;
        PARTS: /* empty */
      }`
      const result = parseHDL(hdl)
      expect(result.success).toBe(true)
    })

    it('ignores doc comments (/** ... */)', () => {
      const hdl = `/**
       * This is a doc comment
       */
      CHIP Not {
        IN in; OUT out;
        PARTS:
      }`
      const result = parseHDL(hdl)
      expect(result.success).toBe(true)
    })

    it('ignores quadruple-slash comments (////)', () => {
      const hdl = `CHIP Not {
        IN in; OUT out;
        PARTS:
        //// Replace this comment with your code.
      }`
      const result = parseHDL(hdl)
      expect(result.success).toBe(true)
    })

    it('reports error for unterminated block comment', () => {
      const result = parseHDL(`CHIP X {
        IN a; OUT b; PARTS:
      } /* this comment never closes`)
      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.errors[0].message).toContain('Unterminated block comment')
    })

    it('reports error for unterminated block comment before any tokens', () => {
      const result = parseHDL(`/* no end`)
      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.errors[0].message).toContain('Unterminated block comment')
    })
  })

  describe('error handling', () => {
    it('reports error for missing semicolon after IN', () => {
      const result = parseHDL(`CHIP Not { IN in OUT out; PARTS: }`)
      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.errors).toHaveLength(1)
      expect(result.errors[0].message).toContain(';')
      expect(result.errors[0].line).toBeGreaterThan(0)
    })

    it('reports error for missing CHIP keyword', () => {
      const result = parseHDL(`Not { IN in; OUT out; PARTS: }`)
      expect(result.success).toBe(false)
    })

    it('reports error with line number', () => {
      const result = parseHDL(`CHIP Not {\n  IN in;\n  OUT \n}`)
      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.errors[0].line).toBeGreaterThanOrEqual(3)
    })

    it('reports error for empty input', () => {
      const result = parseHDL('')
      expect(result.success).toBe(false)
    })

    it('reports error for unclosed brace', () => {
      const result = parseHDL(`CHIP Not { IN in; OUT out; PARTS:`)
      expect(result.success).toBe(false)
    })

    it('reports error for missing chip name', () => {
      const result = parseHDL(`CHIP { IN in; OUT out; PARTS: }`)
      expect(result.success).toBe(false)
    })

    it('error column is correct', () => {
      const result = parseHDL(`CHIP Not { IN in OUT out; PARTS: }`)
      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.errors[0].column).toBeGreaterThan(0)
    })

    it('rejects trailing tokens after closing brace', () => {
      const result = parseHDL(`CHIP Not {
        IN in;
        OUT out;
        PARTS:
      } extra`)
      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.errors[0].message).toContain('Unexpected token')
    })

    it('rejects zero pin width', () => {
      const result = parseHDL(`CHIP Bad {
        IN a[0];
        OUT b;
        PARTS:
      }`)
      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.errors[0].message).toContain('pin width')
    })

    it("refuses a pin wider than MAX_PIN_WIDTH at the width's line and column (#878)", () => {
      expect(parseHDL('CHIP W {\n  IN a[33];\n  OUT out;\n  PARTS:\n}')).toEqual({
        success: false,
        errors: [{ line: 2, column: 8, message: 'Pin "a" width 33 is wider than 32 bits, the widest bus HACER evaluates' }],
      })
      expect(parseHDL('CHIP W {\n  IN a;\n  OUT out[99999999999999999999];\n  PARTS:\n}')).toEqual({
        success: false,
        errors: [
          { line: 3, column: 11, message: 'Pin "out" width 99999999999999999999 is wider than 32 bits, the widest bus HACER evaluates' },
        ],
      })
      expect(parseHDL('CHIP W { IN a[32]; OUT out; PARTS: }')).toMatchObject({ success: true, chip: { inputs: [{ name: 'a', width: 32 }] } })
    })

    it("rejects BUILTIN without chip name", () => {
      const result = parseHDL(`CHIP X {
        IN a;
        OUT b;
        PARTS:
        BUILTIN;
      }`)
      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.errors.some((e) => e.message.includes('BUILTIN'))).toBe(true)
    })

    it('rejects CLOCKED section with explicit unsupported message', () => {
      const result = parseHDL(`CHIP RegLike {
        IN in;
        OUT out;
        CLOCKED in;
        PARTS:
      }`)
      expect(result.success).toBe(false)
      if (result.success) return
      const clockedError = result.errors.find((error) => error.message.includes('CLOCKED'))
      expect(clockedError?.message).toBe("Unsupported section 'CLOCKED' in Phase 0.5 parser scope")
    })

    it('rejects CLOCKED content inside PARTS block with explicit unsupported message', () => {
      const result = parseHDL(`CHIP RegLike {
        IN in;
        OUT out;
        PARTS:
        CLOCKED in;
      }`)
      expect(result.success).toBe(false)
      if (result.success) return
      const clockedError = result.errors.find((error) => error.message.includes('CLOCKED'))
      expect(clockedError?.message).toBe("Unsupported section 'CLOCKED' in Phase 0.5 parser scope")
    })

    it('rejects descending sub-bus ranges', () => {
      const result = parseHDL(`CHIP BadRange {
        IN in[16];
        OUT out[8];
        PARTS:
        Foo(a=in[8..0], out=out);
      }`)
      expect(result.success).toBe(false)
      if (result.success) return
      const rangeError = result.errors.find((error) => error.message.includes('sub-bus range'))
      expect(rangeError?.message).toBe("Invalid sub-bus range '8..0'; expected start <= end")
    })

    it('fails clearly on missing closing brace', () => {
      const result = parseHDL(`CHIP Bad {
        IN in[16];
        OUT out[8];
        PARTS:
        Foo(a=in[0..7], out=out);
      `)
      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.errors.some((error) => error.message.includes("Expected '}'"))).toBe(true)
    })
  })

  describe('complete implementations (chips with real PARTS)', () => {
    const NOT_IMPL = `CHIP Not {
      IN in;
      OUT out;
      PARTS:
      Nand(a=in, b=in, out=out);
    }`

    const AND_IMPL = `CHIP And {
      IN a, b;
      OUT out;
      PARTS:
      Nand(a=a, b=b, out=nandOut);
      Not(in=nandOut, out=out);
    }`

    const OR_IMPL = `CHIP Or {
      IN a, b;
      OUT out;
      PARTS:
      Not(in=a, out=notA);
      Not(in=b, out=notB);
      Nand(a=notA, b=notB, out=out);
    }`

    const XOR_IMPL = `CHIP Xor {
      IN a, b;
      OUT out;
      PARTS:
      Not(in=a, out=notA);
      Not(in=b, out=notB);
      And(a=a, b=notB, out=aAndNotB);
      And(a=notA, b=b, out=notAAndB);
      Or(a=aAndNotB, b=notAAndB, out=out);
    }`

    const MUX_IMPL = `CHIP Mux {
      IN a, b, sel;
      OUT out;
      PARTS:
      Not(in=sel, out=notSel);
      And(a=a, b=notSel, out=aAndNotSel);
      And(a=b, b=sel, out=bAndSel);
      Or(a=aAndNotSel, b=bAndSel, out=out);
    }`

    const DMUX_IMPL = `CHIP DMux {
      IN in, sel;
      OUT a, b;
      PARTS:
      Not(in=sel, out=notSel);
      And(a=in, b=notSel, out=a);
      And(a=in, b=sel, out=b);
    }`

    const OR8WAY_IMPL = `CHIP Or8Way {
      IN in[8];
      OUT out;
      PARTS:
      Or(a=in[0], b=in[1], out=or01);
      Or(a=in[2], b=in[3], out=or23);
      Or(a=in[4], b=in[5], out=or45);
      Or(a=in[6], b=in[7], out=or67);
      Or(a=or01, b=or23, out=or0123);
      Or(a=or45, b=or67, out=or4567);
      Or(a=or0123, b=or4567, out=out);
    }`

    const MUX4WAY16_IMPL = `CHIP Mux4Way16 {
      IN a[16], b[16], c[16], d[16], sel[2];
      OUT out[16];
      PARTS:
      Mux16(a=a, b=b, sel=sel[0], out=ab);
      Mux16(a=c, b=d, sel=sel[0], out=cd);
      Mux16(a=ab, b=cd, sel=sel[1], out=out);
    }`

    it('parses Not with 1 part and 3 connections', () => {
      const result = parseHDL(NOT_IMPL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts).toHaveLength(1)
      expect(result.chip.parts[0].name).toBe('Nand')
      expect(result.chip.parts[0].connections).toHaveLength(3)
    })

    it('parses And with 2 parts and internal wire', () => {
      const result = parseHDL(AND_IMPL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts).toHaveLength(2)
      expect(result.chip.parts[0].connections[2]).toEqual({
        internal: 'out', external: 'nandOut',
      })
      expect(result.chip.parts[1].connections[0]).toEqual({
        internal: 'in', external: 'nandOut',
      })
    })

    it('parses Or with 3 parts', () => {
      const result = parseHDL(OR_IMPL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts).toHaveLength(3)
    })

    it('parses Xor with 5 parts', () => {
      const result = parseHDL(XOR_IMPL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts).toHaveLength(5)
    })

    it('parses Mux with 4 parts', () => {
      const result = parseHDL(MUX_IMPL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts).toHaveLength(4)
    })

    it('parses DMux with 3 parts', () => {
      const result = parseHDL(DMUX_IMPL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts).toHaveLength(3)
    })

    it('parses Or8Way with sub-bus indexing on all inputs', () => {
      const result = parseHDL(OR8WAY_IMPL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts).toHaveLength(7)
      expect(result.chip.parts[0].connections[0]).toEqual({
        internal: 'a', external: 'in', externalSlice: { start: 0, end: 0 },
      })
      expect(result.chip.parts[0].connections[1]).toEqual({
        internal: 'b', external: 'in', externalSlice: { start: 1, end: 1 },
      })
    })

    it('parses Mux4Way16 with sub-bus sel indexing', () => {
      const result = parseHDL(MUX4WAY16_IMPL)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.chip.parts).toHaveLength(3)
      expect(result.chip.parts[0].connections[2]).toEqual({
        internal: 'sel', external: 'sel', externalSlice: { start: 0, end: 0 },
      })
      expect(result.chip.parts[2].connections[2]).toEqual({
        internal: 'sel', external: 'sel', externalSlice: { start: 1, end: 1 },
      })
    })
  })

  describe('all 16 chip-name fixtures parse', () => {
    it('contains exactly 16 Project 1 HDL fixtures', () => {
      expect(Object.keys(project1HdlFixtures)).toHaveLength(16)
    })

    for (const [name, hdl] of Object.entries(project1HdlFixtures)) {
      it(`parses ${name}.hdl without errors`, () => {
        const result = parseHDL(hdl)
        expect(result.success).toBe(true)
        if (result.success) {
          expect(result.chip.name).toBe(name)
        }
      })
    }
  })
})

describe('HDL Parser — a name that is a member of Object.prototype (#1154)', () => {
  const NAMES = ['constructor', 'toString', 'valueOf', 'hasOwnProperty']

  it.each(NAMES)('%s is a chip name', (name) => {
    expect(parseHDL(`CHIP ${name} { IN in; OUT out; PARTS: }`)).toMatchObject({ success: true, chip: { name } })
  })

  it.each(NAMES)('%s is a part name', (name) => {
    expect(parseHDL(`CHIP Foo { IN in; OUT out; PARTS: ${name}(in=in, out=out); }`)).toMatchObject({ success: true, chip: { parts: [{ name }] } })
  })

  it.each(NAMES)("%s is a pin name, the chip's and a part's", (name) => {
    expect(parseHDL(`CHIP Foo { IN ${name}[2]; OUT out; PARTS: Bar(${name}=${name}, out=out); }`)).toMatchObject({
      success: true,
      chip: { inputs: [{ name, width: 2 }], parts: [{ connections: [{ internal: name, external: name }, { internal: 'out' }] }] },
    })
  })

  it.each(NAMES)('%s is a wire name', (name) => {
    expect(parseHDL(`CHIP Foo { IN in; OUT out; PARTS: Not(in=in, out=${name}); Not(in=${name}, out=out); }`)).toMatchObject({
      success: true,
      chip: { parts: [{ connections: [{}, { external: name }] }, { connections: [{ external: name }, {}] }] },
    })
  })
})

// ── #357 — a slice on the part's own pin ───────────────────────────────────────────────────────
// `Not16(in[0]=a)` is legal nand2tetris HDL and is required from Project 2 onward. The grammar
// is symmetric: both sides of a wire are `Name SubBus?` (the reference Ohm grammar's `WireSide`,
// ../web-ide/simulator/src/languages/grammars/hdl.ohm), so the same `[n]` / `[n..m]` production
// applies to the part's pin and to the signal, independently.
describe('HDL Parser — part-pin slices (#357)', () => {
  it('parses a single-bit slice on a part pin', () => {
    const result = parseHDL('CHIP C { IN a; OUT b[16]; PARTS: Not16(in[0]=a, out=b); }')
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.chip.parts[0].connections).toEqual([
      { internal: 'in', internalSlice: { start: 0, end: 0 }, external: 'a' },
      { internal: 'out', external: 'b' },
    ])
  })

  it('parses a range slice on a part pin', () => {
    const result = parseHDL('CHIP C { IN a[8]; OUT b[16]; PARTS: Not16(in[0..7]=a, out=b); }')
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.chip.parts[0].connections[0]).toEqual({
      internal: 'in', internalSlice: { start: 0, end: 7 }, external: 'a',
    })
  })

  it('parses slices on both sides of one connection, kept apart', () => {
    const result = parseHDL('CHIP C { IN bus[16]; OUT b[16]; PARTS: Not16(in[0..7]=bus[8..15], out=b); }')
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.chip.parts[0].connections[0]).toEqual({
      internal: 'in',
      internalSlice: { start: 0, end: 7 },
      external: 'bus',
      externalSlice: { start: 8, end: 15 },
    })
  })

  it('parses a slice on an output part pin', () => {
    const result = parseHDL('CHIP C { IN a[16]; OUT b; PARTS: Not16(in=a, out[3]=b); }')
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.chip.parts[0].connections[1]).toEqual({
      internal: 'out', internalSlice: { start: 3, end: 3 }, external: 'b',
    })
  })

  it('parses the Or8Way shape: one part pin bound bit by bit', () => {
    const result = parseHDL('CHIP C { IN a, b; OUT o; PARTS: Or8Way(in[0]=a, in[1]=b, out=o); }')
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.chip.parts[0].connections.slice(0, 2)).toEqual([
      { internal: 'in', internalSlice: { start: 0, end: 0 }, external: 'a' },
      { internal: 'in', internalSlice: { start: 1, end: 1 }, external: 'b' },
    ])
  })

  it('accepts a slice on a part pin bound to a literal', () => {
    const result = parseHDL('CHIP C { IN a; OUT b[16]; PARTS: Not16(in[0]=true, out=b); }')
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.chip.parts[0].connections[0]).toEqual({
      internal: 'in', internalSlice: { start: 0, end: 0 }, external: 'true',
    })
  })

  it('rejects a reversed range on a part pin, with a span', () => {
    const result = parseHDL(`CHIP C {
      IN a[8];
      OUT b[16];
      PARTS:
      Not16(in[7..0]=a, out=b);
    }`)
    expect(result.success).toBe(false)
    if (result.success) return
    const rangeError = result.errors.find((error) => error.message.includes('sub-bus range'))
    expect(rangeError?.message).toBe("Invalid sub-bus range '7..0'; expected start <= end")
    expect(rangeError?.line).toBe(5)
    expect(rangeError?.column).toBeGreaterThan(0)
  })
})

describe('HDL Parser — the reference builtin form, without PARTS:', () => {
  it('reads a bare `BUILTIN;` as the chip\'s own builtin', () => {
    const result = parseHDL('CHIP And16 {\n  IN a[16], b[16];\n  OUT out[16];\n  BUILTIN;\n}')
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.chip).toEqual({
      name: 'And16',
      inputs: [{ name: 'a', width: 16 }, { name: 'b', width: 16 }],
      outputs: [{ name: 'out', width: 16 }],
      parts: [],
      builtin: 'And16',
    })
  })

  it('reads `BUILTIN <Name>;` as that builtin', () => {
    const result = parseHDL('CHIP Xor { IN a, b; OUT out; BUILTIN Nand; }')
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.chip.builtin).toBe('Nand')
    expect(result.chip.parts).toEqual([])
  })

  it('rejects anything after the builtin but the closing brace', () => {
    const result = parseHDL('CHIP Xor { IN a, b; OUT out; BUILTIN; Nand(a=a, b=b, out=out); }')
    expect(result.success).toBe(false)
  })
})
