# Raw output for review 2 — cycle 2026-12-22

Read 2026-12-22 from 17:35Z at `origin/main` `6eef2e35`.

## `node scripts/backlog.mjs ready`, stderr

```
DORMANT MODE — 6 open agent PRs (#1128, #1127, #1126, #1122, #1071, #514), cap 5: no new PR-producing work; only horizon notes and issue shaping (docs/portfolio.md § Dormant mode)
cycle: slot 4 of 8 (foundation), after #257 · harness, claimed 2026-12-05T20:57:07Z
retro due: 44 merges since 2026-10-29T18:19Z (run closed: docs/harness/sessions/2026-10-29.md, docs/harness/sessions/2026-10-29.md, docs/harness/sessions/2026-10-30.md)
main: workflows green
process review due: 61 days since 2026-10-22
shape due: #151 · foundation · Tamper flag: protected paths, removed expect(), added .skip/.only/passWithNoTests → loud PR notice
```

## Fidelity verdicts on the 22 engine PRs, split at merge time

From each PR's comments, files and `mergedAt` (`gh pr view <n> --json`); engine means a non-test file under `src/core` or `src/simulation`.

```
before merge (1): 1102 (merged 2026-12-05T18:54:54Z, verdict 18:54:23Z)
after merge  (9): 1048 1045 1028 1027 1019 1016 987 957 956
none        (12): 1106 1098 1094 1090 1088 1061 1053 1033 1025 1013 959 952
no verifier verdict: 1119 · blocked at least once: 959

956 merged 2026-10-22T10:34:53Z fidelity 2026-10-29T22:48:12Z
957 merged 2026-10-22T10:59:54Z fidelity 2026-10-29T22:48:14Z
987 merged 2026-10-22T21:59:28Z fidelity 2026-10-29T22:48:17Z
1016 merged 2026-10-23T21:49:15Z fidelity 2026-10-29T22:48:19Z
1019 merged 2026-10-23T22:10:19Z fidelity 2026-10-29T22:48:21Z
1027 merged 2026-10-23T23:03:50Z fidelity 2026-10-29T22:48:23Z
1028 merged 2026-10-23T23:46:50Z fidelity 2026-10-29T22:48:25Z
1045 merged 2026-10-29T21:14:24Z fidelity 2026-10-29T22:48:27Z
1048 merged 2026-10-29T22:05:44Z fidelity 2026-10-29T22:48:29Z
```

## Product merges after #1028 and the PR each one follows up

47 non-Dependabot PRs merged after 2026-10-23T23:47Z; these 14 carry a foundation, spine or bugs label and not `project:harness`.

| PR | Issue | Origin |
|---|---|---|
| #1030 | #1003 | verifier of #995 |
| #1033 | #979 | verifier of #959 |
| #1038 | #1029 | verifier of #1028 |
| #1045 | #1017 | verifier of #1019 |
| #1048 | #1018 | verifier of #1016 |
| #1053 | #1026 | verifier of #1025 |
| #1061 | #1034 | verifier of #1033 |
| #1068 | #1046 | verifier of #1045 |
| #1088 | #1054 | verifier of #1053 |
| #1090 | #1055 | verifier of #1048 |
| #1094 | #1064 | verifier of #1061 |
| #1098 | #1087 | the PR for #1054 (#1088) |
| #1102 | #1058 | the fidelity digest |
| #1106 | #1101 | the PR for #1058 (#1102) |

## Exit words of the foundation row

`git grep -l <word> <rev> -- src`, test files removed.

| Revision | `CircuitState` | `junction` |
|---|---|---|
| `68ded0de` (last cycle) | 6 files | 151 files, 1,167 lines |
| `6eef2e35` | 6 files | 151 files, 1,176 lines |

The last synthesis says 51 files for `junction`. I could not reproduce that figure; the comparison above uses one command on both revisions.

## Shipped use of the spec path

For each name `src/core/index.ts` exports from `./spec` (15 types, 6 values), `git grep -lwE <name> -- src ':!*.test.*' ':!src/core'`
finds no file. For `layout`, a search for an import of it from `@/core` in `src` and `scripts` finds none.

## Open blockers of the plan slices (GraphQL `blockedBy`)

| Slice | Blocked by |
|---|---|
| #380 (N.5) | #379 closed |
| #381 (N.6) | #380 open, #331 closed |
| #382 (N.7) | #823 closed, #374 closed |
| #383 (N.8) | #381 open, #373 closed |
| #384 (N.9) | #381 open |
| #385 (N.10) | #382 open |

`ready` prints `unshaped` for #380 to #386, whether or not a blocker is open.
