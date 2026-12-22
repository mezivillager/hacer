import type { ChipRegistry } from '../chips/registry'
import type { Placements, Surface } from '../layout/types'
import type { CircuitSpec, Net } from '../spec/types'
import { keyOf, placedPins } from './pins'
import type { Pin } from './pins'
import type { Connection, PinKey, Point, RoutedNet, Segment, Unrouted } from './types'

/** Joins the source pin to each corner in turn; a corner carries the trunk of the segment that reaches it. */
function wire(source: Pin, corners: Array<[x: number, along: number, trunk: PinKey]>, surface: Surface): Segment[] {
  const point = (x: number, along: number): Point => (surface === '3d' ? { x, y: 0, z: along } : { x, y: along, z: 0 })
  const segments: Segment[] = []
  let [atX, atAlong] = [source.x, source.along]
  for (const [x, along, trunk] of corners) {
    if (x === atX && along === atAlong) continue
    segments.push({ start: point(atX, atAlong), end: point(x, along), trunk })
    ;[atX, atAlong] = [x, along]
  }
  return segments
}

function connect(source: Pin, sink: Pin, direct: boolean, surface: Surface): Segment[] {
  const [out, into] = [source.key, sink.key]
  if (direct) return wire(source, [[source.lane, source.along, out], [source.lane, sink.along, out], [sink.x, sink.along, into]], surface)
  return wire(source, [
    [source.lane, source.along, out],
    [source.lane, source.track, out],
    [sink.lane, source.track, out],
    [sink.lane, sink.along, into],
    [sink.x, sink.along, into],
  ], surface)
}

/**
 * The wires of every net of a placed document, sorted by net id: pure, deterministic and total (ADR-0020 §2).
 * A net with no wire to draw has one connection that names why, as has a sink whose pin does not exist.
 */
export function route(doc: CircuitSpec, placements: Placements, chips: ChipRegistry): RoutedNet[] {
  const pins = placedPins(doc, placements, chips)
  const level = (layer: number, along: number): string => `${layer}:${along}`
  const outputsAt = new Map<string, PinKey[]>()
  for (const { key, layer, along, right } of pins.values()) {
    if (right) outputsAt.set(level(layer, along), [...(outputsAt.get(level(layer, along)) ?? []), key])
  }
  const isDirect = (source: Pin, sink: Pin): boolean =>
    source.right && sink.layer === source.layer + 1 && (outputsAt.get(level(source.layer, sink.along)) ?? []).every((key) => key === source.key)

  const routed = ({ id, driver, sinks }: Net): RoutedNet => {
    const sourceKey = driver === null || driver.kind === 'constant' ? null : keyOf(driver)
    const none = (unrouted: Unrouted): RoutedNet => ({ netId: id, sourceKey, connections: [{ sink: null, unrouted }] })
    if (driver === null) return none('no-driver')
    if (sourceKey === null) return none('constant')
    const source = pins.get(sourceKey)
    if (source === undefined) return none('unknown-pin')
    if (sinks.length === 0) return none('no-sink')
    const connections = sinks.map((ref): Connection => {
      // Only a driver can be a constant.
      const key = ref.kind === 'constant' ? null : keyOf(ref)
      const sink = key === null ? undefined : pins.get(key)
      return sink === undefined ? { sink: key, unrouted: 'unknown-pin' } : { sink: sink.key, segments: connect(source, sink, isDirect(source, sink), placements.surface) }
    })
    return { netId: id, sourceKey, connections }
  }
  return [...doc.nets].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(routed)
}
