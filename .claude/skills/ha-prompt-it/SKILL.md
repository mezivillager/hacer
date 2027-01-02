---
name: ha-prompt-it
description: "Use when Mezi says \"prompt it\" or answers yes to \"Prompt it?\" in the hacer (ha) workspace, asks for a task prompt to review before work starts, or opens a multi-step hacer build, fix, or phase-0.5 ticket that should not begin until he has approved what will be built."
---

# HA Prompt It — the full pipeline, hacer edition

> **Moved into the repo 2026-09-18** (from the workspace `ha/.claude/skills/`) so cloud sessions and <!-- allow-missing-path -->
> routines have it and it is versioned. Copied as-is; the v2 amendments (issue-driven start,
> milestone = PR inside the size budget, plans without complete code, blocked exit, dormant mode,
> ~200-line budget) are tracked in #154. Two facts have changed since it was written: merges are
> permitted for agents when the definition of done and CI are green (owner grant, ADR-0013), and the
> Bash tool now resolves Node 22 by default — run `node -v` first; the v14 is a stray
> `/usr/local/bin/node`.


Turn a request into a reviewed spec, a reviewed plan, a gated TDD execution and a
reviewed PR. Mezi owns the gates; between them, rule and proceed — ledger every
ruling, and never stall on a question a coordinator can decide and a ledger can
make reversible.

**The repo's own docs are binding; this skill only sequences them.** Read in this
order and do not restate them here:

1. `.claude/CONSTITUTION.md` — non-negotiable boundaries (Zero Laziness, Root
   Cause, Evidence Over Claims, Design for Longevity, strict TS, React 19 without
   manual memoisation, Zustand mutated only via `circuitActions`, one component
   per file, TDD as iron law).
2. `AGENTS.md` §3 — the mandatory pipeline this skill implements: Validate Ticket
   → Brainstorm → Worktree → Plan → Execute → Review → Finish Branch, including
   Step 1.0 Ticket Freshness, Step 2b no-absolute-paths, and Step 4.1 non-3D UX
   rigor.
3. `.cursorrules` → **Phase Tracking** — build for the current phase only. The
   header itself is dated (2026-05-12, Phase 0.5), so confirm the live phase
   against `docs/roadmap/` and the code before trusting it, and say which phase
   you concluded.
4. `HACER_LLM_GUIDE.md` for patterns, `REPO_MAP.md` for "where does X go",
   `docs/testing/` for templates, `docs/decisions/` for the ADR log.

**Docs drift — validate before you build.** This repo's process docs were
written earlier than the code and drift in three specific ways, all expected and
all cheap to check: `docs/plans/phase-0.5-tickets/*` tickets (see Phase 1), the
phase header above, and `docs/llm-workflow.md`, whose platform sections describe
an older agent surface (Cursor `mcp_task` subagent names, "Loki mode", a
prompt-caching cookbook). Take its *principles* — plan first, one task per
subagent, verify before done, separate the reviewer from the author — and ignore
its mechanics in favour of this repo's own skills and the current harness. Where
a doc and the code disagree, the code wins and the doc gets fixed in the same
branch.

**Prefer this repo's own skills** in `.claude/skills/` — `planning`,
`executing-plans`, `tdd`, `debugging`, `dispatching-parallel-agents`, `code-review`, `docs-sync`, `hacer-patterns`,
`verification-before-completion`, `finishing-a-development-branch` — over the
global superpowers equivalents wherever both exist.

> **GATE 1 — the spec, and the publish decision.** Mezi approves what will be
> built, and confirms or overrides the publish default (below).
> **GATE 2 — each milestone's red contract.** He approves the committed failing
> tests before green work begins.
> **GATE 3 — each milestone's completion.** He reviews the evidence — the test
> output, the milestone's `diff-size-report` output and the milestone review's verdicts where a
> review ran (else the ledger's `review:` line with its trigger check), the round's
> delta-review verdicts and wall times — before the
> next milestone starts.
> **GATE 4 — the merge, and anything that speaks to people.** Canonical
> statement in Standing rules.

**The publish decision — asked once, at Gate 1.** End the Gate 1 message with one
question and the answer you will proceed on:

- **Publish on green** — when the definition of done passes, push the
  `hacer-wt-<topic>` branch and open the PR, then report. *Recommended here:
  hacer is Mezi's own repo, CI is the real gate, and the PR's preview deploy is
  how a change gets looked at.* Note that opening the PR triggers
  `.github/workflows/pr-preview.yml`, a Pages preview — an artifact that leaves this machine.
- **Hold** — commit in the worktree and draft the PR body; push nothing.

Record the answer in the ledger as `publish: on-green` or `publish: hold`, restate
it in the first execution message, and treat an unanswered question as **hold**.
hacer's `docs/` travels with the branch and its PR under that decision and is
never pushed on its own.

**Merging is Gate 4.** A push to `main` runs `.github/workflows/release.yml` (semantic-release cuts
a version and a changelog from the conventional-commit types) and `.github/workflows/deploy.yml`
(GitHub Pages). Merge is therefore a release and a deployment: it waits for the round to close green
(Phase 3, fix rounds) and for a verifier PASS on the PR's latest fix-wave head, then goes on green
through `node scripts/merge-on-green.mjs <pr>`; any other merge needs its own explicit go, every
time, however Gate 1 was answered.

**Delegated gates.** When Mezi hands a task over to run autonomously — the
`autonomous` skill (`~/.claude/skills/autonomous/`) does this for a whole queue —
the coordinator rules Gates 1–3 itself, writes every decision to the ledger with
its cost if wrong, and raises only the questions that matter, up front, each with
the default it will proceed on. Every "wait for Mezi" becomes *present, ledger,
proceed*. Gate 4 stays gated, exactly as Standing rules state it.

**Milestones.** A group of plan tasks shipping one coherent, checkable slice.
Size each to be worth a human checkpoint; Gates 2 and 3 fire at milestone
boundaries, never at every task. Draw the boundaries for parallelism too: group
tasks by what they depend on rather than by narrative order, so each milestone
opens with as wide a first wave as the work allows.

## Sizing — ask before Phase 1; the tier is Mezi's call

Recommend a tier in one line with the reason, then ask and wait for the answer.
Never size silently. Under the `autonomous` skill the question goes in the run's
opening message with the recommendation as the default (when the call is close, size
down — Light over Standard, Standard over Full); a tier named in the hand-over is
the answer.

- **One-liner** — a single small edit, a question, a lookup. Do it directly, no
  question.
- **Light** — about one milestone's worth, no new cross-system seam. The spec,
  its fresh-eyes review and the publish decision, then TDD in this session with
  Gate 2 before implementing, then ONE whole-branch review before the definition
  of done. No plan document and no staffing table. Phase 3's lanes-by-default
  rule applies once the red contract is committed (Mezi 2026-09-28, narrowing
  his 2026-09-22 "no implementer agents"): the lane split — the lanes and
  their `Writes` sets — is declared in the ledger before dispatch, since there
  is no plan to declare it. The spec reviewer (plus a delta reviewer for a contract revision after
  Gate 1), the whole-branch reviewer and a fix-diff delta reviewer after each fix wave are the only
  review seats the run dispatches unasked; the PR-level verifier is not a tier seat (Phase 3).
  **AGENTS.md Step 1 is still a hard gate:** anything with 3+ implementation steps gets a
  `docs/specs/` design approved before code, at every tier above one-liner.
- **Standard** — several milestones, no new seam: Phase 1 and Gate 1 as in Full,
  without the staffing table; the plan with milestones, waves, each milestone's
  `review:` mark and the read-only plan review (Phase 2); Gates 2 and 3 at every
  milestone boundary, and a milestone reviewer only where a trigger fires (Phase 3)
  — a milestone that touches a named risk class buys its reviewer through trigger
  (ii); Phase 4 in full. The spec reviewer (plus a delta reviewer for a contract
  revision after Gate 1), the plan reviewer, the whole-branch reviewer, a triggered milestone
  reviewer and a fix-diff delta reviewer after each fix wave are the only review seats the run
  dispatches unasked; the PR-level verifier is not a tier seat (Phase 3).
  A Standard run re-sizes when it changes class (Phase 3). Standing rules bind in
  full.
- **Full** — a new seam at any size, or when Mezi asks for it: the whole pipeline
  below, a reviewer after every milestone.

Mezi can change the tier with "light", "standard" or "full" at any point; a tier
named mid-run takes effect from the next milestone (Phase 3).

**Ultracode — suggest it for discovery work, never switch it on** (Mezi 2026-09-29). When the
task is an investigation, an audit or a sweep ("is X safe everywhere"), forensics across many
files, repos or transcripts, or a review of a large diff, add one line to the sizing message: why
ultracode fits, and how to launch with it while keeping the effort level —
`claude --settings '{"ultracode": true}'` (or `/effort ultracode on` in the session — since CLI 2.1.286 it
no longer changes the effort level; `/effort` shows what is active). Build work stays as it is: ultracode's
default of a workflow for every substantive task fights in-session TDD and the single-author red
contract. If ultracode is on anyway, single-author steps stay single-author, verification attaches
to the existing review seats' findings rather than adding seats, and the lane cap stands. Workflow
agents get the standing orders too: the dispatch guard wraps each script's `agent()`.

## Phases 1 and 2 — The spec and the plan

> **Read [phase-1-2.md](phase-1-2.md) whole before you start a task's spec or its plan, and before a contract
> revision after Gate 1**: the spec's template, the fresh-eyes spec review, **Gate 1**, the topic file, and the plan's
> milestones, waves and review. Do not write code before Gate 1.

## Phase 3 — Gated execution.

**Before any dispatch:**

- **Node** — verified on-machine (2026-09-21): the Bash tool's PATH already puts
  nvm's default alias (22) ahead of `/usr/local/bin`, so a fresh shell resolves
  `node -v` to 22.x with no `nvm use` needed. Run `node -v` first anyway to
  confirm. If it ever prints v14, that's the stray `/usr/local/bin/node` (a 2020
  Homebrew install nvm's PATH entry normally shadows) — recover with
  `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22`.
- **Worktree, install, verify — one command:** `bash scripts/wt-new <type>/<n>-<topic>`
  fetches, branches from `origin/main` (never a stale base), creates the
  sibling `hacer-wt-<topic>`, installs with `--frozen-lockfile`, and verifies
  the @babel helper symlinks and a chosen command before it says ready (#157).
  Falls back to the manual sequence only if the script itself is unavailable:
  `git worktree add ../hacer-wt-<topic> -b <type>/<topic>`, then
  `rm -rf node_modules && pnpm install --frozen-lockfile` and check
  `ls node_modules/.pnpm/@babel+helper-compilation-targets@*/node_modules/`
  lists `browserslist`, `lru-cache`, `semver` (a plain install fixes only the
  top level and leaves every test failing on `_lruCache is not a constructor`).
- **Baseline** — run the unit suite once now, so later numbers compare against
  measured ones.
- **Stack drift (checked 2026-09-17):** the pins are behind — vitest ^4.1.2 vs
  5.0.1, `@playwright/test` ^1.60.0 vs 1.63.0. Some current guidance needs those
  upgrades (Playwright's isolated retry strategy landed in 1.62; Vitest 5 changes
  defaults — `clearMocks` on, strict browser locators), so check that a flag
  exists before relying on it, and treat upgrading as its own ticket rather than
  a side effect of feature work.

Execute with the repo's `executing-plans` / `dispatching-parallel-agents` skills.
Gates 2 and 3 are additional mandatory stops at milestone boundaries; inside a
milestone, rule and proceed, ledger every ruling, never stall.

- **One review per milestone in Full; in Standard only when a trigger fires; never per task.** In Full,
  when a milestone's tasks are all green, dispatch ONE fresh reviewer (`subagent_type: reviewer`), handed the
  milestone's brief, the implementers' reports and the milestone diff as file paths,
  returning both verdicts (spec compliance AND quality) over the whole milestone. Quality includes
  the whole-branch review's passes 3 to 9 (Phase 3's whole-branch bullet) over the milestone diff —
  correctness and safety, reuse, simplification, efficiency, altitude, the comment rule and the size
  check, each under its own heading, from the `diff-size-report` output in the reviewer's brief; a
  duplication finding (pass 4's, or pass 5's copy-paste) is fixed in the milestone, never parked.
  Task completions still land with their hash in the ledger; they do not each
  buy a reviewer.

  In Standard a milestone buys that reviewer when it is marked `review: yes <trigger>`. The plan
  marks every milestone `review: yes <trigger>` or `review: no` against the triggers below, and the
  plan review checks the marks. At green the coordinator re-checks the triggers against the
  milestone's actual diff — (iii) always, (i) and (ii) whenever the green work added shared code or
  touched the risk list beyond the plan — and a trigger found true there turns the mark to `review:
  yes <trigger>` in the plan and the ledger before the review is dispatched. The triggers: (i) it
  ships a shared fixture, helper, interface or schema that a later milestone's reds or code build
  on; (ii) it touches a named risk class: an ADR'd seam in `spine`, `surfaces` or `horizon`;
  semantics under `src/core/**` or `src/simulation/**` (the fidelity condition, ADR-0018); the
  store's mutation surface (`circuitActions` and the store slices); or an issue labelled `risk:2`;
  (iii) the unreviewed diff — every change since the head the ledger recorded when the last
  milestone review's round closed (converged, or at the cap or the bound; a milestone review that
  opened no round records its reviewed HEAD), or since the branch base when none has run; a fix-diff
  delta review covers only its fix diff and never moves this head — exceeds 400 lines added plus
  removed,
  or 20 files, in any one category of `diff-size-report <that head> HEAD`; (iv) the spec or Mezi
  asks for it. A milestone review in Standard is handed that whole unreviewed diff, not only this
  milestone's, so nothing before it counts toward (iii) again. On the last milestone a fired trigger
  is met by the whole-branch review. Otherwise the ledger records `review: no` with the trigger
  check, (iii)'s numbers included, and Gate 3 presents that line with the evidence and no review
  verdict; the whole-branch review covers the milestone.
  In every tier the PR-level `hacer-verifier` (`docs/harness/verifier-brief.md`) runs on every PR
  Phase 4 opens, and its PASS is what merge-on-green waits for — `scripts/merge-on-green.mjs` refuses
  a merge (exit 5) unless the newest verdict from an allowlisted author is a PASS, but it does not check
  the head that PASS names, so the PASS on the latest fix-wave head and a round closed green stay the
  coordinator's preconditions. It is not one of a tier's review seats.
  Inside Phase 3 its brief is the milestone reviewer's brief for a harness ticket when a milestone
  review runs; a Standard harness ticket with no fired trigger meets the verifier only at the PR.
  When `docs/harness/verifier-brief.md` is the reviewer's brief, the coordinator appends the
  `diff-size-report` output and the milestone pass headings to its inputs and maps each pass's
  should-fix to a Blocker or a Nit by ruling.
- **A Standard run re-sizes when it changes class.** A contract revision after Gate 1 that
  introduces a new seam — and green work that needs one is such a revision — makes the run Full from
  the next milestone: the ledger records the re-size with its cost if wrong; every remaining
  milestone is marked `review: yes (Full)` (the Full-only staffing table is not back-filled); the
  milestones already closed without a reviewer stay on the whole-branch brief's list; the plan is
  synced and its changed marks go to the delta reviewer with the changed items, with no second plan
  review; and the next Gate 3 says so — under delegation, present, ledger, proceed. Work that newly
  touches a named risk class changes that milestone's mark through (ii), not the tier. A tier Mezi
  names mid-run takes effect from the next milestone the same way.
- **Fix rounds.** **Read [fix-rounds.md](fix-rounds.md) whole before you act on the first finding of a review or a red
  at a gate, and again after a compaction inside a round**: who fixes, the coordinator's delta-read, the fix brief
  and its bounds, fresh eyes on every fix wave and when a round closes, and what the ledger records for each round.
  No fix wave is pushed or merged before its round closed green.
- **The whole-branch review.** Never skipped, in any tier. **Read [final-review.md](final-review.md) whole when the
  last milestone is green, before you brief a milestone or fix-diff review, and again after a compaction in it**: one
  fresh reviewer, its nine named passes, the report's one shape and its findings, and `/simplify` only on request.
- **No parked agents, no coordinator-run suites.** An agent whose handback you
  have read is resumed or stopped in that same turn — an agent waiting on a
  `SendMessage` is dead wall time. The coordinator reads reports and diffs, not
  transcripts, and runs no suite itself: its context is the run's latency
  multiplier. A coordinator's only suites are the integration run after a lane merge (to a file — exit code checked,
  summary line read, never through a pipe), a `/simplify` run on request and the fix waves of green work it wrote
  in-session (Phase 3, fix rounds); every other run belongs to a lane or a verification agent
  (`subagent_type: data-lane`). A fix-diff delta review is bounded at 30 minutes (Phase 3, fix rounds). Scripted checks
  (probes, smoke calls, comparators) belong to a data lane as well; a coordinator runs one
  only when it is a single command whose output goes to a file and only its summary line is read.

- **Red tests are COMMITTED** before any green work exists. A test that passes
  before the implementation is a vacuous passer: name it at the gate with the
  reason; never alter it to manufacture a red. Present every red with its failure
  line AND the single change that flips it — a red whose flipping change you
  cannot name in one clause is testing something the plan does not build. Present
  with each red the step *where a test goes* took — tighten, row, sibling with its
  nearest existing test, or new file with the reason; a red whose arrangement
  re-creates one a reachable fixture builds is rewritten before the gate, and a
  vacuous passer that duplicates an existing passing test is dropped, not kept. Red
  tests follow the comment rule too — no docstring unless the setup is unusual, no
  provenance comment; a red's provenance goes in its commit message, and its failing
  line and its step under *where a test goes* (`candidate` included) in the ledger. The
  red commit stays through the final squash (Phase 4) as its own
  `test(<scope>):` commit, because the verifier checks it out. A fix wave's red is committed alone
  as `test(<scope>):` before the fix, because the verifier checks the commit sequence.
- **Where a test goes.** Before writing a red for a condition — a milestone's or a fix wave's —
  search the tests, fixtures and helpers the module's test file can reach (its own file, the
  class or `describe` that groups the function, the `conftest` or setup files, the shared test
  helpers) for the changed symbol and for the distinctive expected value (`command grep -n` or
  `rg -uuu`). An existing test that runs, passes and already proves the condition is reported
  with its node id — in a fix wave as the finding's premise contradicted, for the coordinator's
  no-change ruling; for a milestone red at Gate 2 as already proven — and no red is written.
  Otherwise take the first step that fits, additive only: **(0)
  tighten** — an assertion added to the existing test that claims this condition but asserts it only
  partly; **(1) row** — a row appended to an existing `parametrize` / `test.each` / `it.each` /
  `test.for` / `describe.each` table that exercises the same function with the same setup and the same
  assertion shape, with a behaviour-named id (the `ids=` list or title template grows with the rows;
  when several tables cover the function, the one whose rows share the new row's setup; a row whose
  expected value an existing row contradicts is a decision change, not a row); **(2) sibling** — a new
  test in the module's existing test file, in the class or `describe` that groups the function: a new
  condition of an existing function, a new function of the module, or a same-shape case whose neighbours
  are not parametrized (never converted while writing a red); built from the fixtures and helpers the
  file can reach — when the nearest test builds its arrangement inline, the sibling copies it and the
  Report names the pair as a consolidation candidate; a case whose arrangement no reachable fixture
  builds gets a new fixture or helper beside its test, in the same file; a sibling that covers several
  data cases is one table where the file already has tables, and separate tests where it has none
  (a first table in such a file is a style change the Report names); **(3) new file** — only when
  the unit has no test file at the right level, or the fixture the case needs is autouse or
  module-wide and would have to behave differently (it is not edited without a coordinator ruling:
  a new fixture beside it, or a new file, with the reason). One condition, one test, usually one
  red per finding (a red that tightens one test and adds a condition is two steps, labelled
  separately), at the lowest level that can fail; names and ids describe the behaviour, never the
  finding. Readability wins inside a test body (duplicate a line before you obscure a scenario;
  share mechanics through fixtures and helpers); the rule never forces a test that asserts two
  conditions, and never a forced row. The plan's verbatim test code follows this bullet, and a
  brief that asks for or checks a red carries this bullet's text, not only its name.
- **Test files freeze at green.** An assertion that looks wrong is a BLOCKED
  report, not an adaptation. A ruling that changes the contract lands as an honest
  red→green pair in working history and in the ledger; the final squash folds it into
  the logical commit it changes, announced in the ledger — never a quiet rewrite that
  pretends the contract always said so. A red — a milestone's or a fix wave's —
  extends existing tests additively (where a test goes, above) and never changes
  what an existing test demands beyond step (0)'s added assertion — no edited
  assertion, input or expected value, matcher, row or id, shared fixture, helper
  or parametrized body other than that assertion, and no deleted row or test —
  except under a ruling below. Every removed line in a test file (test modules,
  `conftest` and fixture files, test helpers) is either the trailing comma,
  closing bracket, import or formatter re-flow of an appended row, or covered by a
  ruling: a decision change, a prose cut, a duplication fix or the consolidation
  pass — its fold or its shared-helper refactor (no input, expected value or
  assertion changed; the suite stays green), or a finding about the test itself
  landing as its own red→green pair; anything else is a freeze violation. An added
  line that changes what an existing test sees or runs counts the same way: a
  skip, xfail or only marker, an autouse or shadowing fixture, a `setUp` or
  `beforeEach` line, a line inside a parametrized or `describe.each` body other
  than step (0)'s assertion. Editing a shared fixture is a coordinator ruling (the
  fix brief's shared-module rule), proved by every consumer staying green. Cheap
  check: `git diff --numstat <base> <head> -- <test pathspecs>`, each pathspec
  starting with `*` (Python: `'*test_*.py' '*_test.py' '*conftest.py'`; JS:
  `'*.test.*' '*.spec.*' '*__tests__/*' '*__mocks__/*'` plus the repo's setup
  files); every file with a non-zero second column is read hunk by hunk against
  that list; and `git diff -U0 <base> <head> -- <test pathspecs> | command grep
  -nE '^\+.*(skip|xfail|\.only|autouse|fixture|setUp|beforeEach|parametrize|\.each)'`
  lists the added lines that can change what an existing test sees, each read
  against the same list.
- **Red-first is the mutation; a flip is the rare exception.** A test committed
  failing and turned green by the implementation has already proved it can
  fail: it is never mutation-checked again — not at the gate, not in a review,
  not in a fix round — and a review finding is closed by a red→green pair,
  which is its own mutation. No brief asks for "the mutation that proves it".
  Gate 2 asks you to *name* the change that would flip each red, in one clause.
  **Execute a flip only for a test that did not go red-first** — a pre-existing
  test whose coverage of a changed guard is in doubt, or a vacuous passer kept
  because it pins a decision, money, eligibility, PHI/PII placement or
  persisted state — and only when its silent failure would corrupt a decision
  or persisted data. When you do: the single test node (`pnpm vitest run <file> -t "<name>"`),
  never a suite; restore with `git checkout -- <file>`; report the test's NAME;
  a handful per PR at most. Reviewers name flips; they do not run them. When
  a flip is warranted, the brief carries a line
  `flip-exception: <test> — <why>`; without it the dispatch guard's standing
  orders tell the agent not to flip.
  (Measured 2026-09-23: after the 09-19 selection memo, mutation-style runs
  rose from 216 to 302 with 20–46 suite-wide runs a day — the trigger, not the
  selection, is what costs.)
- **Testing rigour — pick the cheapest tool that can actually fail.** The repo
  already has a harness for each layer; use it rather than inventing one:

  | What you are proving | Tool | Where |
  |---|---|---|
  | A component renders and responds | component RTL, isolated | `src/**/*.test.tsx` |
  | A user scenario through the DOM shell | RTL integration via `renderShell()`, store driven by `circuitActions` | primary correctness gate for non-3D UX |
  | Scene-graph shape, prop wiring, frame logic | `@react-three/test-renderer` via `src/test/r3f/renderCircuitScene.tsx`, stepped with `advance()` | no GPU, deterministic |
  | Store contract | vanilla store + unit tests locally; `@store` Playwright on demand | not a local gate |
  | Pixels, materials, pointer-on-canvas | `@ui` Playwright, manual dispatch | the only thing that can prove them |

  The rule of thumb: **graph structure → test-renderer; pixels and pointer →
  Playwright.** AGENTS.md Step 4.1 is mandatory for shell work — component RTL
  *and* a `renderShell()` integration test per user scenario, not just widgets.

  **Playwright runs remotely and on demand, not in your loop.** E2E is
  deliberately out of the local definition of done — too expensive to run per
  change on this machine — and it is out of CI's automatic path too: `.github/workflows/e2e.yml`
  has `workflow_dispatch` only, no push, PR or schedule trigger. So a suite runs
  when someone asks for it (`gh workflow run e2e.yml -f suite=store|ui|all`,
  results in the uploaded `playwright-report/` artifact), and **how e2e coverage <!-- allow-missing-path -->
  gets validated regularly is an open question — a daily remote cron is the
  current thinking, nothing is decided.** Don't design a milestone's evidence
  around e2e, and don't quietly re-add it to a gate to compensate. What you owe
  locally is that the specs you touched are *written* to be deterministic: `reducedMotion:
  'reduce'`, time frozen with `page.clock`, volatile regions `mask`ed, and a
  small `maxDiffPixelRatio` (~0.01–0.02) rather than a loosened `threshold` for
  GPU dither. Worker contention is the flake, so never raise worker counts for
  canvas suites. If you must skip a spec, that is a ledger entry with a ticket,
  never a silent decision — and never a reason to call a milestone done.

- **Compiler-era assertions.** Do not assert render counts or referential
  identity: with React Compiler 1.0 those test compilation output, not behaviour.
  If you need a perf number, take it with `<Profiler onRender>` as a probe, never
  as a gate. And do not strip existing `useMemo`/`useCallback`/`React.memo` to
  "let the compiler do it" — React's own 1.0 guidance is to leave existing
  memoisation in place or test carefully before removing, which narrows
  Constitution §2 to *new* code. Flag any case where the two read differently and
  let Mezi rule; do not quietly pick one.

- **Zustand contracts.** Multi-field selectors go through `useShallow`; keep
  selectors trivial and derive outside. The `useFrame`/imperative bridge uses
  `subscribeWithSelector` so per-frame updates don't re-render the DOM shell. A
  store contract is testable with zero React through the vanilla store — prefer
  that for action-level tests.

- **Mutation testing was removed from this repo.** Don't reintroduce Stryker as a
  gate or propose it as evidence; if coverage of a branch-heavy function is the
  worry, write the missing cases as ordinary unit tests.

**Parallel lanes are the default once the contract is fixed** (Mezi 2026-09-28,
replacing "earned, not assumed; serialized on one worktree by default"). When a
milestone's red contract is committed and its green work divides into disjoint
`Writes` sets, that work splits into concurrent `subagent_type: implementer` lanes
dispatched in one message; doing it serially instead needs a one-line reason in the
ledger (a single file, the shared store surface, judgment-heavy work kept in-session).
The split — the lanes and their `Writes` sets — is declared before dispatch: in the
plan's waves (Standard and Full) or in the ledger (Light). Every lane still needs all five:

1. the milestone's **red contract is committed** — a fixed contract is what stops
   two lanes making conflicting implicit decisions;
2. the lanes' `Writes` sets are **disjoint at file granularity**;
3. each lane gets **its own `hacer-wt-<topic>-l<n>` worktree**, each with its
   `node_modules` repaired as above — never two file-writing agents in one
   checkout; and
4. **integration is serial and mine**: merge lane by lane, run the unit suite
   after each, the full definition of done after the last. A conflict ends
   parallel mode for that milestone — finish it serially and ledger why.
5. **shared code is settled before the lanes start.** List every helper, type,
   constant or fixture two lanes would each need, and build it first as a serial
   task committed before dispatch — or give it to one lane whose interface the
   others consume, with the commit they wait for named in the lane split. Each
   brief's Parallel-with slot names that shared code and its owner. If two lanes
   would still end up writing the same logic, do not split — unless duplicating
   now and consolidating in the pass below is genuinely faster, which is then a
   ruling in the ledger (Mezi 2026-09-28: duplication that is never consolidated
   is unacceptable).

**Consolidation pass — mandatory after any milestone that ran two or more
implementer lanes**, after the last merge and before the milestone review, or before Gate 3 when none runs; it is
the safety net for condition 5, never a substitute for it. One fresh agent
(`subagent_type: implementer`) gets the lanes' combined diff, the lane split and
the shared-able code each lane listed in its report, and folds every piece of
logic written twice — across the lanes, or between the new code and what the
repository already has — into one implementation. It reads the lanes' diffs side
by side: a clone detector finds only near-literal copies (measured 2026-09-28:
`npx jscpd` missed a planted duplicate whose only change was a renamed parameter),
so it may seed the pass but never is the check. It refactors production code and
shared test helpers, and folds same-shape tests this branch added into tables, each
folded test's name kept as its row id, never changing an assertion, an input or an
expected value, and runs the milestone's suite before and
after (to a file, summary line). A pass that finds nothing says what it compared. A fix wave's lanes
never trigger this pass: the fix-diff delta reviewer reads their integrated diff (Phase 3, fix
rounds).

**Suite runs at integration** go to a file in the run folder: check the exit
code, then read the summary line from the file — never the full output, never through a pipe. A
coordinator's only suites are the integration run after a lane merge, a `/simplify` run on request
and the fix waves of green work it wrote in-session (Phase 3, fix rounds); every other run belongs
to a lane or a verification agent (`subagent_type: data-lane`).

Cap at **three or four implementer lanes**: the limit is how many lanes' evidence
I can verify before the next wave lands. **Always parallel:** read-only fan-out
(Explore for searches; `subagent_type: researcher` for blast-radius enumeration
and step-zero probes) and reviewers of *different* tasks, dispatched in one
message. **Never parallel:** red-writing inside a milestone, `@ui` Playwright
(flaky, and headed runs are single-worker — and it is a dispatched remote run,
not a lane you own), and anything touching `circuitActions` or the store slices.

**Split verification by resource, not by step order.** QA and evidence work divides by what
each check needs, not by the order the steps were written in. Scriptable checks — vitest suites, headless core runs, comparators —
go to a data lane (or one per backend); browser checks — a Claude in Chrome pass or a local Playwright run — share one browser lane,
because only one agent can drive the browser at a time. Both are `subagent_type: data-lane`. Run the variants side by side
(branch, baseline, simulated) on separate ports instead of restarting one server per
variant, and name the real limits in the brief's Parallel-with slot (one browser driver; `@ui` Playwright stays a dispatched remote run; the store slices and `circuitActions` as one shared surface). Latency is
not contention: a read-only call that waits tens of seconds on a remote backend runs
concurrently with its siblings, so fan the requests out. What runs one at a time is what
writes or holds an exclusive handle — the singletons above, and the browser. (Measured
2026-09-28: one serial QA brief ran over an hour; split this way it was about 30–35 min.)

## Phase 4 — Closing.

**Definition of done:** stated once, in full, at `docs/harness/implementer-brief.md` §
Definition of done — five commands, all exiting 0, run in the worktree:

```
pnpm run lint          # typecheck + eslint
pnpm run test:run      # vitest
pnpm run build
pnpm run lint:docs     # no machine-specific absolute paths — CI enforces it
# + the issue's verification command
```

The first four are exactly what `.github/workflows/ci.yml` runs, so a green local gate predicts a
green PR. The closing evidence carries the branch's `diff-size-report origin/main HEAD`
output beside them.

**E2E is not in the gate — local or CI.** `.github/workflows/e2e.yml` is manual-dispatch only, so
Playwright evidence exists only when someone asks for a run; regular remote
validation is TBD (see Phase 3). Report the commands you actually ran, and if a
change plausibly moves store contracts or the canvas, say that e2e is unrun
rather than implying the gate covered it — offering `gh workflow run e2e.yml -f
suite=store` is the useful move.

- **Conventional commits, because they cut releases.** `feat:` is a minor,
  `fix:`/`revert:` a patch, `!` or `BREAKING CHANGE:` a major; commitlint
  validates. Scope them like the existing history (`feat(nodes):`,
  `fix(wiring):`). **No AI attribution** — no `Co-Authored-By`, no "Generated
  with" trailer; a husky `commit-msg` guard enforces it.
- **Docs-sync before finishing:** run the `docs-sync` skill, record material
  decisions as ADRs in `docs/decisions/`, update the living docs the change
  touched, and reconcile the ticket plus the phase checklist.
- **Squash before the PR is opened** (Mezi 2026-10-01), so CI and the verdict run on the commits that merge. Rewrite
  the branch into a handful of logical commits — one per milestone or coherent change, each red kept as its own
  `test(<scope>):` commit before the green it proves (`test` cuts no release; the verifier checks it out), every fix
  folded into the commit it fixes — with messages that describe the change, never the review process.
  `scripts/merge-on-green.mjs` merges with `--rebase`, so each kept commit lands on `main` and its conventional type is
  its release line. A fix wave's commits on an open PR are conventional commits typed by what they change (`fix`,
  `refactor`, `test`, `docs`), each a release line under the rebase merge; never folded once the PR is open (a rewrite
  is Gate 4). First `git branch backup/<topic>-pre-squash HEAD`; after the rewrite
  `git diff --quiet backup/<topic>-pre-squash HEAD` must exit 0, or restore from the backup and ledger a finding,
  never push. Delete the backup branch once the push has landed. The ledger records old head → new head and each task
  hash → its new commit. A branch pushed earlier is rewritten only when every commit on `origin/<branch>` is this
  run's own (`git log --format='%h %ae %s' $(git merge-base origin/main origin/<branch>)..origin/<branch>` names no
  other author or agent; otherwise keep the history and ledger why): record the remote head and push with
  `git push --force-with-lease=<branch>:<recorded-sha> --force-if-includes` — a bare lease is defeated by any fetch in
  between. Once the PR is opened, a rewrite is Gate 4.
- **Publish per the Gate 1 decision** — push the branch and open the PR under
  `on-green`, naming the definition-of-done commands you ran and their results, and
  the branch's `diff-size-report` totals in one line (lines by category, prose share), and a
  Follow-ups section listing should-fixes left open at the cap; the verifier's nits the coordinator
  files as follow-up issues are hacer's owed.
  **Then stop:** the round closes green and a verifier PASS stands for the PR's latest fix-wave head
  — a fix wave pushed after a PASS makes it stale, and the coordinator dispatches the verifier again
  on the new head (a fresh verifier after a BLOCK; the coordinator's own verdict only for a `risk:0`
  docs-only PR); merge-on-green's own rebase when `main` moved changes nothing the PR wrote and does
  not stale the PASS; after that, merge on green with `node scripts/merge-on-green.mjs <pr>`
  (Gate 4).
- **Prune the worktree** once its PR is merged or closed:
  `git worktree remove ../hacer-wt-<topic> && git worktree prune`.

## Standing rules — all phases, all tiers

> **GATE 4 — the merge, the release, and anything a person reads.** Merging to
> `main` (or `beta`/`alpha`) cuts a semantic-release version and deploys Pages. A
> merge on green through `node scripts/merge-on-green.mjs` after the round closed green and the
> verifier's PASS on the latest head needs no per-merge go (ADR-0013); any other merge needs an
> explicit go for
> that specific merge, every time. So does any message a human reads, and anything
> destructive (a hard reset, deleting major files, rewriting published history
> other than squashing this run's own branch before its PR is opened). A prior go
> never carries forward.

- **Evidence over claims** (Constitution §1). Never call something done without
  the command and its output. "Should pass" is not evidence.
- **Measure a premise before agreeing with it** (Mezi 2026-09-28: "if I assumed
  wrong, don't take my words for it … challenge them"). A claim from Mezi, a
  reviewer or an agent about what is broken or what is costing time is checked
  against the transcript, the code or the data before the session acts on it,
  and the reply says what was measured. A premise the measurement contradicts
  is said so, with the numbers, before any work builds on it.
- **Reuse a harness before building one.** Before building a local stack, a
  fixture seeder or a probe kit, check `scripts/` (`REPO_MAP.md` lists what is
  there) and extend what is there. A new one is built in `scripts/`,
  parameterised — paths and labels as arguments or env vars, never hardcoded —
  in its neighbours' shape (a thin `<name>.mjs` over a tested
  `<name>.logic.mjs`), with its runtime output kept out of the working tree.
- **No absolute machine paths in docs** (AGENTS.md Step 2b) — repo-relative
  paths, `../web-ide/…` for siblings, `<!-- allow-abs-path -->` for a deliberate
  exception. `pnpm run lint:docs` is the gate.
- **Build for the current phase**, and leave the seam open for the next
  (Constitution §1, ADR-0003). YAGNI still holds: don't build unused features, do
  refuse shortcuts that foreclose growth.
- **Strict TypeScript, no `any`, no `@ts-ignore`; one component per file; no
  manual memoisation; Zustand only through `circuitActions`.** These are
  Constitution §2 — a reviewer rejects on them, so don't ship them.
- **Findings get documented as they're hit** — an ADR for a decision, the living
  doc for behaviour, the ticket for scope; never the conversation alone.
- **Descriptive names over short ones.** A bare generic word as a whole name
  (`data`, `result`, `item`, `handle`) is a red flag: name the domain concept —
  gate, pin, wire, junction, bus.
- **Comments: none by default** (Mezi 2026-10-01; the dispatch guard's order 8 is the canonical text and reaches every
  agent that writes code). Self-explanatory code gets no comment. One is written only for a non-obvious why, at most
  two lines; longer reasoning goes into a committed document the comment names. No history or provenance — a past
  bug's lesson stays as the present constraint, and the story goes in the commit message — and nothing not committed
  in the repo is cited. Docstrings (JSDoc): none on a non-exported function, or one line; none on a test unless its
  setup is unusual; an exported function gets none, or one summary line plus what a caller needs, never more than
  three. Tests never assert the wording of comments, docstrings or READMEs. No ALL-CAPS emphasis, no multi-paragraph
  prose.
- **The size check** (Mezi 2026-10-01). Every milestone review and whole-branch review reports, under its own
  heading and from the `diff-size-report <base> <head>` output in its brief's Measured facts: is the size justified by
  the behaviour shipped (the behaviours, and the production lines each needs); what could be removed or simplified
  without losing quality or robustness (each cut with file:line and a line estimate); above 400 changed lines or 20
  files in a category, whether it splits into separately reviewable changes; at a test:prod ratio above 2:1, the
  properties proven more than once, citing pass 4's duplication findings by id rather than raising them again;
  after the diff has grown more than 50% since the first review, a consolidation
  pass. Prose above 25% of added production lines or 15% of added test lines, in a category with at least 200 added
  lines, is a should-fix "justify or cut"; a prompt may override the defaults with a reason (hacer's tree
  measures 15–17% production prose and 8% in tests, 2026-10-01). When `diff-size-report` is absent, report
  `git diff --numstat` by category and mark the prose share owed. A reviewer that proposes no cut says what it compared.

## Staffing table (Full tier: produced in Phase 1, kept current)

| # | Subtask | Lane | Depends on | Writes | Wave |
|---|---|---|---|---|---|

Lanes: Coordinator (main thread — judgment, architecture, phase and seam
decisions, never delegated); five seats, each dispatched by its `subagent_type`
in place of `general-purpose`, a repo skill's template included —
`prompt-reviewer`, `researcher` (research and code-facts lanes before Gate 1),
`implementer`, `reviewer`, `data-lane`; Explore (read-only search fan-out).
Independent dispatches go out in one message so they run concurrently; same wave
means dispatched together. Every inter-stage artifact — spec, plan, brief,
report, diff — travels as a FILE PATH, never pasted text.
Effort comes from the seat definitions — max for `prompt-reviewer` and
`researcher`, xhigh for `implementer`, `reviewer` and `data-lane`. The
coordinator's own drafting and planning run at the session effort: the sizing
message reports it (`$CLAUDE_EFFORT` in the Bash tool), and the owner sets
`/effort max` for Phase 1 when they want it. If a seat type does not resolve (a
cloud session has no user-level agents), dispatch `general-purpose` with
`model: opus` and ledger the effort shortfall once.

**A seat or general-purpose brief, in every tier, is written from
`~/.claude/hooks/agent-brief-template.md`** — reviewers' briefs included — with
its slots in order: Goal; Read (anchors: `file:line`, function and test names);
Writes (exact files, or `none — read-only`); Measured facts; Parallel with (the
sibling agents running now, or `none — <reason>`); Tests (exact commands,
narrowest first); Report (its shape, and where to write it). A slot with nothing
to say reads `none — <reason>`. Lanes may share one brief file, named by path in
each prompt; the hook counts a referenced file's slots only when its name
contains `brief` (`lanes-brief.md`), and naming the template fills none. <!-- allow-missing-path -->
hacer's own agents — `hacer-builder`, `hacer-verifier`, `hacer-fidelity`,
`hacer-product` — keep their briefs in `docs/harness/*-brief.md`. The dispatch
hook (`~/.claude/hooks/dispatch-guard.sh`) holds this at the moment of
dispatch: in this workspace a `general-purpose`, `claude` or untyped dispatch, or
one of the five seats, missing a slot is bounced, naming the missing slots, once
per description (it re-arms after a complete brief passes); re-dispatching with the
same description proceeds as-is, and hacer's own agents are never bounced. It also
appends standing orders to every dispatch, theirs included, and read-only
agent types (Explore, Plan, claude-code-guide) get orders 2, 6 and 7 only. The
hook's text is canonical, and a brief must not contradict it. The scope order
reads: "the brief's measured facts are given and its Read anchors are where to
start — do not re-derive the facts or survey the repository. Read what the
work itself needs: the code you change and what calls it, or, as a reviewer
or a search, wherever a finding leads. If a fact the brief should have given
you is missing, measure it once and say so in the report." The tests order
says "Run a whole suite only when the brief's Tests slot names it, once", so
**name the suite there whenever an implementer must run it before
committing**; without a Tests slot, as in hacer's own agents' briefs, "the
checks your own instructions require still run as they say". Order 8 is the comment
rule: a brief never restates it and never asks an agent to match the surrounding
comment density. The template's Report slot asks every lane for its diff's
`diff-size-report` output.

**Every brief carries a measured-facts table**, not prose about state: one row
per fact the agent will lean on — the value, the exact command that produced it,
and when. Those rows are GIVEN: the agent re-runs the command when it doubts one
and otherwise does not rediscover it; only the agent's own new claims must be
measured. Never write "treat as verified" and "prove every load-bearing claim" in
the same brief — an agent facing both re-derives everything. Reviewers get the
same table: fresh eyes means no inherited conclusions, not no inherited facts.
Tell every subagent: flag what you cannot verify as an open question, never fill
the gap with a plausible answer.
