// A synchronous child blocks the vitest worker, so only the child's own `timeout` bounds a hang, and a
// test or hook that runs one needs its own limit too (#1051, L049). No I/O — test-timeouts.mjs reads the files.
import ts from 'typescript'

export const USAGE = 'usage: node scripts/test-timeouts.mjs [--root <repo>]'
export const BASELINE_FILE = 'scripts/test-timeouts.baseline.json'

const SYNC_CALLS = new Set(['spawnSync', 'execFileSync', 'execSync'])
const TESTS = new Set(['it', 'test'])
const SUITES = new Set(['describe', 'suite'])
const HOOKS = new Set(['beforeAll', 'beforeEach', 'afterAll', 'afterEach'])
const CHAIN_CALLS = new Set(['each', 'for', 'runIf', 'skipIf'])

const TEST_FILE = /^(src|scripts|conformance)\/.*\.test\.[cm]?[jt]sx?$/
export const isCheckedTestFile = (file) => TEST_FILE.test(file)

const isFunction = (node) => ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)

/** The root identifier of `it`, `it.skip`, `it.each(table)`, `describe.only.each(t)` and the like. */
function chainRoot(callee) {
  let node = callee
  for (;;) {
    if (ts.isPropertyAccessExpression(node)) node = node.expression
    else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && CHAIN_CALLS.has(node.expression.name.text)) {
      node = node.expression.expression
    } else return ts.isIdentifier(node) ? node.text : null
  }
}

const SCOPES = new Set([ts.SyntaxKind.SourceFile, ts.SyntaxKind.Block, ts.SyntaxKind.ModuleBlock, ts.SyntaxKind.CaseBlock,
  ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForOfStatement, ts.SyntaxKind.ForInStatement])
const scopeOf = (node) => (SCOPES.has(node.kind) ? node : scopeOf(node.parent))

/** Every name a scope declares: a helper (a function), a value (any other initializer) or a parameter, which shadows. */
function collectDeclarations(sf) {
  const scopes = new Map()
  const syncAliases = new Map()
  const declare = (scope, name, entry) => scopes.set(scope, (scopes.get(scope) ?? new Map()).set(name, entry))
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) declare(scopeOf(node.parent), node.name.text, { helper: node })
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const init = node.initializer
      declare(scopeOf(node.parent), node.name.text, init && isFunction(init) ? { helper: init } : { value: init })
    }
    if (ts.isParameter(node) && ts.isIdentifier(node.name)) declare(node.parent, node.name.text, {})
    if (ts.isImportSpecifier(node) && SYNC_CALLS.has((node.propertyName ?? node.name).text)) {
      syncAliases.set(node.name.text, (node.propertyName ?? node.name).text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  /** The nearest declaration of `identifier` in a scope enclosing it. */
  const resolve = (identifier) => {
    for (let node = identifier.parent; node; node = node.parent) {
      const found = scopes.get(node)?.get(identifier.text)
      if (found) return found
    }
    return {}
  }
  return { resolve, syncAliases }
}

export function findTimeoutGaps(source, fileName = 'file.test.ts') {
  const sf = ts.createSourceFile(fileName, String(source), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const { resolve, syncAliases } = collectDeclarations(sf)
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
  const helperOf = (expr) => (ts.isIdentifier(expr) ? resolve(expr).helper : undefined)

  const syncName = (call) => {
    const callee = call.expression
    if (ts.isIdentifier(callee)) return syncAliases.get(callee.text) ?? (SYNC_CALLS.has(callee.text) ? callee.text : null)
    return ts.isPropertyAccessExpression(callee) && SYNC_CALLS.has(callee.name.text) ? callee.name.text : null
  }
  const hasTimeout = (expr, seen = new Set()) => {
    if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) return hasTimeout(expr.expression, seen)
    const value = ts.isIdentifier(expr) ? resolve(expr).value : undefined
    if (value && !seen.has(value)) return hasTimeout(value, seen.add(value))
    if (!ts.isObjectLiteralExpression(expr)) return false
    return expr.properties.some((prop) => (ts.isSpreadAssignment(prop) ? hasTimeout(prop.expression, seen) : prop.name?.getText(sf) === 'timeout'))
  }

  const calls = []
  const reachCache = new Map()
  /** Whether `node` runs a synchronous child call, itself or through a same-file helper. */
  const reaches = (node, active = new Set()) => {
    if (reachCache.has(node)) return reachCache.get(node)
    if (active.has(node)) return false
    active.add(node)
    let found = false
    const visit = (child) => {
      if (found) return
      if (ts.isCallExpression(child)) {
        const helper = helperOf(child.expression)
        found = Boolean(syncName(child)) || (helper !== undefined && reaches(helper, active))
      }
      if (!found) ts.forEachChild(child, visit)
    }
    visit(node)
    active.delete(node)
    reachCache.set(node, found)
    return found
  }

  const isLimit = (arg) =>
    !isFunction(arg) && !helperOf(arg) && (!ts.isObjectLiteralExpression(arg) || hasTimeout(arg))
  const blocks = []
  const walk = (node, limited) => {
    if (ts.isCallExpression(node)) {
      const name = syncName(node)
      if (name && !node.arguments.some((arg) => hasTimeout(arg))) calls.push({ kind: 'call', name, line: lineOf(node) })
      const root = chainRoot(node.expression)
      const isTest = TESTS.has(root)
      const isHook = ts.isIdentifier(node.expression) && HOOKS.has(root)
      const rest = isTest || SUITES.has(root) ? node.arguments.slice(1) : node.arguments
      const ownLimit = (isTest || isHook || SUITES.has(root)) && rest.some(isLimit)
      if ((isTest || isHook) && !limited && !ownLimit) {
        const body = rest.map((arg) => (isFunction(arg) ? arg : helperOf(arg))).find(Boolean)
        const runs = body && reaches(body)
        const title = node.arguments[0]
        const label = isHook ? root : title && ts.isStringLiteralLike(title) ? title.text : (title?.getText(sf) ?? root)
        if (runs) blocks.push({ kind: isTest ? 'test' : 'hook', name: label, line: lineOf(node) })
      }
      if (ownLimit) return ts.forEachChild(node, (child) => walk(child, true))
    }
    ts.forEachChild(node, (child) => walk(child, limited))
  }
  walk(sf, false)
  const byLine = (a, b) => a.line - b.line
  return [...calls.sort(byLine), ...blocks.sort(byLine)]
}

const keyOf = ({ file, kind, name }) => JSON.stringify([file, kind, name])

/** Findings the baseline does not list, and baseline entries no finding matches: either fails the check. */
export function compareToBaseline(findings, baseline) {
  const left = new Map()
  for (const entry of baseline) left.set(keyOf(entry), [...(left.get(keyOf(entry)) ?? []), entry])
  const unlisted = []
  for (const finding of findings) {
    const matches = left.get(keyOf(finding))
    if (matches?.length) matches.shift()
    else unlisted.push(finding)
  }
  const stale = [...left.values()].flat()
  return { ok: unlisted.length === 0 && stale.length === 0, unlisted, stale }
}
