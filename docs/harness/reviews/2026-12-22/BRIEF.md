# Process review brief — cycle 2026-12-22

Issued over the standing brief, `docs/harness/process-review-brief.md`, which has the questions (§3), the method
(§4), the constraints (§5) and the report's shape (§6). This page has what changes each cycle. **The coordinator whose
process is under review wrote it**, so every framing here is a claim to test, including what it says works.

Measured 2026-12-22 between 17:05Z and 17:40Z at `origin/main` `6eef2e35`. The GitHub numbers re-measure with
`node docs/harness/reviews/2026-12-22/evidence/brief-measure-flow.mjs` (output: `evidence/brief-measurements.txt`,
about 20 s). Every other number names its source. *Inferred* marks what was not measured.

## 1. Since the last cycle

`docs/harness/reviews/2026-10-22/SYNTHESIS.md` ends with what this cycle checks:

| Asked | Where it stands |
|---|---|
| A `shape due:` line leads to a shaped plan slice, and N.4–N.6 merge | The line landed 2026-12-05 (#949, PR #1112) and was first used today: #165 became #1123–#1125. N.4 is closed (#379: #952, #1013). N.5 (#380) and N.6 (#381) are open and unshaped |
| The conformance count shows on Mission Control | Yes (#950): 22 of 39 scripts pass, Project 1 at 16 of 16, Project 2 at 6 of 6, Projects 3 to 5 at 0 of 17 (`node scripts/mission-control/collect.mjs --json`, `metrics.conformance`) |
| HRN-019, 021, 023, 024 decided | All four built: #958, #1050, #1057, #1069 |
| Harness against product merges | §2's table |
| The share of merges from a plan slice, inbox inflow against outflow | Not measured by this brief |
| Whether a run began without the owner starting it | No; R903 keeps it so |
| The five owner decisions | Decided by the new judge role (R889) as JDG-001 to JDG-005; the owner overrode JDG-003 (R903: he starts every run) |

## 2. The runs

82 PRs merged from 2026-10-22T08:35Z to 2026-12-22T17:12Z, none by Dependabot. **They fall on 7 of the 62 days.** The
gaps longer than a day are 5.7 days (from 10-24), 36.0 (from 10-30) and 16.3 (from 12-06).

| Window | Runs | Merged | harness | foundation | spine | Weekly meter |
|---|---|---|---|---|---|---|
| 10-22 08:30Z → 10-23 20:06Z | loop-to-80, loop-to-90, loop-to-97 | 21 | 15 | 7 | 0 | 70% → 79%, 84% → 87%, 89% → 93% |
| 10-23 20:06Z → 10-24 00:51Z | loop-to-12 | 17 | 5 | 7 | 6 | 3% → 10% |
| 10-29 18:19Z → 10-30 00:55Z | loop-to-90 | 15 | 8 | 3 | 4 | 51% → 73% |
| 10-24 and 10-30, after a close | the session records of loop-to-12 (#1035) and of the 10-29 run (#1077) | 2 | 2 | 0 | 0 | — |
| 10-30 | skill-text changes, no loop (#1079, #1081) | 2 | 0 | 0 | 0 | — |
| 12-05 15:55Z → 21:20Z | queue | 24 | 16 | 3 | 3 | closed at 4% of an allowed 5% |

A PR can carry two project labels, and one PR (#1119, polish) merged outside these windows. The last run closed without
its record; #1122 adds it.

## 3. The evidence

- **Mix:** by label, harness 46 · foundation 20 · spine 13 · mission-control 3 · bugs 2 · polish 1 · surfaces 1. By files
  touched: tooling 26 · docs only 23 · engine 22 · other 11.
- **The ladder moved:** the spine's sub-issues went from 4 of 16 to 15 of 28, the foundation's from 22 of 33 to 32 of 41
  (`portfolio.projects`). The layer ratchet went 69 → 68. 25 releases, v2.67.0 to v2.72.0.
- **Judgment:** 81 of 82 PRs carry a verifier verdict (#1119 has none); 1 of the 82 was blocked first (#959). #1071, still
  open, was blocked twice for defects its own fix introduced. `merge-on-green` has refused a PR without a trusted PASS since
  #1099.
- **Fidelity:** 10 of the 22 PRs that touch a non-test file under `src/core` or `src/simulation` have a verdict of their own
  before or after merge. By the 10-29 record's reading, most of the other 12 change no evaluation semantics; #1090 does, and
  merged without one after R925 forbade that (ledger L079, #1122).
- **Inboxes:** 89 entries: FID 26 filed, 5 deferred, 1 declined, 6 proposed; HRN 28 filed, 1 declined, 4 proposed; PRD 2 filed,
  1 deferred; JDG 12 filed, 2 declined, 1 decided (`node scripts/inbox.mjs list --json`).
- **Backlog:** 115 issues opened and 144 closed; 123 open, 26 `agent-ready`. Before today's shaping, `ready` had 6 pickable
  tasks, all inbox reviews, and 79 issues read `unshaped`.
- **Cost:** 19,769,325 subagent tokens over 112 agents for 50 merged PRs in the five October runs, 395,387 each (the records'
  `Subagent tokens:` lines). The December run kept no count.
- **Size of the process:** 5,482 lines in `docs/harness/*.md`, 550 numbered rulings, 83 ledger rows once #1122 lands.
- **Waiting on the owner:** #993 (since 10-22), #870 (since 10-21), #677 (since 10-02).

**Not measured:** the coordinator's own tokens, the owner's minutes, escaped defects, and whether anyone reads the records.

## 4. The coordinator's hypotheses — read after your own first pass

**Believed to work**

1. **The gates now hold without memory:** a verdict is required by code (#1099), a claim is an exclusive ref, and the briefs'
   invariants are pinned by tests. *Against:* the fidelity gate is still held by memory, and it failed once (L079).
2. **Shaping on demand works.** One read-only shaper turned a stalled spine issue into three slices in eight minutes and
   248k tokens. *Against:* one use, and none of the slices is built yet.
3. **Project 2 shows the loop can climb the ladder** once a gate is lifted (JDG-004). *Against:* it took a decision made for the
   owner to lift it, and Project 3 waits behind #207, #177 and the one-engine work.

**Suspected weak**

4. **The loop feeds itself.** 46 of 82 merges are harness, 16 of 24 in the last run. *Against:* most were approved entries
   queued for weeks, and no harness build is pickable now.
5. **The close is the weakest step.** The December run left no record, no token count and 22 claims held on closed issues
   (L080), and nothing noticed for 17 days. *Against:* once.
6. **The process is larger than one context can hold.** An orient reads the README, `ha-next`, three briefs, the portfolio, a
   record and the rulings before the first pick. *Inferred:* rules get missed because of it. *Against:* no miss has been traced
   to length.
7. **The review briefs name seats the owner no longer allows.** `inbox-panel-brief.md` asks for Opus and Grok and
   `judge-brief.md` for Fable and Grok, while the owner's later rule is that reviews are Claude seats, with other models only
   when he names them. Six inbox reviews waited on Grok's availability on 12-05.
8. **Idle time dominates throughput.** Merges on 7 of 62 days. The owner chose this (R903), so the question is what the loop should
   leave ready for each start, not whether it should start itself.

## 5. Claims to check

Check at least five.

| # | Claim | Source |
|---|---|---|
| C1 | 82 PRs merged in the window, on 7 distinct days | `brief-measurements.txt`; `gh pr list --state merged` |
| C2 | Project 2 passes 6 of 6 and Projects 3 to 5 pass 0 of 17 | `collect.mjs --json`, `metrics.conformance` |
| C3 | #1090 changed grading and has no fidelity verdict | the PR's comments and diff |
| C4 | `merge-on-green` exits 5 without a trusted PASS | `scripts/merge-on-green.mjs`; #1099 |
| C5 | N.5 and N.6 are open and unshaped | #380, #381; `backlog.mjs ready` |
| C6 | 22 closed issues still hold a claim ref | `git ls-remote origin 'refs/heads/claim/*'` |
| C7 | No shipped surface can grade a chip built from a user's chip | #1123's *Measured* table |
| C8 | The `pr-hygiene` job installs no dependencies, so R928's direction for #1047 cannot run there | `.github/workflows/pr-hygiene.yml` |

## 6. For this cycle

- **Trace:** #1071 (two BLOCKs, still open); #1090 and #1102 (the same engine, one without and one with a fidelity review);
  JDG-004 → #984 → #1027 → #1028 (a judge decision to a passing Project 2); two at random. The whole run: 2026-12-05.
- **Your PR's budget:** a cycle's `evidence/` is outside the 400 reviewable lines (#951).
- **No test suite on the owner's machine.** The owner's rule for this run: tests run on cloud runners. A review needs none.
- **Parallel work:** a retro over 2026-10-29 → 2026-12-22 is writing `docs/harness/harness-inbox.md`.
- **Your ceiling** is in the launch line.
