import type { ChipRegistry } from '../chips/registry'
import { computeChipLayout, TERMINAL_PIN_OFFSET } from '../layout/chipBody'
import type { NodePlacement, Placements, Surface } from '../layout/types'
import type { CircuitSpec, NodeId, Ref } from '../spec/types'
import type { PinKey, Point } from './types'

/** A placed pin and the tracks it owns. `along` is the slot axis: z on 3d, y on 2d. */
export interface Pin {
  key: PinKey
  x: number
  along: number
  layer: number
  /** On its node's right side: a part's output or a chip IN. */
  right: boolean
  /** The x its wires turn at. */
  lane: number
  /** The `along` its longer wires run at, between two rows. */
  track: number
}

// Layout's 3 decimals would merge neighbouring lanes.
export const fixed = (at: number): number => Math.round(at * 1e6) / 1e6 || 0
export const pointOn = (surface: Surface, x: number, along: number): Point => (surface === '3d' ? { x, y: 0, z: along } : { x, y: along, z: 0 })
/** Grows with `n` and stays below 1, so a band holds any number of rows and none moves when another is added. */
const spread = (n: number): number => n / (n + 16)

export function keyOf(ref: Exclude<Ref, { kind: 'constant' }>): PinKey {
  if (ref.kind === 'part-pin') return `${ref.partId}:${ref.pin}`
  return ref.kind === 'chip-in' ? `in:${ref.pin}:${ref.pin}` : `out:${ref.pin}:${ref.pin}`
}

/** Every pin of every placed node; an unknown chip has none. */
export function placedPins(doc: CircuitSpec, { nodes, options: { pitch }, surface }: Placements, chips: ChipRegistry): Map<PinKey, Pin> {
  const pins = new Map<PinKey, Pin>()
  const add = (id: NodeId, name: string, right: boolean, dx: number, dAlong: number, share: number): void => {
    const node: NodePlacement | undefined = nodes[id]
    if (node === undefined) return
    const { layer, index } = node
    const key: PinKey = `${id}:${name}`
    pins.set(key, {
      key,
      x: fixed(node.x + dx),
      along: fixed((surface === '3d' ? node.z : node.y) + dAlong),
      layer,
      right,
      lane: fixed((layer + (right ? 0.4 : -0.5) + 0.1 * spread(index + share)) * pitch),
      track: fixed((index + 0.5 + 0.1 * spread(layer + share)) * pitch),
    })
  }
  for (const { name } of doc.ins) add(`in:${name}`, name, true, TERMINAL_PIN_OFFSET, 0, 0.5)
  for (const { name } of doc.outs) add(`out:${name}`, name, false, -TERMINAL_PIN_OFFSET, 0, 0.5)
  for (const { id, chip } of doc.parts) {
    const def = chips.get(chip)
    if (def === undefined) continue
    for (const { pinName, side, position: [dx, dAlong], indexOnSide } of computeChipLayout(def).pinSlots) {
      const count = side === 'output' ? def.outputs.length : def.inputs.length
      add(id, pinName, side === 'output', dx, dAlong, (indexOnSide + 1) / (count + 1))
    }
  }
  return pins
}
