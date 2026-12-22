/** A chip built from the user's own chips as a scenario, on the vendored vectors of the chip it implements. */
import { project1Vector } from './project1'
import type { ChipScenario } from './types'

const XOR = 'CHIP Xor { IN a, b; OUT out; PARTS: MyNot(in=a, out=na); MyNot(in=b, out=nb); And(a=a, b=nb, out=x); And(a=na, b=b, out=y); Or(a=x, b=y, out=out); }'
const MY_NOT = 'CHIP MyNot { IN in; OUT out; PARTS: MyInv(in=in, out=out); }'
const MY_INV = 'CHIP MyInv { IN in; OUT out; PARTS: Nand(a=in, b=in, out=out); }'

/** `user-parts/Xor`: Xor over MyNot over MyInv. */
export function userPartsScenarios(): ChipScenario[] {
  return [{ name: 'user-parts/Xor', chip: 'Xor', hdl: XOR, tst: project1Vector('Xor', 'tst'), cmp: project1Vector('Xor', 'cmp'), parts: { MyNot: MY_NOT, MyInv: MY_INV } }]
}
