// src/core/testing/engine.ts
import type { ChipDefinition } from '../chips/types'
import type { ChipRegistry } from '../chips/registry'
import { ChipCompileError, evaluateChip } from '../chips/evaluateChip'
import { parseHDL } from '../hdl/parser'
import type { TSTOutputColumn, TSTScript } from './types'
import type { CmpFile } from './cmpParser'
import { valueCell } from './formatColumnValue'
import { headerCell } from './headerCell'
import { TIME_COLUMN } from './tstParser'

export interface RunTestOptions {
  registry: ChipRegistry
  chip?: ChipDefinition
  cmpData?: CmpFile
  loadCmpFile?: (filename: string) => CmpFile | null
  maxDepth?: number
}

export interface OutputRow {
  values: Record<string, number>
}

export interface TestFailure {
  /** The `.cmp`'s line after its first, counted from 0 (its data row, under one output-list); its first line is `HEADER_ROW`. */
  row: number
  column: string
  expected: string
  actual: string
}

export interface TestResult {
  passed: boolean
  totalSteps: number
  passedSteps: number
  outputRows: OutputRow[]
  firstFailure: TestFailure | null
  error: string | null
}

/**
 * Chip name from a `.tst` `load` filename — strip the last extension (`Not.hdl` → `Not`).
 * A leading-dot name (dot at index 0) has no real extension, so it is returned unchanged.
 * Exported for unit testing; not part of the package's public surface (`index.ts`).
 */
export function stripExt(filename: string): string {
  const dot = filename.lastIndexOf('.')
  return dot > 0 ? filename.slice(0, dot) : filename
}

/** The commands a run executes: as the reference's run() does, it ends at the first `!`. */
export function commandsRun(script: TSTScript): TSTScript['commands'] {
  const end = script.commands.findIndex((cmd) => cmd.type === 'break')
  return end < 0 ? script.commands : script.commands.slice(0, end)
}

/**
 * Names a `.tst` may use for a chip, each with its width when known: its input and output pins
 * and, for an HDL chip, the wires between its parts, which the reference IDE resolves as well and
 * sizes from the part pin that writes them.
 */
function pinWidths(chip: ChipDefinition, registry: ChipRegistry): Map<string, number | undefined> {
  const widths = new Map<string, number | undefined>([...chip.inputs, ...chip.outputs].map((p) => [p.name, p.width]))
  if (chip.implementation.type !== 'hdl') return widths
  const parsed = parseHDL(chip.implementation.source)
  if (!parsed.success) return widths
  for (const part of parsed.chip.parts) {
    const outputs = registry.get(part.name)?.outputs ?? []
    for (const { internal, internalSlice, external, externalSlice } of part.connections) {
      if (external === 'true' || external === 'false' || widths.get(external) !== undefined) continue
      const pin = externalSlice ? undefined : outputs.find((p) => p.name === internal)
      widths.set(external, pin && (internalSlice ? internalSlice.end - internalSlice.start + 1 : pin.width))
    }
  }
  return widths
}

/** Each bare output-list name at its pin's width, as the reference IDE sizes it once it holds the chip. */
function resolveColumns(columns: readonly TSTOutputColumn[], widths: ReadonlyMap<string, number | undefined>): TSTOutputColumn[] {
  return columns.map((column) => {
    const width = column.widthFromChip ? widths.get(column.name) : undefined
    return width === undefined ? column : { ...column, width }
  })
}

/** The script with each bare output-list name at its pin's width. */
export function resolveOutputColumns(script: TSTScript, chip: ChipDefinition): TSTScript {
  const widths = new Map([...chip.inputs, ...chip.outputs].map((pin) => [pin.name, pin.width]))
  return { commands: script.commands.map((cmd) => (cmd.type === 'output-list' ? { ...cmd, columns: resolveColumns(cmd.columns, widths) } : cmd)) }
}

/** The row of a failure in a `.cmp`'s first line, which comes before its data row 0. */
const HEADER_ROW = -1

/** A `.cmp`'s data rows under a script: its lines less one header line per output-list, the first always one. */
export function cmpDataRows(script: TSTScript, cmp: CmpFile): number {
  const lists = commandsRun(script).filter((cmd) => cmd.type === 'output-list').length
  return Math.max(0, cmp.rows.length + 1 - Math.max(1, lists))
}

type Grade = string | TestFailure | null

const matches = (cell: string, printed: string): boolean => cell === printed || /^\*+$/.test(cell.trim())

/**
 * A `.cmp` line graded as the reference grades it: as text, cell by cell, padding kept, a `*` cell
 * matching anything. A cell whose text differs is reported before one whose padding alone does.
 */
function gradeLine(cells: readonly string[], printed: readonly string[], columns: readonly TSTOutputColumn[], row: number, where: string): Grade {
  if (cells.length !== printed.length) return `${where} has ${cells.length} columns, but the output list has ${printed.length}`
  const differing = cells.flatMap((cell, i) => (matches(cell, printed[i]) ? [] : [i]))
  const index = differing.find((i) => cells[i].trim() !== printed[i].trim()) ?? differing[0]
  if (index === undefined) return null
  const shown = (text: string): string => (cells[index].trim() === printed[index].trim() ? text : text.trim())
  return { row, column: columns[index].name, expected: shown(cells[index]), actual: shown(printed[index]) }
}

/**
 * A `.cmp` read as the reference prints its `.out`: a header line at each output-list, graded at
 * the next row or at the end, and a line per output; its first line is always a header.
 */
function cmpWalk(script: TSTScript, resolve: (columns: readonly TSTOutputColumn[]) => readonly TSTOutputColumn[]) {
  let cmp: CmpFile | undefined
  let next = 0
  let passed = 0
  let due: TSTOutputColumn[][] = []
  const cellsAt = (line: number): readonly string[] => (line === 0 ? cmp?.header : cmp?.rows[line - 1].cells) ?? []
  const lines = (): number => (cmp ? cmp.rows.length + 1 : 0)
  const grade = (columns: readonly TSTOutputColumn[], printed: (column: TSTOutputColumn) => string): Grade => {
    const resolved = resolve(columns)
    const where = next === 0 ? '.cmp' : `.cmp line ${cmp?.rows[next - 1].line}`
    const graded = gradeLine(cellsAt(next), resolved.map(printed), resolved, next === 0 ? HEADER_ROW : next - 1, where)
    next++
    return graded
  }
  const headers = (): Grade => {
    for (const columns of due.splice(0)) {
      const graded = grade(columns, headerCell)
      if (graded !== null) return graded
    }
    return null
  }
  return {
    use(file: CmpFile): void {
      cmp = file
      next = 0
      passed = 0
    },
    list(columns: TSTOutputColumn[]): void {
      due.push(columns)
    },
    row(values: Record<string, number>, columns: TSTOutputColumn[], printedRows: number): Grade {
      if (!cmp) {
        due = []
        return null
      }
      if (next === 0 && due.length === 0) due = [columns]
      if (next + due.length >= lines()) return `Output row count ${printedRows} exceeds .cmp row count ${cmpDataRows(script, cmp)}`
      const graded = headers() ?? grade(columns, (column) => valueCell(values[column.name] ?? 0, column))
      if (graded === null) passed++
      return graded
    },
    end(printedRows: number): Grade {
      if (!cmp) return null
      const printed = Math.max(1, next + due.length)
      if (printed < lines()) return `Output row count ${printedRows} is fewer than .cmp row count ${cmpDataRows(script, cmp)}`
      if (printed > lines()) return `.cmp has ${lines()} lines, but the run prints ${printed}`
      return headers()
    },
    passed: (): number => passed,
  }
}

/** What each pin and wire of the active chip holds: a `set` writes one, an evaluation the outputs and wires. */
function chipPins(registry: ChipRegistry, maxDepth: number | undefined) {
  let pins: Record<string, number> = {}
  /** The error that stopped it, or null. */
  const evaluate = (chip: ChipDefinition): string | null => {
    try {
      Object.assign(pins, evaluateChip(chip, pins, registry, { maxDepth, onWires: (wires) => Object.assign(pins, wires) }))
      return null
    } catch (e) {
      return e instanceof ChipCompileError ? e.refusals.join('; ') : e instanceof Error ? e.message : String(e)
    }
  }
  return {
    evaluate,
    /** A fresh chip, as the reference's page loads one: every input 0, and evaluated. */
    load(chip: ChipDefinition): string | null {
      pins = Object.fromEntries(chip.inputs.map((pin) => [pin.name, 0]))
      return evaluate(chip)
    },
    set(name: string, value: number): void {
      pins[name] = value
    },
    /** `time` is the reference's clock, whatever the chip holds under that name; no command the parser takes moves it from 0. */
    read: (name: string): number => (name !== TIME_COLUMN && Object.prototype.hasOwnProperty.call(pins, name) ? pins[name] : 0),
  }
}

export function runTest(script: TSTScript, options: RunTestOptions): TestResult {
  const { registry, maxDepth } = options
  const pins = chipPins(registry, maxDepth)
  let activeChip: ChipDefinition | null = options.chip ?? null
  let outputList: TSTOutputColumn[] = []
  const cmpExplicit = options.cmpData !== undefined
  const outputRows: OutputRow[] = []

  const fail = (error: string): TestResult => ({
    passed: false,
    totalSteps: outputRows.length,
    passedSteps: walk.passed(),
    outputRows,
    firstFailure: null,
    error,
  })

  const known = new Map<ChipDefinition, Map<string, number | undefined>>()
  const widthsOf = (chip: ChipDefinition): Map<string, number | undefined> => {
    let widths = known.get(chip)
    if (!widths) {
      widths = pinWidths(chip, registry)
      known.set(chip, widths)
    }
    return widths
  }
  const hasPin = (chip: ChipDefinition, name: string): boolean => widthsOf(chip).has(name)
  const walk = cmpWalk(script, (columns) => (activeChip ? resolveColumns(columns, widthsOf(activeChip)) : columns))
  if (options.cmpData) walk.use(options.cmpData)
  const graded = (grade: string | TestFailure): TestResult =>
    typeof grade === 'string' ? fail(grade) : { passed: false, totalSteps: outputRows.length, passedSteps: walk.passed(), outputRows, firstFailure: grade, error: null }
  // The reference web IDE skips an unknown name without a word, so a typo in a script
  // passes unnoticed; here it fails the run instead.
  const unknownPin = (chip: ChipDefinition, command: 'set' | 'output-list', pin: string, line: number | undefined): TestResult =>
    fail(`${line === undefined ? '' : `line ${line}: `}${command} names pin "${pin}", but chip ${chip.name} has no such pin`)

  const unusable = activeChip === null ? null : pins.load(activeChip)
  if (unusable !== null) return fail(unusable)

  for (const cmd of commandsRun(script)) {
    switch (cmd.type) {
      case 'load': {
        const name = stripExt(cmd.filename)
        const def = registry.get(name)
        if (!def) return fail(`Chip "${name}" not found`)
        activeChip = def
        const refused = pins.load(def)
        if (refused !== null) return fail(refused)
        break
      }
      case 'compare-to': {
        // Explicit cmpData wins. Otherwise the script declared it wants comparison,
        // so a compare-to target we cannot resolve must FAIL the run — never skip
        // verification silently (that would let a broken chip report passed: true).
        if (!cmpExplicit) {
          const resolved = options.loadCmpFile?.(cmd.filename) ?? null
          if (!resolved) return fail(`compare-to "${cmd.filename}" could not be resolved`)
          walk.use(resolved)
        }
        break
      }
      case 'output-list': {
        // Builtin-state reads such as `DRegister[]` (Project 5 CPU.tst) do not parse yet; they
        // become known names with #207 and the Project 3–5 conformance work.
        const chip = activeChip
        const unknown = chip ? cmd.columns.find((c) => c.name !== TIME_COLUMN && !hasPin(chip, c.name)) : undefined
        if (chip && unknown) return unknownPin(chip, 'output-list', unknown.name, cmd.line)
        outputList = cmd.columns
        walk.list(outputList)
        break
      }
      case 'set':
        if (activeChip && !hasPin(activeChip, cmd.pin)) return unknownPin(activeChip, 'set', cmd.pin, cmd.line)
        pins.set(cmd.pin, cmd.value)
        break
      case 'eval': {
        if (!activeChip) return fail('eval before a chip was loaded')
        const refused = pins.evaluate(activeChip)
        if (refused !== null) return fail(refused)
        break
      }
      case 'output': {
        const values: Record<string, number> = {}
        for (const { name } of outputList) values[name] = pins.read(name)
        outputRows.push({ values })
        const grade = walk.row(values, outputList, outputRows.length)
        if (grade !== null) return graded(grade)
        break
      }
      case 'output-file':
        break
    }
  }

  const end = walk.end(outputRows.length)
  if (end !== null) return graded(end)

  return {
    passed: true,
    totalSteps: outputRows.length,
    passedSteps: walk.passed(),
    outputRows,
    firstFailure: null,
    error: null,
  }
}
