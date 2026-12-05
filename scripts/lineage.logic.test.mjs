import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, it, expect } from 'vitest'
import {
  MALFORMED_BASELINE_FILE, applyFixes, check, checkFailures, classifyPremise, commandDisposition, cutOverDate, downstream, expiryIssue,
  formatCheck, formatTree, holdMalformed, markPulls, matchesExpect, nextRulingId, parseAdr, parseLedger, parseLineage, parsePremises,
  parseRulings, planExpiryUpserts, premisesFor, radius, readMalformedBaseline, readUnlinkedBaseline, shrunkBaseline, sourceKind, subgraph,
  toMermaid, trace, validateGraph, verifyExitCode,
} from './lineage.logic.mjs'
import { checkWorkflow, concurrencyGroups } from './required-checks.logic.mjs'

// The fixtures under scripts/fixtures/lineage/ are small repos, laid out like this one:
//   chains/        the four chains of docs/research/2026-09-24-decision-lineage/REPORT.md §3a, with
//                  real ruling ids and titles from the coordinator's run directories, lineage written
//                  in the REPORT §6 field format — plus a ledger, a template, READMEs that yield nothing
//   adr/           two real ADR headers with the three lineage bullets
//   duplicate-id/  R224 twice, the restatement REPORT §3 measured
//   dangling-id/   a ruling that builds on R9999
//   reverse-links/ the six live ADR headers of the four pairs the survey found without a reverse link
//                  (0007/0008/0009 → 0020, 0012 → 0016), with the forward links typed on 0016 and 0020
//   cut-over/      rulings dated either side of a recorded cut-over date, with and without Builds on:
//   ratchet/       one ruling with Builds on: unknown, and the committed baseline holding that count
// chains/github.json holds PR and issue bodies in `gh … --json number,title,body,url` shape — the
// `Decisions:` and `Introduced by:` lines #469 adds, present for chains (i) and (iii).
const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'lineage')
const REPO = path.join(import.meta.dirname, '..')
// Each CLI test measured ≤0.7 s alone (L049); the child's own timeout stops a hang the test's limit cannot.
const SPAWN_TIMEOUT_MS = 10_000
const SPAWN = { cwd: REPO, encoding: 'utf8', timeout: SPAWN_TIMEOUT_MS }

/** Every file of one fixture repo as `{ path, text }`, repo-relative — what the CLI hands the parser. */
function loadFixture(name) {
  const root = path.join(FIXTURES, name)
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((entry) => entry.split(path.sep).join('/'))
    .filter((file) => file.endsWith('.md'))
    .sort()
    .map((file) => ({ path: file, text: readFileSync(path.join(root, file), 'utf8') }))
}

const fixtureText = (name, file) => readFileSync(path.join(FIXTURES, name, file), 'utf8')
const ids = (items) => items.map((item) => item.id)
/** `R513 amends ADR-0020 §1.5` — an edge as one comparable line. */
const edgeLines = (edges) => edges.map((edge) => [edge.from, edge.kind, edge.to, edge.anchor].filter(Boolean).join(' '))
/** Each `#n` artefact with the decisions citing it, sorted. */
const citations = (graph) =>
  Object.fromEntries(graph.artefacts.filter((a) => a.kind === 'github').map((a) => [a.id, [...a.citedBy].sort()]))

const LOOP = 'docs/decisions/rulings/2026-09-24-hacer-loop.md'
const FOUNDATION = 'docs/decisions/rulings/2026-09-23-hacer-foundation.md'

describe('lineage parsers', () => {
  it('parses an ADR\'s "- **Builds on:** / **Amends:** / **Assumes:**" bullets and its Status', () => {
    const file = 'docs/decisions/0016-browser-qa-in-the-cloud.md'
    const adr = parseAdr(file, fixtureText('adr', file))
    expect(adr.nodes).toEqual([
      {
        id: 'ADR-0016', kind: 'adr', title: 'Browser QA in the cloud is required for critical changes',
        source: `${file}:1`, status: 'Accepted', buildsOn: ['ADR-0013 §4'], amends: ['ADR-0012 §1'], assumes: 'none',
      },
    ])
    // Only the header's bullets are fields: the `- **Amends:**` bullet under ## Context is prose.
    expect(adr.edges).toEqual([
      { from: 'ADR-0016', to: 'ADR-0013', kind: 'builds-on', anchor: '§4', source: `${file}:5` },
      { from: 'ADR-0016', to: 'ADR-0012', kind: 'amends', anchor: '§1', source: `${file}:6` },
    ])
    expect(ids(adr.artefacts)).toEqual(['#220', '#257'])
    expect(adr.errors).toEqual([])

    // The template's `Superseded by [ADR-XXXX]` Status value is the supersedes edge, written on the
    // replaced side; a Status continued on an indented line is one value.
    const replaced = 'docs/decisions/0007-wire-routing-engine-direction.md'
    const old = parseAdr(replaced, fixtureText('adr', replaced))
    expect(old.nodes[0]).toMatchObject({
      id: 'ADR-0007',
      status:
        'Superseded by [ADR-0020](0020-spec-only-writes-read-only-projections.md) — Stages 2–4 cancelled: ' +
        'they were designed for interactive re-routing, and there is no drag',
      buildsOn: 'unknown', amends: null, assumes: null,
    })
    expect(old.edges).toEqual([{ from: 'ADR-0020', to: 'ADR-0007', kind: 'supersedes', source: `${replaced}:3` }])

    // Relations in Status prose — today's ADRs — are not read: not "amends [ADR-…]", not "in part".
    const legacy = parseAdr(
      'docs/decisions/0016-legacy.md',
      '# 0016. Legacy\n\n- **Status:** Accepted — amends [ADR-0012](0012-e2e.md); Superseded in part by [ADR-0099](x.md)\n',
    )
    expect(legacy.nodes[0]).toMatchObject({ buildsOn: null, amends: null, assumes: null })
    expect(legacy.edges).toEqual([])
  })

  it('parses a ruling block: id, title, Builds on (list | none | unknown), Assumes, Amends, Cost if wrong', () => {
    const loop = parseRulings(LOOP, fixtureText('chains', LOOP))
    const ruling = (id) => loop.nodes.find((node) => node.id === id)
    expect(ruling('R513')).toEqual({
      id: 'R513', kind: 'ruling', title: 'The ADR amendment argued back against the spike and was right to',
      source: `${LOOP}:22`, buildsOn: ['R501'], amends: ['ADR-0020 §1.5'], assumes: null,
      costIfWrong: 'the ADR records a capability the lowering does not have.',
    })
    expect(ruling('R517')).toEqual({
      id: 'R517', kind: 'ruling', title: '`gh-merge-on-green` treated every red check as fatal; scoped to required contexts',
      source: `${LOOP}:35`, buildsOn: 'none', amends: null, assumes: ['P-003'],
      costIfWrong: 'the tool merges a PR whose non-required check was actually load-bearing.',
    })
    // A bold field name is the same field.
    expect(ruling('R514').costIfWrong).toBe('one extra small docs round on a document that has already had a review.')
    expect(loop.edges.find((edge) => edge.from === 'R513' && edge.kind === 'amends')).toEqual({
      from: 'R513', to: 'ADR-0020', kind: 'amends', anchor: '§1.5', source: `${LOOP}:24`,
    })
    expect(ids(loop.nodes)).toEqual(['R501', 'R502', 'R503', 'R513', 'R514', 'R517', 'R518', 'R519', 'R520'])
    expect(loop.errors).toEqual([])

    const foundation = parseRulings(FOUNDATION, fixtureText('chains', FOUNDATION))
    const [r398, r399, , r405] = foundation.nodes
    expect(r398).toMatchObject({ id: 'R398', buildsOn: 'unknown', assumes: ['P-001'] })
    expect(r399).toMatchObject({ id: 'R399', buildsOn: ['R398'], costIfWrong: null })
    // An indented line continues the field above it.
    expect(r405.costIfWrong).toBe('one overturned Sonnet verdict, which is the documented trip-wire that moves the rule back.')

    // A value that is not an id is an error, never a silently dropped edge.
    const bad = parseRulings('docs/decisions/rulings/x.md', '## R1 — t\nBuilds on: R2, #403, none\nAssumes: R3\n')
    expect(edgeLines(bad.edges)).toEqual(['R1 builds-on R2'])
    expect(bad.errors.map((error) => [error.kind, error.where])).toEqual([
      ['malformed', ['docs/decisions/rulings/x.md:2']],
      ['malformed', ['docs/decisions/rulings/x.md:2']],
      ['malformed', ['docs/decisions/rulings/x.md:3']],
    ])
  })

  it('parses docs/decisions/premises.md rows: id, premise, verify, expect, recorded, status', () => {
    const file = 'docs/decisions/premises.md'
    const register = parsePremises(file, fixtureText('chains', file))
    expect(ids(register.nodes)).toEqual(['P-001', 'P-002', 'P-003', 'P-004', 'P-005'])
    expect(register.nodes[0]).toEqual({
      id: 'P-001', kind: 'premise', title: "R3F's peer range excludes React 19.3", source: `${file}:11`,
      verify: 'npm view @react-three/fiber peerDependencies.react', expect: '<19.3',
      recorded: '2026-09-21 (#342)', status: 'expired 2026-09-22',
    })
    // A cell is unwrapped only when one code span or one bold run covers all of it.
    expect(register.nodes[2]).toMatchObject({
      title: '`main-rules` requires exactly `ci`, `pr-hygiene`, `browser-qa`', verify: 'gh api …/rulesets/13907542',
      expect: 'those three', recorded: '2026-09-24 (R517)', status: 'holds',
    })
    expect(register.nodes[4]).toMatchObject({ verify: '`pnpm install` on a fixture', expect: 'exit 0' })
    expect(citations(register)).toEqual({ '#342': ['P-001'], '#355': ['P-002'], '#432': ['P-004'], '#455': ['P-005'] })
    expect(register.errors).toEqual([])

    const header = '| Id | Premise | Verify | Expect | Recorded | Status |\n|---|---|---|---|---|---|\n'
    const misnumbered = parsePremises(file, `${header}| P1 | a fact | \`true\` | 0 | 2026-09-25 | holds |\n`)
    expect(misnumbered.nodes).toEqual([])
    expect(misnumbered.errors).toMatchObject([{ kind: 'malformed', id: 'P1', where: [`${file}:3`] }])
  })

  it('parses ledger rows carrying Id and Decision columns', () => {
    const file = 'docs/harness/ledger.md'
    const ledger = parseLedger(file, fixtureText('chains', file))
    expect(ledger.nodes).toEqual([])
    expect(ledger.artefacts).toEqual([
      { id: 'L001', kind: 'ledger-row', date: '2026-09-18', title: 'Four statements in the workspace `CLAUDE.md` were stale for months', source: `${file}:8` },
      { id: 'L006', kind: 'ledger-row', date: '2026-09-18', title: '`pnpm install` in every worktree prints `husky: command not found`', source: `${file}:9` },
      {
        id: 'L048', kind: 'ledger-row', date: '2026-09-23',
        title: "#342's criteria rested on an upstream fact that expired ~31 hours after the issue was written", source: `${file}:10`,
      },
    ])
    // `—` is "no decision known"; the #342 row traces to the premise that expired (#466).
    expect(ledger.edges).toEqual([{ from: 'L048', to: 'P-001', kind: 'introduced-by', source: `${file}:10` }])
    expect(ledger.errors).toEqual([])

    // The live ledger has neither column until #469, so it contributes nothing yet — and no error.
    const today = '| Date | What went wrong | Should have been caught by | Mechanised? |\n|---|---|---|---|\n| 2026-09-18 | a | b | no |\n'
    expect(parseLedger(file, today)).toEqual({ nodes: [], edges: [], artefacts: [], errors: [] })
  })
})

// The four chains, reconstructed. Written by hand from REPORT §3a and the rulings' own text, never
// from the parser's output. Chain (iv) is R517 → R518 → R520 as the REPORT draws it, and R520 also
// amends R517 because its heading says so ("correction to R517").
const CHAIN_NODES = {
  '(i) ADR-0020 §1.5': ['ADR-0020', 'R501', 'R502', 'R503', 'R513', 'R514', 'R519'],
  '(ii) the #342 premise': ['P-001', 'P-005', 'R398', 'R399', 'R400', 'R405', 'R608'],
  '(iii) removeJunction': ['R607'],
  '(iv) R517 → R518 → R520': ['P-003', 'R517', 'R518', 'R520'],
}
const CHAIN_EDGES = {
  '(i) ADR-0020 §1.5': [
    'R501 builds-on ADR-0020 §1.5',
    'R502 builds-on R501',
    'R502 builds-on ADR-0020 §1.8',
    'R503 builds-on R501',
    'R513 builds-on R501',
    'R513 amends ADR-0020 §1.5',
    'R514 builds-on R513',
    'R519 builds-on R514',
  ],
  '(ii) the #342 premise': [
    'R398 assumes P-001',
    'R399 builds-on R398',
    'R400 builds-on R399',
    'R400 assumes P-005',
    'R405 builds-on R400',
    'R608 builds-on R400',
    'R608 assumes P-005',
    'L048 introduced-by P-001',
  ],
  '(iii) removeJunction': ['R607 builds-on ADR-0020 §7.5b'],
  '(iv) R517 → R518 → R520': ['R517 assumes P-003', 'R518 builds-on R517', 'R520 builds-on R518', 'R520 amends R517'],
}

describe('the lineage graph', () => {
  it('the four chains of REPORT §3a, as fixtures, yield the expected node and edge sets', () => {
    const graph = parseLineage(loadFixture('chains'))
    // The template, both READMEs and the fenced example in rulings/README.md yield nothing.
    expect(graph.errors).toEqual([])
    // P-002 and P-004 are in the register; no chain rests on them.
    expect(ids(graph.nodes).sort()).toEqual([...Object.values(CHAIN_NODES).flat(), 'P-002', 'P-004'].sort())
    expect(edgeLines(graph.edges).sort()).toEqual(Object.values(CHAIN_EDGES).flat().sort())
    expect(ids(graph.artefacts.filter((a) => a.kind === 'ledger-row'))).toEqual(['L001', 'L006', 'L048'])
    // Every `#n` a decision's record cites is an artefact of that decision — the associations
    // `radius` (#467) and `verify` (#468) walk to, e.g. P-001 → R398 → #342, R400 → #408, R405 → #409.
    expect(citations(graph)).toEqual({
      '#318': ['ADR-0020'], '#327': ['ADR-0020'], '#372': ['ADR-0020', 'R501', 'R503'],
      '#342': ['P-001', 'R398', 'R399', 'R608'], '#355': ['P-002'], '#432': ['P-004'], '#455': ['P-005', 'R608'],
      '#408': ['R400'], '#409': ['R405'], '#351': ['R405'], '#403': ['R607'], '#410': ['R608'],
      '#362': ['R502'], '#397': ['R503'], '#431': ['R503'], '#374': ['R513', 'R514'], '#433': ['R514', 'R519'],
    })
  })

  it('duplicate ids are an error', () => {
    const graph = parseLineage(loadFixture('duplicate-id'))
    const file = 'docs/decisions/rulings/2026-09-21-hacer-auto.md'
    expect(graph.errors).toEqual([
      { kind: 'duplicate-id', id: 'R224', where: [`${file}:6`, `${file}:13`], message: 'R224 is defined 2 times' },
    ])
    expect(ids(graph.nodes)).toEqual(['R224', 'R225', 'R224'])
  })

  it('a dangling id is an error', () => {
    const graph = parseLineage(loadFixture('dangling-id'))
    const file = 'docs/decisions/rulings/2026-09-25-fixture.md'
    expect(graph.errors).toEqual([
      { kind: 'dangling-id', id: 'R9999', where: [`${file}:9`], message: 'R611 builds-on R9999: no decision has the id R9999' },
    ])
    expect(edgeLines(graph.edges)).toEqual(['R611 builds-on R610', 'R611 builds-on R9999'])
  })

  it('next-id allocates one past the highest existing ruling id', () => {
    expect(nextRulingId(parseLineage(loadFixture('chains')).nodes)).toBe('R609')
    // By number, not by string: R100 is higher than R99. ADR and premise numbers do not count.
    const nodes = [{ id: 'R99', kind: 'ruling' }, { id: 'R100', kind: 'ruling' }, { id: 'ADR-0999', kind: 'adr' }, { id: 'P-900', kind: 'premise' }]
    expect(nextRulingId(nodes)).toBe('R101')
    expect(nextRulingId([])).toBe('R1')
  })

  it('node scripts/lineage.mjs parse --json prints the graph (nodes, edges, artefacts) for the live repo', () => {
    const run = spawnSync(process.execPath, ['scripts/lineage.mjs', 'parse', '--json'], SPAWN)
    const graph = JSON.parse(run.stdout)
    expect(Object.keys(graph)).toEqual(['nodes', 'edges', 'artefacts', 'errors'])
    // Counts are derived from the tree, never pinned: a new ADR or premise must not turn this red
    // (R606's class — a test that reads live state and asserts a constant). Whether the live graph
    // is *sound* is `lineage check` (#467), which starts in warn mode; this only proves it is read.
    const decisions = path.join(REPO, 'docs', 'decisions')
    const adrIds = readdirSync(decisions).filter((file) => /^\d{4}-.+\.md$/.test(file) && !file.startsWith('0000-'))
      .sort().map((file) => `ADR-${file.slice(0, 4)}`)
    const premiseRows = readFileSync(path.join(decisions, 'premises.md'), 'utf8').split('\n').filter((line) => /^\|\s*P-\d+\s*\|/.test(line))
    const rulingHeadings = readdirSync(path.join(decisions, 'rulings'))
      .flatMap((file) => readFileSync(path.join(decisions, 'rulings', file), 'utf8').split('\n'))
      .filter((line) => /^## R\d+/.test(line))
    expect(adrIds.length).toBeGreaterThan(0)
    expect(premiseRows.length).toBeGreaterThan(0)
    expect(ids(graph.nodes.filter((node) => node.kind === 'adr'))).toEqual(adrIds)
    expect(graph.nodes.filter((node) => node.kind === 'premise')).toHaveLength(premiseRows.length)
    expect(graph.nodes.filter((node) => node.kind === 'ruling')).toHaveLength(rulingHeadings.length)
    expect(graph.edges.every((edge) => ['builds-on', 'amends', 'supersedes', 'assumes', 'introduced-by'].includes(edge.kind))).toBe(true)
  }, SPAWN_TIMEOUT_MS)
})

const loadGithub = () => JSON.parse(fixtureText('chains', 'github.json'))
/** One file's lines, out of a `{ path, text }` list. */
const linesOf = (files, file) => files.find((source) => source.path === file).text.split('\n')
const DECISIONS = 'docs/decisions'
const ADR_0020 = `${DECISIONS}/0020-spec-only-writes-read-only-projections.md`

describe('the schema, tightened (#467, from the DL-1 verification)', () => {
  it('an ADR\'s "- **Supersedes:**" bullet is the forward link, and its Status is read only in the template\'s exact form', () => {
    const adr = parseAdr(ADR_0020, '# 0020. Spec-only writes\n\n- **Status:** Accepted\n- **Date:** 2026-09-23\n- **Amends:** ADR-0008 §6, ADR-0009\n- **Supersedes:** ADR-0007\n')
    expect(edgeLines(adr.edges)).toEqual(['ADR-0020 amends ADR-0008 §6', 'ADR-0020 amends ADR-0009', 'ADR-0020 supersedes ADR-0007'])
    expect(adr.edges[2]).toEqual({ from: 'ADR-0020', to: 'ADR-0007', kind: 'supersedes', source: `${ADR_0020}:6` })
    // The node keeps DL-1's shape: Supersedes is a relation, never a lineage claim like Builds on.
    expect(Object.keys(adr.nodes[0])).toEqual(['id', 'kind', 'title', 'source', 'status', 'buildsOn', 'amends', 'assumes'])
    expect(adr.errors).toEqual([])

    // `- **Amended by:**` is the reverse `check --fix` writes: the same relation, stated by the ADR it changes.
    const amended = `${DECISIONS}/0008-scene-graph-routing-testing-layer.md`
    expect(parseAdr(amended, '# 0008. Scene graph\n\n- **Status:** Accepted\n- **Amended by:** ADR-0020\n').edges)
      .toEqual([{ from: 'ADR-0020', to: 'ADR-0008', kind: 'amends', source: `${amended}:4` }])
    // Supersedes names ADRs only.
    expect(parseAdr(ADR_0020, '# 0020. X\n\n- **Supersedes:** R607\n').errors).toMatchObject([{ kind: 'malformed', where: [`${ADR_0020}:3`] }])

    // The Status: only a value that opens with `Superseded by [ADR-NNNN]` is a supersession.
    const status = (value) => edgeLines(parseAdr(`${DECISIONS}/0099-x.md`, `# 0099. X\n\n- **Status:** ${value}\n`).edges)
    expect(status('Superseded by [ADR-0100](0100-y.md) — replaced whole')).toEqual(['ADR-0100 supersedes ADR-0099'])
    expect(status('Accepted — not superseded by ADR-0021')).toEqual([])
    expect(status('Superseded by 2026-10-01 review')).toEqual([])
    // The old prose form names the replacement too late in the value to be read: `check` reports it
    // once the replacement says `Supersedes:`, and `--fix` rewrites it (below).
    expect(status('Accepted — Superseded by [ADR-0020](0020-x.md) (Stages 2–4 cancelled)')).toEqual([])
  })

  it('a relation field spelt any other way is an error, never silently dropped', () => {
    const file = `${DECISIONS}/rulings/x.md`
    // The verifier's input — ADR-style bullets inside a ruling — and a field only an ADR has.
    const rulings = parseRulings(file, '## R1 — t\n- **Builds on:** R2\n- **Assumes:** P-9\nSupersedes: R3\n\n## R2 — u\nBuilds on: none\n')
    expect(rulings.nodes.map((node) => [node.id, node.buildsOn])).toEqual([['R1', null], ['R2', 'none']])
    const misspelt = (line) => `R1: "${line}" is not a relation field as this file writes one — see docs/decisions/README.md#lineage`
    expect(rulings.errors).toEqual([
      { kind: 'malformed', id: 'R1', where: [`${file}:2`], message: misspelt('- **Builds on:** R2') },
      { kind: 'malformed', id: 'R1', where: [`${file}:3`], message: misspelt('- **Assumes:** P-9') },
      { kind: 'malformed', id: 'R1', where: [`${file}:4`], message: misspelt('Supersedes: R3') },
    ])
    // An ADR header: the colon outside the bold, and a ruling-style bare line. Prose below the header is not a field.
    const adr = `${DECISIONS}/0013-x.md`
    const parsed = parseAdr(adr, '# 0013. X\n\n- **Status:** Accepted\n- **Builds on**: ADR-0012\nAmends: ADR-0011\n\n## Context\n- Amends: prose, never a field\n')
    expect(parsed.edges).toEqual([])
    expect(parsed.errors.map((error) => error.where)).toEqual([[`${adr}:4`], [`${adr}:5`]])
  })
})

describe('lineage queries and check (#467)', () => {
  it('trace <ruling> lists its upstream closure with each premise\'s status', () => {
    const graph = parseLineage(loadFixture('chains'))
    // Chain (iv): R520 → R518 → R517 → P-003. R520 also amends R517, which the tree has already shown.
    expect(formatTree(trace(graph, 'R520')).split('\n')).toEqual([
      'R520 — correction to R517: the red non-required checks were NOT a standing problem, and no issue is filed',
      '├─ R518 (builds-on) — my own R517 fix shipped a safety hole; the tool\'s first live run caught it',
      '│  └─ R517 (builds-on) — `gh-merge-on-green` treated every red check as fatal; scoped to required contexts',
      '│     └─ P-003 (assumes) — `main-rules` requires exactly `ci`, `pr-hygiene`, `browser-qa` [holds]',
      '└─ R517 (amends) — see above',
    ])
    // Chain (ii): the premise that expired, and where the record stops — R398 was imported unannotated.
    expect(formatTree(trace(graph, 'R405')).split('\n')).toEqual([
      'R405 — #409 is the first PR tiered under #351\'s new rule',
      '└─ R400 (builds-on) — The real risk is bump ordering, not a version hold, and it survives the premise expiring',
      '   ├─ R399 (builds-on) — #342 closed, not built: its premise expired before any builder opened it',
      '   │  └─ R398 (builds-on) — #342 dispatched with "verify the premise first, and close the issue if it has moved" · Builds on: unknown',
      '   │     └─ P-001 (assumes) — R3F\'s peer range excludes React 19.3 [expired 2026-09-22]',
      '   └─ P-005 (assumes) — `pnpm install` only warns on a peer violation [holds]',
    ])
    expect(trace(graph, 'R9999')).toBeNull()
  })

  it('radius ADR-0020 lists at least #372, R513, PR#433, R514, R519 and #374, as a tree', () => {
    const tree = formatTree(radius(parseLineage(loadFixture('chains'), loadGithub()), 'ADR-0020')).split('\n')
    // Chain (i), and more: R501–R503 sit between the ADR and R513, and R607 (chain iii) rests on §7.5b.
    // Each decision's artefacts: the #n its record cites (a PR shows as PR#n once GitHub says it is
    // one), then — as children — the PRs whose Decisions: line and the issues whose Introduced by: line name it.
    expect(tree).toEqual([
      'ADR-0020 — Spec-only writes, read-only projections',
      '├─ R501 (builds-on §1.5) — The #372 spike executed ADR-0020 §1.5\'s mechanism and found it does not work · cites #372',
      '│  ├─ R502 (builds-on) — Substitution hides a genuine double drive from #362, and that is the sharper finding · cites #362',
      '│  ├─ R503 (builds-on) — Two agents found the same live `main` bug independently, from opposite directions · cites #372, #397, #431',
      '│  └─ R513 (builds-on) — The ADR amendment argued back against the spike and was right to · cites #374',
      '│     └─ R514 (builds-on) — #433\'s nits go in as a briefed builder round, not a merge-as-is and not a fourth review · cites #374, PR#433',
      '│        └─ R519 (builds-on) — #433 merges on its tightening round, with no fourth review · cites PR#433',
      '├─ R502 (builds-on §1.8) — see above',
      '├─ R607 (builds-on §7.5b) — #403 takes option 2, ruled in the brief · cites #403',
      '│  ├─ PR#459 (implements) — fix(store): removeJunction deletes only the wires that would dangle (#403)',
      '│  └─ #462 (introduced-by) — Removing a junction in an imported document still loses the source→sink connection that ran through it',
      '└─ R513 (amends §1.5) — see above',
    ])
    for (const item of ['#372', 'R513', 'PR#433', 'R514', 'R519', '#374']) expect(tree.join('\n')).toContain(item)
  })

  it('radius R607 lists PR#459 and #462', () => {
    // Chain (iii): the repo holds R607 and the #403 it cites; what rests on it is in GitHub bodies —
    // PR #459's Decisions: line and #462's Introduced by: line, the links #469 adds.
    expect(formatTree(radius(parseLineage(loadFixture('chains'), loadGithub()), 'R607')).split('\n')).toEqual([
      'R607 — #403 takes option 2, ruled in the brief',
      '├─ PR#459 (implements) — fix(store): removeJunction deletes only the wires that would dangle (#403)',
      '└─ #462 (introduced-by) — Removing a junction in an imported document still loses the source→sink connection that ran through it',
    ])
    // Without the bodies nothing rests on it — faithful to the repo, and what `--github` is for.
    expect(formatTree(radius(parseLineage(loadFixture('chains')), 'R607'))).toBe('R607 — #403 takes option 2, ruled in the brief')
  })

  it('check: every referenced id resolves; unresolved ids are listed with their file:line', () => {
    const file = `${DECISIONS}/rulings/2026-09-25-fixture.md`
    const report = check(parseLineage(loadFixture('dangling-id')))
    expect(report.findings).toEqual([
      { kind: 'dangling-id', id: 'R9999', where: [`${file}:9`], message: 'R611 builds-on R9999: no decision has the id R9999' },
    ])
    expect(formatCheck(report).split('\n')).toEqual([
      `dangling-id ${file}:9: R611 builds-on R9999: no decision has the id R9999`,
      'LINEAGE: 2 decisions · 0 unlinked · 1 unresolved · 0 superseded-cited',
    ])
    // A PR's Decisions: and an issue's Introduced by: are references too, resolved the same way.
    const github = [
      { number: 900, title: 'a PR', url: 'https://github.com/mezivillager/hacer/pull/900', body: 'Fixes #1\n\nDecisions: R610, R9998\n' },
      { number: 901, title: 'an issue', url: 'https://github.com/mezivillager/hacer/issues/901', body: '- **Introduced by:** R611, not-an-id\n' },
    ]
    expect(check(parseLineage(loadFixture('dangling-id'), github)).findings.map((finding) => [finding.kind, finding.id, finding.where])).toEqual([
      ['malformed', '#901', ['#901:1']],
      ['dangling-id', 'R9999', [`${file}:9`]],
      ['dangling-id', 'R9998', ['PR#900:3']],
    ])
    expect(check(parseLineage(loadFixture('chains'), loadGithub())).summary).toMatchObject({ unresolved: 0 })
  })

  it('check: reverse links agree, and --fix writes the missing amended-by lines', () => {
    const [a7, a8, a9, a12] = [
      '0007-wire-routing-engine-direction', '0008-scene-graph-routing-testing-layer',
      '0009-bus-components-entity-and-wireendpoint-bus', '0012-e2e-tests-manual-only',
    ].map((name) => `${DECISIONS}/${name}.md`)
    const sources = loadFixture('reverse-links')
    const report = check(parseLineage(sources))
    // The four gaps the survey measured (REPORT §5): 0007/0008/0009 omit 0020, 0012 omits 0016.
    expect(report.findings.map((finding) => [finding.kind, finding.id, finding.where])).toEqual([
      ['reverse-link', 'ADR-0007', [`${a7}:1`]],
      ['reverse-link', 'ADR-0008', [`${a8}:1`]],
      ['reverse-link', 'ADR-0009', [`${a9}:1`]],
      ['reverse-link', 'ADR-0012', [`${a12}:1`]],
    ])
    expect(report.findings[0].message).toBe(
      `ADR-0007's Status does not open with "Superseded by [ADR-0020](…)", yet ADR-0020 supersedes it (${ADR_0020}:6) — --fix rewrites it`,
    )
    expect(report.findings[1].message).toBe(`ADR-0008 has no "Amended by: ADR-0020", yet ADR-0020 amends it (${ADR_0020}:5) — --fix writes it`)

    const fixed = applyFixes(sources, report.findings)
    expect(fixed.map((file) => file.path)).toEqual([a7, a8, a9, a12])
    // A superseded ADR's reverse link is the template's Status value; an amended one gains the line.
    expect(linesOf(fixed, a7)[2]).toBe(
      '- **Status:** Superseded by [ADR-0020](0020-spec-only-writes-read-only-projections.md) (Stages 2–4 cancelled: they were designed ' +
        'for interactive re-routing, and there is no drag; Stage 1 shipped and its findings survive inside channel routing)',
    )
    expect(linesOf(fixed, a8).slice(3, 6)).toEqual(['- **Date:** 2026-06-26', '- **Amended by:** ADR-0020', '- **Deciders:** Repo owner / scene-graph-routing-testing session'])
    expect(linesOf(fixed, a9).slice(3, 6)).toEqual(['- **Date:** 2026-06-27', '- **Amended by:** ADR-0020', '- **Deciders:** P05-12a session (bus splitter/joiner)'])
    expect(linesOf(fixed, a12).slice(3, 6)).toEqual(['- **Date:** 2026-09-17', '- **Amended by:** ADR-0016', '- **Deciders:** Repo owner'])
    // Nothing else moves, and the fixed repo agrees with itself.
    for (const { path: file, text } of fixed) {
      expect(text.split('\n').length - linesOf(sources, file).length).toBe(file === a7 ? 0 : 1)
    }
    const after = sources.map((source) => fixed.find((file) => file.path === source.path) ?? source)
    expect(check(parseLineage(after)).findings).toEqual([])

    // A ruling that amends an ADR needs the pointer too — chain (i)'s missing one: R513 amends ADR-0020 §1.5.
    const chains = loadFixture('chains')
    const gaps = check(parseLineage(chains)).findings.filter((finding) => finding.kind === 'reverse-link')
    expect(gaps.map((finding) => finding.message)).toEqual([
      `ADR-0020 has no "Amended by: R513", yet R513 amends it (${LOOP}:24) — --fix writes it`,
    ])
    expect(linesOf(applyFixes(chains, gaps), ADR_0020).slice(4, 6)).toEqual(['- **Builds on:** unknown', '- **Amended by:** R513'])

    // Agreement runs both ways: a reverse link with no forward one is a gap on the deciding side.
    const inline = [
      ['0030-a', '- **Status:** Accepted\n- **Date:** 2026-09-25\n- **Amended by:** ADR-0031'],
      ['0031-b', '- **Status:** Accepted\n- **Date:** 2026-09-25\n- **Builds on:** none'],
      ['0032-c', '- **Status:** Superseded by [ADR-0033](0033-d.md)\n- **Date:** 2026-09-25'],
      ['0033-d', '- **Status:** Accepted\n- **Date:** 2026-09-25'],
    ].map(([name, header]) => ({ path: `${DECISIONS}/${name}.md`, text: `# ${name.slice(0, 4)}. ${name.slice(5)}\n\n${header}\n` }))
    const oneSided = check(parseLineage(inline)).findings
    expect(oneSided.map((finding) => [finding.id, finding.where])).toEqual([
      ['ADR-0031', [`${DECISIONS}/0031-b.md:1`]],
      ['ADR-0033', [`${DECISIONS}/0033-d.md:1`]],
    ])
    const written = applyFixes(inline, oneSided)
    expect(linesOf(written, `${DECISIONS}/0031-b.md`).slice(4, 6)).toEqual(['- **Builds on:** none', '- **Amends:** ADR-0030'])
    expect(linesOf(written, `${DECISIONS}/0033-d.md`).slice(3, 5)).toEqual(['- **Date:** 2026-09-25', '- **Supersedes:** ADR-0032'])
  })

  it('check: a superseded ADR cited from src/ is reported', () => {
    // ADR-0020 supersedes ADR-0007 (its Supersedes: line); ADR-0008 is amended, not superseded.
    const graph = parseLineage(loadFixture('reverse-links'))
    const code = [
      { path: 'src/utils/wiringScheme/core.ts', text: '    // dense, closely-spaced pins on distinct lanes (B-003/B-004, ADR-0007).\nexport const core = 1\n' },
      { path: 'src/utils/wiringScheme/lanes.ts', text: '/**\n * Lane assignment, as ADR-0020 projects it,\n * and docs/decisions/0007-wire-routing-engine-direction.md.\n */\n' },
      { path: 'src/simulation/eval.test.ts', text: '// Not16: 0x0007 in; ADR-00070 and ADR-0008 cite no superseded ADR\n' },
    ]
    const report = check(graph, { code })
    expect(report.findings.filter((finding) => finding.kind === 'superseded-cited')).toEqual([
      { kind: 'superseded-cited', id: 'ADR-0007', where: ['src/utils/wiringScheme/core.ts:1'], message: 'cites ADR-0007, superseded by ADR-0020' },
      { kind: 'superseded-cited', id: 'ADR-0007', where: ['src/utils/wiringScheme/lanes.ts:3'], message: 'cites ADR-0007, superseded by ADR-0020' },
    ])
    expect(report.summary.supersededCited).toBe(2)

    // The live tree, through the CLI. REPORT §5 counted ADR-0007 nine times in seven files; the
    // expectation here is found from the tree independently — every file under src/, whatever its
    // extension — never pinned, so fixing a citation cannot turn this red (R606).
    const run = spawnSync(process.execPath, ['scripts/lineage.mjs', 'check'], SPAWN)
    expect(run.status).toBe(0)
    const printed = run.stdout.split('\n').filter((line) => line.startsWith('superseded-cited ')).map((line) => line.split(' ')[1].replace(/:$/, ''))
    const live = JSON.parse(spawnSync(process.execPath, ['scripts/lineage.mjs', 'parse', '--json'], SPAWN).stdout)
    const replaced = live.edges.filter((edge) => edge.kind === 'supersedes').map((edge) => live.nodes.find((node) => node.id === edge.to))
    const names = replaced.flatMap((node) => [node.id, path.basename(node.source.replace(/:\d+$/, ''), '.md')])
    const found = readdirSync(path.join(REPO, 'src'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(REPO, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
      .flatMap((file) => readFileSync(path.join(REPO, file), 'utf8').split('\n')
        .flatMap((line, i) => (names.some((name) => new RegExp(`\\b${name}\\b`).test(line)) ? [`${file}:${i + 1}`] : [])))
    expect([...new Set(printed)].sort()).toEqual(found.sort())
    expect(printed).toHaveLength(found.length)
  }, SPAWN_TIMEOUT_MS)

  it('check: rulings dated after the cut-over without Builds on: are counted', () => {
    const cutOver = cutOverDate(fixtureText('cut-over', `${DECISIONS}/README.md`))
    expect(cutOver).toBe('2026-09-26')
    // Until #469 records one there is no cut-over, and nothing is counted.
    expect(cutOverDate('- **Cut-over:** none yet — #469 sets it to its merge date')).toBeNull()
    const graph = parseLineage(loadFixture('cut-over'))
    const report = check(graph, { cutOver })
    // A ruling is dated by its file, `<date>-<run>.md`; from the cut-over date on it must carry
    // Builds on:. R801 is older, R803 has the field, and R804's `unknown` has it too (it counts as unlinked).
    const required = 'required from the cut-over, 2026-09-26'
    expect(report.findings).toEqual([
      { kind: 'no-builds-on', id: 'R802', where: [`${DECISIONS}/rulings/2026-09-26-cut-over-day.md:3`], message: `R802 (dated 2026-09-26) has no Builds on: — ${required}` },
      { kind: 'no-builds-on', id: 'R805', where: [`${DECISIONS}/rulings/2026-09-27-after.md:6`], message: `R805 (dated 2026-09-27) has no Builds on: — ${required}` },
    ])
    // Counted, and not one of the LINEAGE line's four numbers.
    expect(report.summary).toMatchObject({ cutOver: '2026-09-26', withoutBuildsOn: 2, decisions: 5, unlinked: 1, unresolved: 0 })
    expect(formatCheck(report).split('\n').at(-1)).toBe('LINEAGE: 5 decisions · 1 unlinked · 0 unresolved · 0 superseded-cited')
    expect(check(graph).summary).toMatchObject({ cutOver: null, withoutBuildsOn: 0 })
  })

  it('graph --mermaid renders chain (iii); graph --json validates against the schema', () => {
    const graph = parseLineage(loadFixture('chains'), loadGithub())
    // Chain (iii) is R607's lineage: the ADR section it rests on, and the PR and issue that name it.
    expect(toMermaid(subgraph(graph, 'R607')).split('\n')).toEqual([
      'flowchart BT',
      '  ADR_0020["ADR-0020 — Spec-only writes, read-only projections"]',
      '  R607["R607 — #403 takes option 2, ruled in the brief"]',
      '  gh459["PR#459 — fix(store): removeJunction deletes only the wires that would dangle (#403)"]',
      '  gh462["#462 — Removing a junction in an imported document still loses the source→sink connection that ran through it"]',
      '  R607 -->|builds-on §7.5b| ADR_0020',
      '  gh459 -->|implements| R607',
      '  gh462 -->|introduced-by| R607',
    ])
    // A quote in a title cannot close its label early.
    const quoted = { nodes: [{ id: 'R1', kind: 'ruling', title: 'say "no"' }, { id: 'R2', kind: 'ruling', title: 't' }], edges: [{ from: 'R2', to: 'R1', kind: 'builds-on' }], artefacts: [] }
    expect(toMermaid(quoted).split('\n')).toContain('  R1["R1 — say #quot;no#quot;"]')

    // graph --json, as the CLI prints it for a whole fixture repo, has the schema's shape…
    const run = spawnSync(process.execPath, ['scripts/lineage.mjs', 'graph', '--json', '--root', path.join(FIXTURES, 'chains')], SPAWN)
    const printed = JSON.parse(run.stdout)
    expect(Object.keys(printed)).toEqual(['nodes', 'edges', 'artefacts'])
    expect(validateGraph(printed)).toEqual([])
    expect(validateGraph(subgraph(graph))).toEqual([])
    // …one edge per relation, however many sides write it…
    expect(printed.edges).toHaveLength(new Set(printed.edges.map((edge) => `${edge.from} ${edge.kind} ${edge.to}`)).size)
    // …and the validator is not vacuous.
    expect(validateGraph({
      nodes: [{ id: 'R-1', kind: 'ruling', title: 't', source: 'x.md:1' }],
      edges: [{ from: 'R-1', to: 'R2', kind: 'depends-on', source: 'x.md:2' }],
      artefacts: [{ id: '403', kind: 'github' }],
    })).toEqual([
      'node R-1: not a ruling id',
      'artefact 403: not a github id',
      'edge R-1 depends-on R2: depends-on is not an edge kind',
      'edge R-1 depends-on R2: R2 is not a node',
    ])
  }, SPAWN_TIMEOUT_MS)

  it('LINEAGE: line unchanged in shape; pnpm run lint red/green follows it', () => {
    const { scripts } = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'))
    expect(scripts['lint:lineage']).toBe('node scripts/lineage.mjs check --summary')
    expect(scripts.lint.split(' && ')).toContain('pnpm run lint:lineage')
    const lint = (...args) => spawnSync(process.execPath, ['scripts/lineage.mjs', 'check', '--summary', ...args], SPAWN)
    // An unresolved id fails it, and the line on stdout is the same one line.
    const dangling = lint('--root', path.join(FIXTURES, 'dangling-id'))
    expect([dangling.status, dangling.stdout]).toEqual([1, 'LINEAGE: 2 decisions · 0 unlinked · 1 unresolved · 0 superseded-cited\n'])
    // The live repo: one line, counting what `parse` reads — every decision, and every `unknown`.
    const live = lint()
    expect(live.status).toBe(0)
    expect(live.stdout).toMatch(/^LINEAGE: \d+ decisions · \d+ unlinked · \d+ unresolved · \d+ superseded-cited\n$/)
    const parsed = JSON.parse(spawnSync(process.execPath, ['scripts/lineage.mjs', 'parse', '--json'], SPAWN).stdout)
    const [, decisions, unlinked] = /^LINEAGE: (\d+) decisions · (\d+) unlinked/.exec(live.stdout)
    expect(Number(decisions)).toBe(parsed.nodes.length)
    expect(Number(unlinked)).toBe(parsed.nodes.filter((node) => node.buildsOn === 'unknown').length)
  }, SPAWN_TIMEOUT_MS)
})

describe('lint:lineage fails (#471)', () => {
  const BASELINE = 'scripts/lineage-unlinked.baseline.json'
  const lint = (root, ...args) => spawnSync(process.execPath, ['scripts/lineage.mjs', 'check', '--summary', '--root', root, ...args], SPAWN)
  const summaryAt = (unlinked) => ({ decisions: 3, unlinked, unresolved: 0, supersededCited: 0, reverseLinks: 0, cutOver: null, withoutBuildsOn: 0 })
  const above = (unlinked, allowed) =>
    `${unlinked} unlinked, above the ${allowed} in ${BASELINE} — a decision's Builds on: names ids or none, never unknown; the baseline only falls`
  const below = (unlinked, allowed) =>
    `${unlinked} unlinked, below the ${allowed} in ${BASELINE} — \`node scripts/lineage.mjs check --shrink\` lowers it to ${unlinked}, so the count holds there`

  it('lint:lineage fails when a ruling dated after the cut-over lacks Builds on:', () => {
    const late = '2 rulings dated from the cut-over (2026-09-26) without Builds on: — `check` without --summary lists each'
    // The fixture's baseline holds its one unlinked ruling (R804), so the cut-over is the only failure.
    const run = lint(path.join(FIXTURES, 'cut-over'))
    expect([run.status, run.stdout, run.stderr]).toEqual([1, 'LINEAGE: 5 decisions · 1 unlinked · 0 unresolved · 0 superseded-cited\n', `check: ${late}\n`])
    const listed = spawnSync(process.execPath, ['scripts/lineage.mjs', 'check', '--root', path.join(FIXTURES, 'cut-over')], SPAWN)
    expect(listed.status).toBe(1)
    expect(listed.stdout).toContain('no-builds-on docs/decisions/rulings/2026-09-27-after.md:6: R805')
    expect(checkFailures(check(parseLineage(loadFixture('cut-over')), { cutOver: '2026-09-26' }).summary, 1)).toEqual([late])
    expect(checkFailures({ ...summaryAt(0), cutOver: '2026-09-26', withoutBuildsOn: 1 }, 0)).toEqual([late.replace('2 rulings', '1 ruling')])
  }, SPAWN_TIMEOUT_MS)

  it('lint:lineage fails on an unresolved id', () => {
    const unresolved = '1 unresolved — every id must resolve; `check` without --summary lists each with its file:line'
    const run = lint(path.join(FIXTURES, 'dangling-id'))
    expect([run.status, run.stderr]).toEqual([1, `check: ${unresolved}\n`])
    expect(checkFailures(check(parseLineage(loadFixture('dangling-id'))).summary, 0)).toEqual([unresolved])
    // Every parse error is unresolved, a duplicate id as much as a dangling one.
    expect(checkFailures(check(parseLineage(loadFixture('duplicate-id'))).summary, 3)).toEqual([unresolved])
  }, SPAWN_TIMEOUT_MS)

  it('the unknown count is a committed baseline; a PR that raises it fails', () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'lineage-ratchet-'))
    try {
      cpSync(path.join(FIXTURES, 'ratchet'), repo, { recursive: true })
      const baseline = () => readFileSync(path.join(repo, BASELINE), 'utf8')
      const rulings = path.join(repo, 'docs/decisions/rulings')
      expect(lint(repo).status).toBe(0)

      // The PR adds one ruling nobody annotated.
      writeFileSync(path.join(rulings, '2026-10-16-pr.md'), '# Rulings — 2026-10-16 pr\n\n## R902 — added by the PR\nBuilds on: unknown\n')
      const raised = lint(repo)
      expect([raised.status, raised.stdout, raised.stderr])
        .toEqual([1, 'LINEAGE: 3 decisions · 2 unlinked · 0 unresolved · 0 superseded-cited\n', `check: ${above(2, 1)}\n`])
      expect(lint(repo, '--shrink').status).toBe(1)
      expect(baseline()).toBe('{\n  "unlinked": 1\n}\n')

      // A PR that lowers it fails until it rewrites the baseline, which then holds the new count.
      rmSync(path.join(rulings, '2026-10-16-pr.md'))
      const fixture = path.join(rulings, '2026-10-01-fixture.md')
      writeFileSync(fixture, readFileSync(fixture, 'utf8').replace('Builds on: unknown', 'Builds on: none'))
      expect([lint(repo).status, lint(repo).stderr]).toEqual([1, `check: ${below(0, 1)}\n`])
      const shrunk = lint(repo, '--shrink')
      expect([shrunk.status, shrunk.stdout])
        .toEqual([0, `wrote ${BASELINE}: 1 → 0 unlinked\nLINEAGE: 2 decisions · 0 unlinked · 0 unresolved · 0 superseded-cited\n`])
      expect(baseline()).toBe('{\n  "unlinked": 0\n}\n')
      expect(lint(repo).status).toBe(0)
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }

    // The count is `unlinked`: decisions whose Builds on: is `unknown`. No file grandfathers nothing.
    expect(readUnlinkedBaseline(null)).toBe(0)
    expect(readUnlinkedBaseline('{\n  "unlinked": 296\n}\n')).toBe(296)
    for (const unreadable of ['', '{', '[]', '296', '{ "unlinked": -1 }', '{ "unlinked": 1.5 }', '{ "unknown": 3 }']) {
      expect(readUnlinkedBaseline(unreadable)).toBeNull()
    }
    expect(checkFailures(summaryAt(1), 1)).toEqual([])
    expect(checkFailures(summaryAt(2), 1)).toEqual([above(2, 1)])
    expect(checkFailures(summaryAt(0), 1)).toEqual([below(0, 1)])
    expect(checkFailures(summaryAt(0), null)).toEqual([`${BASELINE} is not { "unlinked": <count> }`])
    expect(shrunkBaseline(0, 1)).toBe('{\n  "unlinked": 0\n}\n')
    expect([shrunkBaseline(1, 1), shrunkBaseline(2, 1), shrunkBaseline(0, null)]).toEqual([null, null, null])
  }, SPAWN_TIMEOUT_MS)

  it('a missing baseline file is named, and the count it allows is treated as 0 (#699)', () => {
    const missing = `1 unlinked, above 0 — ${BASELINE} is missing, so the count it allows is treated as 0; ` +
      'restore the file, or write the ids each unknown rests on, or none'
    expect(checkFailures(summaryAt(1), 0, { missing: true })).toEqual([missing])
    expect(checkFailures(summaryAt(0), 0, { missing: true })).toEqual([])
    const repo = mkdtempSync(path.join(tmpdir(), 'lineage-missing-'))
    try {
      cpSync(path.join(FIXTURES, 'ratchet'), repo, { recursive: true })
      rmSync(path.join(repo, BASELINE))
      const run = lint(repo)
      expect([run.status, run.stderr]).toEqual([1, `check: ${missing}\n`])
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  }, SPAWN_TIMEOUT_MS)

  it('lint:lineage fails on a ruling in a rulings file not named <YYYY-MM-DD>-<run>.md (#699)', () => {
    const ruling = (id, buildsOn) => `## ${id} — t\n${buildsOn ? `Builds on: ${buildsOn}\n` : ''}Cost if wrong: x\n`
    const files = [
      { path: `${DECISIONS}/rulings/2026-10-15-dated.md`, text: `# Rulings\n\n${ruling('R3', 'R1')}` },
      { path: `${DECISIONS}/rulings/2026-10-15.md`, text: `# Rulings\n\n${ruling('R2', 'none')}` },
      { path: `${DECISIONS}/rulings/README.md`, text: '# Rulings\n\nOne file per run: `<date>-<run>.md`.\n' },
      { path: `${DECISIONS}/rulings/notes.md`, text: `# Rulings — 2026-10-15 notes\n\n${ruling('R1')}` },
    ]
    const named = 'is in a rulings file not named <YYYY-MM-DD>-<run>.md, so the cut-over cannot date it — rename the file'
    const report = check(parseLineage(files), { cutOver: '2026-09-26' })
    expect(report.findings).toEqual([
      { kind: 'undated', id: 'R2', where: [`${DECISIONS}/rulings/2026-10-15.md:3`], message: `R2 ${named}` },
      { kind: 'undated', id: 'R1', where: [`${DECISIONS}/rulings/notes.md:3`], message: `R1 ${named}` },
    ])
    expect(report.summary).toMatchObject({ undated: 2, withoutBuildsOn: 0, unresolved: 0 })
    // The name is a ruling's only date, so it is required with no cut-over recorded too.
    expect(check(parseLineage(files)).summary).toMatchObject({ undated: 2 })
    const undated = (n) => `${n} in a rulings file not named \`<YYYY-MM-DD>-<run>.md\`, which the cut-over cannot date — \`check\` without --summary lists each`
    expect(checkFailures(report.summary, 0)).toEqual([undated('2 rulings')])

    const repo = mkdtempSync(path.join(tmpdir(), 'lineage-undated-'))
    try {
      cpSync(path.join(FIXTURES, 'ratchet'), repo, { recursive: true })
      writeFileSync(path.join(repo, 'docs/decisions/rulings/verify-undated.md'), `# Rulings\n\n${ruling('R902')}`)
      const run = lint(repo)
      expect([run.status, run.stdout, run.stderr])
        .toEqual([1, 'LINEAGE: 3 decisions · 1 unlinked · 0 unresolved · 0 superseded-cited\n', `check: ${undated('1 ruling')}\n`])
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  }, SPAWN_TIMEOUT_MS)
})

const verifyCli = (...args) => spawnSync(process.execPath, ['scripts/lineage.mjs', 'verify', '--root', path.join(FIXTURES, 'verify'), ...args], SPAWN)

/** A premise row of the live register, docs/decisions/premises.md. */
const livePremise = (id) => parsePremises('docs/decisions/premises.md', readFileSync(path.join(REPO, 'docs/decisions/premises.md'), 'utf8'))
  .nodes.find((node) => node.id === id)

/**
 * Stub `gh`, `npm` and `pnpm`, made once: each logs its name to $STUB_LOG; `gh` and `npm` fail as
 * they do with no token or no registry; `pnpm` prints $STUB_PNPM_SAY and exits $STUB_PNPM_CODE.
 */
let stubDir = null
function stubs() {
  if (stubDir) return stubDir
  stubDir = mkdtempSync(path.join(tmpdir(), 'lineage-stub-'))
  const stub = (name, body) => {
    writeFileSync(path.join(stubDir, name), `#!/bin/sh\necho ${name} >> "$STUB_LOG"\n${body}\n`)
    chmodSync(path.join(stubDir, name), 0o755)
  }
  stub('gh', "echo 'gh: To use GitHub CLI in a GitHub Actions workflow, set the GH_TOKEN environment variable.' >&2\nexit 4")
  stub('npm', "echo 'npm error code ENOTFOUND' >&2\nexit 1")
  stub('pnpm', 'echo "$STUB_PNPM_SAY" >&2\nexit "${STUB_PNPM_CODE:-0}"')
  return stubDir
}
afterAll(() => { if (stubDir) rmSync(stubDir, { recursive: true, force: true }) })

/**
 * Run a Verify command offline, the stubs first on PATH and no token: what `classifyPremise` reads,
 * and the calls. Each run spawns bash and node, so the tests using it allow 60 s under a full suite.
 */
function runStubbed(verify, pnpm = { code: 0, say: '' }) {
  const log = path.join(stubs(), `calls-${Math.random().toString(36).slice(2)}.log`)
  const env = {
    ...process.env, PATH: `${stubs()}${path.delimiter}${process.env.PATH}`, GITHUB_TOKEN: '', GH_TOKEN: '',
    STUB_LOG: log, STUB_PNPM_CODE: String(pnpm.code), STUB_PNPM_SAY: pnpm.say,
  }
  const result = spawnSync('bash', ['-c', verify], { cwd: REPO, encoding: 'utf8', env, timeout: 30_000 })
  const calls = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
  return { stdout: result.stdout ?? '', code: result.status, timedOut: result.error?.code === 'ETIMEDOUT', calls }
}

describe('lineage verify (#468)', () => {
  const premise = (expect, extra = {}) => ({ id: 'P-001', title: 'range', verify: 'npm view x', expect, ...extra })

  it('verify: a premise whose Verify output does not match Expect is EXPIRED', () => {
    // The day-one shape: the registry answers a wider peer range than the premise recorded.
    expect(classifyPremise(premise('<19.3'), { stdout: '>=19 <19.4\n', code: 0 }).status).toBe('expired')
    expect(classifyPremise(premise('absent'), { stdout: 'present\n', code: 0 }).status).toBe('expired')
  })

  it('verify: a premise whose Verify command fails or times out is UNVERIFIABLE, never EXPIRED', () => {
    const failing = { id: 'P-004', title: 'status', verify: 'gh api …', expect: '422' }
    expect(classifyPremise(failing, { stdout: '500', code: 1 }).status).toBe('unverifiable')
    expect(classifyPremise(failing, { stdout: '422', code: null, timedOut: true }).status).toBe('unverifiable')
    expect(classifyPremise(failing, { stdout: '', code: 0, error: 'spawn ENOENT' }).status).toBe('unverifiable')
    expect(classifyPremise(failing, { stdout: 'wrong', code: 2 }).status).not.toBe('expired')
  })

  it('verify: Expect supports exact, regex and semver-range matching', () => {
    expect(matchesExpect('absent', 'absent')).toBe(true)
    expect(matchesExpect(' present ', 'present')).toBe(true)
    expect(matchesExpect('present', 'absent')).toBe(false)
    expect(matchesExpect('those three', 'those three')).toBe(true)
    expect(matchesExpect('422', '422')).toBe(true)
    expect(matchesExpect('27', '^[1-9][0-9]*$')).toBe(true)
    expect(matchesExpect('0', '^[1-9][0-9]*$')).toBe(false)
    expect(matchesExpect('foo', '/^fo+$/')).toBe(true)
    expect(matchesExpect('19.2.0', '<19.3')).toBe(true)
    expect(matchesExpect('19.3.0', '<19.3')).toBe(false)
    expect(matchesExpect('>=19 <19.4', '<19.3')).toBe(false)
    expect(matchesExpect('<19.2', '<19.3')).toBe(true)
    expect(matchesExpect('<19.3', '<19.3')).toBe(true)
    expect(matchesExpect('1.2.3', '^1.2.0')).toBe(true)
    expect(matchesExpect('2.0.0', '^1.2.0')).toBe(false)
    expect(matchesExpect('0.2.9', '^0.2.3')).toBe(true)
    expect(matchesExpect('0.3.0', '^0.2.3')).toBe(false)
    expect(matchesExpect('1.2.9', '~1.2.3')).toBe(true)
    expect(matchesExpect('1.3.0', '~1.2.3')).toBe(false)
  })

  it('verify: an expired premise lists its dependents transitively through builds-on and assumes', () => {
    const graph = {
      nodes: [
        { id: 'P-001', kind: 'premise', title: 'range' },
        { id: 'R1', kind: 'ruling', title: 'assumes the premise' },
        { id: 'R2', kind: 'ruling', title: 'builds on the assumer' },
        { id: 'R3', kind: 'ruling', title: 'amends only' },
      ],
      edges: [
        { from: 'R1', to: 'P-001', kind: 'assumes' },
        { from: 'R2', to: 'R1', kind: 'builds-on' },
        { from: 'R3', to: 'R1', kind: 'amends' },
      ],
      artefacts: [
        { id: '#342', kind: 'github', citedBy: ['R1'] },
        { id: '#408', kind: 'github', citedBy: ['R2'] },
        { id: '#409', kind: 'github', title: 'group', citedBy: ['R2'] },
      ],
      errors: [],
    }
    // Amends is not a "rests on" edge. A pull request is labelled once GitHub says it is one.
    expect(downstream(markPulls(graph, ['#409']), 'P-001')).toEqual(['R1', '#342', 'R2', '#408', 'PR#409'])
  })

  it('verify --for #<issue> checks only the premises the issue\'s decisions rest on', () => {
    const graph = {
      nodes: [
        { id: 'P-001', kind: 'premise', title: 'a' },
        { id: 'P-002', kind: 'premise', title: 'b' },
        { id: 'P-005', kind: 'premise', title: 'c' },
        { id: 'R1', kind: 'ruling', title: 'root' },
        { id: 'R2', kind: 'ruling', title: 'child' },
      ],
      edges: [
        { from: 'R1', to: 'P-001', kind: 'assumes' },
        { from: 'R2', to: 'R1', kind: 'builds-on' },
        { from: 'R2', to: 'P-005', kind: 'assumes' },
        { from: 'R9', to: 'P-002', kind: 'assumes' },
        { from: '#342', to: 'R2', kind: 'introduced-by' },
      ],
      artefacts: [{ id: '#342', kind: 'github', citedBy: ['R2'] }],
      errors: [],
    }
    expect(premisesFor(graph, '#342')).toEqual(['P-001', 'P-005'])
    expect(premisesFor(graph, '342')).toEqual(['P-001', 'P-005'])
    expect(premisesFor(graph, '#999')).toEqual([])
    const scoped = verifyCli('--for', '#342')
    expect(scoped.status).toBe(0)
    expect(scoped.stdout).toContain('P-001 EXPIRED')
    expect(scoped.stdout).not.toContain('P-002')
  }, SPAWN_TIMEOUT_MS)

  it('verify --strict exits 1 when anything is expired; plain verify exits 0 and prints the report', () => {
    const plain = verifyCli()
    expect(plain.status).toBe(0)
    expect(plain.stdout).toContain('P-001 EXPIRED')
    expect(plain.stdout).toContain('P-002 HOLDS')
    expect(plain.stdout).toContain('P-009 UNVERIFIABLE')
    expect(plain.stdout).toContain('P-006 MANUAL')
    expect(plain.stdout).toContain('VERIFY: 1 holds · 1 expired · 1 unverifiable · 1 manual · 0 skipped')
    expect(verifyExitCode([{ status: 'expired' }, { status: 'manual' }, { status: 'skipped' }], false)).toBe(0)
    const strict = verifyCli('--strict')
    expect(strict.status).toBe(1)
    expect(strict.stdout).toContain('P-001 EXPIRED')
    expect(verifyExitCode([{ status: 'expired' }], true)).toBe(1)
    expect(verifyExitCode([{ status: 'manual' }, { status: 'unverifiable' }, { status: 'skipped' }], true)).toBe(0)
  }, 60_000)

  it('verify: a manual premise is manual — not expired, not holding, and not a failure', () => {
    const manual = { id: 'P-006', title: 'meter', verify: 'manual — read the tab', expect: '2026-09-25T03:00:00Z' }
    expect(commandDisposition(manual.verify, { token: true })).toBe('manual')
    expect(commandDisposition(manual.verify, { token: false })).toBe('manual')
    const row = classifyPremise(manual, { stdout: 'no', code: 1 })
    expect(row.status).toBe('manual')
    expect(['expired', 'holds', 'unverifiable']).not.toContain(row.status)
    expect(verifyExitCode([row], true)).toBe(0)
  })

  it('verify: a gh premise with no token is skipped — not expired, not holding, and not unverifiable', () => {
    const verify = 'gh pr list --state merged --limit 60'
    expect(commandDisposition(verify, { token: false })).toBe('skipped')
    expect(commandDisposition(verify, { token: true })).toBe('run')
    expect(commandDisposition('npm view react version', { token: false })).toBe('run')
    const row = classifyPremise({ id: 'P-007', title: 'verdicts', verify, expect: '^[1-9][0-9]*$' }, { skipped: true, reason: 'no token' })
    expect(row.status).toBe('skipped')
    expect(['expired', 'holds', 'unverifiable']).not.toContain(row.status)
    expect(verifyExitCode([row], true)).toBe(0)
  })

  it('verify: expiry opens or updates one issue per premise, idempotently', () => {
    const issue = expiryIssue(
      { id: 'P-001', title: "R3F's peer range excludes React 19.3", expect: '<19.3', output: '>=19 <19.4' },
      ['#342', '#408', 'PR#409'],
    )
    expect(issue.title).toBe("Premise expired: P-001 — R3F's peer range excludes React 19.3")
    expect(issue.labels).toEqual(['project:lineage'])
    expect(issue.body).toContain('#342')
    expect(issue.body).toContain('#408')
    expect(issue.body).toContain('PR#409')
    const created = planExpiryUpserts([], [issue])
    expect(created).toEqual([{ action: 'create', title: issue.title, body: issue.body, labels: ['project:lineage'] }])
    const again = planExpiryUpserts([{ number: 12, title: issue.title, state: 'open' }], [issue])
    expect(again).toEqual([{ action: 'update', number: 12, body: issue.body }])
    const duplicate = planExpiryUpserts([
      { number: 12, title: issue.title, state: 'open' },
      { number: 13, title: issue.title, state: 'open' },
    ], [issue])
    expect(duplicate).toEqual([{ action: 'update', number: 12, body: issue.body }])
  })

  it('lineage-verify.yml runs on a weekly schedule and workflow_dispatch, never on pull_request', () => {
    const yml = readFileSync(path.join(REPO, '.github/workflows/lineage-verify.yml'), 'utf8')
    const cron = /cron:\s*'([^']+)'/.exec(yml)?.[1]
    expect(cron?.split(/\s+/)).toHaveLength(5)
    expect(cron.split(/\s+/)[4]).not.toBe('*')
    expect(yml).toMatch(/workflow_dispatch:/)
    expect(yml).not.toMatch(/pull_request/)
  })

  it('verify: a failed registry lookup in P-005\'s check is UNVERIFIABLE, never EXPIRED', () => {
    const peer = livePremise('P-005')
    for (const say of [
      'ERR_PNPM_META_FETCH_FAIL  GET https://registry.npmjs.org/react: request to https://registry.npmjs.org/react failed',
      'ERR_PNPM_FETCH_429  GET https://registry.npmjs.org/react: Too Many Requests - 429',
    ]) {
      const run = runStubbed(peer.verify, { code: 1, say })
      expect(run.calls).toContain('pnpm')
      expect(run.code).not.toBe(0)
      expect(classifyPremise(peer, run).status).toBe('unverifiable')
    }
  }, 60_000)

  it('verify: a peer-dependency failure in P-005\'s check is EXPIRED, and a clean install holds', () => {
    const peer = livePremise('P-005')
    const refused = runStubbed(peer.verify, { code: 1, say: 'ERR_PNPM_PEER_DEP_ISSUES  Unmet peer dependencies' })
    expect([refused.code, refused.stdout]).toEqual([0, 'exit 1'])
    expect(classifyPremise(peer, refused).status).toBe('expired')
    const clean = runStubbed(peer.verify, { code: 0, say: 'Done' })
    expect(classifyPremise(peer, clean).status).toBe('holds')
  }, 60_000)

  it('verify: a command that exits 0 with empty output is UNVERIFIABLE, never EXPIRED', () => {
    // `npm view` on a field the package no longer has prints nothing and exits 0.
    expect(classifyPremise(premise('<19.3'), { stdout: '', code: 0 }).status).toBe('unverifiable')
    expect(classifyPremise(premise('absent'), { stdout: '  \n', code: 0 }).status).toBe('unverifiable')
    expect(classifyPremise(premise('absent'), { stdout: 'present', code: 0 }).status).toBe('expired')
  })

  it('verify: every register premise whose check calls gh is skipped without a token, not unverifiable', () => {
    const premises = parsePremises('docs/decisions/premises.md', readFileSync(path.join(REPO, 'docs/decisions/premises.md'), 'utf8')).nodes
    const callsGh = premises
      .filter((premise) => commandDisposition(premise.verify, { token: true }) === 'run')
      .filter((premise) => runStubbed(premise.verify).calls.includes('gh'))
      .map((premise) => premise.id)
    // Not vacuous: P-003 and P-004 call gh inside checks.mjs, P-007 and P-008 in the Verify text.
    expect(callsGh).toEqual(expect.arrayContaining(['P-003', 'P-004', 'P-007', 'P-008']))
    for (const id of callsGh) expect([id, commandDisposition(livePremise(id).verify, { token: false })]).toEqual([id, 'skipped'])
    expect(commandDisposition(livePremise('P-002').verify, { token: false })).toBe('run')
    expect(commandDisposition(livePremise('P-005').verify, { token: false })).toBe('run')
  }, 60_000)

  it('lineage-verify.yml queues an overlapping run in one concurrency group, so an expiry is filed once', () => {
    const yml = readFileSync(path.join(REPO, '.github/workflows/lineage-verify.yml'), 'utf8')
    // One group for every run, whatever the ref: a manual dispatch waits for the cron run, and is not cancelled by it.
    expect(concurrencyGroups(yml)).toEqual(['lineage-verify'])
    expect(yml).toMatch(/cancel-in-progress:\s*false/)
    // It posts no required context, so #530's rule against shared groups does not reach it.
    expect(checkWorkflow('lineage-verify.yml', yml)).toEqual([])
  })
})

describe('a Decisions: line may name an inbox or judge entry (#1049)', () => {
  const inboxText = (prefix, entries) => [
    '# Inbox', '', '## Entry format', '', '```markdown', `### ${prefix}-NNN · <proposal>`, '- **Status:** proposed | approved | filed (#n)', '```', '',
    ...entries.flatMap((id) => [`### ${id} · an entry`, '- **Status:** approved', '']),
  ].join('\n')
  const HARNESS = 'docs/harness/harness-inbox.md'
  const JUDGE = 'docs/harness/judge-inbox.md'
  const INBOX_SOURCES = [{ path: HARNESS, text: inboxText('HRN', ['HRN-016']) }, { path: JUDGE, text: inboxText('JDG', ['JDG-013']) }]
  const pull = (number, line) => ({ number, title: `PR ${number}`, url: `https://github.com/mezivillager/hacer/pull/${number}`, body: `Fixes #1\n\n${line}\n` })
  const errorsOf = (graph) => graph.errors.map(({ kind, id, value }) => [kind, id, value])

  it('reads every inbox through parseInbox, each entry an inbox-entry artefact defined like a ledger row', () => {
    expect(['fidelity', 'harness', 'product', 'judge'].map((name) => sourceKind(`docs/harness/${name}-inbox.md`))).toEqual(Array(4).fill('inbox'))
    expect(sourceKind('docs/harness/other-inbox.md')).toBeNull()
    const graph = parseLineage(INBOX_SOURCES)
    expect(graph.artefacts.filter((artefact) => artefact.kind === 'inbox-entry')).toEqual([
      { id: 'HRN-016', kind: 'inbox-entry', title: 'an entry', status: 'approved', source: `${HARNESS}:10` },
      { id: 'JDG-013', kind: 'inbox-entry', title: 'an entry', status: 'approved', source: `${JUDGE}:10` },
    ])
    expect(graph.errors).toEqual([])
  })

  it('HRN-016 (#834) and JDG-013 write an implements edge and no error, and the graph keeps to the schema', () => {
    const graph = parseLineage(INBOX_SOURCES, [pull(902, 'Decisions: HRN-016 (#834)'), pull(1045, '- **Decisions:** JDG-013')])
    expect(edgeLines(graph.edges)).toEqual(['#902 implements HRN-016', '#1045 implements JDG-013'])
    expect(graph.errors).toEqual([])
    expect(validateGraph(graph)).toEqual([])
  })

  it('an inbox-shaped id with no entry is dangling-id', () => {
    expect(errorsOf(parseLineage(INBOX_SOURCES, [pull(903, 'Decisions: HRN-999')]))).toEqual([['dangling-id', 'HRN-999', undefined]])
  })

  it('prose after none, a range and a ruling with a note stay malformed, each naming its value', () => {
    const lines = ['Decisions: none. This implements the panel approval', 'Decisions: R843–R851', 'Decisions: R850 (the panel rule)', 'Decisions: HRN-016(#834)']
    expect(errorsOf(parseLineage(INBOX_SOURCES, lines.map((line, k) => pull(910 + k, line))))).toEqual([
      ['malformed', '#910', 'none. This implements the panel approval'],
      ['malformed', '#911', 'R843–R851'],
      ['malformed', '#912', 'R850 (the panel rule)'],
      ['malformed', '#913', 'HRN-016(#834)'],
    ])
  })

  it('takes an inbox id only on a Decisions: line', () => {
    const rulings = parseRulings(`${DECISIONS}/rulings/2026-10-30-x.md`, '## R1 — t\nBuilds on: HRN-016\n')
    expect(errorsOf(rulings)).toEqual([['malformed', 'R1', 'HRN-016']])
  })

  it('an inbox parseInbox refuses is an error at its line, not a crash', () => {
    const broken = `${inboxText('HRN', [])}\n### HRN-016 · no status\n`
    expect(parseLineage([{ path: HARNESS, text: broken }]).errors).toMatchObject([{ kind: 'malformed', where: [`${HARNESS}:10`] }])
  })
})

describe('the malformed baseline holds history (#1049)', () => {
  const pull = (number, line) => ({ number, title: `PR ${number}`, url: `https://github.com/mezivillager/hacer/pull/${number}`, body: `${line}\n` })
  const errorsOf = (graph) => graph.errors.map(({ kind, id, value }) => [kind, id, value])

  it('holds a listed error, keeps a new one, and reports a row nothing matches any more', () => {
    const graph = parseLineage([], [pull(815, 'Decisions: R843–R851'), pull(816, 'Decisions: R1–R2')])
    const held = holdMalformed(graph, [{ item: '#815', value: 'R843–R851' }, { item: '#9', value: 'gone' }])
    expect(errorsOf(held)).toEqual([['malformed', '#816', 'R1–R2'], ['stale-baseline', '#9', 'gone']])
    expect(held.errors[1].where).toEqual([MALFORMED_BASELINE_FILE])
    expect(errorsOf(holdMalformed(graph, [{ item: '#815', value: 'R843–R851' }, { item: '#816', value: 'R1–R2' }]))).toEqual([])
  })

  it('reads { malformed: [{ item, value }] }, nothing from a missing file, and null from any other shape', () => {
    expect(readMalformedBaseline(null)).toEqual([])
    expect(readMalformedBaseline('{ "malformed": [{ "item": "#1", "value": "x" }] }')).toEqual([{ item: '#1', value: 'x' }])
    for (const text of ['[]', 'nope', '{ "malformed": {} }', '{ "malformed": [{ "item": 1, "value": "x" }] }', '{ "malformed": [{ "item": "#1" }] }']) {
      expect(readMalformedBaseline(text)).toBeNull()
    }
    expect(errorsOf(holdMalformed(parseLineage([]), null))).toEqual([['unreadable-baseline', MALFORMED_BASELINE_FILE, undefined]])
  })

  it('commits one row per line, each a PR or issue and one value, none twice', () => {
    const text = readFileSync(path.join(REPO, MALFORMED_BASELINE_FILE), 'utf8')
    const rows = readMalformedBaseline(text)
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((row) => /^#\d+$/.test(row.item))).toBe(true)
    expect(new Set(rows.map((row) => JSON.stringify(row))).size).toBe(rows.length)
    expect(text.split('\n').filter((line) => line.includes('"item"'))).toHaveLength(rows.length)
  })
})
