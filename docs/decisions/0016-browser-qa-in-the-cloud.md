# 0016. Browser QA in the cloud is required for critical changes

- **Status:** Accepted — amends [ADR-0012](0012-e2e-tests-manual-only.md); amended 2026-09-19 (#282), 2026-09-29 (#316) and 2026-10-22 (#257, R904/R905), see the *Amendment* sections below
- **Date:** 2026-09-18
- **Amends:** ADR-0012 §1
- **Deciders:** Repo owner (issue #220; QA agent in #257)
- **Phase:** Phase 0.5

## Context
ADR-0012 took Playwright out of every automatic path: the browser suites were slow and flaky as a
gate on every commit, and a scheduled run nobody watched produced failures detached from their
cause. Since then the automated safety net has been lint, unit tests and build. A regression in
wiring, canvas interaction, rendering or persistence is caught only if someone remembers to
dispatch `e2e.yml`.

The owner ruled on 2026-09-18 that this is not enough for the changes that matter:

> "all critical features/fixes have to pass through an independent QA that does browser testing"

and where that testing may run:

> "we need browser testing to be done in cloud for 3d, but 2d and other browser testing can be
> done locally also"

Two consequences follow. Browser testing becomes a required gate again — but only for critical
changes, and only in the cloud, never on the owner's laptop. And a passing suite is half of the
policy: the other half is an *independent* QA that drives the changed flow in a browser (#257).

## Decision
1. **A PR is critical** when it touches `src/components/**`, `src/gates/**`, `src/nodes/**`,
   `src/App.tsx` or `src/store/actions/**` (user-facing behaviour; a rename counts by its old
   path too), or carries the `critical` label, or fixes a `sev:high` / `sev:critical` bug — the
   PR or an issue its body links (`Fixes` / `Closes` / `Resolves` / `Part of #n`) carries
   `critical`, `sev:high` or `sev:critical`. `sev:*` is an issue label, so the check reads the
   PR's files, labels and body and the linked issues' labels (`issues: read`), and re-runs when
   the body is edited. The definition is code: `scripts/browser-qa.logic.mjs` (`CRITICAL_PATHS`,
   `CRITICAL_LABEL`, `SEVERITY_LABELS`, `decide`).
   *Amended 2026-09-19 (#282): the paths are now the UI-changing set below.*
2. **Browser suites run automatically in GitHub Actions only.** `.github/workflows/browser-qa.yml`
   (job `browser-qa`) runs on every PR and always reports. A non-critical PR exits green with
   `BROWSER-QA: skipped (no critical paths)`. A critical PR builds the bundle, serves it with
   `vite preview` and runs Playwright `@store` — plus `@ui` when `src/components/canvas/**`,
   `src/gates/**` or `src/nodes/**` are touched — with the existing SwiftShader flags,
   `--workers 1`, `--retries 2`, then prints one greppable
   `BROWSER-QA: PASS|FAIL suites=… passed=… failed=…` line and a job summary. A run in which no
   test ran is a FAIL. Once green on its first critical PR it becomes a required check.
   *Amended 2026-09-19 (#282): `@ui` never runs automatically — see below.*
3. **Never a local gate.** No definition of done, hook or skill asks for `test:e2e*` on a
   developer machine. 2D and other browser tests *may* be run locally by choice; **3D (`@ui`)
   never runs on the owner's laptop** — CI or a cloud session only.
   *Amended 2026-09-19 (#282): locally, only suites that do not mount the 3D canvas — see below.*
   *Amended 2026-09-29 (#316): the canvas-less `@shell` suite may run locally, as a pre-flight — see below.*
   *Amended 2026-10-22 (R904/R905): a local QA verdict on a canvas-less page gates a merge where `local=required` — see below.*
4. **Playwright in CI tests what ships** (#218 folded in): with `CI` set, the `webServer` in
   `playwright.config.ts` runs `vite build` and serves the bundle with `vite preview`; locally
   it keeps the dev server and reuses one already running.
5. **`e2e.yml` stays** as the manual, any-suite entry point (ADR-0012 §2). A run can be
   re-checked by hand with `gh workflow run browser-qa.yml -f pr=<n>`.
6. **The independent QA agent (#257) is the second half.** For a critical PR, merge requires the
   `browser-qa` check *and* a QA verdict from an agent that drives the changed flow against the
   PR preview in a fresh context. That brief is #257's deliverable, not this ADR's.
   *Replaced 2026-10-22 (R904/R905) by the two QA lanes — see below.*

## Consequences
- Critical PRs regain a browser-level net without taxing every commit: a docs or `src/core`
  change is green in seconds; a canvas change pays for a real run.
- The definition of critical is mechanical and conservative: a test-only change under
  `src/components/**` triggers a run. Narrowing it is a change to `CRITICAL_PATHS`, with a test.
- Flakiness is contained by `--workers 1` and two retries, and the HTML report is always uploaded
  as an artifact for the QA agent and for humans.
- ADR-0012 §1 ("E2E never runs automatically") is superseded for critical PRs; §2–§4 stand.
  The definition of done is unchanged: `pnpm run lint` · `pnpm run test:run` · `pnpm run build`.
- The `browser-qa` check must be added to the `main-rules` ruleset by the owner after its first
  green run on a critical PR; until then it reports but does not block.
- It runs under `pull_request` because it must execute the PR's code, so — unlike `pr-hygiene` —
  a PR can edit its own copy. `scripts/browser-qa*.mjs` belongs on #151's protected-path list
  beside `.github/**` and `playwright.config.ts`.
- A label added to a linked issue after the PR's last run takes effect on the next push, body
  edit or `gh workflow run browser-qa.yml -f pr=<n>`; a link the API cannot resolve fails the
  check rather than skipping it.

## Amendment 2026-09-19 (#282)
The owner ruled on what browser testing is for and where each kind of it may run:

> "browser testing in my opinion is mainly for features and fixes that change the ui, or to check
> regression in ui, and locally this is mainly going to be for the 2d surface and the non-render ui
> surface ... 3d browser testing that needs research and should never be done locally (but that
> should be far out in the future, since other surfaces need to first catch up with the 3d surface)"

This replaces the paths of §1, the `@ui` clause of §2 and the local-run sentence of §3; the rest
stands.

1. **Critical = the PR changes the UI:** it touches `src/components/**`, `src/App.tsx`,
   `src/gates/**`, `src/nodes/**`, `src/store/**`, `src/utils/**`, `src/styles/**` (the global
   stylesheet), `index.html`, `e2e/**` or `playwright.config.ts` — or `src/surfaces/**`, listed
   ahead of the 2D surface's first file — or it or an issue it links carries `critical`,
   `sev:high` or `sev:critical` (unchanged). `src/simulation/**` and `src/core/**` stay out: the
   conformance oracle covers them.
2. **`browser-qa` runs `@store` only.** The `@ui` (3D canvas) suite never runs automatically,
   whatever the PR touches; it stays available by hand: `gh workflow run e2e.yml -f suite=ui`.
3. **Browser suites run automatically only in CI.** Locally, browser tests are allowed only for
   suites that do not mount the 3D canvas — the future 2D surface and the DOM shell — and never
   as a gate. Every Playwright suite today, `@store` included, loads the whole app, and `App`
   mounts the canvas (`<Shell scene={<CanvasArea />} />`), so none of them runs on a laptop.
   *Amended 2026-09-29 (#316): `@shell` mounts no canvas and may — see below.*
4. **3D browser testing is a separate, far-future, cloud-only research task** (#284), to start
   once the other surfaces have caught up with the 3D one.

Consequences: a store, utility or style change now pays a `@store` run (2.1 min on #273's first
cloud run); a canvas, gate or node change no longer gets `@ui`, so its browser-level net is
`@store`, the independent QA agent (§6, #257) and a manual `e2e.yml` run. Updated alongside:
`scripts/browser-qa.logic.mjs`, the `browser-qa.yml` header, `docs/harness/README.md` (checks
row) and `AGENTS.md` §4.

## Amendment 2026-09-29 (#316)
ADR-0019 gave the app a canvas-less mode (`?renderer=none`, #315), so a suite that mounts no canvas
now exists. This replaces the last sentence of the 2026-09-19 amendment's point 3; the rest stands.

1. **`@shell` is the canvas-less suite.** Its specs live in `e2e/shell/` and run only in the `shell`
   project of `playwright.config.ts`, which launches Chromium with WebGL switched off. Each spec
   boots `/?notour=1&renderer=none` and fails if `__SCENE_READY__` is set. The `chromium` project
   ignores `e2e/shell/`, so `@shell` runs in one configuration in CI and locally (ADR-0019).
2. **It may run on a laptop, as a pre-flight and never as a gate:**
   `pnpm exec playwright test --project shell`. No definition of done, hook, skill or required
   check asks for it or reads its result. The merge gate is still `browser-qa`'s `@store` run in
   CI against the built bundle (§2, §4). In CI, `@shell` runs by hand:
   `gh workflow run e2e.yml -f suite=shell`.
   *Qualified 2026-10-22 (R905): the QA agent's local verdict, not `@shell`, gates a merge where
   `local=required` — see below.*
3. **What a local run may conclude:** the DOM shell (toolbar, panels, status bar, overlays) mounts
   with no canvas, and the flows its specs drive through the DOM and the store bridge work in a
   real browser against the dev server. A local failure is a real finding, to fix before pushing.
4. **What it may not conclude:** anything about the 3D scene (ADR-0019, *What is not available
   under `renderer=none`*); anything about the shipped bundle, since a local run uses the dev
   server and CI uses `vite preview` (§4); anything about `@store` or `@ui`, which still mount the
   canvas and still never run on a laptop. ADR-0019's local `@store` pre-flight needs a
   canvas-less `@store` configuration, which does not exist yet.

Consequences: the DOM shell, and later the 2D surface (#211), get a browser loop on the owner's
laptop. The cost is that every `@shell` spec must hold without a canvas; the project enforces that
by switching WebGL off rather than trusting each spec. Updated alongside: `playwright.config.ts`,
`.github/workflows/e2e.yml` (the `shell` suite), `docs/harness/README.md` (checks row), and the
local-run notes in `docs/testing/README.md`, `docs/testing/standards.md`, `HACER_LLM_GUIDE.md`,
`docs/llm-workflow.md` and `docs/cognitive-protocols.md`.

## Amendment 2026-10-22 (#257, R904, R905)
The owner re-scoped the QA agent of §6: "3d browser qa shouldn't block a merge, non-3d browser qa
however should block a merge if the pr does need it" (R905, superseding R904 in part). This replaces
§6 and qualifies §3 and the 2026-09-29 amendment's point 2; the rest stands.

1. **Two QA lanes**, decided by `qaLanes` (`scripts/browser-qa.logic.mjs`) and printed by
   `node scripts/browser-qa.mjs lanes <pr>` as `QA-LANES: local=required|none grok=queue|none`.
   The brief for both is `docs/harness/qa-brief.md`.
2. **Local (non-3D), blocking.** A PR that changes a canvas-less surface (Mission Control, the DOM
   shell, styles) merges only after a fresh-context QA agent posts `## QA verdict: PASS` on its head,
   run on the laptop against the PR preview with Playwright or Claude in Chrome, whichever is lighter.
   It boots `?renderer=none` with WebGL off and stops `UNVERIFIED` if a canvas mounts.
3. **3D, never blocking.** A PR whose change shows on the canvas gets a row in the `## 3D browser QA`
   table of `docs/harness/sessions/cloud-queue-inbox.md`. The grok bot runs it on its own machine
   and files each reproduced bug as a `bot-filed` issue, fixed in a follow-up PR.
4. **What still holds.** The 3D canvas never renders on the laptop (§3). The `browser-qa` check and
   the code verifier stay merge gates; `@shell` stays a pre-flight, never a gate.

Consequences: `ha-next` step 5 holds the local QA PASS, as it holds the verifier's;
`scripts/merge-on-green.mjs` does not read it yet. Updated alongside: `.claude/skills/ha-next/SKILL.md`
(steps 4 and 5), `docs/harness/cloud-queue.md`, `docs/harness/README.md` (checks and roles rows).

## Affected living docs
`docs/decisions/0012-e2e-tests-manual-only.md` (status), `docs/decisions/README.md` (index),
`docs/harness/README.md` (checks table), `AGENTS.md` (§4 CI layers), `playwright.config.ts` —
updated alongside this ADR.

## Links
- [[0012-e2e-tests-manual-only]] · [[0013-backlog-in-github-issues-and-portfolio]] · [[0019-canvas-less-shell-mode]]
- Issues #220 (this ADR + workflow), #218 (built bundle, folded in), #257 (QA agent), #282 (the
  2026-09-19 amendment), #284 (3D browser-testing research), #316 (the 2026-09-29 amendment)
- `.github/workflows/browser-qa.yml`, `scripts/browser-qa.mjs`, `scripts/browser-qa.logic.mjs`
