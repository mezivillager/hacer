import { describe, expect, it } from 'vitest'

import { createChipRegistry, registerProject1Builtins, registerProject2Builtins } from '../chips'
import { project1HdlSources, project2HdlSources } from '../hdl'
import { layout } from '../layout'
import type { Placements, Surface } from '../layout'
import { route } from '../route'
import type { Point, RoutedNet } from '../route'
import { compileSpec, parseSpec } from '../spec'
import type { CircuitSpec, NodeId, SpecDiagnostic } from '../spec'
import { specPrograms } from '../spec/specPrograms'
import { describeScene } from './describeScene'
import { SCENE_NODE_KINDS } from './types'
import type { SceneDescription, SceneDiagnostic, SceneNode, ScenePin, UnwiredNet } from './types'

const CHIPS = createChipRegistry()
registerProject1Builtins(CHIPS)
registerProject2Builtins(CHIPS)
const SURFACES: Surface[] = ['3d', '2d']

interface Read { doc: CircuitSpec; diagnostics: SpecDiagnostic[] }
interface Drawn extends Read { placed: Placements; routes: RoutedNet[] }

/** The document, with what `parseSpec` says of it and, when it parses clean, what `compileSpec` does. */
function read(source: string): Read {
  const { doc, diagnostics } = parseSpec(source, { chips: CHIPS })
  if (doc === null) throw new Error(diagnostics.map((d) => d.message).join('; '))
  const compiled = compileSpec({ doc, diagnostics }, CHIPS)
  const clean = !diagnostics.some((d) => d.severity === 'error')
  return { doc, diagnostics: compiled.success || !clean ? diagnostics : [...diagnostics, ...compiled.diagnostics] }
}

function draw({ doc, diagnostics }: Read, surface: Surface): Drawn {
  const placed = layout(doc, surface)
  return { doc, diagnostics, placed, routes: route(doc, placed, CHIPS) }
}

const describeDrawn = ({ doc, placed, routes, diagnostics }: Drawn): SceneDescription => describeScene(doc, placed, routes, CHIPS, diagnostics)
const sceneOf = (source: string, surface: Surface = '3d'): SceneDescription => describeDrawn(draw(read(source), surface))

const PROJECT_CHIPS = Object.values({ ...project1HdlSources, ...project2HdlSources }).map(read)
const GENERATED = [...specPrograms(300, 1), ...specPrograms(300, 1, { unfinished: true })].map(read)
const DRAWN = SURFACES.flatMap((surface) => [...PROJECT_CHIPS, ...GENERATED].map((r) => draw(r, surface)))

/** The faults `find` reports over every document on both surfaces, each named by its document. */
const faultsOf = (find: (scene: SceneDescription, drawn: Drawn) => string[]): string[] =>
  DRAWN.flatMap((drawn) => find(describeDrawn(drawn), drawn).map((fault) => `${drawn.doc.name} on ${drawn.placed.surface}: ${fault}`))

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
const pinsOf = (scene: SceneDescription): Map<string, ScenePin> => new Map(scene.nodes.flatMap((n) => n.pins.map((p) => [p.key, p] as const)))
const sizeOf = (scene: SceneDescription, id: string): Point | undefined => scene.nodes.flatMap((n) => (n.kind === 'part' && n.id === id ? [n.size] : []))[0]

/** What the document and the registry say each node is, apart from its geometry. */
function declaredNodes(doc: CircuitSpec): Map<NodeId, unknown> {
  type Side = ScenePin['side']
  const pins = (id: NodeId, side: Side, ports: Array<{ name: string; width: number }>): unknown[] => ports.map(({ name, width }) => [`${id}:${name}`, name, width, side])
  const nodes = new Map<NodeId, unknown>()
  for (const p of doc.ins) nodes.set(`in:${p.name}`, ['in', `${doc.name}/in:${p.name}`, null, pins(`in:${p.name}`, 'right', [p])])
  for (const p of doc.outs) nodes.set(`out:${p.name}`, ['out', `${doc.name}/out:${p.name}`, null, pins(`out:${p.name}`, 'left', [p])])
  for (const { id, chip } of doc.parts) {
    const def = CHIPS.get(chip)
    nodes.set(id, ['part', `${doc.name}/${id}`, chip, [...pins(id, 'left', def?.inputs ?? []), ...pins(id, 'right', def?.outputs ?? [])]])
  }
  return nodes
}

const described = (node: SceneNode): unknown => [node.kind, node.path, node.kind === 'part' ? node.chip : null, node.pins.map((p) => [p.key, p.name, p.width, p.side])]

function deepFreeze<T extends object>(value: T): T {
  Object.values(value).forEach((v: unknown) => {
    if (typeof v === 'object' && v !== null) deepFreeze(v)
  })
  return Object.freeze(value)
}

const LOOP = 'CHIP Loop { IN a; OUT x[4], y[4]; PARTS: wire x = y; wire y = x; }'
const SPLIT_LOOP = 'CHIP SplitLoop { IN a[2]; OUT x[4], y[2]; PARTS: wire x[0..1] = y; wire y = x[0..1]; wire x[2..3] = a; }'
const REFUSED = 'CHIP Refused { IN a[4]; OUT out; PARTS: wire out = a; }'
const GHOST = 'CHIP Ghost { IN a; OUT out; PARTS: Nand(a=a, b=ghost, out=out); }'
const MYSTERY = 'CHIP Holds { IN a; OUT out; PARTS: Mystery(x=a); Not(in=a, out=out); }'
const TWICE = 'CHIP Twice { IN a, b; OUT out; PARTS: Not(in=a, in=b, out=out); }'
const OPEN = 'CHIP Open { IN a; OUT out; PARTS: Nand(a=a, out=out); }'

describe('describeScene (ADR-0020 §1.1, §2)', () => {
  it('every part, terminal and net of the document is in the scene', () => {
    expect([PROJECT_CHIPS.length, GENERATED.length, DRAWN.length]).toEqual([20, 600, 1240])
    const kinds = new Set<string>()
    const faults = faultsOf((scene, { doc, placed }) => {
      const declared = declaredNodes(doc)
      scene.nodes.forEach((n) => kinds.add(n.kind))
      const drawnNets = new Set([...scene.wires, ...scene.unwired].map((w) => w.netId))
      return [
        ...(same([scene.schemaVersion, scene.name, scene.surface], [1, doc.name, placed.surface]) ? [] : ['header']),
        ...(same(scene.nodes.map((n) => n.id), Object.keys(placed.nodes)) && scene.nodes.length === declared.size ? [] : ['nodes']),
        ...scene.nodes.flatMap((n) => (same(described(n), declared.get(n.id)) ? [] : [n.id])),
        ...scene.nodes.flatMap(({ id, at }) => (at.x === placed.nodes[id]?.x && at.y === placed.nodes[id].y && at.z === placed.nodes[id].z ? [] : [`${id} moved`])),
        ...(same([...drawnNets].sort(), doc.nets.map((n) => n.id).sort()) ? [] : ['nets']),
      ]
    })
    expect(faults).toEqual([])
    expect([...kinds].sort()).toEqual([...SCENE_NODE_KINDS].sort())
  })

  it("a wire starts and ends on the scene's own pins", () => {
    let wires = 0
    const faults = faultsOf((scene) => {
      const pins = pinsOf(scene)
      wires += scene.wires.length
      return scene.wires.flatMap(({ source, sink, segments }) =>
        segments.length > 0 && same([segments[0].start, segments[segments.length - 1].end], [pins.get(source)?.at, pins.get(sink)?.at]) ? [] : [`${source} → ${sink}`])
    })
    expect(faults).toEqual([])
    expect(wires).toBeGreaterThan(1240)
  })

  it("the segments are route's, unchanged", () => {
    const faults = faultsOf((scene, { routes }) => {
      const wires = routes.flatMap((r) => r.connections.flatMap((c) => ('segments' in c ? [{ netId: r.netId, source: r.sourceKey, sink: c.sink, segments: c.segments }] : [])))
      const connections = routes.reduce((n, r) => n + r.connections.length, 0)
      return same(scene.wires, wires) && scene.wires.length + scene.unwired.length === connections ? [] : ['wires']
    })
    expect(faults).toEqual([])
  })

  it('every part is in exactly one instance group, at its own place', () => {
    const faults = faultsOf(({ nodes, instances }) => {
      const parts = nodes.flatMap((n) => (n.kind === 'part' ? [n] : []))
      const expected = [...new Set(parts.map((p) => p.chip))].map((chip) => {
        const own = parts.filter((p) => p.chip === chip)
        return { geometryKey: chip, transforms: own.map((p) => p.at), instanceIds: own.map((p) => p.id) }
      })
      return same(instances, expected) ? [] : ['instances']
    })
    expect(faults).toEqual([])

    const { instances } = sceneOf('CHIP Three { IN a; OUT out; PARTS: Not(in=a, out=t); Mystery(x=t); Not(in=t, out=out); }')
    const ids = Object.fromEntries(instances.map((g) => [g.geometryKey, [...g.instanceIds].sort()]))
    expect(ids).toEqual({ Not: ['p1', 'p3'], Mystery: ['p2'] })
  })

  it('parts of one chip differ only in id, path and place', () => {
    const forms = new Map<string, Set<string>>()
    const near = (n: number): number => Math.round(n * 1e6) / 1e6 || 0
    faultsOf((scene) => {
      for (const node of scene.nodes) {
        if (node.kind !== 'part') continue
        const pins = node.pins.map(({ name, width, side, at }) => [name, width, side, near(at.x - node.at.x), near(at.y - node.at.y), near(at.z - node.at.z)])
        const chip = `${node.chip} on ${scene.surface}`
        forms.set(chip, (forms.get(chip) ?? new Set()).add(JSON.stringify([node.size, pins])))
      }
      return []
    })
    expect(forms.size).toBeGreaterThan(30)
    expect([...forms].filter(([, seen]) => seen.size !== 1)).toEqual([])

    // 1 + 0.05 a pin wide, 0.4 a pin and at least 0.8 long, 0.4 thick; the fuller side counts.
    const source = 'CHIP Sizes { IN a[16], s[2]; OUT out[16]; PARTS: Not16(in=a, out=t); Mux4Way16(a=a, b=t, c=a, d=t, sel=s, out=out); }'
    const [solid, flat] = [sceneOf(source, '3d'), sceneOf(source, '2d')]
    expect([sizeOf(solid, 'p1'), sizeOf(solid, 'p2')]).toEqual([{ x: 1.05, y: 0.4, z: 0.8 }, { x: 1.25, y: 0.4, z: 2 }])
    expect([sizeOf(flat, 'p1'), sizeOf(flat, 'p2')]).toEqual([{ x: 1.05, y: 0.8, z: 0 }, { x: 1.25, y: 2, z: 0 }])
  })

  it('names the pins of a net with no wire', () => {
    const source = `CHIP Gaps { IN a; OUT out[16]; PARTS:
      Nand(a=a, b=true, out=unread);
      Not16(in[0..7]=ghost, in[8]=true, in[9]=true, out=out);
      Mystery(x=a, y=lost);
    }`
    for (const surface of SURFACES) {
      const { wires, unwired } = sceneOf(source, surface)
      expect(unwired).toEqual<UnwiredNet[]>([
        { netId: 'a', reason: 'unknown-pin', pins: ['in:a:a'] },
        { netId: 'ghost', reason: 'no-driver', pins: ['p2:in'] },
        { netId: 'lost', reason: 'no-driver', pins: [] },
        { netId: 'true', reason: 'constant', pins: ['p1:b', 'p2:in'] },
        { netId: 'unread', reason: 'no-sink', pins: ['p1:out'] },
      ])
      expect(wires.map((w) => [w.netId, w.source, w.sink])).toEqual([['a', 'in:a:a', 'p1:a'], ['out', 'p2:out', 'out:out:out']])
    }

    const { doc } = read(source)
    const driven: CircuitSpec = { ...doc, nets: [{ id: 't', driver: { kind: 'part-pin', partId: 'p3', pin: 'y' }, sinks: [{ kind: 'part-pin', partId: 'p1', pin: 'a' }] }] }
    expect(describeDrawn(draw({ doc: driven, diagnostics: [] }, '3d')).unwired).toEqual([{ netId: 't', reason: 'unknown-pin', pins: ['p1:a'] }])
  })

  it('an unknown chip is drawn as a body without pins', () => {
    for (const [surface, size] of [['3d', { x: 1.05, y: 0.4, z: 0.8 }], ['2d', { x: 1.05, y: 0.8, z: 0 }]] as const) {
      const { nodes, diagnostics } = sceneOf(MYSTERY, surface)
      expect(nodes.find((n) => n.id === 'p1')).toEqual({ kind: 'part', id: 'p1', path: 'Holds/p1', chip: 'Mystery', at: expect.any(Object) as Point, size, pins: [] })
      expect(diagnostics.filter((d) => d.code === 'unknown-chip')).toEqual([{ code: 'unknown-chip', severity: 'error', message: 'Unknown chip "Mystery"', nodes: ['p1'], nets: [] }])
    }
  })

  it('every diagnostic points at something in the scene', () => {
    const pointsAt: Array<[source: string, code: SceneDiagnostic['code'], Pick<SceneDiagnostic, 'nodes' | 'nets'>]> = [
      [LOOP, 'alias-cycle', { nodes: [], nets: ['x', 'y'] }],
      [SPLIT_LOOP, 'alias-cycle', { nodes: [], nets: ['x[0..1]', 'x[2..3]', 'y'] }],
      [REFUSED, 'invalid-wire', { nodes: ['out:out'], nets: [] }],
      [GHOST, 'undriven', { nodes: [], nets: ['ghost'] }],
      [TWICE, 'multiple-drivers', { nodes: ['p1'], nets: ['b'] }],
      [OPEN, 'compile', { nodes: [], nets: [] }],
    ]
    for (const [source, code, where] of pointsAt) {
      const errors = sceneOf(source).diagnostics.filter((d) => d.severity === 'error')
      expect(errors, source).toEqual([{ code, severity: 'error', message: expect.any(String) as string, ...where }])
    }

    let undriven = 0
    const faults = faultsOf((scene, { diagnostics }) => {
      const [ids, nets] = [new Set<string>(scene.nodes.map((n) => n.id)), new Set([...scene.wires, ...scene.unwired].map((w) => w.netId))]
      undriven += scene.diagnostics.filter((d) => d.code === 'undriven' && d.nets.length === 1).length
      const carried = same(scene.diagnostics.map((d) => [d.code, d.severity, d.message]), diagnostics.map((d) => [d.code, d.severity, d.message]))
      const astray = scene.diagnostics.filter((d) => d.nodes.length + d.nets.length === 0 || d.nodes.some((id) => !ids.has(id)) || d.nets.some((id) => !nets.has(id)))
      return [...(carried ? [] : ['diagnostics lost']), ...astray.map((d) => d.message)]
    })
    expect(faults).toEqual([])
    // One for `u0` in each unfinished document, on each surface.
    expect(undriven).toBe(600)
  })

  it('a legal circuit has no error in its scene', () => {
    const { doc, diagnostics } = read('CHIP S { IN a[16]; OUT out; PARTS: Not16(in=a, out=t); Not(in=t[0], out=out); }')
    expect(compileSpec({ doc, diagnostics }, CHIPS).success).toBe(true)
    const scene = describeDrawn(draw({ doc, diagnostics }, '3d'))
    expect(scene.unwired).toContainEqual({ netId: 't[0]', reason: 'no-driver', pins: ['p2:in'] })
    expect(scene.diagnostics.filter((d) => d.severity === 'error')).toEqual([])

    const wrong = PROJECT_CHIPS.flatMap((chip) => describeDrawn(draw(chip, '3d')).diagnostics.filter((d) => d.severity === 'error').map((d) => `${chip.doc.name}: ${d.message}`))
    expect(wrong).toEqual([])
  })

  it('the scene survives JSON, does not depend on the order of parts and nets, and writes to none of its arguments', () => {
    CHIPS.list().forEach(deepFreeze)
    const odd = [LOOP, SPLIT_LOOP, REFUSED, GHOST, MYSTERY, TWICE, OPEN].map(read)
    const faults = SURFACES.flatMap((surface) => [...PROJECT_CHIPS, ...GENERATED, ...odd].flatMap(({ doc, diagnostics }) => {
      const scene = describeDrawn(deepFreeze(draw({ doc, diagnostics }, surface)))
      const reversed = { ...doc, parts: [...doc.parts].reverse(), nets: [...doc.nets].reverse() }
      expect(JSON.parse(JSON.stringify(scene)), doc.name).toStrictEqual(scene)
      return same(describeDrawn(draw({ doc: reversed, diagnostics }, surface)), scene) ? [] : [doc.name]
    }))
    expect(faults).toEqual([])
  })
})
