#!/usr/bin/env node
// Merge a PR once its required checks are green, and recover the stuck merge box on the way (#536):
// the coordinator's ~/.local/bin/gh-merge-on-green, moved into the repo so any session can finish a
// PR. Every pass reads the PR and its head's runs, asks merge-on-green.logic.mjs for the next action
// (the decisions and why live there), prints the premise, and does it. It never pushes to the
// branch; when main moved, it asks GitHub to rebase it. Before its first update of the branch and
// again before the merge it reads every comment on the PR, and stops unless the newest verdict from
// an author on the allowlist (BACKLOG_ALLOWLIST, else backlog.logic.mjs DEFAULT_ALLOWLIST) is
// `## Verifier verdict: PASS`; a dependabot PR is exempt.
//
//   node scripts/merge-on-green.mjs <pr> [owner/repo] [max-minutes]     (defaults: this repo, 30)
//   --dry-run: read the PR once, print the premise and the action it would take, and exit 0.
//
// Exit: 0 merged · 2 a required check failed · 3 timed out · 4 needs a person (reason printed) ·
// 5 no trusted PASS verdict (`no-verdict`: none; `verdict-block`: the newest is a BLOCK) · 1 usage, or an unexpected error in the poll loop (on stderr). Every run ends with one
// `MERGE-ON-GREEN: <outcome> pr=… head=… exit=<code>` line, an error included: the one to grep for
// (merge-on-green.logic.mjs `outcome`). GH_BIN picks the gh binary (default: gh on PATH), and
// MERGE_ON_GREEN_POLL_MS the wait between passes (default 20000).

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { DEFAULT_ALLOWLIST } from './backlog.logic.mjs'
import {
  CANNOT_REBASE,
  decide,
  mergeCommits,
  outcome,
  requiredContexts,
  stopOnRefusal,
  tokenScopes,
  verdictGate,
  withRerunMarker,
} from './merge-on-green.logic.mjs'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const [pr, repo = 'mezivillager/hacer', minutesArg = '30'] = args.filter((arg) => arg !== '--dry-run')
const minutes = Number(minutesArg)
const isPr = /^\d+$/.test(pr ?? '')
const GH = process.env.GH_BIN || 'gh'
const POLL_MS = Number(process.env.MERGE_ON_GREEN_POLL_MS) || 20_000
const logins = (process.env.BACKLOG_ALLOWLIST ?? '').split(',').map((login) => login.trim()).filter(Boolean)
const allowlist = logins.length > 0 ? logins : DEFAULT_ALLOWLIST
const PR_FIELDS = 'number,id,state,isDraft,mergeStateStatus,headRefOid,mergeCommit,baseRefName,autoMergeRequest,body,author'

const say = (line) => console.log(`[${new Date().toISOString().slice(11, 19)}Z] ${line}`)
const gh = (args) =>
  execFileSync(GH, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
/** gh's own words for a failure: the first line of its stderr. */
const failure = (error) => String(error.stderr || error.message).trim().split('\n')[0]

/** Parsed JSON, or null when gh fails. A failed call's stdout is an API error body (R518), never data. */
function ghJson(args) {
  try {
    return JSON.parse(gh(args))
  } catch {
    return null
  }
}

/** Every page of a list endpoint. The jq filter prints one JSON array per page. */
const ghPages = (endpoint, jq) =>
  gh(['api', endpoint, '--paginate', '--jq', jq])
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => JSON.parse(line))

/** Read once per run. Classic protection is asked only when the rulesets yield nothing (R518). */
function readRequired(base) {
  const fromRules = requiredContexts(ghJson(['api', `repos/${repo}/rules/branches/${base}`]), null)
  const found = fromRules.contexts
    ? fromRules
    : requiredContexts(null, ghJson(['api', `repos/${repo}/branches/${base}/protection`]))
  say(
    found.contexts
      ? `required on ${base} (${found.source}): ${found.contexts.join(', ')}`
      : `could not read the required contexts for ${base}: every check counts as required`,
  )
  return found.contexts
}

let required
function readSnapshot() {
  const snapshotPr = JSON.parse(gh(['pr', 'view', pr, '-R', repo, '--json', PR_FIELDS]))
  const sha = snapshotPr.headRefOid
  if (required === undefined) required = readRequired(snapshotPr.baseRefName)
  return {
    pr: snapshotPr,
    requiredContexts: required,
    checkRuns: ghPages(
      `repos/${repo}/commits/${sha}/check-runs?per_page=100`,
      '[.check_runs[] | {id, name, status, conclusion, suite: .check_suite.id}]',
    ),
    workflowRuns: ghPages(
      `repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`,
      '[.workflow_runs[] | {id, name, workflow_id, event, status, conclusion, suite: .check_suite_id, attempt: .run_attempt, created_at}]',
    ),
    basePushes: JSON.parse(
      gh(['api', `repos/${repo}/activity?ref=refs/heads/${snapshotPr.baseRefName}&per_page=30`, '--jq', '[.[] | {after, timestamp}]']),
    ),
  }
}

const history = { reruns: [], edits: [], updates: [], refusals: {}, lastError: '', settled: null }

/** The log of each failed run, and the steps that failed in it. */
function sayFailedRuns(runIds) {
  for (const id of runIds) {
    let steps = []
    try {
      steps = ghPages(
        `repos/${repo}/actions/runs/${id}/jobs?per_page=100`,
        '[.jobs[] | .name as $job | .steps[]? | select(.conclusion == "failure") | "\\($job): \\(.name)"]',
      )
    } catch {
      // the URL below is enough to find the step
    }
    say(`log: https://github.com/${repo}/actions/runs/${id}${steps.length > 0 ? ` (failed step: ${steps.join('; ')})` : ''}`)
  }
}

const updateBranch = (method) =>
  `mutation($id: ID!, $head: GitObjectID!) { updatePullRequestBranch(input: { pullRequestId: $id, expectedHeadOid: $head, updateMethod: ${method} }) { pullRequest { headRefOid } } }`

/** The PR's merge commits, or null when they cannot be read. */
function readMergeCommits() {
  try {
    return mergeCommits(ghPages(`repos/${repo}/pulls/${pr}/commits?per_page=100`, '[.[] | {sha, parents: [.parents[].sha]}]'))
  } catch {
    return null
  }
}

/** The token's scopes, or null when they cannot be read. */
function readScopes() {
  try {
    return tokenScopes(gh(['api', '-i', 'user']))
  } catch {
    return null
  }
}

/** The PR's changed files across every page, or null when they cannot be read. */
function readFiles() {
  try {
    return ghPages(`repos/${repo}/pulls/${pr}/files?per_page=100`, '[.[] | {filename, previous_filename}]')
  } catch {
    return null
  }
}

/** Runs one gh command for an action; a failure is counted, so the logic can stop repeating it. */
function attempt(kind, args) {
  try {
    gh(args)
    history.refusals[kind] = 0
  } catch (error) {
    history.refusals[kind] = (history.refusals[kind] ?? 0) + 1
    history.lastError = failure(error)
    say(`${kind} refused: ${history.lastError}`)
    if (CANNOT_REBASE.test(history.lastError)) history.mergeCommits = readMergeCommits()
    else if (kind === 'update-branch' || kind === 'merge') {
      history.scopes = readScopes()
      history.files = history.scopes ? readFiles() : null
    }
  }
}

function act(action, snapshot) {
  const head = snapshot.pr.headRefOid
  if (action.kind === 'merge') attempt('merge', ['pr', 'merge', pr, '-R', repo, '--rebase', '--match-head-commit', head])
  if (action.kind === 'disable-auto') attempt('disable-auto', ['pr', 'merge', pr, '-R', repo, '--disable-auto'])
  if (action.kind === 'update-branch') {
    history.updates.push(head)
    attempt('update-branch', ['api', 'graphql', '-f', `query=${updateBranch(action.method)}`, '-f', `id=${snapshot.pr.id}`, '-f', `head=${head}`])
  }
  if (action.kind === 'rerun') {
    history.reruns.push(action.runId)
    attempt('rerun', ['run', 'rerun', String(action.runId), '-R', repo])
  }
  if (action.kind === 'edit-body') {
    const { body, headRefOid } = snapshot.pr
    history.edits.push(headRefOid)
    const dir = mkdtempSync(path.join(tmpdir(), 'merge-on-green-'))
    try {
      const file = path.join(dir, 'body.md')
      writeFileSync(file, withRerunMarker(body, headRefOid, new Date().toISOString()))
      attempt('edit-body', ['pr', 'edit', pr, '-R', repo, '--body-file', file])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

const STOP_ON_VERDICT = { missing: 'no-verdict', block: 'verdict-block' }

/** The kind to stop on when the action needs a trusted PASS and the newest is not one; null to go on. */
function verdictStop(action, snapshot) {
  const first = action.kind === 'update-branch' && history.updates.length === 0
  if (action.kind !== 'merge' && !first) return null
  const comments = ghPages(
    `repos/${repo}/issues/${pr}/comments?per_page=100`,
    '[.[] | {author: {login: .user.login}, body, createdAt: .created_at, url: .html_url}]',
  )
  const verdict = verdictGate(snapshot.pr.author?.login, comments, allowlist)
  say(`verdict: ${verdict} (the newest \`## Verifier verdict:\` from ${allowlist.join(', ')})`)
  return STOP_ON_VERDICT[verdict] ?? null
}

let head
/** Polls until the run ends, and returns how: the kind it ended on and what the outcome line names. */
async function watch() {
  const deadline = Date.now() + minutes * 60_000
  let last = ''
  for (let pass = 1; ; pass += 1) {
    let snapshot = null
    try {
      snapshot = readSnapshot()
    } catch (error) {
      if (pass === 1) {
        say(`give-up: cannot read #${pr} in ${repo}: ${failure(error)}`)
        return { kind: 'give-up' }
      }
      say(`wait: could not read #${pr} this pass: ${failure(error)}`)
    }
    if (snapshot) {
      head = snapshot.pr.headRefOid
      const action = decide(snapshot, history)
      history.settled = action.settle ?? null
      const line = `${action.kind}: ${action.reason}`
      if (line !== last) say(line)
      last = line
      if (action.runs) sayFailedRuns(action.runs)
      if (dryRun) {
        say('dry run: nothing was done')
        return { kind: 'dry-run', head, next: action.kind }
      }
      if (action.exit !== undefined) return { kind: action.kind, head, merge: snapshot.pr.mergeCommit?.oid }
      const refused = verdictStop(action, snapshot)
      if (refused) {
        say(`${refused}: #${pr} has no trusted \`## Verifier verdict: PASS\` as its newest verdict; nothing more is done`)
        return { kind: refused, head }
      }
      act(action, snapshot)
      const stop = stopOnRefusal(snapshot.pr, history)
      if (stop) {
        say(`${stop.kind}: ${stop.reason}`)
        return { kind: stop.kind, head }
      }
    }
    if (Date.now() >= deadline) {
      say(`timeout: #${pr} is not merged after ${minutes} min; last premise: ${last}`)
      return { kind: 'timeout', head }
    }
    await sleep(POLL_MS)
  }
}

const usage = !isPr || !Number.isFinite(minutes) || minutes < 0
if (usage) console.error('usage: node scripts/merge-on-green.mjs <pr> [owner/repo] [max-minutes] [--dry-run]')
let end = { kind: 'usage' }
if (!usage) {
  try {
    end = await watch()
  } catch (error) {
    console.error(`merge-on-green: ${error?.stack ?? error}`)
    end = { kind: 'error', head }
  }
}
const { exit, line } = outcome(end.kind, { ...end, pr: isPr ? pr : undefined })
console.log(line)
// exitCode, not process.exit(): on a pipe stdout flushes asynchronously, and exit() can cut this line off.
process.exitCode = exit
