// Pure pick-rule logic for scripts/backlog.mjs — no I/O, unit-tested in backlog.logic.test.mjs.
//
// Input: the open issues from one `gh issue list --json …` call plus the rows of the table in
// docs/portfolio.md, whose "Pick rule" section is what this file computes, the open claims (#531,
// `readClaims` at the foot of this file), the claims made before, from which the cycle resumes (#535,
// `claimHistory`), the open PRs, which set dormant mode (#540), and the merged PRs that cite a task
// (`possiblyDelivered`). Output: plain data.

import { findLinkedIssues, stripFencedCode } from './pr-hygiene.logic.mjs'

export const DEFAULT_ALLOWLIST = ['mezivillager']

/**
 * Pick rule 2: the eight-slot cycle, one pick per slot, repeated until every bucket is drained. This
 * is the literal line under "Pick rule" in docs/portfolio.md; the test keeps the two in step.
 *
 * Amended 2026-09-21 (#330) while the foundation plan (#318) runs — foundation first, process
 * alongside. `harness`, `spine` and `aux` stay in the cycle on purpose: BUCKET_ORDER is derived from
 * this list and anything outside it is filed `on-request`, so dropping a row erases it rather than
 * deprioritising it. `surfaces`/`pubdocs` work the plan needs is pulled forward by one label instead
 * (PRIORITY_ROWS). Reverting to `['surfaces', 'harness', 'spine', 'aux', 'surfaces', 'harness']`
 * lifts that amendment.
 *
 * Amended again 2026-09-25 (#482): the owner approved `lineage` (#457) and `mission-control` (#458)
 * "equal footing as the other priority projects" — one slot each, literally equal to `harness` and
 * `spine`; `foundation` keeps its three picks, spaced further apart to make room.
 */
export const PICK_ROTATION = [
  'foundation', 'lineage', 'harness', 'foundation', 'mission-control', 'spine', 'foundation', 'aux',
]

/** The `aux` slot takes these buckets in turn, skipping an empty one. */
export const AUX_ROTATION = ['verify', 'upkeep', 'bugs']

/**
 * Rows whose `research` tasks come first inside a slot (docs/portfolio.md "Design first").
 * `foundation` is here so the ADR the plan waits on (#327) leads its own slot.
 */
export const DESIGN_FIRST_SLUGS = ['foundation', 'surfaces', 'core']

/**
 * Rows that win over whatever `project:` label GitHub happens to list first — label-creation order,
 * an accident. Pulling an issue forward is one added label: it files here while keeping its original
 * row's label, so that epic's progress and the hand-in-hand rule still count it. Empty this list to
 * go back to "first label wins".
 */
const PRIORITY_ROWS = ['foundation']

/**
 * The foundation gate (`docs/research/2026-09-21-foundation-audit/REPORT.md` §7), in force for as
 * long as the rotation above is: a `risk:2` task outside the rows below is held, and `ready` prints
 * GATE_REASON so the output says why. That label already marks the store, UI, R3F and architecture
 * paths the plan is replacing — which is
 * where new hand-editing work (wire drawing, junction placement, dragging, previews) lands — so the
 * safe-to-proceed test is this filter, not a second label. `sev:critical` is never held: a bug that
 * corrupts evaluation is still fixed in the evaluation layer. `lineage` and `mission-control` join
 * for the same reason `harness` is exempt: their `risk:2` work is CI checks, not the store/UI/R3F or
 * architecture paths this gate protects.
 */
const GATED_RISK_LABEL = 'risk:2'
const GATE_EXEMPT_ROWS = ['foundation', 'harness', 'lineage', 'mission-control']
const GATE_REASON = 'foundation-gate'
const heldByGate = (task) =>
  task.labels.includes(GATED_RISK_LABEL) && !GATE_EXEMPT_ROWS.includes(task.project)

/** The judge's review issues (docs/harness/judge-brief.md): picked ahead of pick rule 1, as a decision gates what gets built. */
const JUDGE_LABEL = 'judge-review'
const judgeReview = (task) => task.labels.includes(JUDGE_LABEL)

const AUX_SLOT = 'aux'
/** Rows that queue in another row's bucket: `pubdocs` shares the `surfaces` slot — both `on-request` while #330's rotation runs. */
const SHARED_BUCKET = new Map([['pubdocs', 'surfaces']])
/** Every bucket the cycle can draw from, in cycle order (the aux buckets last). */
const BUCKET_ORDER = [...new Set(PICK_ROTATION.filter((slot) => slot !== AUX_SLOT)), ...AUX_ROTATION]
export const bucketOf = (slug) => SHARED_BUCKET.get(slug) ?? slug

/** A non-enabler row the cycle never draws from: its tasks are on-request, and that reason wins over the gate's. */
const outsideCycle = (task) => task.lane !== 'enabler' && !BUCKET_ORDER.includes(bucketOf(task.project))

const byNumber = (a, b) => a.number - b.number
const designFirst = (task) => (DESIGN_FIRST_SLUGS.includes(task.project) && task.labels.includes('research') ? 0 : 1)
const byDesignFirstThenNumber = (a, b) => designFirst(a) - designFirst(b) || a.number - b.number

/**
 * Parse the portfolio table `| rank | slug | Project | [#epic](…) | lane | … |`.
 * @returns {{rank:number, slug:string, epicNumber:number, lane:string}[]} in file order
 */
export function parsePortfolio(markdown) {
  const rows = []
  for (const line of (markdown ?? '').split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim())
    const epicRef = /#(\d+)/.exec(cells[4] ?? '')
    if (cells.length < 7 || !/^\d+$/.test(cells[1]) || !epicRef) continue
    rows.push({ rank: Number(cells[1]), slug: cells[2], epicNumber: Number(epicRef[1]), lane: cells[5] })
  }
  return rows
}

/** parsePortfolio for the commands that plan: with no row every task reads `unshaped` and nothing looks wrong, so it throws. */
export function requirePortfolioRows(markdown) {
  const rows = parsePortfolio(markdown)
  if (rows.length > 0) return rows
  throw new Error('docs/portfolio.md has no portfolio rows (`| rank | slug | Project | [#epic](…) | lane | … |`): ' +
    'every task would read unshaped')
}

/** The row an issue files under: a PRIORITY_ROWS label, else its first `project:<slug>` label, else its parent epic. */
function portfolioRowOf(issue, labels, rowBySlug, rowByEpic) {
  const slugs = labels.filter((name) => name.startsWith('project:')).map((name) => name.slice('project:'.length))
  const slug = slugs.find((candidate) => PRIORITY_ROWS.includes(candidate)) ?? slugs[0]
  if (slug !== undefined) return rowBySlug.get(slug) ?? null
  return rowByEpic.get(issue.parent?.number) ?? null
}

const openNumbers = (relation) =>
  (relation?.nodes ?? []).filter((node) => node.state !== 'CLOSED').map((node) => node.number)

/** Why a task is not pickable — first match wins — or null when it is. An open claim ref wins over every label. */
function unpickableReason(issue, labels, row, allowlist, claim) {
  if (claim) return claim.stale ? 'stale-claim' : 'claimed'
  if (!allowlist.includes(issue.author?.login)) return 'author'
  if (labels.includes('in-progress')) return 'in-progress'
  if (labels.includes('needs-human')) return 'needs-human'
  if (!labels.includes('agent-ready') || !row) return 'unshaped'
  const blockers = openNumbers(issue.blockedBy)
  return blockers.length > 0 ? `blocked:${blockers.map((number) => `#${number}`).join(',')}` : null
}

/** Every open non-epic issue as a task, by number: its portfolio row, whether it is pickable, and why not. */
export function triageTasks(issues, portfolioRows, allowlist = DEFAULT_ALLOWLIST, claims = []) {
  const claimByNumber = new Map(claims.map((claim) => [claim.number, claim]))
  const rowBySlug = new Map(portfolioRows.map((row) => [row.slug, row]))
  const rowByEpic = new Map(portfolioRows.map((row) => [row.epicNumber, row]))
  const tasks = []
  for (const issue of issues) {
    const labels = (issue.labels ?? []).map((label) => label.name)
    if (labels.includes('epic')) continue
    const row = portfolioRowOf(issue, labels, rowBySlug, rowByEpic)
    const reason = unpickableReason(issue, labels, row, allowlist, claimByNumber.get(issue.number))
    tasks.push({
      number: issue.number, title: issue.title, labels, blocking: openNumbers(issue.blocking),
      project: row?.slug ?? null, rank: row?.rank ?? null, lane: row?.lane ?? null,
      pickable: reason === null, reason,
    })
  }
  return tasks.sort(byNumber)
}

/** The aux bucket to draw from: the first non-empty one at or after `from`, in AUX_ROTATION order; -1 if none. */
function nextAux(buckets, from) {
  for (let step = 0; step < AUX_ROTATION.length; step++) {
    const index = (from + step) % AUX_ROTATION.length
    if (buckets.get(AUX_ROTATION[index]).length > 0) return index
  }
  return -1
}

/** One pick per PICK_ROTATION slot from `start` on, an empty slot skipped, repeated until every bucket is drained. */
function rotate(buckets, start) {
  const picks = []
  let aux = start.aux
  const take = (name) => {
    if (buckets.get(name).length > 0) picks.push(buckets.get(name).shift())
  }
  while ([...buckets.values()].some((bucket) => bucket.length > 0)) {
    for (let step = 0; step < PICK_ROTATION.length; step++) {
      const slot = PICK_ROTATION[(start.slot + step) % PICK_ROTATION.length]
      if (slot !== AUX_SLOT) {
        take(slot)
        continue
      }
      const index = nextAux(buckets, aux)
      if (index < 0) continue
      take(AUX_ROTATION[index])
      aux = (index + 1) % AUX_ROTATION.length
    }
  }
  return picks
}

/**
 * The bucket whose slot a task takes, or null for none: a judge review and `sev:critical` go ahead of the cycle, the
 * gate holds, an enabler takes the slot of the earliest bucket holding an open task it blocks (pull, don't push), and a
 * row outside the cycle is on-request.
 */
function slotting(tasks) {
  const bucketByNumber = new Map(tasks.map((task) => [task.number, bucketOf(task.project)]))
  return (task) => {
    if (judgeReview(task) || task.labels.includes('sev:critical') || heldByGate(task)) return null
    const blocked = new Set(task.blocking.map((number) => bucketByNumber.get(number)))
    const bucket = task.lane === 'enabler' ? BUCKET_ORDER.find((name) => blocked.has(name)) : bucketOf(task.project)
    return BUCKET_ORDER.includes(bucket) ? bucket : null
  }
}

/** The PICK_ROTATION slot that serves `bucket`: its own, or `aux` for an aux bucket. */
const servingSlot = (bucket) => (AUX_ROTATION.includes(bucket) ? AUX_SLOT : bucket)

/** The place after a pick from `bucket`: past the next slot from `place.slot` on that serves it, as rotate took it. */
function advance(place, bucket) {
  const auxIndex = AUX_ROTATION.indexOf(bucket)
  const step = PICK_ROTATION.findIndex((_, offset) => PICK_ROTATION[(place.slot + offset) % PICK_ROTATION.length] === servingSlot(bucket))
  return { slot: (place.slot + step + 1) % PICK_ROTATION.length, aux: auxIndex < 0 ? place.aux : (auxIndex + 1) % AUX_ROTATION.length }
}

/** Each pick of `history` with the bucket whose slot it took by today's issues, or null for none (resumePoint's replay). */
function slotsTaken(issues, portfolioRows, history, allowlist) {
  const slotOf = slotting(triageTasks(issues, portfolioRows, allowlist))
  const earlier = new Map(triageTasks(history, portfolioRows, allowlist).map((task) => [task.number, task]))
  return history.map((pick) => ({ pick, bucket: earlier.has(pick.number) ? slotOf(earlier.get(pick.number)) : null }))
}

/**
 * Where the cycle resumes (#535): each earlier pick in `history` (claimHistory's, oldest claim first) advances to the
 * next slot serving its bucket, as rotate took it. A bucket with one slot pins the place, so the replay is exact from
 * the first such pick on. A pick that took no slot — `sev:critical`, held by the gate, an on-request row, unfiled, an
 * enabler pulled by nothing — leaves the place where it was. With no history, the cycle starts at its first slot.
 * @returns {{slot:number, aux:number, after:{number:number, bucket:string, at:string|null}|null}}
 */
export function resumePoint(issues, portfolioRows, history = [], allowlist = DEFAULT_ALLOWLIST) {
  let place = { slot: 0, aux: 0, after: null }
  for (const { pick, bucket } of slotsTaken(issues, portfolioRows, history, allowlist)) {
    if (bucket) place = { ...advance(place, bucket), after: { number: pick.number, bucket, at: pick.claimedAt ?? null } }
  }
  return place
}

/** The line `ready` prints beside its list: the slot the cycle resumes at, and the claim that put it there. */
export const formatResume = ({ slot, after }) => `cycle: slot ${slot + 1} of ${PICK_ROTATION.length} (${PICK_ROTATION[slot]}), ` +
  (after ? `after #${after.number} · ${after.bucket}, claimed ${after.at}` : 'no earlier claim on record')

/**
 * The pick rule over the pickable tasks: any judge review first, then any `sev:critical`; then the foundation gate
 * holds what is not safe to proceed on; then the eight-slot cycle over the buckets, `pubdocs` sharing the
 * `surfaces` slot, an enabler only while it blocks an open task of a bucket and then in that
 * bucket's slot (pull, don't push); on-request rows never. The cycle resumes after the latest pick
 * in `history`, the claims before this call (resumePoint), so successive top picks follow it too. Inside a slot,
 * `research` tasks of DESIGN_FIRST_SLUGS come first, then the oldest issue. Every task comes back
 * exactly once — the picks in pick order with `reason: null`, then the rest by number, each with
 * its one-word reason.
 */
export function planReady(issues, portfolioRows, allowlist = DEFAULT_ALLOWLIST, claims = [], history = []) {
  const tasks = triageTasks(issues, portfolioRows, allowlist, claims)
  const slotOf = slotting(tasks)
  const judged = []
  const critical = []
  const buckets = new Map(BUCKET_ORDER.map((name) => [name, []]))
  const unpicked = tasks.filter((task) => !task.pickable)
  for (const task of tasks.filter((task) => task.pickable).sort(byDesignFirstThenNumber)) {
    if (judgeReview(task)) {
      judged.push(task)
      continue
    }
    if (task.labels.includes('sev:critical')) {
      critical.push(task)
      continue
    }
    if (heldByGate(task)) {
      unpicked.push({ ...task, pickable: false, reason: outsideCycle(task) ? 'on-request' : GATE_REASON })
      continue
    }
    const bucket = slotOf(task)
    if (bucket) buckets.get(bucket).push(task)
    else unpicked.push({ ...task, reason: task.lane === 'enabler' ? 'not-pulled' : 'on-request' })
  }
  return [...judged, ...critical, ...rotate(buckets, resumePoint(issues, portfolioRows, history, allowlist)), ...unpicked.sort(byNumber)]
}

/** `judge due: <n> (#a, #b, …)` over the open issues while any is labelled `judge-review`, else null. */
export function judgeDueLine(issues = []) {
  const due = issues.filter((issue) => (issue.labels ?? []).some((label) => label.name === JUDGE_LABEL)).map((issue) => issue.number)
  return due.length > 0 ? `judge due: ${due.length} (${due.sort((a, b) => a - b).map((number) => `#${number}`).join(', ')})` : null
}

/** A row with more open `agent-ready` issues than this has outgrown shaping (reviews/2026-09-26 F12): `projects` warns. */
export const ROW_AGENT_READY_CAP = 12

/**
 * One summary per portfolio row, in file order: live counts of the tasks it files, its stale claims and the next pick
 * for that row. `ready` counts what `ready` picks — a task with a reason (`on-request`, `not-pulled`, …) is not ready
 * (#540); `next` is still the row's first pickable task, what the owner gets on request. `agentReady` counts its open
 * `agent-ready` issues; `filedElsewhere` names the tasks that carry its `project:` label but file under another row.
 */
export function summarizeProjects(issues, portfolioRows, allowlist = DEFAULT_ALLOWLIST, claims = [], history = []) {
  const plan = planReady(issues, portfolioRows, allowlist, claims, history)
  return portfolioRows.map((row) => {
    const tasks = plan.filter((task) => task.project === row.slug)
    const next = tasks.find((task) => task.pickable) ?? null
    return {
      slug: row.slug,
      epicNumber: row.epicNumber,
      open: tasks.length,
      ready: tasks.filter((task) => task.reason === null).length,
      inProgress: tasks.filter((task) => task.labels.includes('in-progress')).length,
      needsHuman: tasks.filter((task) => task.labels.includes('needs-human')).length,
      staleClaims: tasks.filter((task) => task.reason === 'stale-claim').map((task) => task.number),
      agentReady: tasks.filter((task) => task.labels.includes('agent-ready')).length,
      filedElsewhere: plan.filter((task) => task.project !== row.slug && task.labels.includes(`project:${row.slug}`))
        .map((task) => task.number).sort((a, b) => a - b),
      next: next && { number: next.number, title: next.title },
    }
  })
}

const taskLine = (task) => `#${task.number} · ${task.project ?? '-'} · ${task.title}`
const delivered = (numbers = []) => numbers.length > 0 && `possibly-delivered: ${numbers.map((number) => `#${number}`).join(',')}`
const readyLine = (task) => [taskLine(task), task.reason, delivered(task.possiblyDelivered)].filter(Boolean).join(' · ')

/** The picks, a blank line, then every other task with its reason as a trailing column; `possibly-delivered` after it. */
export function formatReady(plan) {
  const picks = plan.filter((task) => task.reason === null).map(readyLine)
  const rest = plan.filter((task) => task.reason !== null).map(readyLine)
  return [...picks, ...(picks.length > 0 && rest.length > 0 ? [''] : []), ...rest].join('\n')
}

/**
 * `slug · open N · ready N · in-progress N · needs-human N [· stale-claim #n,…] [· filed under another row #n,…]
 * [· over cap: N agent-ready > 12] · next: #n title`.
 */
export function formatProjects(summaries) {
  const nextLabel = (next) => (next ? `#${next.number} ${next.title}` : '—')
  const list = (label, numbers = []) => (numbers.length > 0 ? ` · ${label} ${numbers.map((number) => `#${number}`).join(',')}` : '')
  const overCap = (count) => (count > ROW_AGENT_READY_CAP ? ` · over cap: ${count} agent-ready > ${ROW_AGENT_READY_CAP}` : '')
  return summaries.map((s) => `${s.slug} · open ${s.open} · ready ${s.ready} · in-progress ${s.inProgress}` +
    ` · needs-human ${s.needsHuman}${list('stale-claim', s.staleClaims)}${list('filed under another row', s.filedElsewhere)}` +
    `${overCap(s.agentReady)} · next: ${nextLabel(s.next)}`).join('\n')
}

/** How many of the most recently merged PRs `ready` and `next` read for possiblyDelivered. */
export const MERGED_PR_WINDOW = 300

/**
 * The plan, each task with `possiblyDelivered`: the merged PRs whose title or prose links it (`Fixes #n`, `Part of #n`),
 * by number. A hint to check before claiming, never a reason to drop the task; a PR without `mergedAt` is not merged.
 */
export function possiblyDelivered(plan, prs = []) {
  const citing = new Map()
  for (const pr of [...prs].filter((pr) => pr.mergedAt).sort(byNumber)) {
    for (const number of findLinkedIssues(stripFencedCode(`${pr.title ?? ''}\n${pr.body ?? ''}`))) {
      citing.set(number, [...(citing.get(number) ?? []), pr.number])
    }
  }
  return plan.map((task) => ({ ...task, possiblyDelivered: citing.get(task.number) ?? [] }))
}

/** possiblyDelivered over `fetchMergedPrs()`; a fetch that throws leaves the plan unmarked and names why in `warning`. */
export function readPossiblyDelivered(plan, fetchMergedPrs) {
  try {
    return { plan: possiblyDelivered(plan, fetchMergedPrs()), warning: null }
  } catch (error) {
    return { plan, warning: `possibly-delivered: skipped — ${String(error?.message ?? error).split('\n')[0]}` }
  }
}

/** `next`'s exit status when nothing is pickable: apart from 1 (an error) and 2 (usage), so a loop can tell them apart. */
export const NOTHING_PICKABLE_EXIT = 3

/** `next`: the head of the plan's pick order as `ready` prints it (or the task as JSON); NOTHING_PICKABLE_EXIT without one. */
export function reportNext(plan, { json = false } = {}) {
  const head = plan.find((task) => task.reason === null)
  if (head) return { exitCode: 0, stdout: json ? JSON.stringify(head, null, 2) : readyLine(head), stderr: '' }
  return { exitCode: NOTHING_PICKABLE_EXIT, stdout: json ? 'null' : '', stderr: 'nothing is pickable now; `ready` gives every open task its reason' }
}

/** The plan's tasks by the row each files under, `unfiled` for none, in plan order: a row's tasks, for `tasks` and Mission Control. */
export const tasksByProject = (plan) => Object.groupBy(plan, (task) => task.project ?? 'unfiled')

/** The row `slug` names; an unknown slug throws, naming the rows. */
export function portfolioRow(portfolioRows, slug) {
  const row = portfolioRows.find((candidate) => candidate.slug === slug)
  if (!row) throw new Error(`no portfolio row '${slug}' — the rows are ${portfolioRows.map((each) => each.slug).join(', ')}`)
  return row
}

/**
 * `tasks <slug>`: the row's epic with its open sub-issues, nested as GitHub parents them, then `outside`, the tasks a
 * `project:` label files under the row from elsewhere. A task carries its place in `ready` — `pick` k for its k-th pick,
 * else its `reason` — and an epic, which `ready` never lists, its sub-issue counts (`closed`, from `subIssuesSummary`).
 */
export function epicTree(slug, issues, portfolioRows, allowlist = DEFAULT_ALLOWLIST, claims = [], history = []) {
  const { epicNumber } = portfolioRow(portfolioRows, slug)
  const plan = planReady(issues, portfolioRows, allowlist, claims, history)
  const pickOf = new Map(plan.filter((task) => task.reason === null).map((task, index) => [task.number, index + 1]))
  const [taskOf, issueOf] = [plan, issues].map((list) => new Map(list.map((item) => [item.number, item])))
  const childrenOf = Map.groupBy(issues, (issue) => issue.parent?.number)
  const seen = new Set()
  const node = (number, nested) => {
    seen.add(number)
    const [issue, task] = [issueOf.get(number), taskOf.get(number)]
    const summary = task ? null : issue?.subIssuesSummary
    const children = nested ? (childrenOf.get(number) ?? []).map((child) => child.number).filter((child) => !seen.has(child)) : []
    return {
      number, title: issue?.title ?? null, epic: !task, project: task?.project ?? null, pick: pickOf.get(number) ?? null,
      reason: task?.reason ?? null, closed: summary ? { completed: summary.completed, total: summary.total } : null,
      children: children.sort((a, b) => a - b).map((child) => node(child, true)),
    }
  }
  const epic = node(epicNumber, true)
  const outside = (tasksByProject(plan)[slug] ?? []).filter((task) => !seen.has(task.number)).sort(byNumber)
  return { slug, epic, outside: outside.map((task) => node(task.number, false)) }
}

/** The tree two spaces a level, `#n · project · title · pick k` or `· reason`, an epic `#n · epic · title · c/t closed`. */
export function formatTasks({ slug, epic, outside }) {
  const status = (node) => (node.epic ? node.closed && `${node.closed.completed}/${node.closed.total} closed` : node.pick ? `pick ${node.pick}` : node.reason)
  const line = (node, depth) => [`${'  '.repeat(depth)}#${node.number}`, node.epic ? 'epic' : node.project ?? '-',
    node.title ?? '(not open)', status(node)].filter(Boolean).join(' · ')
  const tree = (node, depth) => [line(node, depth), ...node.children.flatMap((child) => tree(child, depth + 1))]
  const rest = outside.length > 0 ? [`outside #${epic.number}, filed under ${slug} by label:`, ...outside.map((node) => line(node, 1))] : []
  return [...tree(epic, 0), ...rest].join('\n')
}

/** Dormant mode (docs/portfolio.md): at this many open agent PRs, no new PR-producing work. */
export const DORMANT_OPEN_PRS = 5

/** The open agent PRs — by the allowlist, whose identity agents share; drafts count, Dependabot's do not — and whether
 *  there are DORMANT_OPEN_PRS of them. `openPrs` is `gh pr list --state open --json number,author,…`. */
export function dormantMode(openPrs, allowlist = DEFAULT_ALLOWLIST) {
  const agentPrs = (openPrs ?? []).filter((pr) => allowlist.includes(pr.author?.login)).map((pr) => pr.number)
  return { dormant: agentPrs.length >= DORMANT_OPEN_PRS, agentPrs }
}

/** The banner `ready` prints first in dormant mode; null otherwise. */
export const formatDormant = ({ dormant, agentPrs }) => (dormant ? `DORMANT MODE — ${agentPrs.length} open agent PRs ` +
  `(${agentPrs.map((number) => `#${number}`).join(', ')}), cap ${DORMANT_OPEN_PRS}: no new PR-producing work; ` +
  'only horizon notes and issue shaping (docs/portfolio.md § Dormant mode)' : null)

// Claims (#531, sessions/COORDINATOR-HANDOFF.md). A claim is a `claim/<n>` ref that `backlog.mjs claim` creates through
// GitHub's create-ref API, which refuses a ref that exists; its holder is the `Claimed by` of the issue's latest claim
// comment — the latest comment by an allowlisted author that opens with that field.

/** A claim with no open PR is stale this long after its latest claim comment; `ready` then prints `stale-claim`. */
export const STALE_CLAIM_HOURS = 48
const STALE_CLAIM_MS = STALE_CLAIM_HOURS * 60 * 60 * 1000

/** `git ls-remote origin 'refs/heads/claim/*'` as {sha, ref, number}; a ref that is not `claim/<n>` is skipped. */
export const claimRefs = (lsRemote = '') => lsRemote.split('\n').filter(Boolean).map((line) => line.split('\t'))
  .map(([sha, ref]) => ({ sha, ref, number: Number(ref.split('/').pop()) })).filter((claim) => Number.isInteger(claim.number))

/** One GraphQL query for every claimed issue: its state, labels, and the comments that carry the claim fields. */
export function claimsQuery(repo, lsRemote) {
  const numbers = claimRefs(lsRemote).map((claim) => claim.number)
  if (numbers.length === 0) return null
  const [owner, name] = repo.split('/')
  const issue = (number) => `i${number}: issue(number: ${number}) { number title state url ` +
    'labels(first: 30) { nodes { name } } comments(last: 50) { nodes { author { login } createdAt url body } } }'
  return `query { repository(owner: "${owner}", name: "${name}") { ${numbers.map(issue).join(' ')} } }`
}

const CLAIM_FIELDS = { claimedBy: 'Claimed by', intent: 'Intent', session: 'Session/run', branch: 'Branch', handoff: 'Handoff' }
const claimFields = (body) => Object.fromEntries(Object.entries(CLAIM_FIELDS).map(([key, label]) =>
  [key, new RegExp(`^[ \\t]*${label}:[ \\t]*(.*?)(?:[ \\t]+#.*)?[ \\t]*$`, 'm').exec(body)?.[1] || null]))
/** A claim comment is by an allowlisted author and opens with the `Claimed by:` line — blank lines and indentation
 *  aside, which claimFields skips as well, so every claim it accepts names the holder that line names. */
const isClaim = (allowlist) => (node) => allowlist.includes(node.author?.login) && /^[ \t\r\n]*Claimed by:/.test(node.body ?? '')

/** The latest claim comment's fields, `author`, `at` and `url`; null when the issue has none. */
export function latestClaim(comments = [], allowlist = DEFAULT_ALLOWLIST) {
  const comment = comments.filter(isClaim(allowlist)).at(-1)
  return comment ? { ...claimFields(comment.body), author: comment.author.login, at: comment.createdAt, url: comment.url } : null
}

/** The issues whose claim comments claimHistory reads: the most recently updated, open or closed — one page of them. */
export const CLAIM_HISTORY_WINDOW = 50
/** The most pages readClaimHistory reads before it leaves the rest to historyGap. */
export const CLAIM_HISTORY_PAGES = 10

/** One GraphQL query for a page of the CLAIM_HISTORY_WINDOW most recently updated issues — the first, or the one after
 *  cursor `after` — how each files, and its comments. */
export function claimHistoryQuery(repo, after = null) {
  const [owner, name] = repo.split('/')
  return `query { repository(owner: "${owner}", name: "${name}") { issues(first: ${CLAIM_HISTORY_WINDOW}, ` +
    `${after ? `after: ${JSON.stringify(after)}, ` : ''}orderBy: {field: UPDATED_AT, direction: DESC}) { pageInfo { hasNextPage endCursor } ` +
    'nodes { number updatedAt parent { number } labels(first: 30) { nodes { name } } ' +
    'blocking(first: 20) { nodes { number state } } comments(last: 50) { nodes { author { login } createdAt body } } } } } }'
}

/** claimHistoryQuery's answer, or its pages newest first, as the issue connections they hold. */
const historyPages = (answer) => [answer].flat().map((page) => page?.data?.repository?.issues).filter(Boolean)
/** Whether the pages reach the oldest issue: the last has no next page, or (a page without pageInfo) is not full. */
const reachesEnd = (pages) => pages.length > 0 &&
  (pages.at(-1).pageInfo ? !pages.at(-1).pageInfo.hasNextPage : pages.at(-1).nodes.length < CLAIM_HISTORY_WINDOW)

/**
 * The picks resumePoint replays (#535), oldest first: every issue of claimHistoryQuery's answer — or its pages, read as
 * one window — with a claim comment, in the gh issue shape plus `claimedAt`, its first claim comment — the pick; later
 * ones change intent or resume it. A claim posts a comment, which updates the issue, so the window holds every claim
 * made since its oldest update; until it reaches the oldest issue, it drops the claims before that, which it cannot
 * show complete.
 */
export function claimHistory(answer, allowlist = DEFAULT_ALLOWLIST) {
  const pages = historyPages(answer)
  const nodes = [...new Map(pages.flatMap((page) => page.nodes).map((issue) => [issue.number, issue])).values()]
  const since = reachesEnd(pages) ? -Infinity : Math.min(...nodes.map((issue) => Date.parse(issue.updatedAt)))
  return nodes.flatMap(({ number, parent, labels, blocking, comments }) => {
    const first = comments.nodes.find(isClaim(allowlist))
    return first && Date.parse(first.createdAt) > since ? [{ number, parent, labels: labels.nodes, blocking, claimedAt: first.createdAt }] : []
  }).sort((a, b) => Date.parse(a.claimedAt) - Date.parse(b.claimedAt))
}

/**
 * What resumePoint's place leaves a guess, or null when nothing (#540; #555's verifier, nit 3). Short of the oldest
 * issue the replay starts from slot 1 unseen: a pick of a one-slot bucket fixes the slot from there on — foundation's
 * three do not — and an aux pick fixes the aux turn. Each matters only while two slots (two aux buckets) have a task
 * to order; claims aside, so it errs toward reading further.
 */
export function historyGap(answer, issues, portfolioRows, allowlist = DEFAULT_ALLOWLIST) {
  const pages = historyPages(answer)
  if (pages.length === 0 || reachesEnd(pages)) return null
  const taken = slotsTaken(issues, portfolioRows, claimHistory(answer, allowlist), allowlist).map(({ bucket }) => bucket).filter(Boolean)
  const tasks = triageTasks(issues, portfolioRows, allowlist)
  const live = [...new Set(tasks.filter((task) => task.pickable).map(slotting(tasks)).filter(Boolean))]
  const oneSlot = (bucket) => PICK_ROTATION.filter((slot) => slot === servingSlot(bucket)).length === 1
  const isAux = (bucket) => AUX_ROTATION.includes(bucket)
  const unknown = [
    new Set(live.map(servingSlot)).size > 1 && !taken.some(oneSlot) && 'the slot',
    live.filter(isAux).length > 1 && !taken.some(isAux) && 'the aux turn',
  ].filter(Boolean)
  const count = pages.reduce((sum, page) => sum + page.nodes.length, 0)
  return unknown.length > 0 ? `no claim in the ${count} most recently updated issues fixes ${unknown.join(' or ')}` : null
}

/**
 * claimHistoryQuery's pages, newest first, each read by `fetchPage(after)` (`after` null for the first) until
 * historyGap has nothing to say, the pages reach the oldest issue, or CLAIM_HISTORY_PAGES are read. `fetchPage` does
 * the only I/O; backlog.mjs and the Mission Control collector both read through here.
 */
export async function readClaimHistory(fetchPage, issues, portfolioRows, allowlist = DEFAULT_ALLOWLIST) {
  const pages = [await fetchPage(null)]
  const next = () => {
    const info = pages.at(-1)?.data?.repository?.issues?.pageInfo
    return info?.hasNextPage && pages.length < CLAIM_HISTORY_PAGES && historyGap(pages, issues, portfolioRows, allowlist) ? info.endCursor : null
  }
  for (let after = next(); after; after = next()) pages.push(await fetchPage(after))
  return pages
}

/** An open PR carries issue n when it closes #n or its head branch is `<type>/<n>-…` (scripts/wt-new's convention). */
const carries = (pr, number) => (pr.closingIssuesReferences ?? []).some((issue) => issue.number === number) ||
  new RegExp(`^[^/]+/${number}(?:-|$)`).test(pr.headRefName ?? '')

/**
 * Every claim ref with its holder, the open PR carrying its issue, and whether it is stale: no open PR, and its latest
 * claim comment older than STALE_CLAIM_HOURS — or no claim comment at all, since `claim` posts one the moment the ref
 * exists. Without the comments (`answer`, claimsQuery's) or the open PRs, nothing is stale: a claim holds until shown
 * otherwise. `now` is a time or an ISO date.
 * @returns {{number:number, claimedBy:string|null, at:string|null, openPr:number|null, stale:boolean}[]}
 */
export function readClaims({ lsRemote = '', answer = null, openPrs = null, allowlist = DEFAULT_ALLOWLIST, now }) {
  const answered = new Map(Object.values(answer?.data?.repository ?? {}).filter(Boolean).map((issue) => [issue.number, issue]))
  const nowMs = new Date(now).getTime()
  return claimRefs(lsRemote).map(({ number }) => {
    const issue = answered.get(number)
    const claim = issue ? latestClaim(issue.comments.nodes, allowlist) : null
    const openPr = openPrs?.find((pr) => carries(pr, number))?.number ?? null
    const old = claim === null || nowMs - Date.parse(claim.at) > STALE_CLAIM_MS
    return { number, claimedBy: claim?.claimedBy ?? null, at: claim?.at ?? null, openPr, stale: Boolean(issue && openPrs) && openPr === null && old }
  })
}

/** The claim comment `claim` posts: the handoff convention's fields, one per line, `Claimed by` first. */
export function claimComment({ by, intent = 'building', session, branch, handoff = 'none' }) {
  if (!/^[\w.-]+$/.test(by ?? '')) throw new Error(`--by must be one word, like claude-local (got ${JSON.stringify(by ?? '')})`)
  const fields = [['Claimed by', by], ['Intent', intent], ['Session/run', session], ['Branch', branch], ['Handoff', handoff]]
  if (fields.some(([, value]) => /[\r\n]/.test(value ?? ''))) throw new Error('every claim field must be one line')
  return fields.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join('\n')
}

const holderOf = (claim) => (claim.claimedBy === null ? 'none named (no claim comment)' : `${claim.claimedBy} (claimed ${claim.at})`)

/** What a second claimant is told: the ref exists, who holds it, and how a stale one is freed. */
export const claimTaken = (claim) => `claim/${claim.number} is taken; holder: ${holderOf(claim)}` +
  (claim.stale ? `; it is stale, so \`release ${claim.number} --by <you> --force-stale\` frees it` : '')

/** Why `release` refuses, or null to go ahead: the holder releases a claim; anyone else only a stale one, with --force-stale. */
export function releaseRefusal(claim, { by, forceStale = false }) {
  if (claim.claimedBy !== null && claim.claimedBy === by) return null
  if (claim.stale && forceStale) return null
  if (forceStale) {
    return `claim/${claim.number} is not stale — holder: ${holderOf(claim)}${claim.openPr ? `, open PR #${claim.openPr}` : ''}; only its holder releases it`
  }
  return `claim/${claim.number}'s holder is ${holderOf(claim)}, not ${by}: only the holder releases it` +
    (claim.stale ? ', or anyone with --force-stale now that it is stale' : '')
}

/** The comment `release` posts when it frees another holder's stale claim, as the handoff convention asks; null otherwise. */
export function releaseComment(claim, { by, reason }) {
  if (claim.claimedBy !== null && claim.claimedBy === by) return null
  return [`Released a stale claim: claim/${claim.number}, holder ${holderOf(claim)}, with no open PR.`,
    `Released by: ${by}`, ...(reason ? [`Reason: ${reason}`] : [])].join('\n')
}


const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`

/** What `claim` prints of `git log --oneline`'s commits on main under the issue's seed files since it was written. */
export function claimDrift(seeds, since, log = '') {
  if (seeds.length === 0) return 'claim-drift: no seed files named'
  const commits = log.split('\n').map((line) => line.trim()).filter(Boolean)
  return [`claim-drift: ${plural(commits.length, 'commit')} on main since ${since} under ${plural(seeds.length, 'seed path')}`,
    ...commits.map((commit) => `  ${commit}`)].join('\n')
}

/** claimDrift over `readSeeds()` and, given seeds, `readLog(seeds)`; a read that throws leaves only a `warning` line. */
export async function readClaimDrift(since, readSeeds, readLog) {
  try {
    const seeds = await readSeeds()
    return { drift: claimDrift(seeds, since, seeds.length === 0 ? '' : await readLog(seeds)), warning: null }
  } catch (error) {
    return { drift: null, warning: `claim-drift: skipped — ${String(error?.message ?? error).split('\n')[0]}` }
  }
}

// The retro line (docs/harness/retro-brief.md § Cadence): the last retro's row in harness-inbox.md § Runs, the session
// records added since, and the merges since, as `ready` and `next` print it on stderr.

const RETRO_DUE_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000
const RUN_RECORD = /^docs\/harness\/sessions\/\d{4}-\d{2}-\d{2}\.md$/
const UTC_MINUTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?Z$/

/** The last row of the first table under `## Runs`, or null when that table has no row. */
export function lastRunsRow(inbox = '') {
  const lines = inbox.split('\n')
  const start = lines.findIndex((line) => /^## Runs\s*$/.test(line))
  if (start < 0) return null
  const section = lines.slice(start + 1)
  const end = section.findIndex((line) => line.startsWith('## '))
  const table = []
  for (const line of end < 0 ? section : section.slice(0, end)) {
    if (line.startsWith('|')) table.push(line)
    else if (table.length > 0) break
  }
  return table.length > 2 ? table.at(-1) : null
}

/** A Runs row's `to`, after the window cell's last `→`, and its `main` SHA; `{unread}` names what is missing. */
export function parseRunsRow(row) {
  if (!row) return { unread: 'harness-inbox.md § Runs has no row' }
  const [, , window = '', main = ''] = row.split('|').map((cell) => cell.trim())
  const to = [...window.matchAll(/→\s*([^\s,;)]+)/g)].at(-1)?.[1]
  if (!to) return { unread: 'the last Runs row has no `from → to` window' }
  if (!UTC_MINUTE.test(to) || Number.isNaN(Date.parse(to))) return { unread: `the last Runs row's \`to\` is ${to}, not YYYY-MM-DDTHH:MMZ` }
  const sha = /^`?([0-9a-f]{7,40})`?$/i.exec(main)?.[1]
  return sha ? { to, sha } : { unread: 'the last Runs row has no `main` SHA' }
}

/** `git log --diff-filter=A --format=%x00%cI --name-only` as `{path, at}`, each path with its commit's time. */
export const addedFiles = (log = '') => log.split('\0').filter((chunk) => chunk.trim()).flatMap((chunk) => {
  const [at, ...paths] = chunk.split('\n').map((line) => line.trim()).filter(Boolean)
  return paths.map((path) => ({ path, at }))
})

/**
 * `retro due: <n> merges since <to> (run closed: <records>)` once a dated session record was added after `to`, `(7 days)`
 * once 7 days have passed and `mainSha` is not the row's, else `retro: <n> merges since <to>`; `retro: unread (<why>)`.
 */
export function retroLine({ row, mergedAts = [], records = [], mainSha = '', now }) {
  const { to, sha, unread } = parseRunsRow(row)
  if (unread) return `retro: unread (${unread})`
  const toMs = Date.parse(to)
  const since = `${plural(mergedAts.filter((at) => Date.parse(at) > toMs).length, 'merge')} since ${to}`
  const closes = records.filter((record) => RUN_RECORD.test(record.path) && Date.parse(record.at) > toMs)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((record) => record.path)
  if (closes.length > 0) return `retro due: ${since} (run closed: ${closes.join(', ')})`
  const moved = !mainSha.toLowerCase().startsWith(sha.toLowerCase())
  if (moved && new Date(now).getTime() - toMs >= RETRO_DUE_DAYS * DAY_MS) return `retro due: ${since} (${RETRO_DUE_DAYS} days)`
  return `retro: ${since}`
}

/** retroLine over `read()`; a read that throws gives `retro: unread (<its first line>)`, never a throw. */
export function readRetroLine(read) {
  try {
    return retroLine(read())
  } catch (error) {
    return `retro: unread (${String(error?.message ?? error).split('\n')[0]})`
  }
}

// The process review line (docs/harness/reviews/README.md): the cycles under docs/harness/reviews/ on origin/main, as
// `ready` and `next` print it on stderr after the retro and main lines.

export const REVIEWS_PATH = 'docs/harness/reviews/'
const PROCESS_REVIEW_DUE_DAYS = 14
const CYCLE_FILE = /^docs\/harness\/reviews\/(\d{4}-\d{2}-\d{2})\/(.+)$/
const REVIEW_FILE = /^reviews\/\d+\.md$/
const dayStart = (date) => Date.parse(`${date}T00:00:00Z`)

/** The cycles among `paths`, newest first: each dated directory, whether it holds `SYNTHESIS.md`, and its reviews. */
function reviewCycles(paths) {
  const cycles = new Map()
  for (const file of paths) {
    const [, date, rest] = CYCLE_FILE.exec(file) ?? []
    if (!date || Number.isNaN(dayStart(date)) || new Date(dayStart(date)).toISOString().slice(0, 10) !== date) continue
    const cycle = cycles.get(date) ?? { date, finished: false, reviews: 0 }
    if (rest === 'SYNTHESIS.md') cycle.finished = true
    if (REVIEW_FILE.test(rest)) cycle.reviews += 1
    cycles.set(date, cycle)
  }
  return [...cycles.values()].sort((a, b) => b.date.localeCompare(a.date))
}

/**
 * Over `paths` (`git ls-tree -r --name-only` under docs/harness/reviews/): `process review open: cycle <date>, <k> reviews`
 * when the newest cycle has no SYNTHESIS.md, else `process review[ due]: <n> days since <cycle>`, due from 14 days.
 */
export function processReviewLine({ paths = [], now }) {
  const [newest] = reviewCycles(paths)
  if (!newest) return `process review due: no cycle under ${REVIEWS_PATH}`
  if (!newest.finished) return `process review open: cycle ${newest.date}, ${plural(newest.reviews, 'review')}`
  const days = Math.floor((new Date(now).getTime() - dayStart(newest.date)) / DAY_MS)
  return `process review${days >= PROCESS_REVIEW_DUE_DAYS ? ' due' : ''}: ${plural(days, 'day')} since ${newest.date}`
}

/** processReviewLine over `read()`; a read that throws gives `process review: unread (<its first line>)`, never a throw. */
export function readProcessReviewLine(read) {
  try {
    return processReviewLine(read())
  } catch (error) {
    return `process review: unread (${String(error?.message ?? error).split('\n')[0]})`
  }
}

/** The slots whose plan stalls when nothing is pickable, in the order their `shape due:` lines print. */
export const SHAPE_DUE_SLOTS = ['foundation', 'spine']

/**
 * `shape due: #<n> · <slot> · <title>` for each SHAPE_DUE_SLOTS row with no task `planReady` picks: its lowest-numbered
 * `unshaped` task with no open blocker in `issues`, the gh issues `plan` came from. A row with none names nothing.
 */
export function shapeDueLines(plan, issues = []) {
  const blockedByNumber = new Map(issues.map((issue) => [issue.number, openNumbers(issue.blockedBy)]))
  return SHAPE_DUE_SLOTS.flatMap((slug) => {
    const tasks = plan.filter((task) => task.project === slug)
    if (tasks.some((task) => task.reason === null)) return []
    const due = tasks.filter((task) => task.reason === 'unshaped' && (blockedByNumber.get(task.number) ?? []).length === 0)
      .sort(byNumber)[0]
    return due ? [`shape due: ${taskLine(due)}`] : []
  })
}

// main's workflows: each active workflow's newest completed run on main, as `ready` and `next` print it on stderr.

export const FAILED_CONCLUSIONS = ['failure', 'timed_out', 'startup_failure']
const STREAK_ENDS = ['success', 'neutral']
/** The runs read of each workflow with a failed run on main. */
export const WORKFLOW_RUNS = 30

/** The ids of the active workflows (`gh workflow list`) with a run among `failed`, each to be read on its own. */
export function workflowsToRead(workflows = [], failed = []) {
  const names = new Set(failed.map((run) => run.workflowName))
  return workflows.filter((workflow) => names.has(workflow.name)).map((workflow) => workflow.id)
}

/**
 * One row per workflow among `runs` (each workflow's own runs on main) whose newest run not looked past failed: the failures
 * in a row from there, the oldest of them as `since` and `runId`, and `atLeast` when no older run read ends the streak.
 */
export function failingWorkflows(runs = []) {
  return Object.entries(Object.groupBy(runs, (run) => run.workflowName)).flatMap(([workflow, own]) => {
    const read = own.filter((run) => run.status === 'completed' && [...FAILED_CONCLUSIONS, ...STREAK_ENDS].includes(run.conclusion))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    const end = read.findIndex((run) => STREAK_ENDS.includes(run.conclusion))
    const streak = end < 0 ? read : read.slice(0, end)
    if (streak.length === 0) return []
    const oldest = streak.at(-1)
    return [{ workflow, count: streak.length, since: oldest.createdAt, runId: oldest.databaseId, atLeast: end < 0 }]
  })
}

const failingLine = ({ workflow, count, since, runId, atLeast }) => `main: ${workflow} failing, ` +
  `${atLeast ? `at least ${count} in a row since before` : `${count} in a row since`} ${since} (run ${runId})`

/** `ready`'s `main:` lines over the workflows read (`runs`) and main's newest run (`latest`), which tells green from no runs. */
export function mainLines({ runs = [], latest = [] }) {
  if (runs.length === 0 && latest.length === 0) return ['main: unread (no runs on main)']
  const rows = failingWorkflows(runs)
  return rows.length > 0 ? rows.map(failingLine) : ['main: workflows green']
}

/** mainLines over `await read()`; a read that throws gives `main: unread (<its first line>)`, never a throw. */
export async function readMainLines(read) {
  try {
    return mainLines(await read())
  } catch (error) {
    return [`main: unread (${String(error?.message ?? error).split('\n')[0]})`]
  }
}

// The verifier's tier (docs/harness/verifier-brief.md, `**Model:**`), worked out from a PR's changed paths and labels.

/** The engine directories VERIFIER_TIER_SENTENCE names: a PR touching one is verified on Opus, whatever its label. */
export const ENGINE_PREFIXES = ['src/core/', 'src/simulation/']
const OPUS_LABEL = 'risk:2'

/** `{tier, because}`: `opus` because of the first engine path, in the order given, else because of `risk:2`; else `sonnet`, `none`. */
export function verifierTier(paths = [], labels = []) {
  const engine = paths.find((file) => ENGINE_PREFIXES.some((prefix) => file.startsWith(prefix)))
  if (engine) return { tier: 'opus', because: engine }
  return labels.includes(OPUS_LABEL) ? { tier: 'opus', because: OPUS_LABEL } : { tier: 'sonnet', because: 'none' }
}

/** The paths on every page of `GET /repos/{owner}/{repo}/pulls/{n}/files`: each `filename`, and a rename's `previous_filename`. */
export const filePagesPaths = (pages = []) => pages.flat().flatMap((file) => [file.filename, file.previous_filename].filter(Boolean))

/** The line `backlog.mjs tier <pr>` prints. */
export const formatVerifierTier = (pr, { tier, because }) => `VERIFIER-TIER: ${tier} pr=${pr} because=${because}`
