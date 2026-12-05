import { READABLE_VERSIONS, type SpecV1 } from './migrate'
import { SPEC_SCHEMA_VERSION, type Sidecar, type SpecDiagnostic } from './types'

export function emptySidecar(): Sidecar {
  return { schemaVersion: SPEC_SCHEMA_VERSION, hints: { '3d': {}, '2d': {} }, meta: {}, tests: [], notes: [] }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const AXES = ['x', 'y', 'z'] as const
const SURFACES = ['3d', '2d'] as const

const isHint = (value: unknown): boolean =>
  isRecord(value) &&
  AXES.every((axis) => typeof value[axis] === 'number') &&
  (value.rotation === undefined || typeof value.rotation === 'number') &&
  (value.origin === 'user' || value.origin === 'tidy')

const refuse = (code: SpecDiagnostic['code'], message: string) => ({
  diagnostics: [{ code, severity: 'error' as const, message }],
})

/** layout's `fixed()` rounds a coordinate to thousandths; past a safe integer of them it overflows. */
export const onLattice = (at: number): boolean => Number.isSafeInteger(Math.round(at * 1000))

/** A JSON number too large for a double, such as `1e400`, reads as ±Infinity. */
function faults(hint: Record<string, unknown>): string[] {
  const finite = (key: string): boolean => Number.isFinite(hint[key])
  const keyed: [string[], string][] = [
    [AXES.filter((axis) => !finite(axis)), 'a hint coordinate must be a finite number'],
    [AXES.filter((axis) => finite(axis) && !onLattice(hint[axis] as number)), "a hint coordinate must lie within the layout lattice's range"],
    [hint.rotation === undefined || finite('rotation') ? [] : ['rotation'], 'a hint rotation must be a finite number'],
  ]
  return keyed.filter(([keys]) => keys.length > 0).map(([keys, must]) => `${keys.map((key) => `${key} = ${String(hint[key])}`).join(', ')}: ${must}`)
}

/** Read a sidecar's JSON at the version it was written at; a version this build does not know is refused, never read best-effort. */
export function parseSidecar(json: string): { sidecar: Sidecar | SpecV1['sidecar'] } | { diagnostics: SpecDiagnostic[] } {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch (error) {
    return refuse('invalid-sidecar', `Sidecar is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!isRecord(value)) return refuse('invalid-sidecar', 'Sidecar must be a JSON object')
  const { schemaVersion, hints, meta, tests, notes } = value
  if (!READABLE_VERSIONS.some((version) => version === schemaVersion)) {
    return refuse('unknown-schema-version', `Sidecar schemaVersion ${JSON.stringify(schemaVersion) ?? 'missing'} is not one this build reads (${READABLE_VERSIONS.join(', ')})`)
  }
  const surfaces = isRecord(hints) ? SURFACES.map((surface) => hints[surface]) : []
  if (surfaces.length === 0 || !surfaces.every(isRecord) || !isRecord(meta) || !Array.isArray(tests) || !Array.isArray(notes)) {
    return refuse('invalid-sidecar', "Sidecar must carry hints['3d'], hints['2d'], meta, tests and notes")
  }
  if (!surfaces.every((surface) => Object.values(surface).every(isHint))) {
    return refuse('invalid-sidecar', 'Every hint needs numeric x, y and z and an origin of user or tidy')
  }
  const unplaceable = SURFACES.flatMap((surface, s) =>
    Object.entries(surfaces[s]).flatMap(([id, hint]) =>
      (isRecord(hint) ? faults(hint) : []).map((fault) => ({ code: 'invalid-sidecar' as const, severity: 'error' as const, message: `The '${surface}' hint for ${id} has ${fault}` })),
    ),
  )
  if (unplaceable.length > 0) return { diagnostics: unplaceable }
  return { sidecar: value as unknown as Sidecar | SpecV1['sidecar'] }
}
