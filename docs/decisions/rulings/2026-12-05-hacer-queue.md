# Rulings — 2026-12-05 hacer-queue

The coordinator run of 2026-12-05 over the ready queue, bounded by the owner at 5% weekly usage. It closed without
filing its rulings; the three that bind later work are recorded here on 2026-12-22 from the run's own file.

## R929 — `pr-hygiene` stays on `pull_request_target`; GitHub's default block on that event is lifted by an Actions policy scoped to that one workflow
Builds on: none
Coordinator, 2026-12-05, on keeping the trigger; the owner asked for the fix and confirmed the policy himself (#1091).
GitHub blocks `pull_request_target` by default on a public repository with no Actions event policy, so the required check
could not start and nothing could merge. Moving the workflow to `pull_request` would let a PR edit its own guard, and
dropping the required check would remove it.
Cost if wrong: the policy covers one workflow file and can be deleted from the page that made it.

## R930 — #1107's revision of its red test after the red commit is accepted
Builds on: none
Coordinator, 2026-12-05. `implementer-brief.md` says test files do not change after red. `c49d3b4d` revised #1107's test: it
fails on its own, corrects a wrong expectation and is stricter, and the PR says so. The verifier accepted the test and
left the breach to the coordinator. #1105 changed a fixture after red as well (`623687ef`), which its verifier settled
itself as a correction. This decides one case and sets no rule; the retro of 2026-12-22 proposes one.
Cost if wrong: a precedent for revising reds.

## R931 — #1094 keeps its verdict after its rebase onto #1088
Builds on: none
Coordinator, 2026-12-05. Both PRs change the body of `fromLegacyCircuit` in separate hunks. The rebase had no conflict,
#1094's own diff did not change, and the full suite passed in CI on the new head (`9d84bf81`). This decides one case.
Cost if wrong: an interaction between the two changes got past review, with CI's full suite as the only guard.
