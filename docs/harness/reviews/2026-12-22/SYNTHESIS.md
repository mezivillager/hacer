# Synthesis — cycle 2026-12-22

The coordinator's consolidation of the two reviews of `BRIEF.md`: `reviews/1.md` and `reviews/2.md`, both
2026-12-22, at `origin/main` `6eef2e35`. The brief writer is the coordinator, and several findings are about their own work.

Every finding appears once. **Raised by** names each review and its finding id (1·F5 is review 1's F5). Where the
reviews rate a finding differently, **Severity** keeps the higher. **Valid** means measured by a review and kept.
**Decision, carried by** names what does the work; *judge* means an entry in `docs/harness/judge-inbox.md`, and until it
is decided nothing changes.

## Where the two agree

- **Busy, and not advancing the plan.** The last plan slice merged on 2026-10-23 (#1028). 47 PRs have merged since, and
  none is a slice of the foundation or spine plan. Conformance stands at 22 of 39.
- **The cause is choice of work, not hours.** The December run was active for about five hours and merged 24 PRs.
- **Keep:** the fresh verifier that can block, the vendored vectors and their pass count, the differential job,
  measured issue bodies, the judge, and runs the owner starts.
- **Adopt no new tool.** Each gap is a small change to a script the repository already has.

Where they differ:

- **Clock work.** Review 2 wants Project 3 opened headless next; review 1 wants N.5 and the user-part route first.
- **#263**, the public HDL page. Review 1 pulls it forward; review 2 would write a page for `hacer_hdl` with #1125.

## Findings

| Id | Finding | Raised by | Severity | Valid | Decision, carried by |
|---|---|---|---|---|---|
| S1 | `shape due:` names the lowest issue number, so for foundation it names #151 (a tamper flag) and never #380 (N.5) or #382 (N.7), both unblocked when the reviews ran. It is silent whenever a row has one pickable follow-up. Last cycle's S1 is answered for the spine only | 1·F1, 2·F2 | high | valid: measured by both; `shapeDueLines` in `scripts/backlog.logic.mjs` | judge: JDG-018 |
| S2 | Follow-ups restart at "depth 1" on every PR, so chains do not end: five generations from #1013 to #1098. Two chains harden `src/core/spec` and `src/core/layout`, which no app, CLI or MCP code calls | 1·F2, 2·F1 | high | valid: measured by both. The case against stands for the grading chain, which found #1058 | judge: JDG-018 |
| S3 | Fidelity review happens after the merge. Of 22 engine PRs, 1 had its verdict before (#1102, by 31 seconds), 9 after and 12 never. Two of the nine came back mixed on PRs a verifier had passed | 1·F3, 2·F3 | high | valid: measured. Of the 12, ten touch only spec or layout, #1106 is a refactor and #1090 is the miss | judge: JDG-019. #1090's review came on 2026-12-22, seventeen days late: mixed, and it found a live false pass (#620) |
| S4 | The inbox panel and the judge both require a Grok seat (the judge a Fable seat too), so an absent model stops every decision. Ten entries were waiting, the oldest from 2026-10-22 | 1·F4, 2·F8 | high | valid: read in both briefs | done: the owner said yes on 2026-12-22 (R932) |
| S5 | Dormant mode counts the process's own documents. `ready` printed it at six open agent PRs: three of this cycle's documents, #1128, and the two parked ones (S6). Leaving documents out would have left three. #1123, the one pickable product task, was started past the cap | 1·F6, 2·F5 | medium | valid. The coordinator started #1123 without reading the banner | judge: JDG-020 |
| S6 | Two PRs are parked with claims held: #514 since 2026-09-25 and #1071 since 2026-10-30. Nothing says when to give up | 1·F6, 2·F7 | medium | valid, and since repeated: #1128, the third attempt at #1047, was blocked the same day for a defect it introduced | decided by the judge on 2026-12-22 (JDG-017): #1047, #1071 and #1128 are closed, and #1138, once built, makes a hidden assertion a stop for the verifier. #514: JDG-020 |
| S7 | Closing a run rests on one agent remembering. 22 closed issues hold a claim, and the December record came 17 days late | 1·F9, 2·F6 | medium | valid. The run's own notes said the record was missing, so it was known and skipped | HRN-036 (claims). The late record is not carried: it was known and skipped, so a reminder would not have helped |
| S8 | A required check was dead for about 42 hours, and only a merge attempt showed it | 1·F7 | medium | valid: measured | HRN-035 |
| S9 | Project 3's listed blockers (#193, #378) are closed and nothing says so; #207's parser half can go first and reads `unshaped` | 2·F4 | medium | valid: read | no change. The owner deferred the clock contract and clocked pins until the surfaces epic (#142) exits (FID-001, FID-002, 2026-09-19). Reopening it is the owner's call |
| S10 | "Project 2 at 6 of 6" counts HACER's own answers. A chip built from the user's own chips is refused by the CLI and the MCP tool | 1·F5 | medium | valid: read by both (C7) | filed: #1123, #1124, #1125 |
| S11 | The PASS gate binds `scripts/merge-on-green.mjs`, not the repository: #1119 merged without a verdict 16 hours after #1099 landed | 1·F8 | medium | valid: measured, one case | no change. A required status needs an owner's ruleset change; raise it at a second case |
| S12 | The CLI and MCP server have no public page, against `docs/portfolio.md` | 2·F9 | medium | valid: read | #263 first, once #1124 lands; the `hacer_hdl` page is written with #1125 |
| S13 | Dependabot PRs have no path into the loop: eight were open, four since 2026-10-22 | 1·F10 | low | valid: measured | six of the eight merged in this run, and #1136 carries the versions of the other two (#998, #1000); a `ready` line is not carried (below) |
| S14 | The brief left out measures the last synthesis asked for | 1·§10, 2·F10 | low | valid | corrected below |

## Corrections to the brief

- **"The gates now hold without memory" (H1)** holds for the verifier inside `merge-on-green` only (S3, S11).
- **"10 of the 22 … before or after merge"** hid that nine came after (S3).
- **"The ladder moved"** rested on sub-issue counts, which follow-ups raise. The pass count has not moved since 2026-10-23.
- **"Nothing noticed" the missing close (H5)** is wrong: the run wrote it down and stopped.
- **Left out:** the plan-slice share the last synthesis asked for, which is 5 of 82 merges and 0 of the last 47; the
  `pr-hygiene` outage; and that the foundation `shape due:` line named #151.
- **H8 (idle time dominates)** does not explain the stall.

C1 to C8 held. C4 and C7 were read in the code, not run.

## Not carried

| Proposal | Raised by | Why |
|---|---|---|
| An agent bench: an AI agent builds chips through MCP, graded on the vectors | 2·§8 | It needs #1125. One task under `surfaces` can be shaped then |
| A `ready` line for waiting Dependabot PRs | 1·F10 | Clearing them at a run's start covers it; the harness has enough lines waiting |
| Relabelling the conformance count on Mission Control | 1·F5 | The user-part scenarios of #1123 will show the difference |

## Owner decisions

One was asked and answered in the run: the inbox panel and the judge use Claude reviewers by default (S4, R932). One stays with the
owner: whether Project 3 starts headless before #142 exits (S9). The default is to wait.

## What the next cycle checks

- N.5 (#380) is merged, and at least half of the merges come from plan slices.
- A chip built from the user's own chips passes in the CLI and the MCP tool.
- Conformance is still at least 22 of 39. More needs Project 3, which waits (S9).
- Every engine PR that needed a fidelity verdict had it before its merge, or ADR-0018 says otherwise.
- If the first two both fail, the process has become the product.
