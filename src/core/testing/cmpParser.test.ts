import { describe, expect, it } from 'vitest'

import type { CmpParseResult } from './cmpParser'
import { parseCmp } from './cmpParser'
import { project1CmpFixtures } from './project1CmpFixtures'

function expectSuccess(result: CmpParseResult) {
  expect(result.success).toBe(true)
  if (!result.success) throw new Error('Expected success')
  return result.file
}

const NAND_CMP = `| a | b |out|
| 0 | 0 | 1 |
| 0 | 1 | 1 |
| 1 | 0 | 1 |
| 1 | 1 | 0 |`

const NOT_CMP = `|in |out|
| 0 | 1 |
| 1 | 0 |`

const MUX4WAY16_CMP = `|        a         |        b         |        c         |        d         | sel  |       out        |
| 0000000000000000 | 0000000000000000 | 0000000000000000 | 0000000000000000 |  00  | 0000000000000000 |
| 0000000000000000 | 0000000000000000 | 0000000000000000 | 0000000000000000 |  01  | 0000000000000000 |`

describe('CMP Parser', () => {
  describe('parsing', () => {
    it('parses Nand.cmp header and rows', () => {
      const cmp = expectSuccess(parseCmp(NAND_CMP))

      expect(cmp.columns.map((column) => column.name)).toEqual(['a', 'b', 'out'])
      expect(cmp.rows).toHaveLength(4)
      expect(cmp.rows[0]?.cells).toEqual([' 0 ', ' 0 ', ' 1 '])
      expect(cmp.rows[3]?.cells).toEqual([' 1 ', ' 1 ', ' 0 '])
    })

    it('parses Not.cmp', () => {
      const cmp = expectSuccess(parseCmp(NOT_CMP))

      expect(cmp.columns.map((column) => column.name)).toEqual(['in', 'out'])
      expect(cmp.rows).toHaveLength(2)
      expect(cmp.rows[0]?.cells).toEqual([' 0 ', ' 1 '])
      expect(cmp.rows[1]?.cells).toEqual([' 1 ', ' 0 '])
    })

    it('parses multi-bit binary values (Mux4Way16.cmp)', () => {
      const cmp = expectSuccess(parseCmp(MUX4WAY16_CMP))

      expect(cmp.columns.map((column) => column.name)).toEqual([
        'a',
        'b',
        'c',
        'd',
        'sel',
        'out',
      ])
      expect(cmp.rows).toHaveLength(2)
      expect(cmp.rows[0]?.cells).toEqual([...Array<string>(4).fill(' 0000000000000000 '), '  00  ', ' 0000000000000000 '])
      expect(cmp.rows[1]?.cells[4]).toBe('  01  ')
    })

    it('keeps a binary cell such as 0001001000110100 as its text', () => {
      const cmp = expectSuccess(
        parseCmp(`|    val     |
| 0001001000110100 |`),
      )

      expect(cmp.rows[0]?.cells[0]).toBe(' 0001001000110100 ')
    })

    it('handles empty lines gracefully', () => {
      const cmp = expectSuccess(
        parseCmp(`| a |
| 0 |

| 1 |`),
      )

      expect(cmp.rows).toHaveLength(2)
    })

    it('returns Empty input error for empty string', () => {
      const result = parseCmp('')

      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errors[0]?.message).toBe('Empty input')
      }
    })

    it('returns Empty input error for whitespace-only string', () => {
      const result = parseCmp('   \n  \n  ')

      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errors[0]?.message).toBe('Empty input')
      }
    })

    it('reports accurate line numbers when blank lines are present', () => {
      const result = parseCmp(`| a | b |

0`)

      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errors[0]?.line).toBe(3)
        expect(result.errors[0]?.message).toMatch(/pipe-delimited/i)
      }
    })

    it('keeps every cell as written between its pipes, padding included', () => {
      const cmp = expectSuccess(parseCmp(MUX4WAY16_CMP))

      expect(cmp.header[4]).toBe(' sel  ')
      expect(cmp.rows[1]?.cells[4]).toBe('  01  ')
      expect(cmp.rows[1]?.line).toBe(3)
    })

    it('keeps a cell that is not a number as text', () => {
      const cmp = expectSuccess(parseCmp(`| a  | b  | c  | d |
|12abc| 000A | 0+ | * |`))

      expect(cmp.rows[0]?.cells).toEqual(['12abc', ' 000A ', ' 0+ ', ' * '])
    })

    it('parses a line with another column count, which the engine grades against its output-list', () => {
      const cmp = expectSuccess(parseCmp(`| a | b |
| 0 | 1 |
| a |
| 0 |`))

      expect(cmp.rows.map((row) => row.cells)).toEqual([[' 0 ', ' 1 '], [' a '], [' 0 ']])
    })

    it('returns errors on malformed row without pipe boundaries', () => {
      const result = parseCmp(`| a |
0`)

      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errors[0]?.message).toMatch(/pipe-delimited/i)
      }
    })
  })

  describe('all Project 1 CMP files parse', () => {
    it('contains exactly 16 fixture entries', () => {
      expect(Object.keys(project1CmpFixtures)).toHaveLength(16)
    })

    for (const [name, cmpStr] of Object.entries(project1CmpFixtures)) {
      it(`parses ${name}.cmp without errors`, () => {
        const result = parseCmp(cmpStr)

        expect(result.success).toBe(true)
        if (result.success) {
          expect(result.file.columns.length).toBeGreaterThan(0)
          expect(result.file.rows.length).toBeGreaterThan(0)
        }
      })
    }
  })
})
