# Rulings — 2026-12-05 hacer-queue

The coordinator run of 2026-12-05 over the ready queue, bounded by the owner at 5% weekly usage. It closed without
filing its rulings; the three that bind later work are recorded here on 2026-12-22 from the run's own file.

## R929 — `pr-hygiene` stays on `pull_request_target`, and GitHub's default block on that event is lifted by an Actions policy scoped to that one workflow
Builds on: none
The owner, 2026-12-05, who confirmed the policy himself; #1091. GitHub blocks `pull_request_target` by default on a
public repository with no Actions event policy, so the required check could not start and nothing could merge. Moving
the workflow to `pull_request` would let a PR edit its own guard, and dropping the required check would remove it.
Cost if wrong: the policy covers one workflow file and can be deleted from the page that made it.

## R930 — a revision of a red test after its commit is accepted when it fails on its own, is stricter or corrects a wrong expectation, and the PR says so
Builds on: none
Coordinator, 2026-12-05, on #1107 (`c49d3b4d`) and #1105 (`623687ef`). `implementer-brief.md` says test files do not
change after red. Both revisions were disclosed, and each verifier accepted the test and left the breach to the
coordinator.
Cost if wrong: a precedent for revising reds; the two cases are the only ones.

## R931 — a verified PR rebased onto a moved `main` without a conflict keeps its verdict when the reviewed diff is unchanged and CI is green on the new head
Builds on: none
Coordinator, 2026-12-05, on #1094, rebased after #1088 changed the same file in another function. The full suite ran
in CI on the new tree.
Cost if wrong: an interaction between two PRs that each passed alone gets past review; CI's full suite is the guard.
