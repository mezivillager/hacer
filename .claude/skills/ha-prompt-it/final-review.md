# HA Prompt It — The whole-branch review

Part of [SKILL.md](SKILL.md), whose gates, sizing, standing rules and seats hold here too. It stands apart because only the first
60,000 characters of a skill come back after a compaction.

- **`/simplify` only on request, never as a stage.** The built-in skill's four cleanup agents are
  passes 4 to 7 without the contract, and its session applies their edits itself: no verification
  pass, no test run, no record outside the chat; with no upstream it diffs against `main`, and with
  no `main` against `HEAD~1` alone. When Mezi asks for it, or accepts the coordinator's offer —
  offered at the end of Phase 3 of a Light run whose diff exceeds trigger (iii)'s numbers — run it
  on a clean, committed tree with the run's base as its argument,
  `/simplify origin/<default>...HEAD`, before the whole-branch review, so the fresh eyes see its
  result; the skill documents a PR number, a branch or a path as its target, so check the diff
  command its Phase 0 ran (the session's own tool call) and discard a run that diffed anything
  else. Like the integration run after a lane merge, this is an exception to the coordinator
  running no suite and leaving fixes to the implementer, because the skill applies its edits in
  the session: read its summary against the contract and the rulings; revert every edit that
  touches a ruled item, a test file or a module outside Writes; land what is left as one
  `refactor` commit; at the squash it folds into the commit of the code it simplifies when that is
  one milestone's and stays its own commit otherwise; re-run the milestone suite to a file; and
  ledger its skips and the reverts as rulings.
- **The whole-branch review — one fresh reviewer, nine named passes, one report shape.** Never
  skipped, in any tier; it runs before the definition of done, after `/simplify` when that was
  asked for. Dispatch ONE `subagent_type: reviewer` with a six-slot brief: Read names the contract
  (the spec), the rulings, the plan where the tier has one, the ledger's parked findings
  and deferrals, the fix waves' ledger lines, and in Standard each milestone no reviewer
  saw and the plan review's findings ruled no-change or deferred, with the rulings;
  Measured facts carry base and head, the `diff-size-report <base> <head>` output, every
  red's recorded failing line and step and the result file of the last full suite run
  before dispatch (after `/simplify` when it ran); Writes is the report
  file the brief names, only; Tests is `none — read-only` (the suite runs to a file before the
  review, never inside it). The reviewer reads the rulings before the diff, so a decision the
  ledger records is reported as a decision, never as a defect: that is the one thing a reviewer
  handed only a diff cannot tell from an accident (measured 2026-10-22: the built-in `/simplify`,
  handed a merged branch's diff without its contract, reversed two ruled items with every test
  green). It then takes the passes below in order, over `git diff <base>...HEAD` and the unchanged
  lines around every hunk, and reports under one heading per pass, in this order, so a missing
  heading is a visible gap:

  1. **Contract** — each contract item and success criterion: met at `file:line` and proved by
     which test, or not met; every deviation, and whether a ruling covers it; then the
     declined-to-judge list — design choices outside the contract it chose not to grade, one line
     each, for the coordinator to rule on.
  2. **Proof** — every red's recorded failing line against the test as it stands; tests that
     assert behaviour, not mocks; unchanged neighbouring lines the change made false; what the
     suite's result file shows.
  3. **Correctness and safety** — failure paths and what they log, return or persist (a secret,
     PHI or PII in a log or an output is a blocker); data loss; concurrency; auth; a migration or
     rollback; backward compatibility; and the named risk classes of Phase 3's trigger (ii).
  4. **Reuse** — new code that re-implements what the repository already has (grep the shared and
     utility modules and the files adjacent to the change), naming the existing helper to call
     instead; and logic the branch wrote twice across its lanes. Also a test that re-creates
     an arrangement a reachable fixture, helper or existing test already builds, or re-proves
     a condition an existing test proves for the same function (same given, when and then) —
     naming the row, the tightening or the sibling it should have been: data-only differences
     are a row, a different *then* is a legitimate sibling, an old *then* plus more is
     subsumption, and the new test is trimmed to the new condition while the old test stays.
     A consolidation candidate an implementer's Report or the ledger's `steps` names, or one
     this pass finds, is a duplication finding; its fix, in the next wave, is a
     behaviour-preserving reuse fix — the shared arrangement extracted into a helper beside
     the tests, or the same-shape siblings folded into one table, every input, expected value
     and assertion kept and each folded test's name kept as its row id — proved by the suite
     staying green and limited to tests this branch added; a test on the base is folded only
     under a ruling. Checks, all read-only: the test-pathspec `git diff --numstat` with each
     non-zero-deletion file read hunk by hunk against the freeze's list, the freeze's
     added-line grep, nodes per finding from the fix waves' ledger lines (in this
     brief's Read), the search of *where a test goes* per new test, normalized test-name
     collisions in a file; a clone detector may seed the pass but never is the check.
  5. **Simplification** — redundant or derivable state, copy-paste with slight variation, deep
     nesting, dead code left behind; naming the simpler form that does the same job.
  6. **Efficiency** — redundant computation or repeated I/O, independent operations run
     sequentially, blocking work added to startup or a hot path, a long-lived object built from a
     closure that keeps a large scope alive; naming the cheaper alternative, with the lines
     compared, since this seat runs nothing.
  7. **Altitude** — whether each change fixes the root cause at the right depth: a special case
     layered on shared infrastructure is a sign the fix is not deep enough, so name the general
     change, and name the ruling, if any, that chose the shallower one.
  8. **Comment rule** (Standing rules).
  9. **Size check** (Standing rules).

  Every finding is blocker / should-fix / nit with its `file:line`, its evidence (a measurement
  where one was possible, otherwise the lines compared) and the fix; a pass with no finding says
  what it compared; the report ends with what could not be verified; the final message is the two
  verdicts (contract and quality) and the counts per pass, in at most six lines, the report file
  holding the rest. The coordinator rules on every finding, fix or no-change with the reason,
  ledgered and resurfaced at the next gate, and three dispositions follow from the passes
  themselves: a reuse, simplification or efficiency fix that preserves behaviour carries no red test
  and is proved by the suite staying green; an altitude finding whose general change alters
  behaviour the contract names is a contract revision — the delta review, never a quiet rewrite; a
  finding whose fix lives in a module outside the branch's Writes is a ledgered follow-up for the PR
  body unless Mezi widens Writes for that fix — never fixed silently. Duplication (pass 4's findings
  and pass 5's copy-paste) and the should-fixes of the comment rule and the size check are fixed
  before closing, never parked; a duplication fix that needs a shared module widens Writes, ledgered
  as a ruling. The whole-branch review's fix round runs as every fix round does — the delta-read,
  then the fix-diff delta review — until the round closes (Phase 3, fix rounds); nothing is parked
  here.
