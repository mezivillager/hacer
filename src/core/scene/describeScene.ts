import type { ChipRegistry } from '../chips/registry'
import type { Placements } from '../layout/types'
import type { RoutedNet } from '../route/types'
import type { CircuitSpec, SpecDiagnostic } from '../spec/types'
import type { SceneDescription } from './types'

type DescribeScene = (doc: CircuitSpec, placements: Placements, routes: readonly RoutedNet[], chips: ChipRegistry, diagnostics: readonly SpecDiagnostic[]) => SceneDescription

export const describeScene: DescribeScene = () => {
  throw new Error('describeScene: not implemented')
}
