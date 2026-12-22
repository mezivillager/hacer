import { describe, expect, it } from 'vitest'

import { getBuiltinChipRegistry } from '../chips'
import { project1HdlSources } from '../hdl'
import { layout } from '../layout'
import { parseSpec } from '../spec'
import { route } from './route'

describe('route golden (ADR-0020 §2)', () => {
  it('Mux on 3d, with a direct wire and a wire by track', async () => {
    const { doc } = parseSpec(project1HdlSources.Mux)
    if (doc === null) throw new Error('Mux does not parse')
    const routes = route(doc, layout(doc, '3d'), getBuiltinChipRegistry())
    const lengths = routes.flatMap((r) => r.connections.map((c) => ('segments' in c ? c.segments.length : 0)))
    expect(lengths).toEqual(expect.arrayContaining([3, 5]))
    await expect(`${JSON.stringify(routes, null, 2)}\n`).toMatchFileSnapshot('__snapshots__/Mux.3d.json')
  })
})
