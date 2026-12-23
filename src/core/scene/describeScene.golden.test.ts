import { describe, expect, it } from 'vitest'

import { getBuiltinChipRegistry } from '../chips'
import { layout } from '../layout'
import { route } from '../route'
import { parseSpec } from '../spec'
import { describeScene } from './describeScene'

const DRAFT = `CHIP Draft { IN a, b; OUT out; PARTS:
  Nand(a=a, b=true, out=out); // #p1
  Not(in=ghost, out=unread); // #p2
  Mystery(x=b); // #p3
}`

describe('describeScene golden (ADR-0020 §2)', () => {
  it('an unfinished chip on 2d: a wire, a constant, an unread output, an undriven signal and an unknown chip', async () => {
    const { doc, diagnostics } = parseSpec(DRAFT)
    if (doc === null) throw new Error('Draft does not parse')
    const [placed, chips] = [layout(doc, '2d'), getBuiltinChipRegistry()]
    const scene = describeScene(doc, placed, route(doc, placed, chips), chips, diagnostics)
    await expect(`${JSON.stringify(scene, null, 2)}\n`).toMatchFileSnapshot('__snapshots__/Draft.2d.json')
  })
})
