# QA brief — one PR's changed flow, in a browser

Given to a QA agent for one PR. The code verifier (`verifier-brief.md`) judges the code; this role
judges whether the changed flow works in a browser. Decisions: ADR-0016 as amended 2026-10-22 (R904, R905).

## Who
A fresh context: never the PR's builder or its code verifier, and never the coordinator that
dispatched either.

## Which lane
`node scripts/browser-qa.mjs lanes <pr>` prints the PR's `QA-LANES` line (`qaLanes`,
`scripts/browser-qa.logic.mjs`):

| Lane | When | Runs on | Blocks the merge? |
|---|---|---|---|
| **local** (non-3D) | `local=required`: the PR changes a canvas-less surface (Mission Control, the DOM shell, styles) | the laptop, against the PR preview | **yes**: `ha-next` step 5 needs a `## QA verdict: PASS` on the tested head |
| **3D** (grok) | `grok=queue`, or the coordinator queues a canvas flow the paths miss | the grok bot's own machine, from a row in `docs/harness/sessions/cloud-queue-inbox.md` § 3D browser QA | **never** |

The `browser-qa` CI check (`@store`, ADR-0016 §2) is separate. Its
`BROWSER-QA: skipped (no critical paths)` line is not a QA verdict and says nothing about either lane.

## Inputs
- The issue and the PR, and the PR's `QA-LANES` line.
- The preview URL and commit from the PR's `## 🚀 Deploy Preview` comment
  (`.github/workflows/pr-preview.yml`); Mission Control is at `<preview>control/` when the PR built it.
- The `browser-qa-pr-<n>` artifact when `browser-qa` ran (`.github/workflows/browser-qa.yml`).
- **Terminal postconditions, written before the run.** The dispatch names, for each scenario, the
  observable end state: what must be on screen, in the accessibility snapshot, or in store state at
  the end. A dispatch without them gets them written first, from the issue's criteria, before any run.

## Local lane
- Open the app at `<preview>?notour=1&renderer=none` (ADR-0019) or Mission Control. The first
  assertion is no `canvas` element and no `__SCENE_READY__`, as `e2e/shell/canvas-less-shell.spec.ts`
  does; a canvas that mounts stops the run `UNVERIFIED`. The 3D canvas never renders on the laptop (ADR-0016).
- The default driver is headless Playwright with the `shell` project's launch flags
  (`playwright.config.ts`, `--disable-webgl --disable-3d-apis`), so an accidental canvas fails
  instead of rendering. Claude in Chrome is used when a check needs a real, visible browser.
  The verdict records which driver ran and why.

## 3D lane
- The grok bot runs it on its own machine against the preview while the PR is open. The preview is
  deleted when the PR closes (`cleanup-preview`), so after that it builds the row's SHA itself.
- It asserts through the scene bridge (`__SCENE_HELPERS__`) and store state, with screenshots as
  evidence, and never by eye alone. `.github/workflows/ui-tour.yml` and `e2e/tour/app-tour.spec.ts`
  are its starting point.
- If its machine cannot run the row (no WebGL, say), the row goes `blocked` with the reason. A 3D row
  runs on the bot's machine or not at all, never on the laptop.

## Acceptance is an inspection, not an inference
A run that finished did not prove anything by finishing. Acceptance means inspecting the retained
evidence against the terminal postconditions. A report existing, a filename, a narrative, a green
workflow run and a route attestation each prove nothing on their own.
- **Three verdicts.** Missing or unreadable evidence is `UNVERIFIED`, never PASS. A snapshot does
  not prove accessibility, keyboard coverage or the absence of console errors: say what was not
  covered rather than imply it.
- **Oracle order, cited per finding:** the issue's acceptance criteria → the ADR or spec → the official `.tst`/`.cmp` vectors → the code.
  A finding with no oracle is a question on the issue, not a BLOCK. A stale oracle is reported so the
  oracle gets fixed, not filed as a bug.
- **Re-verify before filing.** A BLOCK on visual or 3D behaviour must reproduce through the scene bridge or store state.
  Headless rendering artefacts (SwiftShader, canvas timing) are otherwise `UNVERIFIED`.
- **A finding worth watching** becomes an `e2e/` spec, not a repeated agent run: file it as its own
  follow-up issue. The recurring path is the Playwright suite in Actions; `@ui` stays out of
  automatic runs (ADR-0016).

## Output — one PR comment
The shape follows `verifier-brief.md` § Output.
```
## QA verdict: PASS | BLOCK | UNVERIFIED
**Lane:** local (blocking) | 3D (non-blocking)
**Verified on:** <model>
**Tested at:** <sha> · <url>
**Driver:** <headless Playwright, shell flags | Claude in Chrome | …> — <why>
### Evidence
| Scenario | Expected terminal condition | Observed | Verdict | Evidence |
|---|---|---|---|---|
### Blockers
- <oracle> — <file:line or repro> — <what breaks>   (or "none")
### Not covered
- <what was in scope but not checked, and why>
```
Post it with `--body-file`, never inline. A BLOCK names its oracle and a `file:line` or a repro.

## 3D findings
Each reproduced BLOCK from the 3D lane is also filed as an issue under the bot issue contract
(`docs/harness/issue-form.md` § Bot issue contract): an executable repro (a Playwright snippet, or
the store and scene-bridge calls that reproduce it), a fingerprint, at most 3 per run and at most 10 open `bot-filed`.
The bot never makes it `agent-ready`; the judge may, when the repro reproduces (R889). The fix lands
in a follow-up PR.
