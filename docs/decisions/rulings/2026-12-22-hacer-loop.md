# Rulings — 2026-12-22 hacer-loop

The unattended run the owner started on 2026-12-22.

## R932 — The inbox panel and the judge review on Claude seats; another model reviews only when the owner names it
Builds on: R844, R889
Amends: R844, R868, R889, ADR-0018 §4
Owner, 2026-12-22, answering the question whether both briefs should use Claude reviewers by default, with other models only
when the owner names them: "yes, sure". The panel required a Grok seat and the judge a Fable and a Grok seat, so an absent model
stopped every decision; the 2026-12-05 run decided none for that reason. The coordinator chose the shape: two read-only Opus
reviewers, one arguing for and one against, so the decider still weighs two cases. Every review for the panel and the
judge is now read-only, so R868's exception for PRD entries is the rule there.
Cost if wrong: decisions lose a second model family. The owner can name a model for any entry, or reverse this.

## R933 — #1047 is not resumed with the TypeScript scanner; its chain is closed
Builds on: R928
Amends: R928
Judge, 2026-12-22, on JDG-017 (#1135). R928 told the next run to resume #1071 with the scanner in `devDependencies`. The
`pr-hygiene` job installs nothing, by a stated guard, so the scanner is not there. #1128 tried without it and was the third
attempt to be blocked. #1047, #1071 and #1128 are closed, and #1138, once built, makes an assertion hidden in a comment
or a string a stop for the verifier in every PR.
Cost if wrong: a comment wrap that no verifier notices passes in silence, as it does today. #1135 says when to reopen #1047.

## R934 — Project 3 does not start headless before the surfaces epic exits; the clock work stays deferred
Builds on: R93
The process review proposed Project 3 without a canvas as the spine's next work, and the coordinator drafted a judge entry for it. The
entry recommended FID-001 and FID-002, which the owner deferred on 2026-09-19 until the other surfaces catch up, and did not say so. It
is withdrawn, because the judge decides for the owner and does not overrule them. The owner was asked and has not answered; the
default is to wait for #142.
Cost if wrong: the spine has less to pick while #142 is open.

## R935 — In `route`, a lane belongs to a pin, and two pins never share a track
Builds on: ADR-0020 §2
Amends: ADR-0020 §2, ADR-0020 §8
The ADR gave a lane to a net. Measured on the 20 Project 1 and 2 chips, that scheme shares a track on 9 of them, and a lane per pin on none.
Two segments may share a track only on one pin's trunk. #184 moved the pin geometry into the core first, so `route` (#380) and the canvas
read the same positions. Built in #1143 and #1156.
Cost if wrong: about 20 lines of lane arithmetic and one golden. Wires are 10 to 33% longer than with a lane per net.

## R936 — What a `.tst` column prints when no fresh `eval` stands behind it
Builds on: ADR-0020 §1.11
Four readings, each taken from a reference (#1137, built in #1159). An output before the first `eval` prints the chip evaluated at inputs 0, and is
not refused. A `set` on an OUT or on a wire is taken. A `load` starts a fresh chip, as the web IDE's page does and its CLI grader does not. A
`time` column prints 0 until the parser accepts `tick`; no clock is built, so R934 holds. FID-042 asks that the ADR names the
reference behind the `load`, `set` and `time` readings, and behind a script with no `load`.
Cost if wrong: one place in `runTest` changes. A learner who forgets `eval` sees a value and no message.

## R937 — The first scene description keeps what ADR-0020 §2 makes mandatory
Builds on: ADR-0020 §2
The shaper of #381 proposed leaving out instancing, the hierarchy path, the list of node kinds and signal values, because nothing reads them
yet. The first three stay, for about 15 lines: the ADR says picking breaks when instancing is added later. Signal values wait for #382,
since nothing in the core produces them, and colours are the renderer's.
Cost if wrong: three small fields that nobody reads until #383 and #172.
