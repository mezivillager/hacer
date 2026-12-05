/** Represents a column in a .cmp file. */
export interface CmpColumn {
  /** The name of the column (trimmed string). */
  name: string
  /** The 0-based index of this column in the table. */
  index: number
}

/** A line after the header: a data row, or the header line of a later output-list. */
export interface CmpRow {
  /** Each cell read as a number, NaN when it is not one; grading compares `cells`, never these. */
  values: number[]
  /** Each cell as written between its pipes, padding included. */
  cells: string[]
  /** The 1-based line in the file. */
  line: number
}

/** A structured representation of a fully parsed .cmp file. */
export interface CmpFile {
  /** The ordered list of columns found in the .cmp file header. */
  columns: CmpColumn[]
  /** The header line's cells as written between its pipes, padding included. */
  header: string[]
  /** Every line after the header, in order. */
  rows: CmpRow[]
}

export interface CmpParseError {
  line: number
  column: number
  message: string
}

/** Discriminated union returned by `parseCmp`. */
export type CmpParseResult =
  | { success: true; file: CmpFile }
  | { success: false; errors: CmpParseError[] }

function toPipeCells(
  rawLine: string,
  lineNumber: number,
  errors: CmpParseError[],
): string[] | null {
  const line = rawLine.trim()

  if (!line.startsWith('|') || !line.endsWith('|')) {
    errors.push({
      line: lineNumber,
      column: 1,
      message: `CMP line ${lineNumber} must be pipe-delimited`,
    })
    return null
  }

  return line.slice(1, -1).split('|')
}

function cellValue(cell: string): number {
  const text = cell.trim()
  if (text === '') return 0
  if (text.length > 1 && /^[01]+$/.test(text)) return Number.parseInt(text, 2)
  return /^-?\d+$/.test(text) ? Number.parseInt(text, 10) : Number.NaN
}

/**
 * Parses a `.cmp` into its lines of cells, kept as text: which line is a header, and how each is graded, is the engine's.
 *
 * @param source - Full `.cmp` file contents
 * @returns Discriminated union: `{ success: true, file }` or `{ success: false, errors }`
 */
export function parseCmp(source: string): CmpParseResult {
  const errors: CmpParseError[] = []

  if (!source.trim()) {
    return {
      success: false,
      errors: [{ line: 1, column: 1, message: 'Empty input' }],
    }
  }

  const rawLines = source.replace(/\r\n/g, '\n').split('\n')

  // Build list of non-empty lines preserving their original 1-based line numbers
  const nonEmptyLines: { text: string; lineNumber: number }[] = []
  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim()
    if (trimmed.length > 0) {
      nonEmptyLines.push({ text: trimmed, lineNumber: i + 1 })
    }
  }

  const headerCells = toPipeCells(nonEmptyLines[0].text, nonEmptyLines[0].lineNumber, errors)
  if (headerCells === null) {
    return { success: false, errors }
  }

  const columns: CmpColumn[] = headerCells.map((cell, index) => ({ name: cell.trim(), index }))

  const rows: CmpRow[] = []
  for (const { text, lineNumber } of nonEmptyLines.slice(1)) {
    const cells = toPipeCells(text, lineNumber, errors)
    if (cells !== null) rows.push({ values: cells.map(cellValue), cells, line: lineNumber })
  }

  if (errors.length > 0) {
    return { success: false, errors }
  }

  return { success: true, file: { columns, header: headerCells, rows } }
}
