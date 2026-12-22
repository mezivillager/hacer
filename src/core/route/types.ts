import type { NodeId } from '../spec/types'

/** A pin by its node and name, never by its slice: `p3:out`, `in:a:a`, `out:out:out`. */
export type PinKey = `${NodeId}:${string}`

export interface Point { x: number; y: number; z: number }

/**
 * `trunk` is the pin the segment belongs to: two segments share a track only when they share a trunk.
 * The rule has limits (tall neighbours, a small pitch, very long columns, hinted nodes): ADR-0020 §8.
 */
export interface Segment { start: Point; end: Point; trunk: PinKey }

/** `constant` (a literal has no pin) and `no-sink` (an output nobody reads) are legal nets. */
export type Unrouted = 'constant' | 'no-driver' | 'no-sink' | 'unknown-pin'

/** The wire to one sink, or why there is none; a null `sink` means the reason holds for the whole net. */
export type Connection = { sink: PinKey; segments: Segment[] } | { sink: PinKey | null; unrouted: Unrouted }

export interface RoutedNet {
  netId: string
  sourceKey: PinKey | null
  connections: Connection[]
}
