#!/usr/bin/env node
// Fail on a synchronous child call with no `timeout`, or a test or hook that runs one with no limit (#1051).
// Part of `pnpm run lint`. Findings scripts/test-timeouts.baseline.json lists, each with its reason, pass;
// a listed one that is gone fails until its entry is removed.
//   node scripts/test-timeouts.mjs [--root <repo>]   exit 0 clean, 1 a finding, 2 the tree or baseline could not be read

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { BASELINE_FILE, USAGE, compareToBaseline, findTimeoutGaps, isCheckedTestFile } from './test-timeouts.logic.mjs'

const args = process.argv.slice(2)
if (args.length !== 0 && (args.length !== 2 || args[0] !== '--root')) {
  console.error(USAGE)
  process.exit(2)
}
const root = path.resolve(args[1] ?? path.join(import.meta.dirname, '..'))
const listed = spawnSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'src', 'scripts', 'conformance'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60_000 })
if (listed.status !== 0) {
  console.error(`test-timeouts: git ls-files failed: ${listed.stderr || listed.error?.message}`)
  process.exit(2)
}

const files = [...new Set(listed.stdout.split('\0'))].filter((file) => isCheckedTestFile(file) && existsSync(path.join(root, file))).sort()
const findings = files.flatMap((file) => findTimeoutGaps(readFileSync(path.join(root, file), 'utf8'), file).map((gap) => ({ file, ...gap })))
const baselinePath = path.join(root, BASELINE_FILE)
let baseline
try {
  baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')).findings : []
  if (!Array.isArray(baseline)) throw new Error('no findings array')
} catch (error) {
  console.error(`test-timeouts: ${BASELINE_FILE} is not { "findings": [{ file, kind, name, reason }] }: ${error.message}`)
  process.exit(2)
}

const result = compareToBaseline(findings, baseline)
for (const gap of result.unlisted) {
  const what = gap.kind === 'call' ? `${gap.name} passes no child \`timeout\`` : `${gap.kind} "${gap.name}" runs a synchronous child with no limit of its own or its describe's`
  console.error(`${gap.file}:${gap.line}: ${what}`)
}
for (const entry of result.stale) console.error(`${BASELINE_FILE}: ${entry.file} ${entry.kind} "${entry.name}" is no longer found — remove the entry`)
console.log(`test-timeouts: ${files.length} test files, ${findings.length} findings, ${baseline.length} in the baseline — ${result.ok ? 'ok' : 'FAIL'}`)
process.exit(result.ok ? 0 : 1)
