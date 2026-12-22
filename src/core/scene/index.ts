/** Public API for the scene (ADR-0020 §2): a placed and routed spec document as plain data for a renderer. */
export type { SceneDescription, SceneDiagnostic, SceneInstances, SceneNode, ScenePin, SceneWire, UnwiredNet } from './types'
export { SCENE_NODE_KINDS } from './types'
export { describeScene } from './describeScene'
