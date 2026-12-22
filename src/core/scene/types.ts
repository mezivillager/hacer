import type { Surface } from '../layout/types'
import type { PinKey, Point, Segment, Unrouted } from '../route/types'
import type { NodeId, PartId, SpecDiagnostic, SpecDiagnosticCode } from '../spec/types'

/** Every `kind` a scene node may have. */
export const SCENE_NODE_KINDS = ['part', 'in', 'out'] as const

/** A right-hand pin drives; a left-hand one reads. */
export interface ScenePin { key: PinKey; name: string; width: number; side: 'left' | 'right'; at: Point }

/** `at` is the node's centre; `path` is the document's name and the node's id, `Mux/p3`. */
export type SceneNode =
  | { kind: 'part'; id: PartId; path: string; chip: string; at: Point; size: Point; pins: ScenePin[] }
  | { kind: 'in' | 'out'; id: NodeId; path: string; at: Point; pins: ScenePin[] }

/** The parts of one chip, which share one geometry: `instanceIds[i]` is the node drawn at `transforms[i]`. */
export interface SceneInstances { geometryKey: string; transforms: Point[]; instanceIds: NodeId[] }

export interface SceneWire { netId: string; source: PinKey; sink: PinKey; segments: Segment[] }

/** A connection with no wire, and the pins it leaves bare. The reason alone is no error (ADR-0020 §2). */
export interface UnwiredNet { netId: string; reason: Unrouted; pins: PinKey[] }

/** Points at what it concerns; both lists empty means the whole chip. */
export interface SceneDiagnostic {
  code: SpecDiagnosticCode
  severity: SpecDiagnostic['severity']
  message: string
  nodes: NodeId[]
  nets: string[]
}

export interface SceneDescription {
  schemaVersion: 1
  name: string
  surface: Surface
  nodes: SceneNode[]
  instances: SceneInstances[]
  wires: SceneWire[]
  unwired: UnwiredNet[]
  diagnostics: SceneDiagnostic[]
}
