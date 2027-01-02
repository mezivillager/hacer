# HA Prompt It — Fix rounds

Part of [SKILL.md](SKILL.md), whose gates, sizing, standing rules and seats hold here too. It stands apart because only the first
60,000 characters of a skill come back after a compaction.

- **Fix rounds.** Every fix round ends with the coordinator's delta-read and then fresh eyes on the
  fix diff (2026-10-30; replaces the 2026-09-22 delta-read-only rule). A *round* opens when the
  coordinator rules fix on the findings of one review event — a review seat (milestone, whole-branch
  or cross-stack), a multi-review of parallel reviewers (one event), the PR-level verifier's
  verdict, a PR bot's or a human's comment batch ruled together, a Devin iteration, a fix Mezi asks
  for, or — after a review has read the code — a red CI run, repo gate, browser test or DevTools
  diagnostics run whose fix changes code (one event per failing run; inside a fix wave, part of that
  wave; a formatter's own output excepted). Not a review event: `/simplify` on request, plan-review
  findings, spec-review folds, and a fix-diff delta review (below) — whatever of it is ruled fix
  goes to the
  next wave of the same round. All findings ruled fix in the event go to **one fix wave**; nits ride
  only in a wave already going (a duplication nit is never parked and opens one), and after a round
  closes there is no nit-only wave — remaining nits are ledgered no-change or owed. **Who fixes:**
  the implementer that wrote the code, continued — a seat by `SendMessage` to the agent id the
  ledger recorded at dispatch (stopping an agent under "no parked agents" does not make it gone) —
  with a six-slot fix brief (below) as the message; a fresh dispatch only when it cannot be
  continued: a new coordinator session or no agent id in the ledger. When the green work ran
  in-session (Light without lanes; judgment-heavy work kept in-session in any tier) the coordinator
  is that work's implementer for its fix waves: it makes the fixes and reverts, writes the Report
  with callers, and runs the Tests to files — besides `/simplify` on request, the one case where the
  coordinator makes fixes itself; its suites are among those "no coordinator-run suites" allows. A
  continued seat works in the integration checkout when it is the wave's only writer, in its lane
  worktree rebased on the integration head when the wave runs lanes; lanes within a wave only when
  the round's findings split into disjoint Writes and after one author committed all the round's
  reds in one commit; a fix wave's lanes never trigger the consolidation pass — the delta reviewer
  reads the integrated diff. **The delta-read has three parts:** (A) each finding marked addressed
  or open; (B) the regression read — every hunk mapped to the finding id it serves, an unmapped hunk
  reverted (by the implementer, before Part C) or kept with the reason ledgered, and the
  implementer's caller list read against the diff; (C) `diff-size-report` on the fix diff
  (`--direct <old> <new>` across an amend; `git diff --no-index --numstat` by category for files
  outside git, prose share owed). Then the coordinator writes the round's cumulative diff to
  `<run folder>/fix-round-<r>-wave-<n>.diff` — `git diff <pre-round base> <HEAD after the wave>`
  whether the wave committed or amended, taken before any rebase, fold or squash, the integrated
  diff after the last lane merge; `diff -u <pre-round copy> <file>` for a file outside git, copied
  to `<run folder>/pre-round-<r>/` when the round opened — and dispatches the fix-diff delta
  reviewer (below). A round closes when it converges or exits at the cap or the bound; the
  coordinator ledgers its HEAD. A fix-diff delta review covers only its fix diff and never moves
  trigger (iii)'s head. In hacer `<run folder>` is `${TMPDIR:-/tmp}/hacer-review-fix/<branch>/`; the
  ranges, verdicts and finding ids go in the session record; `docs/harness/sessions/` is excluded
  from the fix diff, from Part B and from the delta review
  (`git diff … ':(exclude)docs/harness/sessions/*'`), and ledger lines are committed in their own
  `docs(harness):` commit.
- **A fix brief bounds the diff.** The six slots, as a dispatch or as the continue message. Read:
  the findings by id and the rulings they touch, and the Goal line "fix diff only — minimal diff, no
  refactor or cleanup mixed in". Writes: the files the findings name plus, per finding that needs a
  red, the one test file holding its red→green pair; a file outside that set needs a ruling first —
  a module outside the branch's Writes is Mezi's call or a ledgered PR-body follow-up, a shared
  module for a duplication fix a coordinator ruling. Measured facts: the finding texts and the
  delta-read's Part A/B results so far. Parallel with: nothing else on that branch.
  Tests: the narrowest red per finding that needs one — the search of *where a test
  goes* first, then tighten, a row of a named table, a sibling in the named file, or a
  new file, in that order, additive only, never an adapted assertion; the coordinator
  names the table or file when the finding makes it plain,
  the implementer's search otherwise; run failing first, its failing line ledgered before the
  fix hunk — and the full suite once per wave. Report: per finding, the hunk; its closing
  evidence — a red→green pair for a behavioural change, the suite staying green for a
  behaviour-preserving reuse, simplification or efficiency fix or a prose cut (a removal), a
  captured baseline (the exact command and its before/after output) for a prose correction (a
  PR-body claim, CHANGELOG or docs content); the files touched with the finding id that
  justifies each; the step *where a test goes* took, the nearest existing test (`path::name` in
  pytest, `path > describe > name` in JS) and why the earlier steps did not fit — more than one
  new node (a row counts) for one finding said and justified, and each consolidation candidate
  named as a pair; the one-line explanation that goes in the
  PR body, and in the commit message until the squash, never a new comment block; the
  `diff-size-report` output; and the callers of every changed symbol (`command grep -r` or
  `rg -uuu`, never the bare grep shim; gitnexus `impact` only when its index is at the wave's HEAD)
  with what the change does to each.
- **Converge: fresh eyes on every fix wave, over the fix diff only.** Dispatch
  `subagent_type: reviewer` with the six slots — Read: the Goal line "fix-diff delta review: the fix
  diff only, never the branch", the diff file, the findings the wave claims to close, the round's
  full findings list, the previous delta review's findings when there is one, the PR-body text
  whenever the wave touched it, the rulings (a decision the ledger records is reported as a
  decision, never as a defect), and the branch read-only for knock-on effects; Writes: its report,
  `<run folder>/fix-round-<r>-wave-<n>-review.md`, and a progress file beside it; Measured facts:
  base and head, Part C's output, each closed finding's red failing line or baseline, the
  wave's `steps`, the suite's summary line; Parallel with: nothing on that branch; Tests:
  `none — read-only`; Report: seven headings in this order — **Mapping** (every hunk to a
  finding id or unmapped; each claimed finding closed or not), **Callers** (the
  implementer's list verified), then the whole-branch review's
  passes **2 Proof**, **3 Correctness and safety** (including whether a fix claimed as
  behaviour-preserving preserved behaviour), **4 Reuse** (logic the wave wrote twice — across
  its lanes or against the repository — any helper it re-implemented, and a test that
  re-proves a condition an existing test proves or re-creates an arrangement it already
  builds, as the whole-branch pass 4 reads), **8 Comment rule**, **9 Size
  check**; every finding with blocker / should-fix / nit and a cause tag (below). **Bound: 30
  minutes** — a background wait started at dispatch ends when the report file appears or at 1,800 s;
  on expiry the reviewer is stopped and dispatched once more with its Read cut to the diff file, the
  claimed findings and the rulings, that dispatch counting toward the cap (when the third review
  expires the round exits at the bound); a second expiry ledgers the wave "fresh eyes owed" and says
  so at the next gate and, as a follow-up line, in the PR body. **Routing by cause.** A blocker or
  should-fix the fix diff caused — a defect in its hunks, or code or text it made false — goes to
  the next wave of the same round, tagged `fix:<round.wave>`, and so does any never-parked finding,
  whatever caused it: a blocker, a duplication finding at any severity, a should-fix of the comment
  rule or the size check, and so does a blocker or should-fix of this round's event that Part A or the
  Mapping shows not closed. A fix-caused nit and a sibling of the fixed site (tagged `pre-existing`)
  ride that wave when one runs. The rest is parked for the next review that runs — the next
  milestone review (Full, or Standard when a trigger fires), else the whole-branch review — and
  named in its brief; in the whole-branch round and in every round after it (bots, humans, Devin
  iterations, the verifier, a fix Mezi asks for in Phase 4 or later) nothing is parked: each finding
  is fixed in the next wave, ruled no-change with the reason, made a ledgered PR-body follow-up when
  its fix lies outside the branch's Writes (unless Mezi widens them), or sent to a contract revision
  when an altitude change alters contracted behaviour. A delta reviewer that disputes a ledgered
  ruling is re-ruled once, with the reason — a ruling Mezi made goes to Mezi; a rejected dispute
  does not hold the round open. **A round converges** when a delta review returns nothing that goes
  to the next wave by these rules: no fix-caused blocker or should-fix, no never-parked finding, no
  claimed blocker or should-fix left open and, in the whole-branch round and after, no finding ruled
  fix; a
  fix-caused nit, a sibling, or a
  finding parked, ruled no-change, made a follow-up, sent to a contract revision or rejected as a
  dispute does not hold it open. **Cap: three delta reviews per round.** After the third, an open
  should-fix that is not never-parked is ledgered owed and listed in the PR body's Follow-ups; an
  open blocker or never-parked finding stops that PR's outward actions — push, PR update, re-push,
  merge — and its next milestone until Mezi rules, under delegation and under `publish: on-green`
  alike; other queue items continue and it is surfaced at once. **A round closes green** when it
  converged, or exited at the cap or the bound with no open blocker or never-parked finding, the
  owed items named in the PR body and at the next gate. A fix wave is pushed, re-pushed, put in a PR
  update or merged only after its round closed green, and then under the workspace's Gate 4 and
  publish decision. A review event on a merged PR opens no round on it: the fix is a new branch and
  PR (issue first where the workspace requires one), its findings tagged `fix:<pr>#<round.wave>`.
- **The ledger makes the cascade measurable.** Every implementer's agent id (or lane session id) is
  recorded at dispatch. Each round records `round:`, `pre-round base:` and `closed at:` (its HEAD
  and how: converged, cap, bound). Each fix wave records one line with the labelled fields `round`,
  `wave`, `findings`, `commits` (old→new when amended), `size` (Part C), `suite` (which ran; summary
  line), `reds` (each fix red's failing line — the red commit stays), `partA` (addressed / open),
  `partB` (unmapped hunks; the caller list read), `delta` (verdict; wall time), `steps` (per red:
  its finding id, tighten / row / sibling / new file, its nearest existing test, and `candidate`
  when the Report named a consolidation pair). Round numbers
  continue across sessions on the same PR: a later session reads the count from the ledger. **Every
  finding raised after the first fix wave, by any seat, bot or human, carries one cause tag in its
  ruling:** `fix:<round.wave>`, `pre-existing`, `new-scope` or `unknown`; the fix-introduced share
  is count(`fix:*`) / count(tagged). Gate 3 presents the round's delta-review verdicts and wall
  times; a round after the last Gate 3 puts its verdict line in the push or merge report and in the
  PR body. The seat is re-judged after two measured runs — total delta-review minutes per run,
  rounds per run, the fix-introduced share, and whether any delta review returned a blocker — in the
  coordinator's re-judge note, kept outside this repository. The test-placement rule is
  re-judged after two runs with at least 30 fix-wave test nodes in the repository the
  coordinator's re-judge note names, after their PRs merge, by a
  data lane running the saved duplication scan over the wave diffs and commits the ledger
  records — new nodes (functions and rows), the duplicate labels with a permitted sibling
  labelled as such, whether a row was available at the parent, lines — in the coordinator's
  test-placement re-judge note, kept outside this repository.
