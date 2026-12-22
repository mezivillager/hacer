# Rulings — 2026-12-22 hacer-loop

The unattended run the owner started on 2026-12-22. Its other rulings are added at its close.

## R932 — The inbox panel and the judge review on Claude seats; another model reviews only when the owner names it
Builds on: R844, R889
Amends: R844, R868, R889, ADR-0018 §4
Owner, 2026-12-22, answering the question whether both briefs should use Claude reviewers by default, with other models only
when the owner names them: "yes, sure". The panel required a Grok seat and the judge a Fable and a Grok seat, so an absent model
stopped every decision; the 2026-12-05 run decided none for that reason. The coordinator chose the shape: two read-only Opus
reviewers, one arguing for and one against, so the decider still weighs two cases. Every review for the panel and the
judge is now read-only, so R868's exception for PRD entries is the rule there.
Cost if wrong: decisions lose a second model family. The owner can name a model for any entry, or reverse this.
