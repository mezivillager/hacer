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

function collectNames(sf) {
  const helpers = new Map()
  const values = new Map()
  const syncAliases = new Map()
  // Names, not scopes: every helper declared under a name is followed, so two scopes' `run` over-report, never hide.
  const addHelper = (name, node) => helpers.set(name, [...(helpers.get(name) ?? []), node])
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) addHelper(node.name.text, node)
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (isFunction(node.initializer)) addHelper(node.name.text, node.initializer)
      else values.set(node.name.text, node.initializer)
    }
    if (ts.isImportSpecifier(node) && SYNC_CALLS.has((node.propertyName ?? node.name).text)) {
      syncAliases.set(node.name.text, (node.propertyName ?? node.name).text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return { helpers, values, syncAliases }
}

export function findTimeoutGaps(source, fileName = 'file.test.ts') {
  const sf = ts.createSourceFile(fileName, String(source), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const { helpers, values, syncAliases } = collectNames(sf)
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

  const syncName = (call) => {
    const callee = call.expression
    if (ts.isIdentifier(callee)) return syncAliases.get(callee.text) ?? (SYNC_CALLS.has(callee.text) ? callee.text : null)
    return ts.isPropertyAccessExpression(callee) && SYNC_CALLS.has(callee.name.text) ? callee.name.text : null
  }
  const hasTimeout = (expr, seen = new Set()) => {
    if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) return hasTimeout(expr.expression, seen)
    if (ts.isIdentifier(expr) && values.has(expr.text) && !seen.has(expr.text)) return hasTimeout(values.get(expr.text), seen.add(expr.text))
    if (!ts.isObjectLiteralExpression(expr)) return false
    return expr.properties.some((prop) => (ts.isSpreadAssignment(prop) ? hasTimeout(prop.expression, seen) : prop.name?.getText(sf) === 'timeout'))
  }

  const calls = []
  const reachCache = new Map()
  /** Whether `node` runs a synchronous child call, itself or through a same-file helper. */
  const reaches = (node, active = new Set()) => {
    let found = false
    const visit = (child) => {
      if (found) return
      if (ts.isCallExpression(child)) {
        if (syncName(child)) found = true
        else if (ts.isIdentifier(child.expression) && helpers.has(child.expression.text)) found = reachesHelper(child.expression.text, active)
      }
      if (!found) ts.forEachChild(child, visit)
    }
    visit(node)
    return found
  }
  const reachesHelper = (name, active) => {
    if (reachCache.has(name)) return reachCache.get(name)
    if (active.has(name)) return false
    const result = helpers.get(name).some((helper) => reaches(helper, new Set(active).add(name)))
    reachCache.set(name, result)
    return result
  }

  const isLimit = (arg) =>
    !isFunction(arg) && !(ts.isIdentifier(arg) && helpers.has(arg.text)) && (!ts.isObjectLiteralExpression(arg) || hasTimeout(arg))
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
        const body = rest.find((arg) => isFunction(arg) || (ts.isIdentifier(arg) && helpers.has(arg.text)))
        const runs = body && (ts.isIdentifier(body) ? reachesHelper(body.text, new Set()) : reaches(body))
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
