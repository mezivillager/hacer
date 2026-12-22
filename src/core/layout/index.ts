/** Public API for layout (ADR-0020 §2): a spec document placed on a lattice, per surface, and where a chip's pins sit. */
export type { LayoutOptions, Placements, Surface } from './types'
export { computeChipLayout, TERMINAL_PIN_OFFSET } from './chipBody'
export { layout } from './layout'
