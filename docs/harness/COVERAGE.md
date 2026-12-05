# Coverage — one owner per rule

Every standing rule for how work gets built, judged and merged has exactly one file that states it
in full. Every other site either says nothing about it or points here — or, for the definition of
done, straight at its owner. Update this map in the same PR that moves a rule; it is a symptom that
`ledger.md` exists to catch when it drifts.

## Map

| Rule | Owner | Notes |
|---|---|---|
| **Definition of done** — five commands, all exit 0 | `docs/harness/implementer-brief.md` § Definition of done | `lint` · `test:run` · `build` · `lint:docs` · the issue's verification command |
| **TDD order** — a red commit is the tests *and* the smallest compiling stub | `docs/harness/implementer-brief.md` § TDD, the way the hooks allow it | pre-commit runs `tsc -b`; a red that does not compile cannot be committed, and `--no-verify` is never used |
| **PR size budget** — ≤ 400 reviewable lines (warn at 200), one sub-issue per PR | `docs/decisions/0013-backlog-in-github-issues-and-portfolio.md` (Decision 3) | enforced by `scripts/pr-hygiene.logic.mjs` |
| **Labels & the agent-ready issue form** | `docs/harness/issue-form.md` | the label vocabulary itself is `docs/decisions/0013-backlog-in-github-issues-and-portfolio.md` (Decision 1) |
| **Blast radius before `agent-ready`** | `docs/harness/README.md` § How wide is an issue? | the number and its evidence live beside `AGENT_READY_PRODUCTION_IMPORTER_THRESHOLD` in `scripts/blast-radius.logic.mjs` |
| **Publish grant** — when an agent may merge | `docs/decisions/0013-backlog-in-github-issues-and-portfolio.md` (Decision 4) | merge-on-green only; the fuller push / PR / release / deploy grant is workspace-level, outside this repo (`../CLAUDE.md`) |
| **Model tiers & cost budgets** | `docs/harness/README.md` § Budgets (cost limits) | self-contained; values are mirrored into `.claude/settings.json` env, not restated in prose elsewhere |
| **Browser-QA scope** — which PRs get a browser run, which suites, where | `docs/decisions/0016-browser-qa-in-the-cloud.md` | amended 2026-09-19 (#282); `docs/harness/README.md`'s knob table paraphrases it (see below) |
| **Worker-role rule** — the fresh-context judge roles; none builds, none decides strategy | `docs/harness/README.md` § Standing roles | the table there is the list; no count is restated here |
| **How the process changes** — ledger → second occurrence → mechanism; proposals → `harness-inbox.md` → inbox panel (the owner may override); ADRs for policy; the quarterly prune | `docs/harness/README.md` § How this process changes | the second-occurrence rule itself is `docs/harness/ledger.md`'s header; the retro's cadence is `docs/harness/retro-brief.md` § Cadence, which `.claude/agents/hacer-retro.md` carries verbatim (`TWIN_SENTENCES` in `scripts/skills.logic.mjs`) |
| **Claim refs** — `refs/heads/claim/<issue#>`, created exclusively (GitHub's create-ref API refuses an existing ref), then label `in-progress` | `docs/harness/README.md` (the loop) | implemented in `scripts/backlog.mjs` (`claim` / `release`) |
| **One picking loop per repository at a time** — coordinators hand off in sequence; the cloud queue's coordinator is not a second picker | `docs/harness/README.md` § Multiple coordinators and paused claims | it names the five places claims and blocked-by links do not guard; ADR-0013 Decision 1 records it (HRN-018, #955) |
| **Never commit to `main`** | `.cursor/rules/020-git-worktree-no-main.mdc` | worktrees live outside the repo as `hacer-wt-<topic>` siblings |
| **Docs use repo-relative paths; every cited path must exist** | `.cursor/rules/021-no-absolute-paths-in-docs.mdc` | mechanics in ADR-0010 (absolute paths) and ADR-0014 (path existence); enforced by `scripts/check-doc-paths.mjs` |
| **`AGENTS.md` stays ≤ 120 lines — a table of contents, not a restatement** | `scripts/hooks/docLineBudget.logic.mjs` (`LINE_BUDGETS`) | enforced by `scripts/check-doc-paths.mjs` via `pnpm run lint:docs` (#152) |
| **Agent definitions keep their rules** — each `.claude/agents/hacer-*.md` keeps its `model:` fail-safe and its load-bearing rules, and the verifier's tier sentence is word for word the one in `verifier-brief.md` | `scripts/skills.logic.mjs` (`AGENT_INVARIANTS`, `TWIN_SENTENCES`) | the tier rule itself is owned by `docs/harness/verifier-brief.md`; the agent file restates it because its `description` is a dispatch surface (#391) |

## Deliberate duplication, and why

- **PR size numbers** (400 reviewable lines, warn at 200) are stated once in ADR-0013 and restated
  in `implementer-brief.md` and `verifier-brief.md`. Each brief is read standalone, in a fresh
  context, mid-task — sending the builder or verifier to a fourth file for a number it needs on
  every PR would cost a turn for nothing; the ADR stays the source of truth for *why* it is 400.
- **"Do not commit to `main`"** appears as a one-line consequence in `AGENTS.md` and
  `.github/copilot-instructions.md`, each citing `.cursor/rules/020-git-worktree-no-main.mdc` for
  the mechanics rather than restating them. Every entry doc a session might open first states the
  consequence, so silence is never mistaken for permission, then defers to one file for the "how."
- **Browser-QA's scope** gets a compressed one-line paraphrase in `docs/harness/README.md`'s knob
  table next to its ADR-0016 citation. The table's whole job is a scannable index; a bare citation
  with no content would send a reader into the ADR just to learn which knob it even is.
- **The definition of done's individual check names** appear a second time in
  `verifier-brief.md`'s PASS/BLOCK output template (`DoD: lint ✔/✘ test:run ✔/✘ build ✔/✘
  lint:docs ✔/✘`). That is a report format the verifier fills in with ticks, not a claim about what
  the rule is — it does not need a link, because it never asserts the list on its own authority.
- **TDD's one-liner** ("Red → Green → Refactor") is repeated in `.cursorrules` and
  `.claude/CONSTITUTION.md` alongside the precise "red commit = compiling stub" mechanic owned
  solely by `implementer-brief.md`. The one-liner is the universal law every doc's audience needs on
  first read; the compiling-stub enforcement detail is specific to the harness's pre-commit hook and
  only the builder needs it.
- **The design-for-longevity tie-breaker** is owned by
  [ADR-0003](../decisions/0003-design-for-longevity.md) and restated in one line in both `AGENTS.md`
  §2 and `.claude/CONSTITUTION.md` §1 — `llms.txt` reads the Constitution first and `AGENTS.md`
  second, so the tie-breaker needs to be visible from whichever of the two a session opens, not
  behind a link neither states.
