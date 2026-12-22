import { describe, expect, it } from 'vitest'

import { createChipRegistry, registerProject1Builtins, registerProject2Builtins } from '../chips'
import { project1HdlSources, project2HdlSources } from '../hdl'
import { computeChipLayout, layout, TERMINAL_PIN_OFFSET } from '../layout'
import type { Placements, Surface } from '../layout'
import { parseSpec } from '../spec'
import type { CircuitSpec, Net, NodeId, PartId, Ref } from '../spec'
import { specPrograms } from '../spec/specPrograms'
import { route } from './route'
import type { Connection, PinKey, Point, RoutedNet, Segment } from './types'

const CHIPS = createChipRegistry()
registerProject1Builtins(CHIPS)
registerProject2Builtins(CHIPS)
const SURFACES: Surface[] = ['3d', '2d']

function read(source: string): CircuitSpec {
  const { doc, diagnostics } = parseSpec(source, { chips: CHIPS })
  if (doc === null) throw new Error(diagnostics.map((d) => d.message).join('; '))
  return doc
}

const PROJECT_CHIPS = Object.values({ ...project1HdlSources, ...project2HdlSources }).map(read)
const GENERATED = [...specPrograms(300, 1), ...specPrograms(300, 1, { unfinished: true })].map(read)
const chip = (name: string): CircuitSpec => read(project1HdlSources[name])
const draw = (doc: CircuitSpec, surface: Surface = '3d'): RoutedNet[] => route(doc, layout(doc, surface), CHIPS)

const mostPinsOnASide = (doc: CircuitSpec): number =>
  Math.max(0, ...doc.parts.map((p) => CHIPS.get(p.chip)).map((def) => Math.max(def?.inputs.length ?? 0, def?.outputs.length ?? 0)))

const segmentsOf = (routes: RoutedNet[]): Segment[] => routes.flatMap((r) => r.connections.flatMap((c) => ('segments' in c ? c.segments : [])))
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Where the document says a pin is drawn; null when no such pin exists. */
function pinPoint(doc: CircuitSpec, { surface, nodes }: Placements, ref: Ref): { key: PinKey; at: Point } | null {
  if (ref.kind === 'constant') return null
  const id: NodeId = ref.kind === 'part-pin' ? ref.partId : ref.kind === 'chip-in' ? `in:${ref.pin}` : `out:${ref.pin}`
  const node = nodes[id]
  let offset: number[] | undefined = [ref.kind === 'chip-in' ? TERMINAL_PIN_OFFSET : -TERMINAL_PIN_OFFSET, 0]
  if (ref.kind === 'part-pin') {
    const def = CHIPS.get(doc.parts.find((p) => p.id === ref.partId)?.chip ?? '')
    offset = def && computeChipLayout(def).pinSlots.find((slot) => slot.pinName === ref.pin)?.position
  }
  if (node === undefined || offset === undefined) return null
  const [x, along] = [node.x + offset[0], (surface === '3d' ? node.z : node.y) + offset[1]]
  return { key: `${id}:${ref.pin}`, at: surface === '3d' ? { x, y: 0, z: along } : { x, y: along, z: 0 } }
}

const meets = (a: Point, b: Point): boolean => [a.x - b.x, a.y - b.y, a.z - b.z].every((d) => Math.abs(d) < 1e-6)

function wireFaults(source: { key: PinKey; at: Point }, sink: { key: PinKey; at: Point }, connection: Connection): string[] {
  if (!('segments' in connection)) return [`${source.key} → ${sink.key} is ${connection.unrouted}`]
  const { segments } = connection
  const faults: string[] = []
  if (connection.sink !== sink.key) faults.push(`${connection.sink} stands for ${sink.key}`)
  if (segments.length === 0) return [...faults, `${source.key} → ${sink.key} is empty`]
  if (!meets(segments[0].start, source.at)) faults.push(`${sink.key} does not start at ${source.key}`)
  if (!meets(segments[segments.length - 1].end, sink.at)) faults.push(`${source.key} does not reach ${sink.key}`)
  segments.forEach((s, i) => {
    if (i > 0 && !same(s.start, segments[i - 1].end)) faults.push(`${source.key} → ${sink.key} breaks at ${i}`)
    if (same(s.start, s.end)) faults.push(`${source.key} → ${sink.key} has a zero-length segment ${i}`)
    if (s.trunk !== source.key && s.trunk !== sink.key) faults.push(`${source.key} → ${sink.key} runs on ${s.trunk}`)
  })
  return faults
}

/** What each net of `doc` lacks: its own entry, a joined-up wire to each sink, or the reason there is none. */
function totalityFaults(doc: CircuitSpec, placed: Placements, routes: RoutedNet[]): string[] {
  const nets = [...doc.nets].sort((a, b) => (a.id < b.id ? -1 : 1))
  if (!same(routes.map((r) => r.netId), nets.map((n) => n.id))) return [`${doc.name}: routes ${routes.map((r) => r.netId).join()}`]
  return nets.flatMap((net, i) => {
    const { connections } = routes[i]
    const { driver, sinks } = net
    const reason = driver === null ? 'no-driver' : driver.kind === 'constant' ? 'constant' : sinks.length === 0 ? 'no-sink' : null
    if (driver === null || reason !== null) return same(connections, [{ sink: null, unrouted: reason }]) ? [] : [`${doc.name} ${net.id}: not ${String(reason)}`]
    const source = pinPoint(doc, placed, driver)
    if (source === null || connections.length !== sinks.length) return [`${doc.name} ${net.id}: ${connections.length} connections for ${sinks.length} sinks`]
    return sinks.flatMap((ref, k) => {
      const sink = pinPoint(doc, placed, ref)
      return sink === null ? [`${doc.name} ${net.id}: sink ${k} has no pin`] : wireFaults(source, sink, connections[k])
    })
  })
}

type Run = { net: string; trunk: PinKey; from: number; to: number }

/** Every pair of segments that lie on one line and overlap by more than a point. */
function overlaps(routes: RoutedNet[]): Array<[Run, Run]> {
  const tracks = new Map<string, Run[]>()
  for (const net of routes) {
    for (const { start, end, trunk } of segmentsOf([net])) {
      for (const axis of ['x', 'y', 'z'] as const) {
        if (start[axis] === end[axis]) continue
        const line = (['x', 'y', 'z'] as const).map((a) => (a === axis ? '*' : start[a])).join()
        tracks.set(line, [...(tracks.get(line) ?? []), { net: net.netId, trunk, from: Math.min(start[axis], end[axis]), to: Math.max(start[axis], end[axis]) }])
      }
    }
  }
  return [...tracks.values()].flatMap((runs) =>
    runs.flatMap((a, i) => runs.slice(i + 1).flatMap((b): Array<[Run, Run]> => (a.from < b.to && b.from < a.to ? [[a, b]] : []))),
  )
}

const sharedTracks = (routes: RoutedNet[]): string[] =>
  overlaps(routes).flatMap(([a, b]) => (a.trunk === b.trunk ? [] : [`${a.net} on ${a.trunk} / ${b.net} on ${b.trunk}`]))

function throughParts(doc: CircuitSpec, { surface, nodes }: Placements, routes: RoutedNet[]): string[] {
  return doc.parts.flatMap((part) => {
    const [node, def] = [nodes[part.id], CHIPS.get(part.chip)]
    if (node === undefined || def === undefined) return []
    const { sizeX, sizeY } = computeChipLayout(def).bodyDimensions
    const alongOf = (p: Point): number => (surface === '3d' ? p.z : p.y)
    const inside = (a: number, b: number, centre: number, size: number): boolean => Math.min(a, b) < centre + size / 2 - 1e-6 && Math.max(a, b) > centre - size / 2 + 1e-6
    return segmentsOf(routes).flatMap(({ start, end, trunk }) =>
      inside(start.x, end.x, node.x, sizeX) && inside(alongOf(start), alongOf(end), alongOf(node), sizeY) ? [`${doc.name}: ${trunk} through ${part.id}`] : [],
    )
  })
}

const pinOf = (partId: PartId, pin: string): Ref => ({ kind: 'part-pin', partId, pin })

/** Appends a `Not` reading `net` and driving a new net nothing reads; every other id is unchanged. */
function addNot(doc: CircuitSpec, net: string): CircuitSpec {
  const id: PartId = `p${Math.max(0, ...doc.parts.map((p) => Number(p.id.slice(1)))) + 1}`
  const nets = doc.nets.map((n) => (n.id === net ? { ...n, sinks: [...n.sinks, pinOf(id, 'in')] } : n))
  return { ...doc, parts: [...doc.parts, { id, chip: 'Not' }], nets: [...nets, { id: `~${id}`, driver: pinOf(id, 'out'), sinks: [] }] }
}

const endsOf = (net: Net): NodeId[] =>
  [net.driver, ...net.sinks].flatMap((ref): NodeId[] => {
    if (ref === null || ref.kind === 'constant') return []
    return [ref.kind === 'part-pin' ? ref.partId : ref.kind === 'chip-in' ? `in:${ref.pin}` : `out:${ref.pin}`]
  })

function deepFreeze<T extends object>(value: T): T {
  Object.values(value).forEach((v: unknown) => {
    if (typeof v === 'object' && v !== null) deepFreeze(v)
  })
  return Object.freeze(value)
}

const LOOP = read('CHIP Loop { IN a; OUT out; PARTS: Nand(a=a, b=y, out=x); Nand(a=x, b=x, out=y); Not(in=y, out=out); }')
const PASS = read('CHIP Pass { IN a; OUT out; PARTS: wire out = a; }')
const ALIAS = read('CHIP Alias { IN a; OUT x, y; PARTS: Not(in=a, out=x); wire y = x; }')

describe('route (ADR-0020 §2, §8)', () => {
  it('every net gets a wire to each sink, or a reason with a name', () => {
    expect([PROJECT_CHIPS.length, GENERATED.length]).toEqual([20, 600])
    for (const surface of SURFACES) {
      const faults = [...PROJECT_CHIPS, ...GENERATED].flatMap((doc) => {
        const placed = layout(doc, surface)
        return totalityFaults(doc, placed, route(doc, placed, CHIPS))
      })
      expect(faults).toEqual([])
    }
  })

  it('names the reason', () => {
    const doc = read(`CHIP Reasons { IN a; OUT out; PARTS:
      Nand(a=a, b=true, out=out);
      Not(in=ghost, out=unread);
      Mystery(x=a);
    }`)
    const routes = new Map(draw(doc).map((r) => [r.netId, r]))
    expect(routes.get('true')).toEqual({ netId: 'true', sourceKey: null, connections: [{ sink: null, unrouted: 'constant' }] })
    expect(routes.get('unread')).toEqual({ netId: 'unread', sourceKey: 'p2:out', connections: [{ sink: null, unrouted: 'no-sink' }] })
    expect(routes.get('ghost')).toEqual({ netId: 'ghost', sourceKey: null, connections: [{ sink: null, unrouted: 'no-driver' }] })
    // One sink's missing pin takes nothing from the net's other wire.
    expect(routes.get('a')?.connections).toEqual([{ sink: 'p1:a', segments: expect.any(Array) as Segment[] }, { sink: 'p3:x', unrouted: 'unknown-pin' }])

    const driven: CircuitSpec = { ...doc, nets: [{ id: 't', driver: pinOf('p3', 'y'), sinks: [pinOf('p1', 'a')] }] }
    expect(draw(driven)).toEqual([{ netId: 't', sourceKey: 'p3:y', connections: [{ sink: null, unrouted: 'unknown-pin' }] }])
  })

  it('two segments share a track only when they belong to the same trunk', () => {
    const run = (netId: string, sourceKey: PinKey, from: number, to: number): RoutedNet =>
      ({ netId, sourceKey, connections: [{ sink: 'p9:in', segments: [{ start: { x: from, y: 0, z: 1 }, end: { x: to, y: 0, z: 1 }, trunk: sourceKey }] }] })
    expect(sharedTracks([run('t', 'p1:out', 0, 2), run('u', 'p2:out', 3, 1)])).toEqual(['t on p1:out / u on p2:out'])
    expect(sharedTracks([run('t', 'p1:out', 0, 2), run('u', 'p2:out', 2, 3), run('t[0]', 'p1:out', 1, 2)])).toEqual([])

    const docs = GENERATED.filter((doc) => mostPinsOnASide(doc) <= 5)
    expect(docs).toHaveLength(421)
    for (const surface of SURFACES) {
      expect([...PROJECT_CHIPS, ...docs].flatMap((doc) => sharedTracks(draw(doc, surface)).map((pair) => `${doc.name}: ${pair}`))).toEqual([])
    }
  })

  it('sixteen drivers of one OUT join only on that pin\'s trunk', () => {
    const routes = draw(chip('And16'))
    const joining = routes.filter((r) => r.connections.some((c) => c.sink === 'out:out:out' && 'segments' in c))
    expect(new Set(joining.map((r) => r.sourceKey)).size).toBe(16)
    const joined = overlaps(joining).filter(([a, b]) => a.net !== b.net)
    // Every pair runs the last stretch into the pin together.
    expect(new Set(joined.map(([a, b]) => `${a.net}/${b.net}`)).size).toBe(120)
    expect(new Set(joined.flatMap(([a, b]) => [a.trunk, b.trunk]))).toEqual(new Set(['out:out:out']))
    expect(sharedTracks(routes)).toEqual([])
  })

  it('routes a feedback loop, a pass-through and an OUT read by another wire', () => {
    const ends: Array<[CircuitSpec, string, PinKey, PinKey]> = [
      [LOOP, 'y', 'p2:out', 'p1:b'],
      [PASS, 'out', 'in:a:a', 'out:out:out'],
      [ALIAS, 'y', 'out:x:x', 'out:y:y'],
    ]
    for (const surface of SURFACES) {
      for (const [doc, netId, source, sink] of ends) {
        const placed = layout(doc, surface)
        const routes = route(doc, placed, CHIPS)
        const net = routes.find((r) => r.netId === netId)
        expect(net?.sourceKey).toBe(source)
        expect(net?.connections.filter((c) => 'segments' in c).map((c) => c.sink)).toContain(sink)
        expect(totalityFaults(doc, placed, routes)).toEqual([])
        expect(sharedTracks(routes)).toEqual([])
      }
    }
  })

  it('no wire passes through a part', () => {
    const docs = [...PROJECT_CHIPS, ...GENERATED].filter((doc) => mostPinsOnASide(doc) <= 4)
    expect(docs).toHaveLength(376)
    const through = (doc: CircuitSpec, surface: Surface): string[] => {
      const placed = layout(doc, surface)
      return throughParts(doc, placed, route(doc, placed, CHIPS))
    }
    for (const surface of SURFACES) expect(docs.flatMap((doc) => through(doc, surface))).toEqual([])

    // Not vacuous: a wire along the row of Not's one part crosses it.
    const not = chip('Not')
    const across: RoutedNet = { netId: 't', sourceKey: 'in:in:in', connections: [{ sink: 'out:out:out', segments: [{ start: { x: 0, y: 0, z: 0 }, end: { x: 4, y: 0, z: 0 }, trunk: 'in:in:in' }] }] }
    expect(throughParts(not, layout(not, '3d'), [across])).toEqual(['Not: in:in:in through p1'])
  })

  it('removing a connection re-routes only its net', () => {
    const rerouted: string[] = []
    let edits = 0
    for (const doc of PROJECT_CHIPS) {
      const before = layout(doc, '3d')
      const was = new Map(route(doc, before, CHIPS).map((r) => [r.netId, r]))
      for (const net of doc.nets) {
        net.sinks.forEach((_, k) => {
          const edited = { ...doc, nets: doc.nets.map((n) => (n === net ? { ...n, sinks: n.sinks.filter((__, i) => i !== k) } : n)) }
          const after = layout(edited, '3d', { previous: before })
          if (!same(after.nodes, before.nodes)) return
          edits++
          for (const r of route(edited, after, CHIPS)) if (r.netId !== net.id && !same(r, was.get(r.netId))) rerouted.push(`${doc.name} −${net.id}: ${r.netId}`)
        })
      }
    }
    expect(rerouted).toEqual([])
    expect(edits).toBe(339)
  })

  it('adding a part leaves every net alone whose definition and ends did not change', () => {
    const rerouted: string[] = []
    let [edits, compared] = [0, 0]
    for (const doc of PROJECT_CHIPS) {
      const before = layout(doc, '3d')
      const was = new Map(route(doc, before, CHIPS).map((r) => [r.netId, r]))
      for (const read of doc.nets.filter((n) => n.driver !== null)) {
        const edited = addNot(doc, read.id)
        const after = layout(edited, '3d', { previous: before })
        const now = new Map(route(edited, after, CHIPS).map((r) => [r.netId, r]))
        edits++
        for (const net of doc.nets) {
          if (net === read || !endsOf(net).every((id) => same(before.nodes[id], after.nodes[id]))) continue
          compared++
          if (!same(now.get(net.id), was.get(net.id))) rerouted.push(`${doc.name} +${read.id}: ${net.id}`)
        }
      }
    }
    expect(rerouted).toEqual([])
    expect([edits, compared]).toEqual([371, 9702])
  })

  it('permuting doc.parts or doc.nets changes nothing, and the document is not written to', () => {
    for (const doc of [...PROJECT_CHIPS, ...GENERATED].map(deepFreeze)) {
      const placed = deepFreeze(layout(doc, '3d'))
      const routes = JSON.stringify(route(doc, placed, CHIPS))
      for (const permuted of [{ ...doc, parts: [...doc.parts].reverse() }, { ...doc, nets: [...doc.nets].reverse() }]) {
        expect(JSON.stringify(route(permuted, placed, CHIPS)), doc.name).toBe(routes)
      }
    }
  })

  it('on 2d the wires run in x and y, on 3d in x and z', () => {
    for (const [surface, along, flat] of [['3d', 'z', 'y'], ['2d', 'y', 'z']] as const) {
      const segments = PROJECT_CHIPS.flatMap((doc) => segmentsOf(draw(doc, surface)))
      expect(segments.filter(({ start, end }) => start[flat] !== 0 || end[flat] !== 0)).toEqual([])
      expect(segments.filter(({ start, end }) => (start.x === end.x) === (start[along] === end[along]))).toEqual([])
      expect(segments.some(({ start, end }) => start[along] !== end[along])).toBe(true)
    }
  })
})
