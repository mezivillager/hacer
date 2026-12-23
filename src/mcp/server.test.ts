// `hacer_hdl` through a real MCP Client, in-process: the handler serves every request, no socket.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { project1HdlSources, testChip } from '@/core'
import { connectInProcess, type InProcessClient } from './inProcessClient'
import { HDL_TOOL } from './server'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const vector = (chip: string, ext: 'hdl' | 'tst' | 'cmp'): string =>
  readFileSync(path.join(ROOT, 'conformance/vectors/01', `${chip}.${ext}`), 'utf8')
const xor = { hdl: vector('Xor', 'hdl'), tst: vector('Xor', 'tst'), cmp: vector('Xor', 'cmp') }

let mcp: InProcessClient

beforeAll(async () => {
  mcp = await connectInProcess()
})

afterAll(async () => {
  await mcp.close()
})

const call = (args: Record<string, unknown>) => mcp.client.callTool({ name: HDL_TOOL, arguments: args })

describe('hacer_hdl over an in-process client', () => {
  it('is the one tool, and it is read-only', async () => {
    const { tools } = await mcp.client.listTools()
    expect(tools.map((tool) => tool.name)).toEqual([HDL_TOOL])
    const [tool] = tools
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true, openWorldHint: false })
    expect(tool.inputSchema.required).toEqual(['hdl', 'tst', 'cmp'])
    expect(tool.outputSchema?.required).toEqual(['status', 'chip', 'rows', 'failure', 'error'])
  })

  it('fails the empty Xor template: its builtin namesake never stands in', async () => {
    const result = await call(xor)
    expect(result.isError).toBeFalsy()
    expect(result.structuredContent).toMatchObject({
      status: 'fail',
      chip: 'Xor',
      failure: { row: 2, column: 'out', expected: '1', actual: '0' },
    })
  })

  it('gives the verdict the engine path gives, as structured output and as JSON text', async () => {
    const report = testChip({ path: 'hdl', source: xor.hdl }, { path: 'tst', source: xor.tst }, { path: 'cmp', source: xor.cmp })
    const result = await call(xor)
    expect(result.structuredContent).toEqual(report)
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(report) }])
  })

  it('passes a correct Xor', async () => {
    const result = await call({ ...xor, hdl: project1HdlSources.Xor })
    expect(result.structuredContent).toEqual({
      status: 'pass',
      chip: 'Xor',
      rows: { passed: 4, expected: 4 },
      failure: null,
      error: null,
    })
  })

  it('refuses a BUILTIN stand-in for the chip under test', async () => {
    const result = await call({ ...xor, hdl: 'CHIP Xor { IN a, b; OUT out; PARTS: BUILTIN Xor; }' })
    expect(result.structuredContent).toMatchObject({ status: 'error', chip: 'Xor', rows: null })
    expect((result.structuredContent as { error: string }).error).toMatch(/^BUILTIN Xor in Xor: /)
  })

  it.each(['BUILTIN;', 'BUILTIN Xor;'])('refuses Xor as `%s` without PARTS: for the builtin, not a parse error', async (body) => {
    const result = await call({ ...xor, hdl: `CHIP Xor { IN a, b; OUT out; ${body} }` })
    expect(result.structuredContent).toMatchObject({ status: 'error', chip: 'Xor', rows: null })
    expect((result.structuredContent as { error: string }).error).toMatch(/^BUILTIN Xor in Xor: /)
  })

  it.each(['BUILTIN;', 'BUILTIN Nand;'])('passes Nand as `%s` without PARTS: a primitive runs on its builtin', async (body) => {
    const nand = { tst: vector('Nand', 'tst'), cmp: vector('Nand', 'cmp') }
    const result = await call({ ...nand, hdl: `CHIP Nand { IN a, b; OUT out; ${body} }` })
    expect(result.structuredContent).toEqual({
      status: 'pass',
      chip: 'Nand',
      rows: { passed: 4, expected: 4 },
      failure: null,
      error: null,
    })
  })

  it('names the argument a parse error is in', async () => {
    const result = await call({ ...xor, tst: 'load Xor.hdl, bogus;' })
    expect(result.structuredContent).toMatchObject({ status: 'error', chip: 'Xor' })
    expect((result.structuredContent as { error: string }).error).toMatch(/^tst:1:/)
  })

  it('answers a call missing an argument with an error result, not a throw', async () => {
    const result = await call({ hdl: xor.hdl, tst: xor.tst })
    expect(result.isError).toBe(true)
  })
})

describe('hacer_hdl takes parts', () => {
  const MY_NOT = 'CHIP MyNot { IN in; OUT out; PARTS: Nand(a=in, b=in, out=out); }'
  const xorOver = (part: string) => ({
    ...xor,
    hdl: `CHIP Xor { IN a, b; OUT out; PARTS: ${part}(in=a, out=na); ${part}(in=b, out=nb); And(a=a, b=nb, out=x); And(a=na, b=b, out=y); Or(a=x, b=y, out=out); }`,
  })
  const pass = { status: 'pass', chip: 'Xor', rows: { passed: 4, expected: 4 }, failure: null, error: null }

  it('and passes Xor over a MyNot given in them, which it does not know without them', async () => {
    const without = await call(xorOver('MyNot'))
    expect(without.structuredContent).toMatchObject({ status: 'error', chip: 'Xor' })
    expect((without.structuredContent as { error: string }).error).toContain('Unknown chip-part: "MyNot"')
    expect((await call({ ...xorOver('MyNot'), parts: { MyNot: MY_NOT } })).structuredContent).toEqual(pass)
  })

  it('and passes Xor over a part called constructor, which it does not know without them', async () => {
    const without = await call(xorOver('constructor'))
    expect(without.structuredContent).toMatchObject({ status: 'error', chip: 'Xor' })
    expect((without.structuredContent as { error: string }).error).toContain('Unknown chip-part: "constructor"')
    expect((await call({ ...xorOver('constructor'), parts: { constructor: MY_NOT.replace('MyNot', 'constructor') } })).structuredContent).toEqual(pass)
  })

  it.each([
    ['holding another chip', MY_NOT.replace('MyNot', 'Foo'), /^parts\.MyNot: Wrong chip name: MyNot holds CHIP Foo$/],
    ['that does not parse', 'CHIP MyNot {', /^parts\.MyNot:1:\d+: /],
    ['that is empty', '', /^parts\.MyNot:1:\d+: /],
  ])('and names a part %s as parts.MyNot', async (_, source, error) => {
    const result = await call({ ...xorOver('MyNot'), parts: { MyNot: source } })
    expect(result.structuredContent).toMatchObject({ status: 'error', chip: 'Xor', rows: null, error: expect.stringMatching(error) })
  })

  it('and its input schema refuses one that is not a string', async () => {
    const result = await call({ ...xorOver('MyNot'), parts: { MyNot: 1 } })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('parts/MyNot must be string')
  })

  it('and does not use one named after a builtin', async () => {
    const parts = { MyNot: MY_NOT, And: 'CHIP And { IN a, b; OUT out; PARTS: Nand(a=a, b=b, out=out); }', Or: 'not HDL' }
    expect((await call({ ...xorOver('MyNot'), parts })).structuredContent).toEqual(pass)
  })

  it('and says what a part resolves to', async () => {
    const [{ inputSchema }] = (await mcp.client.listTools()).tools
    const { hdl, parts } = inputSchema.properties as Record<string, { description: string }>
    expect(hdl.description).toContain('resolve to the Project 1 and 2 builtins, then to `parts`')
    expect(parts.description).toContain('named after a builtin is not used')
  })
})

describe('the MCP sources', () => {
  const dir = fileURLToPath(new URL('.', import.meta.url))
  const sources = readdirSync(dir).filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  const specifiers = sources.flatMap((file) =>
    [...readFileSync(path.join(dir, file), 'utf8').matchAll(/\bfrom\s+'([^']+)'/g)].map((match) => match[1]),
  )
  const allowed = (specifier: string): boolean =>
    specifier === '@/core' || /^(\.\/|node:|@modelcontextprotocol\/)/.test(specifier)

  it('import the engine through @/core only, never the store or anything else of src/', () => {
    expect(sources).toEqual(expect.arrayContaining(['index.ts', 'server.ts']))
    expect(specifiers).toContain('@/core')
    expect(specifiers.filter((specifier) => !allowed(specifier))).toEqual([])
  })
})
