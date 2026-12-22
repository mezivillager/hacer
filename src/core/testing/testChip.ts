/**
 * `hacer test`'s engine path, shared by every surface that tests a chip from its sources: the chip
 * under test is the `.hdl`'s own, never a builtin of the same name, it is graded only if the
 * reference would build it, and a failure reads as the `.cmp` writes it.
 */
import { combineRegistries } from '../chips/combineRegistries'
import { registerProject1Builtins } from '../chips/builtins/project01'
import { registerProject2Builtins } from '../chips/builtins/project02'
import { createChipRegistry, type ChipRegistry } from '../chips/registry'
import { isBuiltinChip, validateChipDefinition, type ChipDefinition } from '../chips/types'
import { builtinDisagreements, hdlChipDefinition, wrongChipName } from '../hdl/compiler'
import { parseHDL } from '../hdl/parser'
import type { HDLChip, HDLParseResult } from '../hdl/types'
import { parseCmp } from './cmpParser'
import { cmpDataRows, commandsRun, resolveOutputColumns, runTest } from './engine'
import { gradingRefusal } from './gradingRefusal'
import { parseTST } from './tstParser'
import type { TSTScript } from './types'

/** A chip test's verdict. */
export interface TestReport {
  status: 'pass' | 'fail' | 'error'
  /** The chip the `.hdl` defines; null when it did not parse. */
  chip: string | null
  /** `.cmp` rows matched before the run stopped, of how many; null when it never started. */
  rows: { passed: number; expected: number } | null
  /** The first mismatch, as text. `row` counts the `.cmp`'s lines after its first from 1 (its data rows, under one output-list), so its first line is 0. */
  failure: { row: number; column: string; expected: string; actual: string } | null
  error: string | null
}

/** A source file's text; `path` only names it in errors. */
export type TestSource = { path: string; source: string }

/** The `.hdl` of a chip that is no builtin, or null when there is none. */
export type PartSource = (chip: string) => TestSource | null

/** The `.hdl`'s own chip, the registry it runs in, and the parsed `.tst`, its bare output-list names at their pins' widths. */
export type ChipTest = { chip: string; script: TSTScript; own: ChipDefinition; registry: ChipRegistry }

export const chipTestError = (chip: string | null, error: string): TestReport => ({
  status: 'error',
  chip,
  rows: null,
  failure: null,
  error,
})

const firstParseError = (file: TestSource, errors: { line: number; column: number; message: string }[]): string =>
  `${file.path}:${errors[0].line}:${errors[0].column}: ${errors[0].message}`

/**
 * The chips nand2tetris gives rather than asks for: the reference IDE ships each as a `BUILTIN`
 * `.hdl`. It ships RAM16K that way too, but Project 3 asks for it, so it is left out.
 */
const PRIMITIVES = new Set(['Nand', 'DFF', 'ARegister', 'DRegister', 'Screen', 'Keyboard', 'ROM32K'])

/** A green must come from the design under test, so only a primitive may be BUILTIN, and only as itself. */
function builtinStandIn({ name, builtin }: HDLChip): string | null {
  if (builtin === undefined || (builtin === name && PRIMITIVES.has(name))) return null
  return `BUILTIN ${builtin} in ${name}: hacer test needs ${name} built from parts; only a primitive (${[...PRIMITIVES].join(', ')}) may be BUILTIN, as itself`
}

/** `load Xor.hdl` names the chip `Xor`. */
const loadedChip = (filename: string): string => filename.replace(/\.[^.]*$/, '')

/**
 * The file's own chip. `BUILTIN Nand;` runs on the builtin directly: compiled, it would look
 * `Nand` up in a registry where the file's own `Nand` comes first, and find itself.
 */
function ownChip(ast: HDLChip, source: string, builtins: ChipRegistry): ChipDefinition | string {
  const def = hdlChipDefinition(ast, source)
  if (ast.builtin === undefined) return def
  const builtin = builtins.get(ast.builtin)
  if (!builtin || !isBuiltinChip(builtin)) return `BUILTIN ${ast.builtin}: no builtin chip of that name`
  return { ...def, implementation: builtin.implementation }
}

const definitionRefusal = (def: ChipDefinition): string | null =>
  validateChipDefinition(def).map((e) => e.message).join('; ') || null

/** The file read for the part `name`. */
type PartFile = { name: string; file: TestSource; hdl: HDLParseResult }

/** The user chips a chip reaches: each file in the order read, and those that define a chip, under the names asked for. */
type UserParts = { files: PartFile[]; registry: ChipRegistry }

function readParts(ast: HDLChip, builtins: ChipRegistry, partSource: PartSource): UserParts {
  const files: PartFile[] = []
  const registry = createChipRegistry()
  // The loop also visits the names added while it runs, each once.
  const names = new Set(ast.parts.map((part) => part.name))
  for (const name of names) {
    const file = name === ast.name || builtins.has(name) ? null : partSource(name)
    if (file === null) continue
    const hdl = parseHDL(file.source)
    files.push({ name, file, hdl })
    if (!hdl.success) continue
    hdl.chip.parts.forEach((part) => names.add(part.name))
    const def = { ...hdlChipDefinition(hdl.chip, file.source), name }
    if (definitionRefusal(def) === null) registry.register(def)
  }
  return { files, registry }
}

/** Why a part file is not graded: what refuses the chip under test, and any BUILTIN body. */
function partRefusal({ name, file, hdl }: PartFile, registry: ChipRegistry): string | null {
  if (!hdl.success) return firstParseError(file, hdl.errors)
  const { chip } = hdl
  const standIn = chip.builtin === undefined ? null : `BUILTIN ${chip.builtin} in ${name}: a part's own file must be built from parts`
  const refusal = wrongChipName(chip.name, [name]) ?? standIn ?? gradingRefusal(chip, registry) ?? definitionRefusal(hdlChipDefinition(chip, file.source))
  return refusal === null ? null : `${file.path}: ${refusal}`
}

type Parsed = { ast: HDLChip; chip: string; script: TSTScript; builtins: ChipRegistry; userParts: UserParts }

const isReport = (value: object): value is TestReport => 'status' in value

/** An `.hdl` the reference would not build is refused here, before compileHDL's own checks. */
function parseSources(hdlFile: TestSource, tstFile: TestSource, partSource: PartSource): Parsed | TestReport {
  const hdl = parseHDL(hdlFile.source)
  if (!hdl.success) return chipTestError(null, firstParseError(hdlFile, hdl.errors))
  const chip = hdl.chip.name
  const builtins = createChipRegistry()
  registerProject1Builtins(builtins)
  registerProject2Builtins(builtins)
  const userParts = readParts(hdl.chip, builtins, partSource)
  const refusal = gradingRefusal(hdl.chip, combineRegistries(builtins, userParts.registry))
  if (refusal !== null) return chipTestError(chip, refusal)
  const tst = parseTST(tstFile.source)
  if (!tst.success) return chipTestError(chip, firstParseError(tstFile, tst.errors))
  return { ast: hdl.chip, chip, script: tst.script, builtins, userParts }
}

function loadChip({ ast, chip, script, builtins, userParts }: Parsed, hdlFile: TestSource, tstFile: TestSource): ChipTest | TestReport {
  // `load` swaps in whatever the registry holds under the name it gives, so a `.tst` naming
  // another chip would test that chip's builtin, not this file.
  for (const cmd of commandsRun(script)) {
    if (cmd.type === 'load' && loadedChip(cmd.filename) !== chip) {
      return chipTestError(chip, `${tstFile.path} loads ${cmd.filename}, but ${hdlFile.path} defines ${chip}`)
    }
  }

  const own = ownChip(ast, hdlFile.source, builtins)
  if (typeof own === 'string') return chipTestError(chip, own)
  const refused = definitionRefusal(own)
  if (refused !== null) return chipTestError(chip, refused)
  const builtin = ast.builtin === undefined ? undefined : builtins.get(ast.builtin)
  const disagrees = builtin === undefined ? [] : builtinDisagreements(ast, builtin)
  if (disagrees.length > 0) return chipTestError(chip, disagrees.join('; '))
  const ownRegistry = createChipRegistry()
  ownRegistry.register(own)

  // The file's chip first, so `load` never reaches the builtin of the same name; its parts
  // still resolve to the builtins, then to the user's chips.
  const registry = combineRegistries(ownRegistry, builtins, userParts.registry)
  for (const part of userParts.files) {
    const refusal = partRefusal(part, registry)
    if (refusal !== null) return chipTestError(chip, refusal)
  }
  return { chip, script: resolveOutputColumns(script, own), own, registry }
}

/** The `.hdl`'s chip ready to run its `.tst` against, or the error report saying why not. A part that is no builtin comes from `partSource`. */
export function loadChipTest(hdlFile: TestSource, tstFile: TestSource, partSource: PartSource = () => null): ChipTest | TestReport {
  const parsed = parseSources(hdlFile, tstFile, partSource)
  return isReport(parsed) ? parsed : loadChip(parsed, hdlFile, tstFile)
}

/** Run the `.tst` on the `.hdl`'s own chip and compare it with the `.cmp`. A part that is no builtin comes from `partSource`. */
export function testChip(hdlFile: TestSource, tstFile: TestSource, cmpFile: TestSource, partSource: PartSource = () => null): TestReport {
  const parsed = parseSources(hdlFile, tstFile, partSource)
  if (isReport(parsed)) return parsed
  const { chip } = parsed
  const standIn = builtinStandIn(parsed.ast)
  if (standIn !== null) return chipTestError(chip, standIn)
  const cmp = parseCmp(cmpFile.source)
  if (!cmp.success) return chipTestError(chip, firstParseError(cmpFile, cmp.errors))
  const loaded = loadChip(parsed, hdlFile, tstFile)
  if (isReport(loaded)) return loaded

  const result = runTest(loaded.script, { registry: loaded.registry, chip: loaded.own, cmpData: cmp.file })
  const rows = { passed: result.passedSteps, expected: cmpDataRows(loaded.script, cmp.file) }
  if (result.passed) return { status: 'pass', chip, rows, failure: null, error: null }
  if (result.firstFailure) {
    const { row, ...cells } = result.firstFailure
    return { status: 'fail', chip, rows, failure: { row: row + 1, ...cells }, error: null }
  }
  return { status: 'error', chip, rows, failure: null, error: result.error ?? 'the test did not pass' }
}
