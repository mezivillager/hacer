// Pure logic for the "a rewrite cannot silently drop a load-bearing rule" guard (ADR-0014's
// sibling, #299). No I/O — text is injected, so skills.logic.test.mjs feeds it the *live*
// briefs and skills: a fixture copy of a rule could never notice the live rule going missing.
//
// Three checks, one per thing a rewrite gets wrong:
//   1. a skill's frontmatter still names itself (the folder is what loads it)
//   2. no secret-shaped string reaches a file an agent loads verbatim
//   3. each brief still carries its load-bearing rules — and the superseded ones stay gone

/** Frontmatter keys every `.claude/skills/<slug>/SKILL.md` must carry. */
export const SKILL_FRONTMATTER_KEYS = ['name', 'description']

const FRONTMATTER_BLOCK = /^---\r?\n([\s\S]*?)\r?\n---/
const FRONTMATTER_FIELD = /^([A-Za-z][\w-]*):\s*(.*)$/

/**
 * The top-level keys of a markdown frontmatter block.
 * @param {string} text
 * @returns {Record<string, string> | null} null when there is no block
 */
export function parseFrontmatter(text) {
  const block = FRONTMATTER_BLOCK.exec(text || '')
  if (!block) return null
  const fields = {}
  for (const line of block[1].split('\n')) {
    const field = FRONTMATTER_FIELD.exec(line)
    if (field) fields[field[1]] = field[2].trim().replace(/^["']|["']$/g, '')
  }
  return fields
}

/**
 * What is wrong with one skill's frontmatter, as greppable lines.
 * @param {string} slug the skill's folder name — what `Skill(<slug>)` loads
 * @param {string} text the SKILL.md
 * @returns {string[]} empty when the skill is well-formed
 */
export function checkSkillFrontmatter(slug, text) {
  const fields = parseFrontmatter(text)
  if (!fields) return [`${slug}: no frontmatter block`]
  const problems = SKILL_FRONTMATTER_KEYS.filter((key) => !fields[key]).map(
    (key) => `${slug}: frontmatter has no ${key}`,
  )
  if (fields.name && fields.name !== slug) {
    problems.push(`${slug}: frontmatter name is "${fields.name}", not the folder name`)
  }
  return problems
}

/**
 * Shapes a real credential has. Kept narrow on purpose: a doc that merely *talks* about
 * tokens is normal here, so only a literal long enough to be a live secret counts.
 */
export const SECRET_PATTERNS = [
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36}\b/],
  ['GitHub fine-grained token', /\bgithub_pat_[A-Za-z0-9_]{22,}/],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{24,}/],
  ['AWS access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['private key block', /-----BEGIN(?: [A-Z]+)* PRIVATE KEY-----/],
  ['inline credential', /\b(?:api[_-]?key|secret|token|password)["']?\s*[:=]\s*["'][^"'\s]{16,}["']/i],
]

/**
 * Every secret-shaped string in `text`.
 * @param {string} text
 * @returns {{ line: number, label: string }[]}
 */
export function findSecrets(text) {
  const hits = []
  ;(text || '').split('\n').forEach((line, index) => {
    for (const [label, pattern] of SECRET_PATTERNS) {
      if (pattern.test(line)) hits.push({ line: index + 1, label })
    }
  })
  return hits
}

/** Collapse every whitespace run to one space, so a re-wrap is not a failure. */
export function normaliseProse(text) {
  return (text || '').replace(/\s+/g, ' ')
}

/**
 * Does `text` carry every phrase, in order? Only the load-bearing words are matched —
 * line breaks and whatever sits between the phrases are free, so the check survives an
 * edit to the prose around a rule but not the removal of the rule itself.
 * @param {string} text
 * @param {string[]} phrases
 */
export function containsPhrases(text, phrases) {
  const prose = normaliseProse(text)
  let cursor = 0
  return phrases.every((phrase) => {
    const needle = normaliseProse(phrase)
    const at = prose.indexOf(needle, cursor)
    if (at === -1) return false
    cursor = at + needle.length
    return true
  })
}

/** The verifier's tier rule, stated verbatim in its brief and in its agent definition. */
export const VERIFIER_TIER_SENTENCE =
  'a PR touching `src/core/` or `src/simulation/`, or labelled `risk:2`, is verified on **Opus**; every other PR, at `risk:0` or `risk:1`, on **Sonnet**.'

/** The dispatch step for the verifier's tier, stated verbatim in its brief and in ha-next. */
const VERIFIER_TIER_AT_DISPATCH_SENTENCE =
  'Run `node scripts/backlog.mjs tier <pr>`, then dispatch the verifier on the model its `VERIFIER-TIER:` line names.'

/** ADR-0018 Decision 2, as `ha-next` step 4 states it: only the judge or the owner waives the fidelity review. */
const FIDELITY_NO_COORDINATOR_WAIVER_SENTENCE =
  'No ruling by the coordinator waives this review; a waiver is the judge\'s (R889), as a `docs/harness/judge-inbox.md` entry, or the owner\'s.'

/** HRN-031: the records PR ledgers each §3 failure, so a first occurrence has an id. */
const LEDGER_ROWS_AT_CLOSE_SENTENCE =
  'At close, the records PR adds one `docs/harness/ledger.md` row, with its Decision cell, for each bullet of the record\'s §3 that names something in the loop that went wrong or was slow, and a bullet whose failure already has a row cites that row\'s id instead of adding another.'

/** Verifier rules stated verbatim in its brief and in its agent definition's body. */
const VERIFIER_WORKTREE_SENTENCE =
  'Worktree from the PR head: `git fetch origin && git worktree add ../hacer-wt-verify-<pr> origin/<branch> && node scripts/wt-new.mjs scratch ../hacer-wt-verify-<pr>`, `rm -rf node_modules && pnpm install --frozen-lockfile`, Node 22.'
const VERIFIER_SCRATCH_SENTENCE =
  'Write your definition-of-done logs and your verdict body only in the folder `SCRATCH:` names, and post the verdict with `--body-file`, never inline.'

/** Builder rules stated verbatim in the implementer brief and in the builder agent's body. */
const SCRATCH_ONLY_SENTENCE = 'Write every scratch file (PR bodies, logs) only in the folder `SCRATCH:` names.'
const BODY_FILE_SENTENCE = 'Pass every body you write with `--body-file`, never inline.'

const WORKER_SWEEP_SENTENCE =
  'Before reporting, check for test workers left with PPID 1 by a killed run, and kill them.'
const NO_ARTIFICIAL_LOAD_SENTENCE =
  "Never generate artificial CPU load on the owner's machine to reproduce a load-dependent failure."

/**
 * The rules each harness brief exists to state. `present` must still be there; `absent`
 * was deliberately taken out and must not come back.
 * @type {{ file: string, present: { id: string, phrases: string[] }[],
 *          absent: { id: string, phrases: string[], why: string }[] }[]}
 */
export const BRIEF_INVARIANTS = [
  {
    file: 'docs/harness/implementer-brief.md',
    present: [
      { id: 'never-edit-main', phrases: ['Never edit the `main` checkout'] },
      { id: 'reviewable-line-budget', phrases: ['400 reviewable changed lines'] },
      { id: 'red-is-a-compiling-stub', phrases: ['Red commit', 'smallest compiling stub'] },
      { id: 'no-ai-attribution', phrases: ['no AI attribution trailers'] },
      // #483: no claim paragraph existed before this — #403 and #438 sat `in-progress` with no
      // claim comment, so a second coordinator had nothing to read.
      {
        id: 'claim-before-building',
        phrases: ['## Claim', 'before building', '`Claimed by`', 'docs/harness/sessions/COORDINATOR-HANDOFF.md'],
      },
      // #483, from the 2026-09-23 vacuous-generator ledger row: a property test that passes
      // 400/400 against an unfixed engine proves nothing unless the red count is on record.
      { id: 'property-test-records-failure-count', phrases: ['**Property tests:**', 'failure count', 'gone vacuous'] },
      // #483, from #454: the brief had one TDD shape (test, then a production fix) and no path
      // for a test-only deliverable, so a fuzz red commit broke production on #444.
      {
        id: 'test-only-issue-path',
        phrases: ['**Test-only issues:**', 'never as a production change', '`fix:` stays for bugs that shipped'],
      },
      // #483, from the #149 ledger row: an exact new file path in a verification command broke
      // on the repo's own `x.logic.test.mjs` convention.
      {
        id: 'verification-command-names-a-behaviour',
        phrases: ['A verification command names a behaviour, not an exact new file path'],
      },
      { id: 'model-per-risk-tier', phrases: ['**Model:**', '`risk:0`', 'Sonnet', '`risk:2`', 'Opus'] },
      {
        id: 'five-definition-of-done-commands',
        phrases: ['pnpm run lint', 'pnpm run test:run', 'pnpm run build', 'pnpm run lint:docs', 'verification command'],
      },
      { id: 'stop-after-the-pr', phrases: ['do **not** keep watching CI'] },
      { id: 'sweep-orphaned-test-workers', phrases: [WORKER_SWEEP_SENTENCE] },
      { id: 'no-artificial-cpu-load', phrases: [NO_ARTIFICIAL_LOAD_SENTENCE] },
      // Parallel agents sharing one scratchpad overwrote each other's PR bodies and logs (L069).
      { id: 'scratch-only-in-the-worktree-folder', phrases: [SCRATCH_ONLY_SENTENCE] },
      { id: 'body-file-never-inline', phrases: [BODY_FILE_SENTENCE] },
      {
        id: 'fallback-worktree-makes-scratch',
        phrases: [
          'Falls back to `git fetch origin && git worktree add ../hacer-wt-<topic> -b <type>/<n>-<topic> origin/main && node scripts/wt-new.mjs scratch ../hacer-wt-<topic> && rm -rf node_modules && pnpm install --frozen-lockfile` only if the script itself is unavailable.',
        ],
      },
      // #485: twice a PR that finished only part of an issue closed it on merge (#396, #443) — GitHub
      // acts on a closing keyword alone. One phrase, so the rule is pinned as the whole sentence.
      { id: 'fixes-only-when-the-whole-issue-is-done', phrases: ['`Fixes` only when the whole issue is done; otherwise `Part of`'] },
      // #469 (Decision Lineage DL-4): the PR body names the decisions it carries out, so an
      // `implements` edge exists for `lineage radius` to walk from that decision back to this PR.
      {
        id: 'pr-body-names-decisions',
        phrases: [
          'a `Decisions:` line (the decisions this PR implements, written as **Decisions line:** says',
        ],
      },
      {
        id: 'function-length-only-shrinks',
        phrases: [
          '**Function length:** a new function over 80 code lines in `src/` production code fails `pnpm run lint`; one already recorded in `eslint-suppressions.json` may only shrink, and `pnpm run lint:layers:shrink` drops its row once it is under (lint fails until it does).',
          'Lint counts long functions per file, not their lines, so it cannot see a recorded one grow.',
        ],
      },
      {
        id: 'refactor-keeps-every-witness',
        phrases: [
          '**A refactor keeps every witness:** a PR titled `refactor(…)` or `refactor!:` fails `pr-hygiene` when an existing test file loses net `expect(` calls it does not re-add verbatim in another test file, when a test file goes while its subject stays, or when the API sends a test file without a patch; each removed assertion line re-added nowhere is a warning the verifier stops on, so land a test change first, in its own PR.',
        ],
      },
    ],
    absent: [
      { id: 'e2e-in-the-definition-of-done', phrases: ['test:e2e'], why: 'ADR-0012 took E2E out of the definition of done' },
      { id: 'stryker-mutation-testing', phrases: ['Stryker'], why: 'ADR-0011 removed Stryker' },
      {
        id: 'test-only-pr-is-one-commit',
        phrases: ['lands as one'],
        why: 'HRN-019: the rebase-only ruleset cannot deliver a one-commit PR, so a test-only PR merges with every commit it has',
      },
    ],
  },
  {
    file: 'docs/harness/verifier-brief.md',
    present: [
      { id: 'fresh-context', phrases: ['has **not** seen the builder'] },
      { id: 'block-needs-evidence', phrases: ['**BLOCK** only with', '`file:line`', 'Never for taste.'] },
      { id: 'nits-never-block', phrases: ['**NIT** ≤ 3', 'Nits never block'] },
      { id: 'pass-without-blockers', phrases: ['**PASS** when there are no blockers'] },
      { id: 'try-to-break-it', phrases: ['Try to break it:', 'Do not commit them.'] },
      // A green summary does not show the specs ran; only the PR's own logs do (#312's browser-qa failure).
      { id: 'reads-pr-ci-logs', phrases: ['Read the PR\'s own CI logs', '`browser-qa`', 'A green summary is not evidence the specs ran.'] },
      // The tier split itself, as ONE phrase. `containsPhrases` is an ordered-subsequence match, so a
      // list of short phrases pins only their order: a rewrite that preserves word order while saying
      // the opposite passes (verified on #351). A whole sentence is an exact substring match, which is
      // what pinning a mapping requires. Owner's call, 2026-09-21; the evidence is model-tiering.md §1a.
      {
        id: 'model-per-risk-tier',
        phrases: [`**Model:** ${VERIFIER_TIER_SENTENCE}`],
      },
      // Without this the tier that reviewed a PR is unrecorded, so no future tier claim is auditable.
      // One phrase per entry on purpose: `containsPhrases` is an ordered subsequence, so several
      // phrases in one entry couple the rule to document order — an innocent section reorder then
      // fails with a misleading message. Split, each of these is order-independent.
      { id: 'verdict-has-a-model-field', phrases: ['**Verified on:**'] },
      // #483: measured 2026-09-25 over the last 60 merged PRs, five non-docs cloud-lane merges
      // (#441, #442, #443, #445, #449) posted a verdict as free text a regex cannot see.
      {
        id: 'verdict-heading-required-every-lane',
        phrases: ['required in every lane, cloud included', 'what a verdict collector counts'],
      },
      // "always" is the load-bearing word: a rewrite asking for the field only when off-tier passed
      // an earlier version of this invariant.
      { id: 'verdict-names-its-model', phrases: ['**Name the model you ran on**, in the `Verified on:` field, always.'] },
      // The unsafe direction is running low on the engine; a rewrite that dropped this half passed.
      { id: 'off-tier-disclosed-both-ways', phrases: ['whichever direction it is wrong in'] },
      // #469 (Decision Lineage DL-4): a BLOCK that means a past decision was wrong, not just that
      // the code needs a fix, must name it — this is what starts `lineage correct` (REPORT.md §7).
      {
        id: 'block-names-invalidates',
        phrases: [
          "a past decision (`ADR-NNNN`, `R<n>` or `P-<n>`) was wrong, not just that the code needs a fix, name it here — `none` otherwise, and on every PASS.",
        ],
      },
      // The rule above says to name it; this pins that the fixed-format block a collector parses
      // actually carries the field, not only the prose above it.
      { id: 'verdict-format-shows-invalidates', phrases: ['**Invalidates:** <on BLOCK, the decision the finding invalidates, or `none`>'] },
      { id: 'worktree-makes-scratch', phrases: [VERIFIER_WORKTREE_SENTENCE] },
      { id: 'scratch-and-body-file', phrases: [VERIFIER_SCRATCH_SENTENCE] },
      { id: 'tier-at-dispatch', phrases: [VERIFIER_TIER_AT_DISPATCH_SENTENCE] },
      { id: 'sweep-orphaned-test-workers', phrases: [WORKER_SWEEP_SENTENCE] },
      { id: 'no-artificial-cpu-load', phrases: [NO_ARTIFICIAL_LOAD_SENTENCE] },
      {
        id: 'refactor-changed-assertion-is-a-stop',
        phrases: [
          '**Refactor PRs:** each assertion line `pr-hygiene` names as changed in a refactor PR is a stop: show that it was generalised (the same check over more cases) or moved, or **BLOCK** on it, citing that line.',
        ],
      },
      {
        id: 'guard-edit-is-a-stop',
        phrases: [
          "**Guard edits:** each file `pr-hygiene` names as protected or as a weakened test is a stop, in a coordinator's own review too. So is each edit, a version bump aside, that the issue does not name to CI, a git hook, a root config, a script that checks, judges or merges a PR, or a harness rule (`AGENTS.md`, `docs/portfolio.md`, a brief in `docs/harness/`, `.claude/` outside its skills). Show that the PR needs the edit and that it weakens no check, or **BLOCK** on it, citing the file.",
        ],
      },
      {
        id: 'hidden-assertion-is-a-stop',
        phrases: [
          '**Hidden assertions:** in any PR, an existing assertion that is commented out or turned into a string is a stop, and `pr-hygiene` does not name one that an added `/*` hides. Show that the same check still runs or that the issue retires it, or **BLOCK** on it, citing the line.',
        ],
      },
    ],
    absent: [
      { id: 'stryker-mutation-testing', phrases: ['Stryker'], why: 'ADR-0011 removed Stryker' },
    ],
  },
  {
    file: 'docs/harness/product-brief.md',
    present: [
      { id: 'no-evidence-no-finding', phrases: ['No evidence, no finding.'] },
      { id: 'never-self-apply-sev-critical', phrases: ['**Never set `sev:critical` yourself**'] },
      { id: 'never-render-locally', phrases: ['**Never**', 'render the app on a local machine'] },
    ],
    absent: [
      { id: 'render-the-app-locally', phrases: ['pnpm run dev'], why: "ADR-0016: browser QA runs in the cloud, never on the owner's laptop" },
    ],
  },
  {
    file: 'docs/harness/fidelity-brief.md',
    present: [
      { id: 'no-plausible-claim', phrases: ['Never fill a gap with a plausible claim.', '`unverified` is a verdict'] },
      { id: 'vectors-decide', phrases: ['the vectors decide'] },
      { id: 'never-files-a-proposal', phrases: ['**Never** file an issue for a proposal'] },
    ],
    // Nothing has been taken out of this brief yet. An `absent` rule goes in only when a
    // real removal backs it — an ADR or a ledger row — never a sentence nobody ever wrote.
    absent: [],
  },
  {
    file: 'docs/harness/retro-brief.md',
    present: [
      { id: 'proposes-never-changes-policy', phrases: ['**You propose; you never change policy.**'] },
      { id: 'never-files-an-issue', phrases: ['**Never file an issue** and never claim one.'] },
      { id: 'recurrence-names-both', phrases: ['**A recurrence names both occurrences**'] },
      { id: 'policy-entries-capped', phrases: ['**At most five policy entries per run:**'] },
      { id: 'prune-by-deletion', phrases: ['**Prune by deleting whole components, never by rewriting rules shorter.**'] },
      {
        id: 'split-capped-run-query',
        phrases: [
          'A query is cut off when it returns 1,000 runs, or fewer runs than its first `total` line: discard its runs, and re-run the range in four UTC slices.',
        ],
      },
    ],
    absent: [],
  },
  {
    file: 'docs/harness/inbox-panel-brief.md',
    present: [
      {
        id: 'reviewers-are-two-read-only-claude-seats',
        phrases: ['two fresh-context Opus agents side by side, both read-only', '- **For:** the strongest case', '- **Against:** the strongest case'],
      },
      { id: 'reviewers-run-nothing', phrases: ['It runs no test, probe, install or build, and changes nothing.'] },
      { id: 'only-the-owner-adds-a-model', phrases: ['Only the owner adds a model, and only for the entry it was named for (R932).'] },
      { id: 'verified-on-names-both-reviewers', phrases: ['reviewers <model id> for and <model id> against (read-only)'] },
      {
        id: 'owner-step-is-needs-human',
        phrases: [
          "A step only the owner's hand can carry out",
          'is filed `needs-human`',
          'with the command, the undo and the check',
          'any in-repo part is its own `agent-ready` issue',
          '(R865)',
        ],
      },
      { id: 'filed-status-may-name-both-issues', phrases: ["`filed (#871), with #870 as the owner's one ln -s (R865)`"] },
    ],
    absent: [
      { id: 'standing-second-family-command', phrases: ['opus,grok'], why: 'R932: another model reviews only when the owner names it' },
      { id: 'standing-second-family-verdict', phrases: ['Grok (read-only)'], why: 'R932: another model reviews only when the owner names it' },
    ],
  },
  {
    file: 'docs/harness/judge-brief.md',
    present: [
      { id: 'judge-reviewers-follow-the-panel', phrases: ['As `inbox-panel-brief.md` §2', "- **For:** the strongest case for the coordinator's recommended option.", '- **Against:** the strongest case for another option'] },
    ],
    absent: [
      { id: 'judge-standing-fable-seat', phrases: ['Fable (verify)'], why: 'R932: another model reviews only when the owner names it' },
      { id: 'judge-standing-grok-seat', phrases: ['Grok (read-only)'], why: 'R932: another model reviews only when the owner names it' },
    ],
  },
  {
    file: 'docs/harness/process-review-brief.md',
    present: [{ id: 'decisions-go-to-the-judge', phrases: ['**Decisions for the judge:**', 'recommended option', '`JDG` entry'] }],
    absent: [
      {
        id: 'owner-decisions-default-if-unanswered',
        phrases: ['default if unanswered'],
        why: 'R889: no decision waits for the owner, so none carries a default for his silence',
      },
    ],
  },
  {
    file: 'docs/harness/qa-brief.md',
    present: [
      { id: 'who-is-fresh-context', phrases: ['fresh context', "never the PR's builder or its code verifier"] },
      {
        id: 'inputs',
        phrases: ['`QA-LANES` line', '`## 🚀 Deploy Preview` comment', '`<preview>control/`', '`browser-qa-pr-<n>` artifact'],
      },
      {
        id: 'local-lane-mounts-no-canvas',
        phrases: [
          '`<preview>?notour=1&renderer=none`',
          'no `canvas` element and no `__SCENE_READY__`',
          'a canvas that mounts stops the run `UNVERIFIED`',
          '`--disable-webgl --disable-3d-apis`',
          'The verdict records which driver ran and why.',
        ],
      },
      {
        id: '3d-lane-on-the-grok-machine',
        phrases: ["builds the row's SHA itself", '`__SCENE_HELPERS__`', 'never by eye alone', 'never on the laptop'],
      },
      {
        id: 'one-verdict-comment',
        phrases: [
          '## QA verdict: PASS | BLOCK | UNVERIFIED',
          '**Lane:** local (blocking) | 3D (non-blocking)',
          '**Verified on:** <model>',
          '**Tested at:** <sha> · <url>',
          '**Driver:**',
          '### Not covered',
          '--body-file',
        ],
      },
      {
        id: '3d-findings-under-the-bot-issue-contract',
        phrases: ['bot issue contract', 'at most 3 per run', 'at most 10 open `bot-filed`', 'never makes it `agent-ready`', '(R889)'],
      },
      { id: 'terminal-postconditions-before-the-run', phrases: ['**Terminal postconditions, written before the run.**'] },
      { id: 'unverified-is-a-third-verdict', phrases: ['Missing or unreadable evidence is `UNVERIFIED`, never PASS.'] },
      {
        id: 'oracle-order',
        phrases: [
          "the issue's acceptance criteria → the ADR or spec → the official `.tst`/`.cmp` vectors → the code",
          'A finding with no oracle is a question on the issue, not a BLOCK.',
        ],
      },
      { id: 're-verify-before-filing', phrases: ['must reproduce through the scene bridge or store state'] },
      { id: 'recurring-finding-becomes-an-e2e-spec', phrases: ['becomes an `e2e/` spec, not a repeated agent run'] },
    ],
    absent: [],
  },
  {
    file: '.claude/skills/ha-next/SKILL.md',
    present: [
      { id: 'tier-at-dispatch', phrases: [VERIFIER_TIER_AT_DISPATCH_SENTENCE] },
      {
        id: 'no-coordinator-waiver-of-the-fidelity-review',
        phrases: [FIDELITY_NO_COORDINATOR_WAIVER_SENTENCE],
      },
      { id: 'ledger-rows-at-close', phrases: [LEDGER_ROWS_AT_CLOSE_SENTENCE] },
      { id: 'one-picking-loop-at-a-time', phrases: ['One picking loop per repository at a time', 'Multiple coordinators and paused claims'] },
      {
        id: 'qa-lanes-at-verify',
        phrases: [
          'Run `node scripts/browser-qa.mjs lanes <pr>`.',
          "On `local=required`, after the code verifier's PASS, dispatch a **fresh-context** QA agent with `docs/harness/qa-brief.md`, local lane.",
          'On `grok=queue`, or when you judge that the changed state shows on the canvas, append a row',
        ],
      },
      {
        id: 'qa-pass-at-merge',
        phrases: ['where `local=required`, a `## QA verdict: PASS` whose `Tested at:` is the head', 'Step 5 never waits on a grok row.'],
      },
    ],
    absent: [
      {
        id: 'queue-up-agent-ready-only-at-risk-0-1',
        phrases: ['`agent-ready` only if risk:0/1 and the criteria are unambiguous; otherwise `needs-human`'],
        why: 'ADR-0013 Decision 1, amended by #893: the queue-up rule has three `risk:2` exceptions',
      },
    ],
  },
]

/** The text after a markdown frontmatter block — the whole text when there is none. */
export function stripFrontmatter(text) {
  return (text || '').replace(FRONTMATTER_BLOCK, '')
}

/** The sentence after `anchor` through its full stop, whitespace collapsed; null when absent. */
export function sentenceAfter(text, anchor) {
  const prose = normaliseProse(text)
  const at = prose.indexOf(anchor)
  if (at === -1) return null
  const rest = prose.slice(at + anchor.length)
  const end = rest.search(/\.(\s|$)/)
  return end === -1 ? null : rest.slice(0, end + 1)
}

/** One line per twin that does not carry, verbatim, the sentence its owner states after `anchor`. */
export function checkTwinAgreement(ownerText, anchor, twins) {
  const sentence = sentenceAfter(ownerText, anchor)
  if (!sentence) return [`owner: no sentence after "${anchor}"`]
  return twins
    .filter((twin) => !normaliseProse(twin.text).includes(sentence))
    .map((twin) => `${twin.label}: does not say "${sentence}"`)
}

// Not in BRIEF_INVARIANTS: the frontmatter `description` (what the coordinator dispatches from) and
// the body (what the role reads) are pinned apart, which a whole-file match cannot do.
// Known limit: a pin sees only its own text; a change around an unchanged sentence passes.
export const AGENT_INVARIANTS = [
  {
    file: '.claude/agents/hacer-builder.md',
    model: 'opus',
    description: [{ id: 'model-per-risk-tier', phrases: ['Dispatch a risk:0 docs-only or mechanical issue with model sonnet instead.'] }],
    body: [
      { id: 'never-edit-main', phrases: ['Never edit the `main` checkout'] },
      { id: 'stop-after-the-pr', phrases: ['Stop when the PR is open: do not merge, and do not keep watching CI.'] },
      { id: 'scratch-only-in-the-worktree-folder', phrases: [SCRATCH_ONLY_SENTENCE] },
      { id: 'body-file-never-inline', phrases: [BODY_FILE_SENTENCE] },
    ],
  },
  {
    file: '.claude/agents/hacer-verifier.md',
    // The fail-safe for a dispatch that names no model.
    model: 'opus',
    description: [{ id: 'model-per-risk-tier', phrases: [VERIFIER_TIER_SENTENCE] }],
    body: [
      { id: 'model-per-risk-tier', phrases: [VERIFIER_TIER_SENTENCE] },
      { id: 'verdict-names-its-model', phrases: ['**Name the model you ran on in every verdict**'] },
      { id: 'read-only', phrases: ["Never push to the PR's branch, never fix what you find, never merge"] },
      { id: 'worktree-makes-scratch', phrases: [VERIFIER_WORKTREE_SENTENCE] },
      { id: 'scratch-and-body-file', phrases: [VERIFIER_SCRATCH_SENTENCE] },
    ],
  },
  {
    file: '.claude/agents/hacer-product.md',
    model: 'opus',
    body: [
      { id: 'never-render-locally', phrases: ['Never run the app, Playwright or a browser on the local machine (ADR-0016).'] },
      { id: 'at-most-five-issues', phrases: ['At most five issues per review.'] },
      { id: 'no-evidence-no-finding', phrases: ['No evidence, no finding.'] },
    ],
  },
  {
    file: '.claude/agents/hacer-fidelity.md',
    model: 'opus',
    body: [
      { id: 'never-files-a-proposal', phrases: ['Never create an issue for a proposal'] },
      { id: 'no-plausible-claim', phrases: ['Never fill a gap with a plausible claim.'] },
      { id: 'vectors-decide', phrases: ['the vectors decide'] },
    ],
  },
  {
    file: '.claude/agents/hacer-retro.md',
    model: 'opus',
    body: [
      { id: 'proposes-never-changes-policy', phrases: ['You propose; you never change policy.'] },
      { id: 'never-files-an-issue', phrases: ['Never file an issue and never claim one.'] },
      { id: 'one-write', phrases: ['Your one write is `docs/harness/harness-inbox.md`'] },
    ],
  },
]

// A brief owns the sentence after `anchor`; each twin must carry it verbatim, so fixing one file and
// not its twin fails. This catches divergence, which no single-file pin can.
export const TWIN_SENTENCES = [
  {
    id: 'verifier-model-per-risk-tier',
    owner: 'docs/harness/verifier-brief.md',
    anchor: '**Model:** ',
    twins: [
      { file: '.claude/agents/hacer-verifier.md', part: 'description' },
      { file: '.claude/agents/hacer-verifier.md', part: 'body' },
    ],
  },
  {
    id: 'retro-cadence',
    owner: 'docs/harness/retro-brief.md',
    anchor: '**Cadence:** ',
    twins: [
      { file: '.claude/agents/hacer-retro.md', part: 'description' },
      { file: '.claude/agents/hacer-retro.md', part: 'body' },
    ],
  },
  {
    id: 'overturned-verdict',
    owner: 'docs/harness/verifier-brief.md',
    anchor: '**Overturned:** ',
    twins: [
      { file: 'docs/harness/model-tiering.md', part: 'body' },
      { file: 'docs/harness/retro-brief.md', part: 'body' },
    ],
  },
  {
    id: 'verifier-introduced-defect',
    owner: 'docs/harness/verifier-brief.md',
    anchor: '**Introduced defects:** ',
    twins: [{ file: '.claude/agents/hacer-verifier.md', part: 'body' }],
  },
  {
    id: 'verifier-showing-nit-in-full',
    owner: 'docs/harness/verifier-brief.md',
    anchor: '**Showing nits:** ',
    twins: [{ file: '.claude/agents/hacer-verifier.md', part: 'body' }],
  },
  {
    id: 'decisions-line-ids-or-none',
    owner: 'docs/harness/implementer-brief.md',
    anchor: '**Decisions line:** ',
    twins: [{ file: 'docs/harness/issue-form.md', part: 'body' }],
  },
  {
    id: 'queue-up-risk-2-plan-slices',
    owner: 'docs/harness/README.md',
    anchor: '**Plan slices at `risk:2`:** ',
    twins: [{ file: '.claude/skills/ha-next/SKILL.md', part: 'body' }],
  },
]
