import type { ChipRegistry } from '../chips/registry'
import type { ChipDefinition, ChipPin } from '../chips/types'
import { computeChipLayout } from '../layout/chipBody'
import type { Placements } from '../layout/types'
import { fixed, keyOf, placedPins, pointOn } from '../route/pins'
import type { PinKey, Point, RoutedNet } from '../route/types'
import { splitNetId } from '../spec/netId'
import type { CircuitSpec, NodeId, Part, Port, SpecDiagnostic } from '../spec/types'
import type { SceneDescription, SceneDiagnostic, SceneInstances, SceneNode, ScenePin, SceneWire, UnwiredNet } from './types'

/** Stands for a chip the registry lacks: the smallest body, and no pins. */
const UNKNOWN_CHIP: ChipDefinition = { name: '', inputs: [], outputs: [], implementation: { type: 'hdl', source: '' } }

const unique = <T>(items: readonly T[]): T[] => [...new Set(items)]

function describeNodes(doc: CircuitSpec, placements: Placements, chips: ChipRegistry): SceneNode[] {
  const { nodes: placed, surface } = placements
  const placedAt = placedPins(doc, placements, chips)
  const pinsOf = (id: NodeId, side: ScenePin['side'], pins: readonly ChipPin[]): ScenePin[] =>
    pins.flatMap(({ name, width }) => {
      const pin = placedAt.get(`${id}:${name}`)
      return pin === undefined ? [] : [{ key: pin.key, name, width, side, at: pointOn(surface, pin.x, pin.along) }]
    })
  const centre = (id: NodeId): Point | null => {
    const node = placed[id]
    return node === undefined ? null : { x: node.x, y: node.y, z: node.z }
  }
  const pathOf = (id: NodeId): string => `${doc.name}/${id}`
  const terminal = (kind: 'in' | 'out', port: Port): SceneNode[] => {
    const id: NodeId = `${kind}:${port.name}`
    const at = centre(id)
    return at === null ? [] : [{ kind, id, path: pathOf(id), at, pins: pinsOf(id, kind === 'in' ? 'right' : 'left', [port]) }]
  }
  const part = ({ id, chip }: Part): SceneNode[] => {
    const at = centre(id)
    if (at === null) return []
    const def = chips.get(chip) ?? UNKNOWN_CHIP
    const { sizeX, sizeY, sizeZ } = computeChipLayout(def).bodyDimensions
    const size = surface === '3d' ? { x: fixed(sizeX), y: fixed(sizeZ), z: fixed(sizeY) } : { x: fixed(sizeX), y: fixed(sizeY), z: 0 }
    return [{ kind: 'part', id, path: pathOf(id), chip, at, size, pins: [...pinsOf(id, 'left', def.inputs), ...pinsOf(id, 'right', def.outputs)] }]
  }
  const rank = new Map(Object.keys(placed).map((id, i) => [id, i]))
  return [...doc.ins.flatMap((p) => terminal('in', p)), ...doc.outs.flatMap((p) => terminal('out', p)), ...doc.parts.flatMap(part)]
    .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0))
}

function groupInstances(nodes: readonly SceneNode[]): SceneInstances[] {
  const groups = new Map<string, SceneInstances>()
  for (const node of nodes) {
    if (node.kind !== 'part') continue
    const group = groups.get(node.chip) ?? { geometryKey: node.chip, transforms: [], instanceIds: [] }
    group.transforms.push(node.at)
    group.instanceIds.push(node.id)
    groups.set(node.chip, group)
  }
  return [...groups.values()]
}

function describeWires(doc: CircuitSpec, routes: readonly RoutedNet[], drawn: ReadonlySet<PinKey>): Pick<SceneDescription, 'wires' | 'unwired'> {
  const sinksOf = new Map<string, PinKey[]>()
  for (const { id, sinks } of doc.nets) sinksOf.set(id, [...(sinksOf.get(id) ?? []), ...sinks.flatMap((ref) => (ref.kind === 'constant' ? [] : [keyOf(ref)]))])
  const wires: SceneWire[] = []
  const unwired: UnwiredNet[] = []
  for (const { netId, sourceKey, connections } of routes) {
    for (const connection of connections) {
      if ('unrouted' in connection) {
        const ends = [sourceKey, ...(connection.sink === null ? (sinksOf.get(netId) ?? []) : [connection.sink])]
        unwired.push({ netId, reason: connection.unrouted, pins: unique(ends).filter((key): key is PinKey => key !== null && drawn.has(key)) })
      } else if (sourceKey !== null) {
        wires.push({ netId, source: sourceKey, sink: connection.sink, segments: connection.segments })
      }
    }
  }
  return { wires, unwired }
}

/** Where a diagnostic points: a bit or a refused wire can name a net the document does not hold. */
function attach({ code, severity, message, partId, netId, members }: SpecDiagnostic, nodeIds: readonly NodeId[], netIds: readonly string[]): SceneDiagnostic {
  const nodes: NodeId[] = partId === undefined ? [] : [partId]
  const nets: string[] = []
  const named = members !== undefined && members.length > 0 ? members : netId === undefined ? [] : [netId]
  for (const ref of named) {
    const { signal } = splitNetId(ref)
    const carrying = netIds.includes(ref) ? [ref] : netIds.filter((id) => splitNetId(id).signal === signal)
    nets.push(...carrying)
    if (carrying.length === 0) nodes.push(...nodeIds.filter((id) => id === `in:${signal}` || id === `out:${signal}`))
  }
  return { code, severity, message, nodes: unique(nodes), nets: unique(nets) }
}

/**
 * Everything a renderer needs to draw one placed and routed document, finished or not, as plain JSON (ADR-0020 §2).
 * Pure, and total over the nets: each connection is a wire, or is in `unwired` with its reason.
 */
export function describeScene(
  doc: CircuitSpec,
  placements: Placements,
  routes: readonly RoutedNet[],
  chips: ChipRegistry,
  diagnostics: readonly SpecDiagnostic[],
): SceneDescription {
  const nodes = describeNodes(doc, placements, chips)
  const drawn = new Set(nodes.flatMap((node) => node.pins.map((pin) => pin.key)))
  const nodeIds = nodes.map((node) => node.id)
  const netIds = routes.map((net) => net.netId)
  return {
    schemaVersion: 1,
    name: doc.name,
    surface: placements.surface,
    nodes,
    instances: groupInstances(nodes),
    ...describeWires(doc, routes, drawn),
    diagnostics: diagnostics.map((d) => attach(d, nodeIds, netIds)),
  }
}
