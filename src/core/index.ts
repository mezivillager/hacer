/**
 * The engine's front door (#336).
 *
 * Everything a surface outside `src/core` needs to compile, evaluate and conformance-test a chip
 * without a DOM: the CLI (#204), the MCP tool (#208), the differential harness (#338) and the
 * read-only renderers all import from here and never reach past it. `src/core/index.test.ts`
 * proves the closure below pulls in no store, no UI, no package and no browser global.
 *
 * Re-exports are named, never `export *`: each name here is a commitment the repo keeps, and a
 * wildcard would widen the public surface every time a sub-index grew. Exports come from the
 * module indexes (`./chips`, `./hdl`, `./layout`, `./spec`, `./testing`), so the front door never reaches past one either.
 *
 * Deliberately NOT exported, each for a reason:
 *   - `./serialization` — the canvas document's save format. `deserialize` imports the store, so
 *     exporting it would make this index non-headless on its own.
 *   - `testing/implementationSources` — the Test Lab's "what to test against" picker: an app
 *     concern built ON this surface.
 *   - the Project-1 `.tst`/`.cmp` corpora and the HDL parser stubs — test data, not API. The correct
 *     implementations, `project1HdlSources` and `project2HdlSources`, ARE exported: surfaces outside src/core test against
 *     them, and the layer rule lets them reach it only through here. `project1DependencyOrder` names
 *     the 15 of them, parts first: the differential harness (#338) runs each through both engines.
 *   - `resetAppRegistriesForTests`, `stripExt`, `printPinRef` — internal helpers.
 * Bus operations live in `@/simulation`, the other half of the engine's surface.
 */

// ── HDL: parse, compile, print ──────────────────────────────────────────────────────────────────
export type {
  CompiledEvaluator,
  EvalContext,
  HDLChip,
  HDLCompileError,
  HDLCompileResult,
  HDLConnection,
  HDLParseError,
  HDLParseResult,
  HDLPart,
  HDLPin,
  HDLSlice,
} from './hdl'
export { compileHDL, hdlChipDefinition, parseHDL, printHDL, project1DependencyOrder, project1HdlSources, project2HdlSources } from './hdl'

// ── The spec document: HDL-shaped text and its sidecar (ADR-0020 §1) ──────────────────────────────
export type {
  CircuitSpec,
  CompileSpecInput,
  CompileSpecResult,
  Hint,
  Net,
  NodeId,
  ParseSpecOptions,
  ParseSpecResult,
  PrintSpecOptions,
  Part,
  PartId,
  Port,
  Ref,
  Sidecar,
  SpecDiagnostic,
} from './spec'
export { compileSpec, emptySidecar, normalizeSpec, parseSpec, printSpec, SPEC_SCHEMA_VERSION } from './spec'

// ── Layout: the spec document placed on a lattice, per surface (ADR-0020 §2) ─────────────────────────
export type { LayoutOptions, Placements, Surface } from './layout'
export { computeChipLayout, layout, TERMINAL_PIN_OFFSET } from './layout'

// ── The chip registry, and evaluation ───────────────────────────────────────────────────────────
export type {
  BuiltinEvalFn,
  ChipDefinition,
  ChipImplementation,
  ChipPin,
  ChipRegistry,
  ChipValidationError,
} from './chips'
export {
  combineRegistries,
  createChipRegistry,
  DEFAULT_MAX_DEPTH,
  evaluateChip,
  evaluateChipWithCtx,
  getBuiltinChipRegistry,
  getUserChipRegistry,
  isBuiltinChip,
  isCircuitChip,
  isHDLChip,
  registerBuiltin,
  registerProject1Builtins,
  registerProject2Builtins,
  validateChipDefinition,
} from './chips'

// ── The `.tst` / `.cmp` conformance runner ──────────────────────────────────────────────────────
export type {
  CmpColumn,
  CmpFile,
  CmpParseError,
  CmpParseResult,
  CmpRow,
  ChipTest,
  OutputRow,
  PartSource,
  RunTestOptions,
  TestFailure,
  TestReport,
  TestResult,
  TestSource,
  TSTCommand,
  TSTOutputColumn,
  TSTParseError,
  TSTParseResult,
  TSTScript,
} from './testing'
// One `.out` cell's text, as the reference IDE writes it: the CLI's `.out` and the Test Lab share it.
export { commandsRun, formatColumnValue, headerCell, parseCmp, parseTST, runTest, valueCell } from './testing'
// A chip tested from its own `.hdl`, never a builtin namesake: every surface that tests sources.
export { chipTestError, loadChipTest, testChip } from './testing'
