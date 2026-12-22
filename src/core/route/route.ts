import type { ChipRegistry } from '../chips/registry'
import type { Placements } from '../layout/types'
import type { CircuitSpec } from '../spec/types'
import type { RoutedNet } from './types'

export function route(_doc: CircuitSpec, _placements: Placements, _chips: ChipRegistry): RoutedNet[] {
  throw new Error('route: not implemented')
}
