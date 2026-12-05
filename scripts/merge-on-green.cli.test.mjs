import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// The wiring between gh and the logic, where R518 lived: a gh call that fails prints its error
// body on stdout, and that text must never become data. gh is a test double (GH_BIN) serving the
// recorded fixtures; nothing here reaches GitHub.

const SCRIPT = path.join(import.meta.dirname, 'merge-on-green.mjs')
const FIXTURES = path.join(import.meta.dirname, 'fixtures/merge-on-green')
const read = (name) => readFileSync(path.join(FIXTURES, name), 'utf8')
const cleanup = []
/** A comment as the tool's jq maps `gh api repos/<repo>/issues/<n>/comments`. */
const comment = (login, body) => ({ author: { login }, body, createdAt: '2026-12-05T00:00:00Z', url: `https://example.test/${login}` })
const TRUSTED_PASS = comment('mezivillager', '## Verifier verdict: PASS\n**Verified on:** Sonnet 5.5 (claude-sonnet-5-5)')

afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop(), { recursive: true, force: true })
})

const GH_DOUBLE = `#!/bin/sh
printf '%s\\n' "$*" >> "$STUB/calls.log"
case "$1 $2" in
  "pr view")
    if [ -f "$STUB/view-error.txt" ]; then cat "$STUB/view-error.txt" >&2; exit 1; fi
    cat "$STUB/pr.json"; exit 0 ;;
  "pr merge"|"api graphql")
    error="$STUB/$2-error.txt"
    if [ -f "$error" ]; then cat "$error" >&2; exit 1; fi
    if [ "$2" = merge ] && [ -f "$STUB/after-merge.json" ]; then cp "$STUB/after-merge.json" "$STUB/pr.json"; fi
    exit 0 ;;
  "api -i")
    if [ -f "$STUB/user-error.txt" ]; then cat "$STUB/user-error.txt" >&2; exit 1; fi
    if [ -f "$STUB/user.txt" ]; then cat "$STUB/user.txt"; exit 0; fi ;;
  "run rerun") exit 0 ;;
  "pr edit")
    while [ $# -gt 0 ]; do [ "$1" = "--body-file" ] && cp "$2" "$STUB/edited-body.md"; shift; done
    exit 0 ;;
esac
case "$2" in
  *rules/branches/*) if [ -f "$STUB/rules.json" ]; then cat "$STUB/rules.json"; exit 0; fi; cat "$STUB/404.json"; exit 1 ;;
  */protection) cat "$STUB/404.json"; exit 1 ;;
  *check-runs*) cat "$STUB/checks.json"; exit 0 ;;
  */activity*) cat "$STUB/pushes.json"; exit 0 ;;
  */pulls/*/commits*) cat "$STUB/commits.json"; exit 0 ;;
  */pulls/*/files*) cat "$STUB/files.txt"; exit 0 ;;
  */issues/*/comments*) cat "$STUB/comments.txt"; exit 0 ;;
  */jobs*) echo '[]'; exit 0 ;;
  *actions/runs*) cat "$STUB/runs.json"; exit 0 ;;
esac
echo "gh double: unexpected call: $*" >&2
exit 1
`

/**
 * Runs the tool once against a recorded state. `rules: false` makes the rulesets call fail too;
 * `refuse` maps `view`, `merge`, `graphql` or `user` to the stderr line gh prints when GitHub refuses that call;
 * `checks` replaces the head's check runs; `user` is what `gh api -i user` prints; `files` are the
 * pages of the PR's files; `comments` the pages of its comments (default: one trusted PASS);
 * `afterMerge` is the PR an accepted merge leaves.
 */
function runTool(state, { rules = true, args = ['1'], pr = {}, refuse = {}, checks, user, files = [[]], comments = [[TRUSTED_PASS]], afterMerge, env = {} } = {}) {
  const stub = mkdtempSync(path.join(tmpdir(), 'merge-on-green-'))
  cleanup.push(stub)
  const fixture = JSON.parse(read(`${state}.json`))
  writeFileSync(path.join(stub, 'pr.json'), JSON.stringify({ ...fixture.pr, ...pr }))
  writeFileSync(path.join(stub, 'pushes.json'), JSON.stringify(fixture.basePushes ?? []))
  writeFileSync(path.join(stub, 'checks.json'), `${JSON.stringify(checks ?? fixture.checkRuns)}\n`)
  writeFileSync(path.join(stub, 'runs.json'), `${JSON.stringify(fixture.workflowRuns)}\n`)
  writeFileSync(path.join(stub, 'commits.json'), `${JSON.stringify(fixture.commits ?? [])}\n`)
  writeFileSync(path.join(stub, 'files.txt'), files.map((page) => `${JSON.stringify(page)}\n`).join(''))
  writeFileSync(path.join(stub, 'comments.txt'), comments.map((page) => `${JSON.stringify(page)}\n`).join(''))
  if (user) writeFileSync(path.join(stub, 'user.txt'), user)
  if (afterMerge) writeFileSync(path.join(stub, 'after-merge.json'), JSON.stringify({ ...fixture.pr, ...pr, ...afterMerge }))
  for (const [call, line] of Object.entries(refuse)) writeFileSync(path.join(stub, `${call}-error.txt`), `${line}\n`)
  writeFileSync(path.join(stub, '404.json'), read('protection-404.json'))
  if (rules) writeFileSync(path.join(stub, 'rules.json'), read('rules-main.json'))
  const gh = path.join(stub, 'gh')
  writeFileSync(gh, GH_DOUBLE)
  chmodSync(gh, 0o755)

  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    env: { ...process.env, GH_BIN: gh, STUB: stub, ...env },
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS - 2000,
  })
  const saved = (name) => (existsSync(path.join(stub, name)) ? readFileSync(path.join(stub, name), 'utf8') : '')
  return { ...result, fixture, calls: saved('calls.log'), body: saved('edited-body.md') }
}

const PR_646 = 'PR_kwDORdjPzc8AAAABGL8cJA'

/** The outcome line: printed once, last, and stating the exit code the process ended with. */
function outcomeLine(result) {
  const lines = result.stdout.trimEnd().split('\n')
  expect(lines.filter((line) => line.startsWith('MERGE-ON-GREEN:'))).toHaveLength(1)
  expect(lines.at(-1)).toMatch(new RegExp(` exit=${result.status}$`))
  return lines.at(-1)
}

// Explicit timeout, not the 5 s default: each test spawns the CLI, measured up to 4.8 s under load (1.3 s alone).
const SPAWN_TIMEOUT_MS = 15000

describe('merge-on-green.mjs (gh is a test double)', () => {
  it('exits 0 for a merged PR, after printing the required set it read', () => {
    const result = runTool('merged', { args: ['524'] })
    expect(result.status).toBe(0)
    expect(result.stdout).toMatch(/required on main \(rulesets\): ci, pr-hygiene, browser-qa/)
    expect(outcomeLine(result)).toBe(
      'MERGE-ON-GREEN: merged pr=524 head=73d1536d07172f546f932f97b23d58e98fd45730 merge=d1c307419a5fb68f97b5dbdff08251678f82363b exit=0',
    )
  }, SPAWN_TIMEOUT_MS)

  it('never reads an API error body on stdout as a required context (R518)', () => {
    const result = runTool('non-required-failure', { rules: false, args: ['416'] })
    expect(result.stdout).not.toContain('Branch not protected')
    expect(result.stdout).toMatch(/every check counts as required/)
    expect(result.status).toBe(2) // deploy-preview now counts as required, and it failed
    expect(outcomeLine(result)).toBe('MERGE-ON-GREEN: check-failed pr=416 head=1f4e5b91d16e3e929a38cbd243aca0872c2c75c3 exit=2')
  }, SPAWN_TIMEOUT_MS)

  it('appends its marker to the body once, keeps the body, and exits 3 at the deadline', () => {
    const result = runTool('empty-cancelled-suite', { args: ['517', 'mezivillager/hacer', '0'], pr: { autoMergeRequest: null } })
    expect(result.status).toBe(3)
    expect(result.calls.match(/^pr edit /gm)).toHaveLength(1)
    expect(result.body.startsWith(result.fixture.pr.body.trimEnd())).toBe(true)
    expect(result.body).toMatch(
      /<!-- merge-on-green: edited to re-run the required checks on ce3e920a6414164989dbdb8b9d45d8ead2ac1bbc at .+ -->$/,
    )
    expect(outcomeLine(result)).toBe('MERGE-ON-GREEN: timeout pr=517 head=ce3e920a6414164989dbdb8b9d45d8ead2ac1bbc exit=3')
  }, SPAWN_TIMEOUT_MS)

  it('updates a stale green by REBASE, pinned to the head it judged, and says why (#407, #669)', () => {
    const result = runTool('stale-green', { args: ['646', 'mezivillager/hacer', '0'], pr: { id: PR_646 } })
    expect(result.status).toBe(3)
    const update = result.calls.split('\n').filter((line) => line.startsWith('api graphql '))
    expect(update).toHaveLength(1)
    expect(update[0]).toMatch(/updatePullRequestBranch\(input: \{.*updateMethod: REBASE/)
    expect(update[0]).toContain(`-f id=${PR_646}`)
    expect(update[0]).toContain('-f head=f9ecfbda4bc8ba6f77359f1aeb024a1b4a0b8713')
    expect(result.calls).not.toMatch(/^pr (update-branch|merge) /m)
    expect(result.stdout).toContain('main moved to 59cc2f0 since')
  }, SPAWN_TIMEOUT_MS)

  it('stops at once when GitHub refuses the REBASE update, exit 4, in its words', () => {
    const refusal = 'GraphQL: Resource not accessible by integration (updatePullRequestBranch)'
    const result = runTool('stale-green', { args: ['646', 'mezivillager/hacer', '5'], pr: { id: PR_646 }, refuse: { graphql: refusal } })
    expect(result.status).toBe(4)
    expect(result.calls.match(/^api graphql /gm)).toHaveLength(1)
    expect(result.stdout).toContain(refusal)
    expect(outcomeLine(result)).toBe('MERGE-ON-GREEN: needs-person pr=646 head=f9ecfbda4bc8ba6f77359f1aeb024a1b4a0b8713 exit=4')
  }, SPAWN_TIMEOUT_MS)

  it('stops after the first "can’t be rebased" refusal, naming the merge commit (#667)', () => {
    const fixture = JSON.parse(read('rebase-refused.json'))
    const result = runTool('rebase-refused', { args: ['667', 'mezivillager/hacer', '5'], refuse: { merge: fixture.refusal } })
    expect(result.status).toBe(4)
    expect(result.calls.match(/^pr merge /gm)).toHaveLength(1)
    expect(result.calls).toMatch(/^api repos\/mezivillager\/hacer\/pulls\/667\/commits/m)
    expect(result.stdout).toMatch(/give-up: .*181b3c3/)
    expect(outcomeLine(result)).toBe('MERGE-ON-GREEN: needs-person pr=667 head=0c576d750981d0e01e6855ebff05b24afdf6a6f9 exit=4')
  }, SPAWN_TIMEOUT_MS)

  describe('a refused update or merge of a workflow change, with the `workflow` scope missing', () => {
    const scopes = JSON.parse(read('token-scopes.json'))
    const workflowFile = [{ filename: '.github/workflows/ci.yml', previous_filename: null }]
    const refusal = 'GraphQL: refusing to allow an OAuth App to create or update workflow `.github/workflows/ci.yml` without `workflow` scope'
    const behind = { args: ['524', 'mezivillager/hacer', '5'], pr: { id: 'PR_524', autoMergeRequest: null } }
    const head524 = '73d1536d07172f546f932f97b23d58e98fd45730'
    const head645 = 'a75b5930bb8a8e9f6541ccacd957a919d96d2ab9'
    const giveUpLine = (result) => result.stdout.split('\n').find((line) => line.includes('] give-up: ')) ?? ''

    it('names the scope and the refresh at the first refused update, exit 4, without merging', () => {
      const result = runTool('behind', { ...behind, refuse: { graphql: refusal }, user: scopes.lapsed, files: [workflowFile] })
      expect(result.status).toBe(4)
      expect(giveUpLine(result)).toContain('gh auth refresh -s workflow')
      expect(giveUpLine(result)).toContain(refusal)
      expect(result.calls.match(/^api graphql /gm)).toHaveLength(1)
      expect(result.calls).not.toMatch(/^pr merge /m)
      expect(result.calls).toMatch(/^api -i user$/m)
      expect(result.calls).toMatch(/^api repos\/mezivillager\/hacer\/pulls\/524\/files\?per_page=100 --paginate /m)
      expect(outcomeLine(result)).toBe(`MERGE-ON-GREEN: needs-person pr=524 head=${head524} exit=4`)
    }, SPAWN_TIMEOUT_MS)

    it('names them at the first refused merge, after one pr merge call, from any page of the files', () => {
      const pages = [[{ filename: 'package.json', previous_filename: null }], workflowFile]
      const result = runTool('fresh-green', { args: ['645', 'mezivillager/hacer', '5'], refuse: { merge: refusal }, user: scopes.lapsed, files: pages })
      expect(result.status).toBe(4)
      expect(result.calls.match(/^pr merge /gm)).toHaveLength(1)
      expect(giveUpLine(result)).toContain('gh auth refresh -s workflow')
      expect(outcomeLine(result)).toBe(`MERGE-ON-GREEN: needs-person pr=645 head=${head645} exit=4`)
    }, SPAWN_TIMEOUT_MS)

    it('reads neither the scopes nor the files when GitHub accepts the merge (#755, #758), exit 0', () => {
      const merge = 'c'.repeat(40)
      const result = runTool('fresh-green', {
        args: ['645', 'mezivillager/hacer', '1'],
        user: scopes.lapsed,
        files: [workflowFile],
        afterMerge: { state: 'MERGED', mergeCommit: { oid: merge } },
        env: { MERGE_ON_GREEN_POLL_MS: '100' },
      })
      expect(result.status).toBe(0)
      expect(result.calls.match(/^pr merge /gm)).toHaveLength(1)
      expect(result.calls).not.toMatch(/^api -i user/m)
      expect(result.calls).not.toMatch(/\/files/)
      expect(outcomeLine(result)).toBe(`MERGE-ON-GREEN: merged pr=645 head=${head645} merge=${merge} exit=0`)
    }, SPAWN_TIMEOUT_MS)

    it('keeps today’s give-up reason when `gh api -i user` fails after a refusal, exit 4', () => {
      const unreadable = 'HTTP 401: Bad credentials (https://api.github.com/user)'
      const result = runTool('behind', { ...behind, refuse: { graphql: refusal, user: unreadable }, files: [workflowFile] })
      expect(result.status).toBe(4)
      expect(result.calls).toMatch(/^api -i user$/m)
      expect(giveUpLine(result)).toMatch(/a fork or a protected head/)
      expect(giveUpLine(result)).not.toContain('gh auth refresh')
      expect(outcomeLine(result)).toBe(`MERGE-ON-GREEN: needs-person pr=524 head=${head524} exit=4`)
    }, SPAWN_TIMEOUT_MS)
  })

  it('needs a person when the PR cannot be read on the first pass, and names no head', () => {
    const missing = 'GraphQL: Could not resolve to a PullRequest with the number of 99999. (repository.pullRequest)'
    const result = runTool('merged', { args: ['99999'], refuse: { view: missing } })
    expect(result.status).toBe(4)
    expect(result.stdout).toContain(`give-up: cannot read #99999 in mezivillager/hacer: ${missing}`)
    expect(outcomeLine(result)).toBe('MERGE-ON-GREEN: needs-person pr=99999 head=- exit=4')
  }, SPAWN_TIMEOUT_MS)

  it('merges a fresh green itself, pinned to the head it judged, never through auto-merge', () => {
    const result = runTool('fresh-green', { args: ['645', 'mezivillager/hacer', '0'] })
    expect(result.calls).toMatch(/^pr merge 645 -R mezivillager\/hacer --rebase --match-head-commit a75b5930bb8a8e9f6541ccacd957a919d96d2ab9$/m)
    expect(result.calls).not.toMatch(/--auto/)
  }, SPAWN_TIMEOUT_MS)

  describe('the verifier verdict, read before the first update and again before the merge (#1050)', () => {
    const head645 = 'a75b5930bb8a8e9f6541ccacd957a919d96d2ab9'
    const commentsCall = (number) => new RegExp(`^api repos/mezivillager/hacer/issues/${number}/comments\\?per_page=100 --paginate `, 'm')

    it('refuses to merge a fresh green with no trusted verdict, exit 5', () => {
      const result = runTool('fresh-green', { args: ['645', 'mezivillager/hacer', '0'], comments: [[comment('mezivillager', '## Verdict: PASS')]] })
      expect(result.status).toBe(5)
      expect(result.calls).toMatch(commentsCall(645))
      expect(result.calls).not.toMatch(/^pr merge /m)
      expect(result.stdout).toMatch(/no-verdict: /)
      expect(outcomeLine(result)).toBe(`MERGE-ON-GREEN: no-verdict pr=645 head=${head645} exit=5`)
    }, SPAWN_TIMEOUT_MS)

    it('refuses when the newest trusted verdict, on a later page, is a BLOCK, exit 5', () => {
      const block = comment('mezivillager', '## Verifier verdict: BLOCK\n**Verified on:** Opus 5.5')
      const result = runTool('fresh-green', { args: ['645', 'mezivillager/hacer', '0'], comments: [[TRUSTED_PASS], [block]] })
      expect(result.status).toBe(5)
      expect(result.calls).not.toMatch(/^pr merge /m)
      expect(outcomeLine(result)).toBe(`MERGE-ON-GREEN: verdict-block pr=645 head=${head645} exit=5`)
    }, SPAWN_TIMEOUT_MS)

    it('reads the verdict before its first update of the branch, and does not update without one', () => {
      const outsider = comment('outsider', '## Verifier verdict: PASS')
      const result = runTool('stale-green', { args: ['646', 'mezivillager/hacer', '0'], pr: { id: PR_646 }, comments: [[outsider]] })
      expect(result.status).toBe(5)
      expect(result.calls).toMatch(commentsCall(646))
      expect(result.calls).not.toMatch(/^api graphql /m)
      expect(outcomeLine(result)).toBe('MERGE-ON-GREEN: no-verdict pr=646 head=f9ecfbda4bc8ba6f77359f1aeb024a1b4a0b8713 exit=5')
    }, SPAWN_TIMEOUT_MS)
  })

  it('ends with an error line, exit 1, when a malformed read throws inside the loop, and does nothing', () => {
    const result = runTool('fresh-green', { args: ['645', 'mezivillager/hacer', '0'], checks: [null] })
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/TypeError: Cannot read properties of null/)
    expect(result.calls).not.toMatch(/^pr (merge|edit) /m)
    expect(outcomeLine(result)).toBe('MERGE-ON-GREEN: error pr=645 head=a75b5930bb8a8e9f6541ccacd957a919d96d2ab9 exit=1')
  }, SPAWN_TIMEOUT_MS)

  it('--dry-run prints the action and does nothing', () => {
    const result = runTool('stale-green', { args: ['646', '--dry-run'] })
    expect(result.status).toBe(0)
    expect(result.stdout).toMatch(/update-branch: ci ran at/)
    expect(result.calls).not.toMatch(/^pr (update-branch|merge|edit) /m)
    expect(outcomeLine(result)).toBe('MERGE-ON-GREEN: dry-run pr=646 head=f9ecfbda4bc8ba6f77359f1aeb024a1b4a0b8713 next=update-branch exit=0')
  }, SPAWN_TIMEOUT_MS)

  it('exits 1 with the usage line when no PR is given', () => {
    const result = runTool('merged', { args: [] })
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/usage/)
    expect(outcomeLine(result)).toBe('MERGE-ON-GREEN: usage pr=- head=- exit=1')
  }, SPAWN_TIMEOUT_MS)
})
