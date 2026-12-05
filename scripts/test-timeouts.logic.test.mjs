import { describe, expect, it } from 'vitest'
import { compareToBaseline, findTimeoutGaps, isCheckedTestFile } from './test-timeouts.logic.mjs'

const gaps = (source) => findTimeoutGaps(source).map(({ kind, name, line }) => `${kind} ${name} @${line}`)

describe('findTimeoutGaps', () => {
  it('reports a bare spawnSync in an it, both the call and the test', () => {
    const source = [
      "import { spawnSync } from 'node:child_process'",
      "it('runs git', () => {",
      "  spawnSync('git', ['status'])",
      '})',
    ].join('\n')
    expect(gaps(source)).toEqual(['call spawnSync @3', 'test runs git @2'])
  })

  it('does not report a call with a child timeout inside a test with a limit', () => {
    const source = [
      "import { execFileSync } from 'node:child_process'",
      "it('runs git', () => {",
      "  execFileSync('git', ['status'], { encoding: 'utf8', timeout: 20_000 })",
      '}, 30_000)',
    ].join('\n')
    expect(gaps(source)).toEqual([])
  })

  it('reports a test with no limit that reaches a call with a child timeout', () => {
    const source = [
      "import { execSync } from 'node:child_process'",
      "test('runs git', () => {",
      "  execSync('git status', { timeout: 20_000 })",
      '})',
    ].join('\n')
    expect(gaps(source)).toEqual(['test runs git @2'])
  })

  it('follows a same-file helper called from an it.each, through another helper', () => {
    const source = [
      "import * as cp from 'node:child_process'",
      'const OPTIONS = { encoding: "utf8" }',
      'const run = (args) => cp.spawnSync(process.execPath, args, OPTIONS)',
      'function runTwice(args) { run(args); return run(args) }',
      "it.each([['a'], ['b']])('runs %s', (arg) => {",
      '  runTwice([arg])',
      '})',
    ].join('\n')
    expect(gaps(source)).toEqual(['call spawnSync @3', 'test runs %s @5'])
  })

  it('counts a describe-level { timeout } as the limit of every test and hook inside it', () => {
    const source = [
      "import { spawnSync } from 'node:child_process'",
      'const OPTIONS = { encoding: "utf8", timeout: 20_000 }',
      'const run = () => spawnSync("git", [], { ...OPTIONS, cwd: "/" })',
      "describe('outer', { timeout: 30_000 }, () => {",
      "  describe('inner', () => {",
      '    beforeEach(() => { run() })',
      "    it.skip('runs', () => { run() })",
      '  })',
      '})',
    ].join('\n')
    expect(gaps(source)).toEqual([])
  })

  it('reports a spawnSync in beforeAll with no child timeout, the call and the hook', () => {
    const source = [
      "import { spawnSync } from 'node:child_process'",
      'beforeAll(() => {',
      "  spawnSync('git', ['init'])",
      '}, 30_000)',
      'afterAll(() => {',
      "  spawnSync('git', ['gc'], { timeout: 20_000 })",
      '})',
    ].join('\n')
    expect(gaps(source)).toEqual(['call spawnSync @3', 'hook afterAll @5'])
  })

  it('follows a helper passed as the test body, and an aliased import', () => {
    const source = [
      "import { execFileSync as run } from 'node:child_process'",
      "function check() { run('git', ['status']) }",
      "it.only('checks', check, { retry: 1 })",
    ].join('\n')
    expect(gaps(source)).toEqual(['call execFileSync @2', 'test checks @3'])
  })

  it('follows the helper a name resolves to in its own scope, not one another scope declares', () => {
    const source = [
      "import { spawnSync } from 'node:child_process'",
      "describe('cli', () => {",
      "  const run = () => spawnSync('git', [], { timeout: 20_000 })",
      "  it('runs', () => { run() })",
      '})',
      "describe('data', () => {",
      '  const run = (name) => ({ name })',
      "  it('builds', () => { run('x') })",
      '})',
    ].join('\n')
    expect(gaps(source)).toEqual(['test runs @4'])
  })

  it('reads TypeScript', () => {
    const source = [
      "import { spawnSync } from 'node:child_process'",
      "const run = (args: string[]): string => spawnSync('git', args, { encoding: 'utf8' }).stdout",
      "it('runs', () => { expect(run(['x']) as string).toBe('') })",
    ].join('\n')
    expect(findTimeoutGaps(source, 'a.test.ts').map((gap) => gap.kind)).toEqual(['call', 'test'])
  })
})

describe('isCheckedTestFile', () => {
  it('takes test files under src/, scripts/ and conformance/ only', () => {
    const files = ['src/a.test.ts', 'src/b.test.tsx', 'scripts/c.logic.test.mjs', 'conformance/d.test.ts', 'e2e/e.test.ts', 'src/f.ts']
    expect(files.filter(isCheckedTestFile)).toEqual(['src/a.test.ts', 'src/b.test.tsx', 'scripts/c.logic.test.mjs', 'conformance/d.test.ts'])
  })
})

describe('compareToBaseline', () => {
  const finding = { file: 'scripts/a.test.mjs', kind: 'call', name: 'spawnSync', line: 3 }
  const listed = { file: 'scripts/a.test.mjs', kind: 'call', name: 'spawnSync', reason: 'why' }

  it('passes a finding the baseline lists, and fails one it does not', () => {
    expect(compareToBaseline([finding], [listed])).toEqual({ ok: true, unlisted: [], stale: [] })
    expect(compareToBaseline([finding, { ...finding, line: 9 }], [listed])).toEqual({ ok: false, unlisted: [{ ...finding, line: 9 }], stale: [] })
  })

  it('fails a baseline entry no finding matches, so the baseline only shrinks', () => {
    expect(compareToBaseline([], [listed])).toEqual({ ok: false, unlisted: [], stale: [listed] })
  })
})
