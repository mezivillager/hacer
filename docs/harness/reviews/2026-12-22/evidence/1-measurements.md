# Review 1 — measurements

Taken 2026-12-22 from 17:32Z, `origin/main` `6eef2e35`. PR data is one GraphQL read of the 82 merged PRs of the cycle brief's window
(files, commits, comments), plus the issues they link. The classes below are this review's reading of each issue's footer.

## Origin of the 82 merges

`pipeline` N.4a and N.4b; `guards` foundation plan 1.5 and 1.6; `project2` the two builds; `followups` an issue filed from an earlier PR;
`noIssue` no `Fixes`, `Closes` or `Part of` in the body. "after #1028" is every merge later than 2026-10-23T23:47Z.

```text
all 82 {
  pipeline: 2,
  guards: 3,
  project2: 2,
  followups: 22,
  noIssue: 19,
  other: 34
}
after #1028 47 {
  pipeline: 0,
  guards: 0,
  project2: 0,
  followups: 18,
  noIssue: 6,
  other: 23
}
app-side [ 954, 995, 1030 ]
{ docs: 6086, srcProd: 1121 }
overlap follow-ups & no issue []
```

`docs` counts added lines in `docs/`, `.claude*` and `*.md`; `srcProd` counts them in `src/` without tests, fixtures and snapshots.
Follow-ups: #954 #956 #959 #1025 #1030 #1033 #1038 #1042 #1044 #1048 #1053 #1061 #1068 #1088 #1090 #1093 #1094 #1096 #1098 #1100 #1106 #1115.
#1098 (#1087) and #1106 (#1101) have no "follow-up" footer; their bodies name the PR or issue they come from.

## Fidelity verdict against merge time, engine PRs

```text
#952 merged 2026-10-22T10:08:44Z none
#956 merged 2026-10-22T10:34:53Z fidelity 2026-10-29T22:48:12Z after
#957 merged 2026-10-22T10:59:54Z fidelity 2026-10-29T22:48:14Z after
#959 merged 2026-10-22T14:33:07Z none
#987 merged 2026-10-22T21:59:28Z fidelity 2026-10-29T22:48:17Z after
#1013 merged 2026-10-23T21:05:33Z none
#1016 merged 2026-10-23T21:49:15Z fidelity 2026-10-29T22:48:19Z after
#1019 merged 2026-10-23T22:10:19Z fidelity 2026-10-29T22:48:21Z after
#1025 merged 2026-10-23T22:43:25Z none
#1027 merged 2026-10-23T23:03:50Z fidelity 2026-10-29T22:48:23Z after
#1028 merged 2026-10-23T23:46:50Z fidelity 2026-10-29T22:48:25Z after
#1033 merged 2026-10-24T00:49:50Z none
#1045 merged 2026-10-29T21:14:24Z fidelity 2026-10-29T22:48:27Z after
#1048 merged 2026-10-29T22:05:44Z fidelity 2026-10-29T22:48:29Z after
#1053 merged 2026-10-29T21:59:55Z none
#1061 merged 2026-10-29T23:09:27Z none
#1088 merged 2026-12-05T17:41:11Z none
#1090 merged 2026-12-05T17:47:00Z none
#1094 merged 2026-12-05T18:12:47Z none
#1098 merged 2026-12-05T18:25:50Z none
#1102 merged 2026-12-05T18:54:54Z fidelity 2026-12-05T18:54:23Z before
#1106 merged 2026-12-05T19:20:34Z none
```

## Callers of the spec pipeline

`command grep -rnE "\b(fromLegacyCircuit|parseSpec|printSpec|normalizeSpec|compileSpec)\b" src --include=*.ts --include=*.tsx`, without tests and
without `src/core/spec/`: only `src/core/index.ts` (re-export) and `src/core/chips/evaluateChip.ts` (`compileSpec`).
`layout(` has its definition and no caller. Non-test lines in `src/core/spec` and `src/core/layout`: 1,785; test lines: 4,561.

## `node scripts/backlog.mjs ready`, 17:34Z, first lines

```text
DORMANT MODE — 6 open agent PRs (#1128, #1127, #1126, #1122, #1071, #514), cap 5: no new PR-producing work
cycle: slot 4 of 8 (foundation), after #257 · harness, claimed 2026-12-05T20:57:07Z
main: workflows green
process review due: 61 days since 2026-10-22
shape due: #151 · foundation · Tamper flag: protected paths, removed expect(), …
#1123 · spine · A chip built from the user's own chips is graded: …
```

## Other reads

- **Claims:** `git ls-remote origin 'refs/heads/claim/*'` gives 25 refs; `gh issue view` on each gives 22 closed and 3 open.
- **`pr-hygiene`:** `gh run list -w pr-hygiene.yml -L 400`: `startup_failure` 5 on 2026-12-03 and 23 on 2026-12-05, none on another day.
- **Inboxes:** `node scripts/inbox.mjs list --json`: 89 entries, of which FID 6 and HRN 4 are `proposed`.
- **Verifier models, by the `Verified on:` line:** 82 verdicts over 81 PRs: coordinator 27, Sonnet 27, Opus 28. (Corrected by the coordinator after the verifier's block: this read Sonnet 23, Opus 25 and 7 that name only "Claude". No finding rests on it.)
- **Random picks:** the first two bytes of `sha256("2026-12-22-review-1")`, each modulo 82, over the sorted PR numbers: #1044 and #1113.
- **Tokens:** `Subagent tokens:` lines of the 2026-10-22, 10-23 and 10-29 records: 4,427,514 + 2,313,408 + 1,966,707 + 5,816,985 + 5,244,711.
