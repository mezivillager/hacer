# HA Prompt It — Phases 1 and 2

Part of [SKILL.md](SKILL.md), whose gates, sizing, standing rules and seats hold here too. It stands apart because only the first
60,000 characters of a skill come back after a compaction.

## Phase 1 — The spec. Do not write code.

1. **Ticket freshness first** (AGENTS.md Step 1.0), read-only, before designing:
   when the work comes from `docs/plans/phase-0.5-tickets/*`, validate its claims
   — APIs, paths, dependencies, "files to create" — against current code. Trust
   the code over the ticket. Carry the stale points into the design and reconcile
   the ticket *in the worktree* later (revise in place, merge or split, never
   renumber, keep `docs/plans/phase-0.5-tickets-CHECKLIST.md` in sync).
2. **Ask the questions whose wrong answers waste the most work**, and wait.
3. **Name what already exists to reuse** — `REPO_MAP.md` and
   `HACER_LLM_GUIDE.md` first; reuse by default and justify any duplicate.
4. **Surface the real forks** as a decision table with a recommendation per row.
   Where the expedient and the extensible option diverge, say so and prefer
   extensible — that is Constitution §1, Design for Longevity, and ADR-0003.
5. **Step-zero checks:** when a cheap read-only probe settles an assumption (a
   store selector's shape, an existing test's behaviour, a render count), run it
   now and put the numbers in the spec.
6. **Phase discipline:** state which phase the work belongs to. If it only makes
   sense in 0.6+, say so and propose the 0.5-shaped slice instead.

**Full tier only: also produce the staffing table** (format at the bottom of
[SKILL.md](SKILL.md)) at the end of Phase 1, with `Depends on`, `Writes` and `Wave` filled
in — it is what makes the parallel schedule reviewable before a single agent is
dispatched. Light and Standard have none.

The spec's shape:

```markdown
# <Task title>

## Goal
<the outcome in one or two sentences, in Mezi's terms>

## The contract
<the binding decisions: APIs, store shape, component boundaries, phase scope —
every later ruling resolves against this section>

## Context
<what exists today, cited as file paths and the measured numbers from step-zero>

## Out of scope
<what this deliberately does not do, and which phase it belongs to instead>

## Success criteria
<observable, command-provable statements — never "works correctly">

## Open questions
<each with the default it will proceed on if nobody answers>
```

**Fresh-eyes spec review.** Before Gate 1, dispatch a reviewer with NO prior
context (`subagent_type: prompt-reviewer`) that reads only the spec and the code
it cites: does the contract match the code as it stands, is anything named that
does not exist, does it build for the current phase, and is any success
criterion unprovable? Fold its must-fixes before presenting. When the spec
changes semantics under `src/core/**` or `src/simulation/**`, or shapes an epic
or ADR in `spine`, `surfaces` or `horizon`, the same review includes the
fidelity check (`docs/harness/fidelity-brief.md`, ADR-0018): the contract is
checked against the oracle vectors and the book, not only against the code. Its
proposals go to `docs/harness/fidelity-inbox.md`; they are never applied here.

**A contract revision after Gate 1 gets a delta review, not a second full
review** (Mezi 2026-09-28; measured that day: two full fresh-eyes re-reviews
after stakeholder changes, 21 minutes each). Dispatch a fresh reviewer
(`subagent_type: prompt-reviewer`) that attacks only the change: it receives
the changed items, their success criteria, the code they touch and the
previous review's findings, plus the full current contract read-only, to catch
knock-on effects on the items that did not change. When the changed items meet the fidelity
condition above, the delta review carries the fidelity check for them. A fix-diff delta review
carries the fidelity check the same way when the fix meets the condition; its verdicts go inside the
report and the coordinator queues the proposals. A full fresh-eyes re-review runs instead when the
revision changes the goal or more than a third of the contract's items. The initial fresh-eyes
review is unchanged; a fix round ends with the coordinator's delta-read and a fix-diff delta review
(Phase 3, fix rounds).

**The spec is the prompt.** Save it as `docs/specs/YYYY-MM-DD-<topic>.md` — one
artifact, not two. Its contract section is the authority every later ruling
resolves against.

**Bind the session's topic file in the same step.** The day's session record,
`docs/harness/sessions/YYYY-MM-DD.md`, is already this repo's committed memory of <!-- allow-missing-path -->
a session; bind it: `topic-bind docs/harness/sessions/YYYY-MM-DD.md --label
<topic>` (or `topic-bind --new …` for a new day, then reshape it to the session
record's sections). Keep one `## Current state` block at its head — rewritten in
place as the run moves, never a second one appended, with the next action,
in-flight work and the paths to spec, plan and PR — and append the owner's
rulings and what happened below it. The topic hooks
(`~/.claude/hooks/topic-*.sh`) nudge, gate and re-orient from that file: a turn
that does work without touching it is blocked once, and after every compaction
the whole file is pushed back to the session. The spec is never the binding — approved at
Gate 1, then mostly static. **If `topic-bind --show` reports a live binding**
(an autonomous run bound its `state.md` at arm time), keep it and link the <!-- allow-missing-path -->
session record from the bound file's Paths instead of re-binding. A binding it reports as `complete`
belongs to a finished run: bind the day's session record instead. A later day's session record
continues the fix-round count from the previous day's record for the same PR.

## Phase 2 — The plan.

Use the repo's `planning` skill, with these amendments:

- **Spec header:** point `Spec:` at the approved `docs/specs/` path.
- **Atomic tasks:** 2–5 minutes each, with exact file path, complete code, and the
  verification command that proves it (AGENTS.md Step 3).
- **Declare milestones**, and **hoist the reds**: each milestone opens with one
  task that writes and commits every failing test for it; later tasks are
  green-only and may not touch test files.
- **Mark each milestone's review** (Standard): `review: yes <trigger>` or `review:
  no` against Phase 3's triggers; the plan review checks the marks.
- **Schedule for parallelism — while chunking, not at dispatch.** Annotate every
  task with `Depends on` and `Writes` (exact files), then lay them out in
  **waves**: wave 1 is everything with no unmet dependency and no file shared
  with another wave-1 task. Record the widest wave per milestone. **If it is 1,
  say why in one line** — sequential is a finding, not a default. Natural wave
  boundaries here: one React component per file makes component work genuinely
  disjoint, and `src/simulation/`, `src/components/`, `e2e/specs/` and `docs/`
  rarely collide. `circuitActions` and the store slices are one shared surface —
  tasks touching them serialize.
- **Save as** `docs/plans/YYYY-MM-DD-<feature>.md`.
- **Names are locked in here** — treat naming as API design. Renaming after a red
  gate costs a review round; naming well in the plan costs nothing. When Mezi
  rules on vocabulary, propagate it to tests, plan, spec, code and docs at once.
- **Plan code follows the comment rule** (Standing rules): the verbatim implementation and
  test code in plan tasks carries no comment the rule would not allow.
- **Plan and code never diverge.** Whenever a later ruling changes what ships,
  sync the plan in the same turn — a stale plan is worse than no plan, because
  the next agent believes it.

Run the planning skill's self-review yourself (spec coverage, placeholder scan, type
consistency), checking every cited selector, fixture and store shape against the
tree as you go. Then dispatch **the plan review** (Standard and Full):
`subagent_type: prompt-reviewer` with no prior context, its brief's Goal saying
plainly that it reviews a plan, handed the plan's path, the spec's path and the
paths the plan cites — read-only, runs no test and no project code, builds nothing
(the *executable* plan review was cut on 2026-09-22 at 45–106 minutes per run), and
runs to completion like the spec review. It checks the plan against the contract:
every success criterion has a red in a milestone's hoisted contract; milestone
boundaries and their `review:` marks follow Phase 3's triggers; the shared fixtures,
helpers and interfaces a later milestone builds on are built first and named; names
follow the naming rule; waves' `Writes` sets are disjoint; the verbatim test code
tests what the plan builds and places each red as *where a test goes* says.
Findings return MUST-FIX / SHOULD-FIX / NIT and are
ruled like the spec review's, in the ledger.

**The plan is not a gate.** Present its path and the review verdict in one line and
proceed — Gate 2 is where Mezi sees what the plan produced.
