# Process reviews

A fresh-context review of the autonomous flow, at least every two weeks. It judges how the platform
moves forward without the owner, and reports:

- flaws and improvements;
- tools, judged against best practice;
- new projects;
- changes to project priority.

Every cycle lives here in one layout, so cycles can be compared. The owner, 2026-09-27: "i don't want
non-uniform sacttered review docs, especially given this will happen every two weeks at least".

## A cycle

| Step | Who | Writes |
|---|---|---|
| 1. Issue the brief | the coordinator, on the `process review due:` line that `node scripts/backlog.mjs ready` prints | `<cycle>/BRIEF.md`: this cycle's measured evidence, the runs since the last cycle, and the coordinator's hypotheses in both directions. It is issued over the standing brief, `docs/harness/process-review-brief.md`. |
| 2. Review | one fresh-context session per reviewer, which the coordinator starts with the launch line in `docs/harness/process-review-brief.md` §7; the default is two reviewers on Opus. Never through `multi-review`, whose reviewers have no `gh` and no write path. The owner may pick other models or tools, or start a reviewer himself | one file each, `<cycle>/reviews/<n>.md`, in the standing brief's report format. Raw output goes in `<cycle>/evidence/<n>-<topic>.md`. |
| 3. Consolidate | the coordinator | `<cycle>/SYNTHESIS.md`: every finding once, deduplicated across reviews, with its validity, the decision, and the issue, PR or ruling that carries it. Decisions for the judge are filed as `JDG` entries in `docs/harness/judge-inbox.md`, and the table names each one. |
| 4. Follow through | the loop | the issues and rulings SYNTHESIS.md names. The next cycle's brief starts from what landed. |

## Layout

```
docs/harness/reviews/
  README.md             this page
  <YYYY-MM-DD>/         one directory per cycle, named for the day its brief was issued
    README.md           the cycle's index: the brief, each review, status
    BRIEF.md            the brief as issued
    reviews/<n>.md      one file per review, numbered in the order the reviews arrived
    evidence/           brief-* for the brief's measurements, <n>-* for review n
    SYNTHESIS.md        the consolidated findings
```

## Rules

- **A review never edits another review or the brief.** A correction goes in `<date>/SYNTHESIS.md`.
- **Reviews are numbered, not named by model.** The findings are judged, not their authors. A review
  may say what it ran on.
- **A review files no issues and changes no process.** The coordinator triages in `<date>/SYNTHESIS.md`,
  files what survives, and files each decision for the judge as a `JDG` entry in `docs/harness/judge-inbox.md`.
- **Numbers are measured or marked inferred,** and every review checks at least five of its brief's
  claims against their sources.

## Cycles

| Cycle | Reviews | Status |
|---|---|---|
| [2026-09-26](2026-09-26/README.md) | 3 | followed through 2026-09-27: S1–S20 carried by merged PRs; see `docs/harness/sessions/2026-09-27.md` §3 |
| [2026-10-22](2026-10-22/README.md) | 2 | synthesised 2026-10-22; follow-through in progress |
| [2026-12-22](2026-12-22/README.md) | 2 | synthesised 2026-12-22; follow-through in progress |
