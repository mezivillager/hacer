# 0013. Backlog in GitHub Issues, project order in `docs/portfolio.md`, one sub-issue per PR

- **Status:** Accepted
- **Date:** 2026-09-18
- **Deciders:** Repo owner (delegated to the agent-readiness run; rulings R10–R12, R21, R36–R43 in
  `docs/research/2026-09-18-agent-readiness/DECISIONS.md`)
- **Phase:** Phase 0.5

## Context
Nothing in the repo answered "what's next" for an agent: 0 open issues, and five files
(`docs/roadmap/implementation.md`, `docs/plans/phase-0.5-tickets-CHECKLIST.md`, `tasks/todo.md`,
`.cursorrules`, `docs/development/observed-bugs.md`) that disagreed. PRs had a median of 850 changed
lines (604 reviewable), one ticket = one PR, with specs and plans making up 30–57% of the largest.
The `main-rules` ruleset could only be merged through by admin bypass, and CI was not a required
check. The research in `docs/research/2026-09-18-agent-readiness/` proposes a work system that
lets an agent answer "what can you do next?", pick it up, and get it merged with little oversight.

## Decision
1. **Tasks live in GitHub Issues.** One epic issue per portfolio row; tasks are its sub-issues;
   dependencies use `blocked-by`. A task is pickable when open, `agent-ready`, not `in-progress`,
   unblocked, and authored by an allowlisted identity. Labels: `project:*`, `agent-ready`,
   `in-progress`, `needs-human`, `risk:0/1/2`, `research`, `bug`, `sev:*`, `bot-filed`,
   `overturned`, `epic`.

   *Amended 2026-10-22 (#893), from the inbox panel's approval of HRN-015 (#833), which settles the
   question R816 left to the owner: triage labels an issue `agent-ready` at `risk:0`/`risk:1`, and at
   `risk:2` in exactly three cases. They are product-role polish with a concrete fix (#269); an issue
   the inbox panel files on approval, at any risk (R844); and a slice of an owner-approved plan, or a
   follow-up from a review of a PR in its series inside its scope, that links that approval, that a
   ruling names and makes `agent-ready`, and that an Opus builder builds and a fresh Opus verifier
   checks, with an ADR-0018 §2 fidelity review when it changes semantics under `src/core/**` or
   `src/simulation/**`. None of the three lifts the `docs/harness/issue-form.md` security boundary, the
   `risk:0`/`risk:1` cap on retro mechanise drafts, or the foundation gate. The wording is the
   queue-up row of `docs/harness/README.md` § *The five sentences it answers*, which `ha-next` carries.*

   *Amended 2026-12-05 (#992), from the judge's decision JDG-007 on #973, recorded as R901: exception 3
   counts a plan approved by the owner, or by the inbox panel or the judge on his behalf (R844, R889),
   and the slice's body links that approval: the owner's own words, or the panel's or the judge's
   decision comment on the `inbox-review` or `judge-review` issue that approved the plan. Exception 2
   also covers an issue the judge files or labels on its decision, at any risk (R889); the #893 wording
   above predates R889 and names only the panel. The other conditions of exception 3 are unchanged.*

   *Amended 2026-12-05 (#955), from the inbox panel's approval of HRN-018 (#928), which answers the owner's
   question of 2026-10-21 (R855): **one picking loop per repository at a time**. A picking loop is a
   coordinator run that picks from `ready`, runs `inbox.mjs queue`, writes rulings and closes with a
   session record. Coordinators hand off in sequence, and the cloud queue's coordinator is not a second
   picker. Claims and blocked-by links do not guard ruling ids, the close record, the agent ceiling,
   `inbox.mjs queue` or the records PR, so a second loop is not safe. The rule and its reasons are in
   `docs/harness/README.md` § *Multiple coordinators and paused claims*.*
2. *Amended 2026-09-18 (#259): the rotation below is superseded by the six-slot cycle `surfaces → harness → spine → aux → surfaces → harness` (`pubdocs` shares the `surfaces` slot, `aux` = `verify → upkeep → bugs`, `core`/`3d` pulled by any bucket, no foundation-first step) plus the hand-in-hand and design-first rules — `docs/portfolio.md` is authoritative.*
   *Amended again 2026-09-21 (#330), while the foundation plan (#318) runs: a `foundation` row, the cycle `foundation → foundation → harness → foundation → spine → aux`, `project:foundation` winning over any other `project:` label, and a gate that holds `risk:2` outside `foundation`/`harness` — `docs/research/2026-09-21-foundation-audit/REPORT.md` §7.*
   **Project order lives in `docs/portfolio.md`** (owner-owned, in git) with the pick rule:
   `sev:critical` first; the `harness` foundation slice strictly first; then 2 spine : 2 enabler :
   1 upkeep, enablers only when a spine task is blocked by them.
3. **One PR = one sub-issue**, inside a budget of 400 reviewable changed lines (warn at 200; tests,
   lockfile, vendored vectors, snapshots and generated files excluded). Plans carry contracts and
   test names, not complete code — AGENTS.md Step 3's "complete code snippet" is amended by this ADR.
   *Amended 2026-09-21 (#326) with two exemptions, both enforced by `scripts/pr-hygiene.logic.mjs`:*
   - *A **deletion-only PR** is outside the budget. The owner: "anything that should be removed
     should be removed, refactor deletion prs can be any size they need to be" — a 400-line ceiling
     would force a removal into arbitrary slices. The check runs on `pull_request_target` and never
     checks out the PR, so all it has is each file's additions and deletions; "deletion-only" is
     therefore a conservative proxy rather than a reading of the diff: the PR deletes more than it
     adds, and its additions are at most **5 lines in any one file, 20 in total, and 5% of what it
     deletes** — the size of the import and re-export fix-ups a removal forces, too small to be
     behaviour. Over any of the three it is not exempt, and the check names the file that spent it.*
   - ***Research evidence appendices*** *(`docs/research/*/evidence/`) are excluded, like snapshots:
     measurements, outside research and review transcripts are evidence a reader consults, not prose
     anyone line-reviews. Every other file under `docs/research/` still counts, the report included.*

   *The linked-issue rule is unchanged by both; the `size-override` label still exists for the rest.*
4. **The ruleset binds everyone.** `main-rules`: 0 approvals, required status check `ci` (strict),
   rebase-only linear history, **no bypass actors**. The `update`, `required_deployments` and
   `code_scanning` rules were dropped (none could be satisfied by a PR branch).
   `delete_branch_on_merge` and `allow_auto_merge` are on. Merges are permitted for agents when the
   definition of done and CI are green (owner grant, 2026-09-18).
   *Amended 2026-12-05 (#958), from the inbox panel's approval of HRN-019 (#929): under rebase-only
   history every commit of a PR lands on `main`, red commits included, so a PR cannot land as one
   commit. A test-only PR's red is a fault in the test files, or a production change that is never
   committed, and it merges through `merge-on-green` with as many commits as it has. R604 rewrote #444
   into one commit and R859 re-opened #837 as #841 after GitHub refused the squash; neither is needed
   again.*
5. **The process is itself a project** (`harness` row): its docs, skills, checks and ledger are
   changed by PRs like anything else.

## Consequences
- `tasks/todo.md`, the P05 checklist and `implementation.md`'s status become historical pointers
  (issue H4 / #148); AGENTS.md Step 1.0 will point at issues.
- Release and deploy stay on `push: main` (a merge still releases and deploys); revisit if release
  noise becomes a problem.
- Labels are conventions while agents act under the owner's GitHub identity; a separate bot
  identity (harness epic) turns them into controls.
- `RELEASE_TOKEN` remains a repo-level secret until the owner moves it into a `main`-restricted
  environment (#162).
- Rejected: Beads / Backlog.md / more in-repo ticket files (state edited inside branches goes stale
  across worktrees and inflates PRs); Stryker or E2E on the PR path (ADR-0011/0012 stand).

## Affected living docs
`docs/portfolio.md` (new) · `AGENTS.md` (Step 1.0, Step 3 — reconciled by #148 / #154) ·
`docs/plans/phase-0.5-tickets-CHECKLIST.md`, `tasks/todo.md` (historical headers — #148) ·
`docs/decisions/README.md` (index updated here).

## Links
- `docs/research/2026-09-18-agent-readiness/{REPORT,WORK-SYSTEM,DECISIONS}.md`
- Epics #138–#147 · [[0002]] worktree conventions · [[0011]] · [[0012]]
