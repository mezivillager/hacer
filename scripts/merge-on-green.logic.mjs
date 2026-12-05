// Pure logic for merge-on-green (#536): from one reading of a PR, the next thing to do. No I/O.
// Unit tested in merge-on-green.logic.test.mjs against states recorded in fixtures/merge-on-green/;
// scripts/merge-on-green.mjs reads GitHub, does what this decides, and prints the premise.
//
// How the merge box judges a required context, as measured here: by the NEWEST check suite of the
// workflow that posts it, not by the check run of that name with the highest id.
//  - #530: a run its concurrency group dropped while pending leaves a suite `completed/cancelled`
//    with no check run. When that suite is the workflow's newest, the context is "expected" for
//    good, while every check run of that name is green (#517, #525;
//    docs/harness/reviews/2026-09-26/evidence/1-stuck-merge-box.md).
//  - #295: a cancelled check run in the newest suite blocks the merge although an older suite holds
//    a green run of the same name. #362 merged 3 s after its newest PR Hygiene suite went green, not
//    at 00:02:52, when an older suite's pr-hygiene run with a higher id did.
// A check run with no workflow run behind it (CodeQL, GitGuardian) is judged by its own newest suite.
//
// The recoveries, cheapest first: re-run one cancelled run at a time (a batch re-run cancels
// itself, #295); append an HTML comment to the PR body, whose `edited` event re-runs the workflows
// that listen for it on the same SHA, once per head (R746); then stop and say why. Never a
// force-push. The one rewrite is GitHub's REBASE update of a stale or BEHIND branch: main
// requires linear history, so a merge update leaves a branch the rebase merge refuses (#667). Its
// cost: the verdict was given on the commits before the rebase; the content is the same, the SHAs
// are not, and the checks run again on the new head.
//
// A merge also needs the newest trusted verifier verdict to be a PASS (verdictGate), read by
// Mission Control's own reader; a dependabot PR is exempt.
//
// A green is stale when the base branch moved after a check that tested the merge commit started:
// with `strict` off GitHub still reports CLEAN, never BEHIND (docs/harness/README.md, #407).

import { trustedVerdicts } from './mission-control/collect.logic.mjs'

const PASSING = new Set(['success', 'neutral', 'skipped'])
/** The states in which `gh pr merge` merges at once. */
const MERGEABLE_NOW = new Set(['CLEAN', 'HAS_HOOKS', 'UNSTABLE'])
const MAX_REFUSALS = 3
const MAX_UPDATES = 3
const UPDATE_METHOD = 'REBASE'
/** GitHub's refusal of a rebase merge or update whose branch carries a merge commit (#667). */
export const CANNOT_REBASE = /can(?:['’]|no)t be rebased/i
/** The event whose runs check out `refs/pull/<n>/merge`; pull_request_target runs check out the base. */
const MERGE_EVENT = 'pull_request'
const MARKER = /\n*<!-- merge-on-green: edited to re-run the required checks on ([0-9a-f]{40}) at [^>]*-->/g
const WORKFLOWS = '.github/workflows/'
export const DEPENDABOT = 'app/dependabot'
/** The refused actions a missing `workflow` scope can explain, as a reason names them. */
const REFUSED = Object.freeze({ 'update-branch': `the ${UPDATE_METHOD} update`, merge: 'the rebase merge' })

export const EXIT = Object.freeze({
  merged: 0,
  fail: 2,
  timeout: 3,
  'give-up': 4,
  'no-verdict': 5,
  'verdict-block': 5,
  usage: 1,
  error: 1,
  'dry-run': 0,
})
const OUTCOME = Object.freeze({
  merged: 'merged',
  fail: 'check-failed',
  timeout: 'timeout',
  'give-up': 'needs-person',
  'no-verdict': 'no-verdict',
  'verdict-block': 'verdict-block',
  usage: 'usage',
  error: 'error',
  'dry-run': 'dry-run',
})

const asArray = (value) => (Array.isArray(value) ? value : [])
const isName = (value) => typeof value === 'string' && value.trim() !== ''
const unique = (values) => [...new Set(values)]
const workflowOf = (run) => run.workflow_id ?? run.name
const giveUp = (reason) => ({ kind: 'give-up', exit: EXIT['give-up'], reason })

/**
 * The contexts the base branch requires: the `required_status_checks` rules of the active rulesets
 * that target it (`gh api repos/<o>/<r>/rules/branches/<base>`), else classic branch protection.
 * Each argument is parsed JSON, or null for a call that failed. `contexts: null` means neither
 * could be read, and then every check counts as required: refusing to merge is the safe direction.
 * An error body (`{"message":"Branch not protected",…}`, which gh prints on stdout — R518) holds no
 * list of contexts, so it yields none.
 * @returns {{contexts: string[] | null, source: 'rulesets' | 'branch protection' | 'unreadable'}}
 */
export function requiredContexts(rules, protection) {
  const fromRules = asArray(rules)
    .filter((rule) => rule?.type === 'required_status_checks')
    .flatMap((rule) => asArray(rule.parameters?.required_status_checks))
    .map((check) => check?.context)
    .filter(isName)
  if (fromRules.length > 0) return { contexts: unique(fromRules), source: 'rulesets' }
  const classic = protection?.required_status_checks
  const fromClassic = [...asArray(classic?.contexts), ...asArray(classic?.checks).map((check) => check?.context)].filter(isName)
  if (fromClassic.length > 0) return { contexts: unique(fromClassic), source: 'branch protection' }
  return { contexts: null, source: 'unreadable' }
}

/** One context's verdict on the head, read the way the merge box reads it (see the header). */
function judge(snapshot, name) {
  const runs = snapshot.checkRuns.filter((run) => run.name === name)
  if (runs.length === 0) return { name, verdict: 'missing' }
  const ownSuites = new Set(runs.map((run) => run.suite))
  const workflows = new Set(snapshot.workflowRuns.filter((w) => ownSuites.has(w.suite)).map(workflowOf))
  const suites = [...ownSuites, ...snapshot.workflowRuns.filter((w) => workflows.has(workflowOf(w))).map((w) => w.suite)]
  const suite = Math.max(...suites)
  const workflowRun = snapshot.workflowRuns.find((w) => w.suite === suite)
  const run = runs.filter((r) => r.suite === suite).sort((a, b) => b.id - a.id)[0]
  if (!run) return { name, suite, workflowRun, verdict: workflowRun.status === 'completed' ? 'expected' : 'running' }
  if (run.status !== 'completed') return { name, suite, workflowRun, run, verdict: 'running' }
  const verdict = PASSING.has(run.conclusion) ? 'pass' : run.conclusion === 'cancelled' ? 'cancelled' : 'fail'
  return { name, suite, workflowRun, run, verdict }
}

/** Why a PR with nothing running and nothing failing is still BLOCKED, in one clause. */
function blockers(states, head) {
  const found = states.flatMap((s) => {
    if (s.verdict === 'expected') {
      return [`the newest ${s.workflowRun.name} suite ${s.suite} is ${s.workflowRun.conclusion} with no ${s.name} check run (#530)`]
    }
    if (s.verdict === 'missing') return [`${s.name} never reported on ${head}`]
    if (s.verdict === 'cancelled') return [`${s.name} is still cancelled in suite ${s.suite}`]
    return []
  })
  return found.length > 0 ? found.join('; ') : `every required check is green on ${head}, so the merge box is stale (R716)`
}

/** The oldest passing required check that tested a merge commit, when the base moved after it started. */
function staleGreen(snapshot, states) {
  // A run checks out the merge commit GitHub built at its created_at, so the base it tested is the
  // last push at or before that moment.
  const pushes = asArray(snapshot.basePushes)
    .filter((push) => push?.after && Number.isFinite(Date.parse(push.timestamp)))
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
  const tested = states
    .filter((s) => s.verdict === 'pass' && s.workflowRun?.event === MERGE_EVENT && Number.isFinite(Date.parse(s.workflowRun.created_at)))
    .sort((a, b) => Date.parse(a.workflowRun.created_at) - Date.parse(b.workflowRun.created_at))
  if (pushes.length === 0 || tested.length === 0) return null
  const ranAt = tested[0].workflowRun.created_at
  if (Date.parse(pushes[0].timestamp) <= Date.parse(ranAt)) return null
  const against = pushes.find((push) => Date.parse(push.timestamp) <= Date.parse(ranAt))
  return { name: tested[0].name, ranAt, against: against?.after, now: pushes[0].after }
}

/**
 * 'pass' when the newest trusted verdict on the PR is a PASS or the PR is dependabot's, 'block' when it is a BLOCK,
 * 'missing' when there is none. `comments` are `{author: {login}, body, createdAt, url}`, oldest first.
 */
export function verdictGate(author, comments, allowlist) {
  if (author === DEPENDABOT) return 'pass'
  const newest = trustedVerdicts(asArray(comments), allowlist).at(-1)
  if (!newest) return 'missing'
  return newest.verdict === 'PASS' ? 'pass' : 'block'
}

/** The commits with more than one parent, from `[{sha, parents: [sha]}]`. */
export const mergeCommits = (commits) =>
  asArray(commits)
    .filter((commit) => asArray(commit?.parents).length > 1)
    .map((commit) => commit.sha)

/** The token's scopes from `gh api -i user` output, or null when it names none (a fine-grained or App token). */
export function tokenScopes(response) {
  const header = /^x-oauth-scopes:(.*)$/im.exec(String(response ?? ''))
  if (!header) return null
  return header[1]
    .split(',')
    .map((scope) => scope.trim())
    .filter(Boolean)
}

const workflowPaths = (files) =>
  unique(asArray(files).flatMap((file) => [file?.filename, file?.previous_filename]))
    .filter(isName)
    .filter((name) => name.startsWith(WORKFLOWS))

/**
 * 'workflow' when the PR changes a path under .github/workflows/ and known scopes lack it, else null.
 * Read only after a refusal: GitHub needs the scope only for workflow content no branch holds yet.
 */
export function missingScope(scopes, files) {
  if (!Array.isArray(scopes) || scopes.includes('workflow')) return null
  return workflowPaths(files).length > 0 ? 'workflow' : null
}

function scopeGiveUp(pr, kind, { scopes, files }, lastError) {
  const dependabot =
    pr.author?.login === DEPENDABOT
      ? `; or a comment \`@dependabot rebase\` on #${pr.number}, which needs no owner: dependabot rebases its own branch (R60)`
      : ''
  return giveUp(
    `GitHub refused ${REFUSED[kind]} of #${pr.number}: ${lastError}. #${pr.number} changes ${workflowPaths(files).join(', ')}, and the token lacks the \`workflow\` scope (it has ${scopes.join(', ') || 'none'}), which GitHub needs to write workflow files that no branch holds yet. The owner runs \`gh auth refresh -s workflow\`, then this tool again${dependabot}`,
  )
}

/**
 * The give-up a refusal settles at once, or null while it may be retried: GitHub cannot rebase a
 * branch that carries a merge commit, a REBASE update it refuses will not take on a retry, and
 * neither will an update or a merge of workflow files the token has no `workflow` scope for.
 */
export function stopOnRefusal(pr, history = {}) {
  const refusals = history.refusals ?? {}
  const lastError = history.lastError ?? ''
  if (CANNOT_REBASE.test(lastError) && Object.values(refusals).some((count) => count > 0)) {
    const found = asArray(history.mergeCommits).map((sha) => sha.slice(0, 7))
    const which = found.length > 0 ? `merge commit ${found.join(', ')}` : 'a merge commit (its commits could not be read)'
    return giveUp(
      `GitHub cannot rebase #${pr.number} on ${pr.baseRefName}: the branch carries ${which}, and ${pr.baseRefName} requires linear history (${lastError}). Its builder drops the merge from the branch and pushes`,
    )
  }
  const refusedKind = Object.keys(REFUSED).find((kind) => (refusals[kind] ?? 0) > 0)
  if (refusedKind && missingScope(history.scopes, history.files) === 'workflow') {
    return scopeGiveUp(pr, refusedKind, history, lastError)
  }
  if ((refusals['update-branch'] ?? 0) > 0) {
    return giveUp(
      `GitHub refused the ${UPDATE_METHOD} update of #${pr.number}, so it is not available for this PR (a fork or a protected head, for instance): ${lastError}. Its builder rebases the branch on ${pr.baseRefName} and pushes`,
    )
  }
  const refused = Object.entries(refusals).find(([, count]) => count >= MAX_REFUSALS)
  return refused ? giveUp(`GitHub refused ${refused[0]} ${refused[1]} times: ${lastError}`) : null
}

/** The heads this tool already edited the body for, read from its markers in the body. */
const markedHeads = (body) => [...(body ?? '').matchAll(MARKER)].map((match) => match[1])

/**
 * The next action for one reading of a PR.
 * @param snapshot {pr, requiredContexts, checkRuns, workflowRuns}: `pr` is `gh pr view --json
 *   number,state,isDraft,mergeStateStatus,headRefOid,baseRefName,autoMergeRequest,body,author`;
 *   `checkRuns` are {id, name, status, conclusion, suite}; `workflowRuns` are {id, name,
 *   workflow_id, event, status, conclusion, suite, attempt, created_at}, both for the head SHA;
 *   `basePushes` are the base ref's moves, {after, timestamp}.
 * @param history what this run of the tool already did: {reruns: run ids, edits: head SHAs,
 *   updates: heads it asked GitHub to update, refusals: {kind: count}, lastError, mergeCommits:
 *   the PR's merge commits, read after a can't-be-rebased refusal, scopes and files: the token's
 *   scopes and the PR's {filename, previous_filename}, read after any other refused update or
 *   merge, settled: the `settle` head of the previous pass's action}.
 *   A refusal is a gh command that failed.
 * @returns {{kind: 'merged'|'fail'|'give-up'|'merge'|'disable-auto'|'wait'|'rerun'|'update-branch'|'edit-body',
 *   reason: string, exit?: number, runId?: number, runs?: number[], settle?: string, method?: 'REBASE'}}
 */
export function decide(snapshot, history = {}) {
  const { pr } = snapshot
  const head = pr.headRefOid.slice(0, 7)
  if (pr.state === 'MERGED') return { kind: 'merged', exit: EXIT.merged, reason: `#${pr.number} is merged` }
  if (pr.state === 'CLOSED') return giveUp(`#${pr.number} was closed without merging`)
  if (pr.isDraft || pr.mergeStateStatus === 'DRAFT') return giveUp(`#${pr.number} is a draft; mark it ready for review first`)
  if (pr.mergeStateStatus === 'DIRTY') {
    return giveUp(`#${pr.number} conflicts with ${pr.baseRefName}; its builder resolves that on the branch`)
  }

  const names = unique(snapshot.checkRuns.map((run) => run.name))
  const required = snapshot.requiredContexts?.length ? snapshot.requiredContexts : names
  const states = required.map((name) => judge(snapshot, name))
  const notRequired = names.filter((name) => !required.includes(name) && judge(snapshot, name).verdict === 'fail')
  const note = notRequired.length > 0 ? ` (failing, not required: ${notRequired.join(', ')})` : ''
  const act = (kind, reason, extra = {}) => ({ kind, reason: `${reason}${note}`, ...extra })

  const stop = stopOnRefusal(pr, history)
  if (stop) return stop

  const running = unique([...snapshot.checkRuns, ...snapshot.workflowRuns].filter((r) => r.status !== 'completed').map((r) => r.name))
  const failed = states.filter((s) => s.verdict === 'fail')
  const failing = failed.map((s) => `${s.name} (${s.run.conclusion})${s.workflowRun ? ` in run ${s.workflowRun.id}` : ''}`)
  if (failing.length > 0) {
    if (running.length > 0) {
      return act('wait', `${failing.join(', ')} failed on ${head}; the verdict waits for ${running.length} still running: ${running.join(', ')}`)
    }
    const runs = unique(failed.map((s) => s.workflowRun?.id).filter(Boolean))
    return act('fail', `required check failed on ${head}: ${failing.join(', ')}`, { exit: EXIT.fail, runs })
  }
  if (pr.autoMergeRequest) {
    return act('disable-auto', `auto-merge is armed on ${head}: GitHub would merge on the first green, stale or not (#407); disarming it so this tool judges the green it merges on`)
  }
  if (running.length > 0) return act('wait', `${running.length} still running on ${head}: ${running.join(', ')}`)
  if (pr.mergeStateStatus === 'UNKNOWN') return act('wait', 'GitHub has not computed mergeability yet (UNKNOWN)')

  const updates = history.updates ?? []
  const updateOnce = (reason) => {
    if (updates.includes(pr.headRefOid)) return act('wait', `asked GitHub to rebase ${head} on ${pr.baseRefName}; waiting for the new head`)
    return act('update-branch', reason, { method: UPDATE_METHOD })
  }
  const stale = staleGreen(snapshot, states)
  if (stale) {
    const base = pr.baseRefName
    if (!updates.includes(pr.headRefOid) && updates.length >= MAX_UPDATES) {
      return giveUp(`${base} moved after the checks started ${updates.length} times in a row; the last green on ${head} is stale again (${stale.name} ran at ${stale.ranAt}, ${base} is at ${stale.now.slice(0, 7)}). Run this again when ${base} is quiet${note}`)
    }
    const tested = stale.against ? stale.against.slice(0, 7) : `an older ${base}`
    return updateOnce(`${stale.name} ran at ${stale.ranAt} against ${tested}; ${base} moved to ${stale.now.slice(0, 7)} since — rebasing the branch on ${base} so the checks see what would ship, and the history stays linear`)
  }
  if (MERGEABLE_NOW.has(pr.mergeStateStatus)) return act('merge', `GitHub reports ${pr.mergeStateStatus} on ${head}: merging now (rebase)`)
  if (pr.mergeStateStatus === 'BEHIND') {
    return updateOnce(`GitHub reports BEHIND: rebasing the branch on ${pr.baseRefName}, which keeps the history linear`)
  }
  if (pr.mergeStateStatus !== 'BLOCKED') return act('wait', `GitHub reports ${pr.mergeStateStatus}`)

  const reran = new Set(history.reruns ?? [])
  const cancelled = states.find((s) => s.verdict === 'cancelled' && s.workflowRun && !reran.has(s.workflowRun.id))
  if (cancelled) {
    const { workflowRun } = cancelled
    return act(
      'rerun',
      `the newest ${workflowRun.name} suite ${cancelled.suite} holds a cancelled ${cancelled.name} check run (#295): re-running run ${workflowRun.id}, one run at a time`,
      { runId: workflowRun.id },
    )
  }

  // A stuck suite is proof the box will not clear on its own. Without one, the box may just be
  // settling: it clears a few seconds after the last required check (#517, #524, #362).
  const why = blockers(states, head)
  const stuck = states.some((s) => s.verdict === 'expected' || s.verdict === 'cancelled')
  if (!stuck && history.settled !== pr.headRefOid) {
    return act('wait', `BLOCKED with nothing running: ${why}. Waiting one pass for GitHub to settle`, { settle: pr.headRefOid })
  }
  const edited = (history.edits ?? []).includes(pr.headRefOid) || markedHeads(pr.body).includes(pr.headRefOid)
  if (!edited) {
    return act(
      'edit-body',
      `BLOCKED with nothing running and no required check failing: ${why}. Appending an HTML comment to the body, once for this head: the edited event re-runs the workflows that listen for it on the same SHA (R746)`,
    )
  }
  return giveUp(`BLOCKED on ${head} with nothing running and no required check failing, after the body edit: ${why}. It needs a person; read the base branch's rules${note}`)
}

/**
 * The last stdout line of a run that ended on `kind`, and the exit code the process must end with.
 * A field the run never read prints `-`; `merge` prints only on merged, `next` only on a dry run.
 */
export function outcome(kind, { pr, head, merge, next } = {}) {
  if (!Object.hasOwn(OUTCOME, kind)) throw new Error(`merge-on-green: ${kind} does not end a run`)
  const fields = [`pr=${pr ?? '-'}`, `head=${head ?? '-'}`]
  if (kind === 'merged') fields.push(`merge=${merge ?? '-'}`)
  if (kind === 'dry-run') fields.push(`next=${next ?? '-'}`)
  const exit = EXIT[kind]
  return { exit, line: `MERGE-ON-GREEN: ${OUTCOME[kind]} ${fields.join(' ')} exit=${exit}` }
}

/**
 * The body with this tool's hidden marker for `sha` at the end, replacing an earlier marker so
 * edits do not pile up. It carries no `#` reference: pr-hygiene and browser-qa read the body's links.
 */
export function withRerunMarker(body, sha, at) {
  const kept = (body ?? '').replace(MARKER, '').trimEnd()
  const marker = `<!-- merge-on-green: edited to re-run the required checks on ${sha} at ${at} -->`
  return kept ? `${kept}\n\n${marker}` : marker
}
