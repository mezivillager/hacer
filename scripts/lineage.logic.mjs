// Decision Lineage (epic #457): the pure logic of scripts/lineage.mjs — no I/O, unit-tested in
// lineage.logic.test.mjs over the fixture repos in scripts/fixtures/lineage/. The model is
// docs/research/2026-09-24-decision-lineage/REPORT.md §6; the schema a writer follows is the
// "Lineage" section of docs/decisions/README.md.
//
// Each parser turns one file into a partial graph { nodes, edges, artefacts, errors }; parseLineage
// merges them and adds the two checks only the whole set can make: duplicate ids and dangling ids.
// The operations of REPORT §7 follow: trace, radius, check (and the verdict it exits with), graph.

import { INBOXES, InboxError, parseInbox } from './inbox.logic.mjs'

/** A decision id as a relation writes it, optionally followed by a section: `ADR-0020 §1.5`. */
const REF = /^(ADR-\d{4}|R\d+|P-\d+)(?:\s+(§\S+))?$/
/** An inbox entry a `Decisions:` line may name, optionally followed by its issue: `HRN-016 (#834)`. */
const INBOX_REF = /^((?:FID|HRN|PRD|JDG)-\d+)(?: \(#\d+\))?$/
/** An issue or PR number — not a cross-repo `owner/repo#n`, not an HTML entity. */
const GITHUB_REF = /(?<![\w&/])#(\d+)\b/g
/** The template's Status value for a replaced ADR: the one relation a Status still carries. */
const SUPERSEDED_BY = /^Superseded by \[?ADR-(\d{4})\b/gi
/** An ADR header bullet: `- **Builds on:** …`. */
const ADR_FIELD = /^- \*\*([^*:]+):\*\*\s*(.*)$/
/** A ruling's field line; a bold name is the same field. */
const RULING_FIELD = /^(?:\*\*)?(Builds on|Amends|Assumes|Cost if wrong):(?:\*\*)?\s*(.*)$/i
/** A PR's or issue's links to decisions (#469) — bold, listed or bare — and any spelling of a relation field at all. */
const GITHUB_FIELD = /^\s*(?:[-*]\s+)?(?:\*\*)?(Decisions|Introduced by):(?:\*\*)?\s*(.*)$/i
const LOOSE_FIELD = /^\s*(?:[-*+]\s+)?[*_]*(?:builds on|amends|assumes|supersedes|amended by)[*_]*\s*:/i
/** Each relation field: its name, the node key its value is kept under, the edge it writes. */
const RELATIONS = [['Builds on', 'buildsOn', 'builds-on'], ['Amends', 'amends', 'amends'], ['Assumes', 'assumes', 'assumes']]
/** An ADR's two more, edges only — `Amended by:` names the far end: in ADR-0008, `Amended by: ADR-0020` is ADR-0020
 *  amends ADR-0008 — and what a relation may name, where not any decision id. */
const ADR_RELATIONS = [...RELATIONS, ['Supersedes', null, 'supersedes'], ['Amended by', null, 'amends', true]]
const TARGETS = {
  Assumes: [/^P-/, 'a premise id (P-<n>)'], Supersedes: [/^ADR-/, 'an ADR id (ADR-NNNN)'], 'Amended by': [/^(ADR|R)/, 'an ADR or ruling id'],
  Decisions: [/./, 'a decision id (ADR-NNNN, R<n> or P-<n>, optionally then §section) or an inbox id (HRN-016, optionally then (#n))'],
}
/** What a ledger row's `Decision` cell holds when no decision is known (#466). */
const NO_DECISION = ['', '—', '-']

const emptyGraph = () => ({ nodes: [], edges: [], artefacts: [], errors: [] })
const at = (file, line) => `${file}:${line}`
const malformed = (id, file, line, message, extra = {}) => ({ kind: 'malformed', id, where: [at(file, line)], message, ...extra })
const fileOf = (source) => source.replace(/:\d+$/, '')
const byNumber = (a, b) => a.localeCompare(b, 'en', { numeric: true })
/** A PR shows as `PR#n` once GitHub says it is one. */
const labelOf = (item) => (item.type === 'pr' ? `PR${item.id}` : item.id)

/** Which parser reads a repo-relative path, or null. The ADR template (0000) is not a decision. */
export function sourceKind(file) {
  if (/^docs\/decisions\/rulings\/.+\.md$/.test(file)) return 'rulings'
  if (file === 'docs/decisions/premises.md') return 'premises'
  if (file === 'docs/harness/ledger.md') return 'ledger'
  if (INBOXES.some((inbox) => inbox.file === file)) return 'inbox'
  return /^docs\/decisions\/(?!0000-)\d{4}-[^/]+\.md$/.test(file) ? 'adr' : null
}

/** The lines with fenced code blanked: an example is never read as a decision, and line numbers hold. */
function proseLines(text) {
  let fence = null
  return text.split(/\r?\n/).map((line) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence === null && !mark) return line
    if (fence === null) fence = mark
    else if (mark?.[0] === fence[0] && mark.length >= fence.length) fence = null
    return ''
  })
}

/** The field lines in lines[from, to) — `pattern` captures name and value — each joined with the indented lines continuing it. */
function readFields(lines, from, to, pattern) {
  const fields = []
  let open = null
  for (let i = from; i < to; i++) {
    const match = pattern.exec(lines[i])
    if (match) fields.push((open = { name: match[1].toLowerCase(), value: match[2].trim(), line: i + 1, last: i + 1 }))
    else if (open && /^\s+\S/.test(lines[i])) Object.assign(open, { value: `${open.value} ${lines[i].trim()}`.trim(), last: i + 1 })
    else open = null
  }
  return fields
}

/** Every line in lines[from, to) spelling a relation field otherwise than `pattern` reads one: an error, never dropped. */
function misspelt(graph, id, lines, from, to, pattern, file) {
  for (let i = from; i < to; i++) {
    const message = `${id}: "${lines[i].trim()}" is not a relation field as this file writes one — see docs/decisions/README.md#lineage`
    if (LOOSE_FIELD.test(lines[i]) && !pattern.test(lines[i])) graph.errors.push(malformed(id, file, i + 1, message))
  }
}

/** A relation's value: `none`, `unknown`, or its refs as written. */
const refList = (value) => (/^(none|unknown)$/i.test(value) ? value.toLowerCase() : value.split(',').map((ref) => ref.trim()))

/** The edges a relation's refs write; a ref that is not an id — or not one its field takes — is an error, never a dropped edge. */
function link(graph, from, kind, label, refs, file, line, far = false) {
  const [allowed, wanted] = TARGETS[label] ?? [/./, 'a decision id (ADR-NNNN, R<n> or P-<n>, optionally then §section)']
  for (const ref of Array.isArray(refs) ? refs : []) {
    const [, to, anchor] = REF.exec(ref) ?? (label === 'Decisions' ? INBOX_REF.exec(ref) : null) ?? []
    const ends = far ? { from: to, to: from } : { from, to }
    if (to && allowed.test(to)) graph.edges.push({ ...ends, kind, ...(anchor && !far && { anchor }), source: at(file, line) })
    else graph.errors.push(malformed(from, file, line, `${from}: "${ref}" in ${label} is not ${wanted}`, { field: label, value: ref }))
  }
}

/** A decision's relation fields as node keys (null when absent) and as typed edges. */
function relate(graph, node, fields, file, relations = RELATIONS) {
  for (const [label, key, kind, far] of relations) {
    const [field, repeated] = fields.filter((candidate) => candidate.name === label.toLowerCase())
    if (repeated) graph.errors.push(malformed(node.id, file, repeated.line, `${node.id}: ${label} is written twice`))
    if (key) node[key] = field ? refList(field.value) : null
    if (field) link(graph, node.id, kind, label, refList(field.value), file, field.line, far)
  }
}

/** Every `#n` in a decision's record, as artefacts citing back to it. */
function cited(lines, id) {
  const numbers = new Set(Array.from(lines.join('\n').matchAll(GITHUB_REF), (match) => match[1]))
  return [...numbers].map((number) => ({ id: `#${number}`, kind: 'github', citedBy: [id] }))
}

/** One ADR: the bullets above its first `##` section, and the supersedes edge its Status names. */
export function parseAdr(file, text) {
  const graph = emptyGraph()
  const lines = proseLines(text)
  const id = `ADR-${/(\d{4})-[^/]*$/.exec(file)[1]}`
  const titleAt = Math.max(0, lines.findIndex((line) => /^# /.test(line)))
  const end = lines.findIndex((line) => /^## /.test(line))
  const fields = readFields(lines, 0, end < 0 ? lines.length : end, ADR_FIELD)
  const status = fields.find((field) => field.name === 'status')
  const title = lines[titleAt].replace(/^#\s+(\d{4}\.\s*)?/, '')
  const node = { id, kind: 'adr', title, source: at(file, titleAt + 1), status: status?.value ?? null }
  relate(graph, node, fields, file, ADR_RELATIONS)
  misspelt(graph, id, lines, 0, end < 0 ? lines.length : end, ADR_FIELD, file)
  for (const [, number] of (status?.value ?? '').matchAll(SUPERSEDED_BY)) {
    graph.edges.push({ from: `ADR-${number}`, to: id, kind: 'supersedes', source: at(file, status.line) })
  }
  graph.nodes.push(node)
  graph.artefacts.push(...cited(lines, id))
  return graph
}

/** Every `## R<n> — <title>` block of a rulings file; a block runs to the next `#` or `##` heading. */
export function parseRulings(file, text) {
  const graph = emptyGraph()
  const lines = proseLines(text)
  const heads = lines.flatMap((line, i) => (/^#{1,2} /.test(line) ? [i] : []))
  heads.forEach((head, k) => {
    const heading = /^## (R\d+)\b\s*(.*)$/.exec(lines[head])
    if (!heading) return
    const end = heads[k + 1] ?? lines.length
    const fields = readFields(lines, head + 1, end, RULING_FIELD)
    const node = { id: heading[1], kind: 'ruling', title: heading[2].replace(/^[—–:-]\s*/, ''), source: at(file, head + 1) }
    relate(graph, node, fields, file)
    misspelt(graph, node.id, lines, head + 1, end, RULING_FIELD, file)
    node.costIfWrong = fields.find((field) => field.name === 'cost if wrong')?.value ?? null
    graph.nodes.push(node)
    graph.artefacts.push(...cited(lines.slice(head, end), node.id))
  })
  return graph
}

/** A table row's cells: split on unescaped pipes; a cell wholly inside one code span or one bold run is unwrapped. */
const cells = (line) =>
  line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'))
    .map((cell) => /^\*\*([^*]+)\*\*$/.exec(cell)?.[1] ?? /^`([^`]+)`$/.exec(cell)?.[1] ?? cell)

/** The rows of the first table whose header names every column in `required`, keyed by lower-cased header. */
function readTable(lines, required) {
  const isRow = (line) => line.trim().startsWith('|')
  const head = lines.findIndex((line) => isRow(line) && required.every((name) => cells(line).some((cell) => cell.toLowerCase() === name)))
  if (head < 0) return []
  const names = cells(lines[head]).map((cell) => cell.toLowerCase())
  const rows = []
  for (let i = head + 2; i < lines.length && isRow(lines[i]); i++) {
    const values = cells(lines[i])
    rows.push({ line: i + 1, ...Object.fromEntries(names.map((name, k) => [name, values[k] ?? ''])) })
  }
  return rows
}

/** The rows of docs/decisions/premises.md as `P-<n>` nodes; a premise's title is its Premise column. */
export function parsePremises(file, text) {
  const graph = emptyGraph()
  for (const row of readTable(proseLines(text), ['id', 'premise', 'verify', 'expect', 'recorded', 'status'])) {
    if (!/^P-\d+$/.test(row.id)) {
      graph.errors.push(malformed(row.id, file, row.line, `"${row.id}" is not a premise id (P-<n>)`))
      continue
    }
    const { id, premise: title, verify, expect, recorded, status } = row
    graph.nodes.push({ id, kind: 'premise', title, source: at(file, row.line), verify, expect, recorded, status })
    graph.artefacts.push(...cited([title, verify, expect, recorded, status], id))
  }
  return graph
}

/** Ledger rows carrying an `Id` (`L<n>`) as artefacts; the `Decision` column writes introduced-by edges. */
export function parseLedger(file, text) {
  const graph = emptyGraph()
  for (const row of readTable(proseLines(text), ['id', 'decision'])) {
    if (!/^L\d+$/.test(row.id)) {
      graph.errors.push(malformed(row.id, file, row.line, `"${row.id}" is not a ledger row id (L<n>)`))
      continue
    }
    graph.artefacts.push({ id: row.id, kind: 'ledger-row', date: row.date ?? '', title: row['what went wrong'] ?? '', source: at(file, row.line) })
    if (!NO_DECISION.includes(row.decision)) link(graph, row.id, 'introduced-by', 'Decision', refList(row.decision), file, row.line)
  }
  return graph
}

/** An inbox's entries, read by parseInbox, as `inbox-entry` artefacts; an inbox it refuses is one error at the line it names. */
export function parseInboxEntries(file, text) {
  const graph = emptyGraph()
  const inbox = INBOXES.find((candidate) => candidate.file === file)
  try {
    for (const { id, title, status, line } of parseInbox(text, inbox).entries) {
      graph.artefacts.push({ id, kind: 'inbox-entry', title, status, source: at(file, line) })
    }
  } catch (error) {
    if (!(error instanceof InboxError)) throw error
    graph.errors.push(malformed(inbox.prefix, file, Number(/:(\d+):/.exec(error.message)?.[1] ?? 1), error.message))
  }
  return graph
}

/** PRs and issues as artefacts; a body's `Decisions:` line writes implements edges, `Introduced by:` introduced-by edges. */
function parseGithub(items) {
  const graph = emptyGraph()
  for (const { number, title, body, url } of items) {
    const artefact = { id: `#${number}`, kind: 'github', citedBy: [], type: /\/pull\/\d+$/.test(url ?? '') ? 'pr' : 'issue', title }
    proseLines(body ?? '').forEach((line, i) => {
      const [, name, value] = GITHUB_FIELD.exec(line) ?? []
      const [label, kind] = /^decisions$/i.test(name) ? ['Decisions', 'implements'] : ['Introduced by', 'introduced-by']
      if (name) link(graph, artefact.id, kind, label, refList(value.trim()), labelOf(artefact), i + 1)
    })
    graph.artefacts.push(artefact)
  }
  return graph
}

const PARSERS = { adr: parseAdr, rulings: parseRulings, premises: parsePremises, ledger: parseLedger, inbox: parseInboxEntries }
/** The artefacts a source defines, so an edge naming one resolves and a second definition is a duplicate. */
const DEFINED_ARTEFACTS = ['ledger-row', 'inbox-entry']

/** An id defined more than once — a node or a ledger row — with every place that defines it. */
function duplicates(defined) {
  const where = new Map()
  for (const { id, source } of defined) where.set(id, [...(where.get(id) ?? []), source])
  return [...where].filter(([, sources]) => sources.length > 1)
    .map(([id, sources]) => ({ kind: 'duplicate-id', id, where: sources, message: `${id} is defined ${sources.length} times` }))
}

/** Every edge end naming an id that nothing defines. */
function dangling(edges, defined) {
  const known = new Set(defined.map((item) => item.id))
  return edges.flatMap((edge) => [edge.from, edge.to].filter((id) => !known.has(id)).map((id) => ({
    kind: 'dangling-id', id, where: [edge.source], message: `${edge.from} ${edge.kind} ${edge.to}: no decision has the id ${id}`,
  })))
}

/**
 * Every decision in `sources` — `{ path, text }`, repo-relative — as one graph. A file no parser
 * reads is skipped; the `#n` artefacts of different decisions merge into one entry per number.
 * `github` adds PR and issue bodies, as `gh … --json number,title,body,url` lists them.
 */
export function parseLineage(sources, github = []) {
  const graph = emptyGraph()
  for (const { path, text } of sources) {
    const kind = sourceKind(path)
    if (!kind) continue
    const part = PARSERS[kind](path, text)
    for (const key of Object.keys(graph)) graph[key].push(...part[key])
  }
  const bodies = parseGithub(github)
  for (const key of Object.keys(graph)) graph[key].push(...bodies[key])
  const artefacts = new Map()
  for (const artefact of graph.artefacts) {
    const seen = artefacts.get(artefact.id)
    if (!seen) artefacts.set(artefact.id, artefact.citedBy ? { ...artefact, citedBy: [...artefact.citedBy] } : artefact)
    else if (seen.kind === 'github') seen.citedBy.push(...artefact.citedBy.filter((id) => !seen.citedBy.includes(id)))
    if (seen && artefact.type) Object.assign(seen, { type: artefact.type, title: artefact.title })
  }
  const defined = [...graph.nodes, ...graph.artefacts.filter((artefact) => DEFINED_ARTEFACTS.includes(artefact.kind))]
  const errors = [...graph.errors, ...duplicates(defined), ...dangling(graph.edges, [...defined, ...bodies.artefacts])]
  return { nodes: graph.nodes, edges: graph.edges, artefacts: [...artefacts.values()], errors }
}

/** The id a new ruling takes: one past the highest ruling id among `nodes`, by number. */
export function nextRulingId(nodes) {
  const numbers = nodes.filter((node) => node.kind === 'ruling').map((node) => Number(node.id.slice(1)))
  return `R${Math.max(0, ...numbers) + 1}`
}

/** Each relation once, however many ends write it: the anchored edge kept, with every anchor it names. */
function relations(graph) {
  const edges = new Map()
  for (const edge of graph.edges) {
    const key = `${edge.from} ${edge.kind} ${edge.to}`
    const seen = edges.get(key)
    if (!seen || (edge.anchor && !seen.anchor)) edges.set(key, edge)
    else if (edge.anchor && !seen.anchor.split(', ').includes(edge.anchor)) edges.set(key, { ...seen, anchor: `${seen.anchor}, ${edge.anchor}` })
  }
  return [...edges.values()]
}

/** The relations a lineage walks, in the order a tree lists them — not supersedes: a replacement does not rest on what it replaced. */
const WALKED = ['builds-on', 'assumes', 'amends', 'implements', 'introduced-by']

/** One decision's lineage as a tree, a node reached twice expanded once. Up: what it rests on, premises with their status,
 *  `unknown` where the record stops. Down: what rests on it, the #n each cites, the artefacts naming it as children. */
function lineage(graph, id, down) {
  if (!graph.nodes.some((node) => node.id === id)) return null
  const items = new Map([...graph.artefacts, ...graph.nodes].map((item) => [item.id, item]))
  const edges = relations(graph).filter((edge) => WALKED.includes(edge.kind))
  const [near, far] = down ? ['to', 'from'] : ['from', 'to']
  const seen = new Set()
  const grow = (key, edge) => {
    const item = items.get(key) ?? { id: key, title: 'no decision has this id' }
    const node = { id: key, label: labelOf(item), via: edge && [edge.kind, edge.anchor].filter(Boolean).join(' '), title: item.title }
    if (seen.has(key)) return { ...node, seen: true }
    seen.add(key)
    const cites = graph.artefacts.filter((artefact) => artefact.citedBy?.includes(key)).map((artefact) => artefact.id).sort(byNumber)
    Object.assign(node, item.kind === 'premise' && { status: item.status }, !down && item.buildsOn === 'unknown' && { unknown: true },
      down && edge && { cites: cites.map((cite) => labelOf(items.get(cite))) })
    node.children = edges.filter((next) => next[near] === key)
      .sort((a, b) => WALKED.indexOf(a.kind) - WALKED.indexOf(b.kind) || byNumber(a[far], b[far])).map((next) => grow(next[far], next))
    return node
  }
  return grow(id)
}

/** What `id` rests on (`lineage trace`), and what rests on it (`lineage radius` — the step-100 query). */
export const trace = (graph, id) => lineage(graph, id, false)
export const radius = (graph, id) => lineage(graph, id, true)

/** A lineage tree as trace and radius print it, one box-drawn line per node. */
export function formatTree(tree) {
  const describe = (node) => (node.seen ? 'see above' : `${node.title}${node.status ? ` [${node.status}]` : ''}` +
    `${node.cites?.length ? ` · cites ${node.cites.join(', ')}` : ''}${node.unknown ? ' · Builds on: unknown' : ''}`)
  const lines = [`${tree.label} — ${describe(tree)}`]
  const walk = (children, indent) => children.forEach((child, k) => {
    const last = k === children.length - 1
    lines.push(`${indent}${last ? '└─' : '├─'} ${child.label} (${child.via}) — ${describe(child)}`)
    if (!child.seen) walk(child.children, indent + (last ? '   ' : '│  '))
  })
  walk(tree.children, '')
  return lines.join('\n')
}

/** Every amends or supersedes relation into an ADR written at one end only (the deciding side's Amends: / Supersedes:,
 *  or the ADR's own Amended by: / Status), with the fix writing the other end — never into a ruling, which is append-only. */
function reverseLinks(graph) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const pairs = new Map()
  for (const edge of graph.edges.filter((e) => ['amends', 'supersedes'].includes(e.kind) && nodes.get(e.to)?.kind === 'adr' && nodes.has(e.from))) {
    const key = `${edge.from} ${edge.kind} ${edge.to}`
    pairs.set(key, { ...pairs.get(key) ?? edge, [fileOf(edge.source) === fileOf(nodes.get(edge.to).source) ? 'reverse' : 'forward']: edge.source })
  }
  return [...pairs.values()].filter((pair) => !pair.forward || !pair.reverse).map(({ from, kind, to, forward, reverse }) => {
    const target = nodes.get(forward ? to : from)
    const field = forward ? kind === 'amends' && 'Amended by' : { amends: 'Amends', supersedes: 'Supersedes' }[kind]
    const fix = field ? { file: fileOf(target.source), field, id: forward ? from : to }
      : { file: fileOf(target.source), status: from, link: fileOf(nodes.get(from).source).split('/').pop() }
    const message = field ? `${target.id} has no "${field}: ${fix.id}", yet ${forward ? `${from} ${kind} it` : `${to} names it`}`
      : `${to}'s Status does not open with "Superseded by [${from}](…)", yet ${from} supersedes it`
    const fixable = target.kind === 'adr'
    const how = !fixable ? 'write it by hand' : field ? '--fix writes it' : '--fix rewrites it'
    const finding = { kind: 'reverse-link', id: target.id, where: [target.source], message: `${message} (${forward ?? reverse}) — ${how}` }
    return fixable ? { ...finding, fix } : finding
  }).sort((a, b) => byNumber(a.where[0], b.where[0]))
}

/** Every line of `code` citing a superseded ADR, by its id or by its file name. */
function supersededCited(graph, code) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const replaced = relations(graph).filter((edge) => edge.kind === 'supersedes' && nodes.has(edge.to)).map(({ from, to }) => {
    const name = fileOf(nodes.get(to).source).split('/').pop().replace(/\.md$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return { from, to, cite: new RegExp(`\\b(?:${to}|${name})\\b`) }
  })
  return code.flatMap(({ path, text }) => text.split(/\r?\n/).flatMap((line, i) => replaced.filter(({ cite }) => cite.test(line))
    .map(({ from, to }) => ({ kind: 'superseded-cited', id: to, where: [at(path, i + 1)], message: `cites ${to}, superseded by ${from}` }))))
}

/** A ruling's date, from its file's name `<YYYY-MM-DD>-<run>.md`; null for any other name. */
const rulingDate = (node) => /\/(\d{4}-\d{2}-\d{2})-[^/]*:\d+$/.exec(node.source)?.[1] ?? null

/** Every ruling in a file not named `<YYYY-MM-DD>-<run>.md`: the cut-over cannot date it, so it is an error rather than a pass. */
function undated(graph) {
  return graph.nodes.filter((node) => node.kind === 'ruling' && rulingDate(node) === null).map((node) => ({
    kind: 'undated', id: node.id, where: [node.source],
    message: `${node.id} is in a rulings file not named <YYYY-MM-DD>-<run>.md, so the cut-over cannot date it — rename the file`,
  }))
}

/** From the cut-over date on, every dated ruling with no Builds on: line. */
function withoutBuildsOn(graph, cutOver) {
  return graph.nodes.filter((node) => cutOver && node.kind === 'ruling' && node.buildsOn === null && (rulingDate(node) ?? '') >= cutOver).map((node) => ({
    kind: 'no-builds-on', id: node.id, where: [node.source],
    message: `${node.id} (dated ${rulingDate(node)}) has no Builds on: — required from the cut-over, ${cutOver}`,
  }))
}

/** The date docs/decisions/README.md records as `- **Cut-over:** YYYY-MM-DD` (#469), or null while there is none. */
export const cutOverDate = (text) => /^- \*\*Cut-over:\*\*\s*(\d{4}-\d{2}-\d{2})\b/m.exec(text)?.[1] ?? null

/** Is the graph sound? Every parse error, every ADR relation written at one end only, every line of `code` (src/) citing
 *  a superseded ADR, every ruling in a file not named `<YYYY-MM-DD>-<run>.md` and, from the `cutOver` date, every ruling without
 *  Builds on:. The verdict is `checkFailures`. */
export function check(graph, { code = [], cutOver = null } = {}) {
  const findings = [...graph.errors, ...reverseLinks(graph), ...supersededCited(graph, code), ...undated(graph), ...withoutBuildsOn(graph, cutOver)]
  const count = (kind) => findings.filter((finding) => finding.kind === kind).length
  const unlinked = graph.nodes.filter((node) => node.buildsOn === 'unknown').length
  return {
    findings,
    summary: { decisions: graph.nodes.length, unlinked, unresolved: graph.errors.length, supersededCited: count('superseded-cited'),
      reverseLinks: count('reverse-link'), cutOver, withoutBuildsOn: count('no-builds-on'), undated: count('undated') },
  }
}

/** The one line `pnpm run lint:lineage` prints, in the shape of the repo's other checks. */
export const formatSummary = ({ decisions, unlinked, unresolved, supersededCited }) =>
  `LINEAGE: ${decisions} decisions · ${unlinked} unlinked · ${unresolved} unresolved · ${supersededCited} superseded-cited`
/** `check`'s report: `<kind> <file:line>: <message>` per finding, then the LINEAGE line. */
export const formatCheck = ({ findings, summary }) =>
  [...findings.map((finding) => `${finding.kind} ${finding.where.join(', ')}: ${finding.message}`), formatSummary(summary)].join('\n')

/** The committed unlinked count, repo-relative: it only falls. */
export const UNLINKED_BASELINE_FILE = 'scripts/lineage-unlinked.baseline.json'

/** The unlinked count a baseline file allows: 0 when there is none, null when its text is not `{ "unlinked": <n> }`. */
export function readUnlinkedBaseline(text) {
  if (text === null) return 0
  try {
    const { unlinked } = JSON.parse(text) ?? {}
    return Number.isInteger(unlinked) && unlinked >= 0 ? unlinked : null
  } catch {
    return null
  }
}

/** Why `check` fails, one line each, empty when it passes: an unresolved id, a ruling in a misnamed file or since the
 *  cut-over without Builds on:, an unlinked count off the `allowed` baseline either way — below it fails too, so the
 *  lower count is committed. `missing`: there is no baseline file, so `allowed` is the 0 it is read as. */
export function checkFailures({ unlinked, unresolved, cutOver, withoutBuildsOn, undated }, allowed, { missing = false } = {}) {
  const failures = []
  const rulings = (n) => `${n} ruling${n === 1 ? '' : 's'}`
  if (unresolved > 0) failures.push(`${unresolved} unresolved — every id must resolve; \`check\` without --summary lists each with its file:line`)
  if (undated > 0) {
    failures.push(`${rulings(undated)} in a rulings file not named \`<YYYY-MM-DD>-<run>.md\`, which the cut-over cannot date — ` +
      '`check` without --summary lists each')
  }
  if (withoutBuildsOn > 0) {
    failures.push(`${rulings(withoutBuildsOn)} dated from the cut-over (${cutOver}) without Builds on: — \`check\` without --summary lists each`)
  }
  if (allowed === null) failures.push(`${UNLINKED_BASELINE_FILE} is not { "unlinked": <count> }`)
  else if (missing && unlinked > allowed) {
    failures.push(`${unlinked} unlinked, above ${allowed} — ${UNLINKED_BASELINE_FILE} is missing, so the count it allows is treated as ` +
      `${allowed}; restore the file, or write the ids each unknown rests on, or none`)
  } else if (unlinked > allowed) {
    failures.push(`${unlinked} unlinked, above the ${allowed} in ${UNLINKED_BASELINE_FILE} — a decision's Builds on: names ids or none, ` +
      'never unknown; the baseline only falls')
  } else if (unlinked < allowed) {
    failures.push(`${unlinked} unlinked, below the ${allowed} in ${UNLINKED_BASELINE_FILE} — \`node scripts/lineage.mjs check --shrink\` ` +
      `lowers it to ${unlinked}, so the count holds there`)
  }
  return failures
}

/** The baseline text `check --shrink` writes, or null unless `unlinked` is below what it allows: it never rises. */
export const shrunkBaseline = (unlinked, allowed) => (allowed !== null && unlinked < allowed ? `${JSON.stringify({ unlinked }, null, 2)}\n` : null)

/** The `Decisions:` and `Introduced by:` values in PR and issue bodies that `parse --github` held as malformed when #1049
 *  landed, one row per item and value: it only shrinks. */
export const MALFORMED_BASELINE_FILE = 'scripts/lineage-malformed.baseline.json'

/** A malformed baseline's rows: none when there is no file, null when its text is not `{ "malformed": [{ "item", "value" }] }`. */
export function readMalformedBaseline(text) {
  if (text === null) return []
  try {
    const rows = JSON.parse(text)?.malformed
    const isRow = (row) => typeof row?.item === 'string' && typeof row?.value === 'string'
    return Array.isArray(rows) && rows.every(isRow) ? rows.map(({ item, value }) => ({ item, value })) : null
  } catch {
    return null
  }
}

/** `graph` with every malformed error a baseline row names held back, and every row no error matches reported. */
export function holdMalformed(graph, rows) {
  const file = MALFORMED_BASELINE_FILE
  if (rows === null) {
    const message = `${file} is not { "malformed": [{ "item": "#<n>", "value": "<value>" }] }`
    return { ...graph, errors: [...graph.errors, { kind: 'unreadable-baseline', id: file, where: [file], message }] }
  }
  const key = (item, value) => JSON.stringify([item, value])
  const listed = new Set(rows.map((row) => key(row.item, row.value)))
  const isHeld = (error) => error.kind === 'malformed' && listed.has(key(error.id, error.value))
  const reported = new Set(graph.errors.filter(isHeld).map((error) => key(error.id, error.value)))
  const stale = rows.filter((row) => !reported.has(key(row.item, row.value))).map(({ item, value }) => ({
    kind: 'stale-baseline', id: item, value, where: [file], message: `${item}: "${value}" is held in ${file}, yet nothing reports it — remove the row`,
  }))
  return { ...graph, errors: [...graph.errors.filter((error) => !isHeld(error)), ...stale] }
}

/** An ADR's header bullets: the fields above its first `##` section. */
function headerFields(text) {
  const lines = proseLines(text)
  const end = lines.findIndex((line) => /^## /.test(line))
  return readFields(lines, 0, end < 0 ? lines.length : end, ADR_FIELD)
}

/** `id` added to an ADR's `name` bullet, or a new bullet below its last relation — else below Date. */
function addToField(text, name, id) {
  const lines = text.split('\n')
  const fields = headerFields(text)
  const field = fields.find((candidate) => candidate.name === name.toLowerCase())
  const relation = (candidate) => ADR_RELATIONS.some(([label]) => label.toLowerCase() === candidate.name)
  const after = fields.findLast(relation) ?? fields.find((candidate) => candidate.name === 'date')
  if (field && /^(none|unknown)$/i.test(field.value)) lines[field.line - 1] = `- **${name}:** ${id}`
  else if (field) lines[field.last - 1] += `, ${id}`
  else lines.splice(after?.last ?? 1, 0, `- **${name}:** ${id}`)
  return lines.join('\n')
}

/** An ADR's Status in the template's form for a replaced ADR — `Superseded by [ADR-NNNN](file)` — then what followed its old status word. */
function supersede(text, id, link) {
  const lines = text.split('\n')
  const status = headerFields(text).find((field) => field.name === 'status')
  if (!status) return addToField(text, 'Status', `Superseded by [${id}](${link})`)
  const rest = lines[status.line - 1].replace(/^- \*\*Status:\*\*\s*/, '').replace(/^(?:Proposed|Accepted|Deprecated)\b\s*(?:[—–-]\s*)?/i, '')
  const named = new RegExp(`^Superseded by \\[?${id}\\b`, 'i').test(rest)
  const value = named ? rest : [`Superseded by [${id}](${link})`, rest].filter(Boolean).join(' — ')
  lines[status.line - 1] = `- **Status:** ${value}`
  return lines.join('\n')
}

/** The files `check --fix` rewrites, `{ path, text }`: each finding's missing end written into its ADR. */
export function applyFixes(sources, findings) {
  const texts = new Map(sources.map((source) => [source.path, source.text]))
  for (const { fix } of findings.filter((finding) => finding.fix && texts.has(finding.fix.file))) {
    texts.set(fix.file, fix.status ? supersede(texts.get(fix.file), fix.status, fix.link) : addToField(texts.get(fix.file), fix.field, fix.id))
  }
  return sources.filter((source) => texts.get(source.path) !== source.text).map((source) => ({ path: source.path, text: texts.get(source.path) }))
}

/** What `graph` draws: all of it, or one decision's lineage — what it rests on and what rests on it. One edge per relation. */
export function subgraph(graph, id) {
  const collect = (tree) => (tree ? [tree.id, ...(tree.children ?? []).flatMap(collect)] : [])
  const ids = id === undefined ? null : new Set([...collect(trace(graph, id)), ...collect(radius(graph, id))])
  const keep = (items, ...ends) => (ids ? items.filter((item) => ends.every((end) => ids.has(item[end]))) : items)
  return { nodes: keep(graph.nodes, 'id'), edges: keep(relations(graph), 'from', 'to'), artefacts: keep(graph.artefacts, 'id') }
}

/** A graph as a Mermaid flowchart for GitHub: every relation, and every decision or artefact a relation touches. */
export function toMermaid({ nodes, edges, artefacts }) {
  const name = (id) => (id.startsWith('#') ? `gh${id.slice(1)}` : id.replace(/\W/g, '_'))
  const touched = new Set(edges.flatMap((edge) => [edge.from, edge.to]))
  const boxes = [...nodes, ...artefacts].filter((item) => touched.has(item.id))
    .map((item) => `  ${name(item.id)}["${`${labelOf(item)} — ${item.title}`.replaceAll('"', '#quot;')}"]`)
  const arrows = edges.map((edge) => `  ${name(edge.from)} -->|${[edge.kind, edge.anchor].filter(Boolean).join(' ')}| ${name(edge.to)}`)
  return ['flowchart BT', ...boxes, ...arrows].join('\n')
}

/** The schema `graph --json` follows (docs/decisions/README.md "Lineage"): each node and artefact kind's id form, and the edge kinds. */
const FORMS = {
  node: { adr: /^ADR-\d{4}$/, ruling: /^R\d+$/, premise: /^P-\d+$/ },
  artefact: { github: /^#\d+$/, 'ledger-row': /^L\d+$/, 'inbox-entry': /^(FID|HRN|PRD|JDG)-\d+$/ },
}
const EDGE_KINDS = ['builds-on', 'amends', 'supersedes', 'assumes', 'introduced-by', 'implements']

/** Every departure of a graph from the schema, as `<what>: <why>`; [] when it conforms. */
export function validateGraph({ nodes = [], edges = [], artefacts = [] }) {
  const ids = new Set(nodes.map((node) => node.id))
  const known = new Set([...ids, ...artefacts.map((artefact) => artefact.id)])
  const targets = new Set([...ids, ...artefacts.filter((artefact) => artefact.kind === 'inbox-entry').map((artefact) => artefact.id)])
  const article = (kind) => (/^[aeiou]/.test(kind) ? 'an' : 'a')
  const form = (what, item) => (FORMS[what][item.kind]?.test(item.id) ? [] : [`${what} ${item.id}: not ${article(item.kind)} ${item.kind} id`])
  return [...nodes.flatMap((node) => form('node', node)), ...artefacts.flatMap((artefact) => form('artefact', artefact)), ...edges.flatMap((edge) => [
    !EDGE_KINDS.includes(edge.kind) && `${edge.kind} is not an edge kind`, !targets.has(edge.to) && `${edge.to} is not a node`,
    !known.has(edge.from) && `${edge.from} is neither a node nor an artefact`,
  ].filter(Boolean).map((why) => `edge ${edge.from} ${edge.kind} ${edge.to}: ${why}`))]
}

// `lineage verify` (#468). Pure: the CLI runs commands. Manual and a token-less `gh` premise are neither expired nor holding.

const cmpVer = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  return 0
}
const parseVer = (raw) => {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(raw)
  return match ? [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)] : null
}
const tightenMin = (range, version, inclusive) => {
  if (!range.min || cmpVer(version, range.min) > 0 || (cmpVer(version, range.min) === 0 && range.minInc && !inclusive)) {
    Object.assign(range, { min: version, minInc: inclusive })
  }
}
const tightenMax = (range, version, inclusive) => {
  if (!range.max || cmpVer(version, range.max) < 0 || (cmpVer(version, range.max) === 0 && range.maxInc && !inclusive)) {
    Object.assign(range, { max: version, maxInc: inclusive })
  }
}

function parseComparatorRange(text) {
  const parts = text.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return null
  const range = { min: null, minInc: false, max: null, maxInc: false }
  for (const part of parts) {
    const caret = /^\^(\d+(?:\.\d+){0,2})$/.exec(part)
    const tilde = /^~(\d+(?:\.\d+){0,2})$/.exec(part)
    const comp = /^(<=|>=|<|>|=)?v?(\d+(?:\.\d+){0,2})$/.exec(part)
    if (caret) {
      const version = parseVer(caret[1])
      const [major, minor, patch] = version
      const upper = major > 0 ? [major + 1, 0, 0] : minor > 0 ? [0, minor + 1, 0] : [0, 0, patch + 1]
      tightenMin(range, version, true)
      tightenMax(range, upper, false)
    } else if (tilde) {
      const version = parseVer(tilde[1])
      const upper = tilde[1].split('.').length === 1 ? [version[0] + 1, 0, 0] : [version[0], version[1] + 1, 0]
      tightenMin(range, version, true)
      tightenMax(range, upper, false)
    } else if (comp) {
      const version = parseVer(comp[2])
      if (!version) return null
      const op = comp[1] ?? '='
      if (op === '<') tightenMax(range, version, false)
      else if (op === '<=') tightenMax(range, version, true)
      else if (op === '>') tightenMin(range, version, false)
      else if (op === '>=') tightenMin(range, version, true)
      else { tightenMin(range, version, true); tightenMax(range, version, true) }
    } else return null
  }
  return range
}

// A bare version parses as the range `=v`, so "satisfies" and "is a subset of" are one test.
const inside = (sub, dom) => {
  if (dom.min && (!sub.min || cmpVer(sub.min, dom.min) < 0 || (cmpVer(sub.min, dom.min) === 0 && sub.minInc && !dom.minInc))) return false
  if (dom.max && (!sub.max || cmpVer(sub.max, dom.max) > 0 || (cmpVer(sub.max, dom.max) === 0 && sub.maxInc && !dom.maxInc))) return false
  return true
}
const isSemverRange = (expect) => /[\^~<>=]/.test(expect) && parseComparatorRange(expect) !== null
const semverHolds = (output, expect) => {
  const want = parseComparatorRange(expect)
  if (!want) return false
  const got = parseComparatorRange(output)
  return Boolean(got) && inside(got, want)
}

export function matchesExpect(output, expect) {
  const out = String(output ?? '').trim()
  const exp = String(expect ?? '').trim()
  if (out === exp) return true
  const wrapped = /^\/(.+)\/([a-z]*)$/.exec(exp)
  const pattern = wrapped ? { source: wrapped[1], flags: wrapped[2] } : (/^\^/.test(exp) && /\$$/.test(exp) ? { source: exp, flags: '' } : null)
  if (pattern) {
    try { return new RegExp(pattern.source, pattern.flags).test(out) } catch { return false }
  }
  return isSemverRange(exp) ? semverHolds(out, exp) : false
}

export function commandDisposition(verify, { token = false } = {}) {
  const text = String(verify ?? '').trim()
  if (/^manual\b/i.test(text)) return 'manual'
  if (/\bgh\b/.test(text) && !token) return 'skipped'
  return 'run'
}

export function classifyPremise(premise, run = {}) {
  const base = { id: premise.id, title: premise.title }
  if (commandDisposition(premise.verify, { token: true }) === 'manual') return { ...base, status: 'manual', reason: 'not an automatic command' }
  if (run.skipped) return { ...base, status: 'skipped', reason: run.reason ?? 'no token' }
  if (run.timedOut || run.error || run.code !== 0) {
    const reason = run.timedOut ? 'timed out' : run.error ? String(run.error) : `exit ${run.code}`
    return { ...base, status: 'unverifiable', reason }
  }
  const output = String(run.stdout ?? '')
  // An answer of nothing (`npm view` on a field that is gone) is a lookup that did not answer.
  if (output.trim() === '') return { ...base, status: 'unverifiable', reason: 'no output' }
  const holds = matchesExpect(output, premise.expect ?? '')
  return { ...base, status: holds ? 'holds' : 'expired', expect: premise.expect, output: output.trim() }
}

export function markPulls(graph, pullIds) {
  const pulls = new Set(pullIds)
  return { ...graph, artefacts: graph.artefacts.map((artefact) => (pulls.has(artefact.id) ? { ...artefact, type: 'pr' } : artefact)) }
}

const RESTS_ON = ['builds-on', 'assumes']
const citeLabel = (item, fallback) => (item?.type === 'pr' ? `PR${item.id}` : item?.id ?? fallback)

export function downstream(graph, id) {
  const items = new Map([...graph.nodes, ...graph.artefacts].map((item) => [item.id, item]))
  const incoming = (key) => graph.edges
    .filter((edge) => edge.to === key && RESTS_ON.includes(edge.kind))
    .sort((a, b) => RESTS_ON.indexOf(a.kind) - RESTS_ON.indexOf(b.kind) || byNumber(a.from, b.from))
  const cites = (key) => graph.artefacts.filter((artefact) => artefact.citedBy?.includes(key)).sort((a, b) => byNumber(a.id, b.id))
  const labels = []
  const seen = new Set([id])
  const push = (text) => { if (!labels.includes(text)) labels.push(text) }
  const visit = (key) => {
    if (seen.has(key)) return
    seen.add(key)
    push(citeLabel(items.get(key), key))
    for (const artefact of cites(key)) push(citeLabel(artefact, artefact.id))
    for (const edge of incoming(key)) visit(edge.from)
  }
  for (const edge of incoming(id)) visit(edge.from)
  return labels
}

export function premisesFor(graph, issue) {
  const id = String(issue).startsWith('#') ? String(issue) : `#${issue}`
  const roots = new Set()
  for (const artefact of graph.artefacts) if (artefact.id === id) for (const cited of artefact.citedBy ?? []) roots.add(cited)
  for (const edge of graph.edges) if (edge.from === id && (edge.kind === 'introduced-by' || edge.kind === 'implements')) roots.add(edge.to)
  const premises = new Set()
  const seen = new Set()
  const walk = (key) => {
    if (!key || seen.has(key)) return
    seen.add(key)
    if (graph.nodes.some((node) => node.id === key && node.kind === 'premise')) premises.add(key)
    for (const edge of graph.edges) if (edge.from === key && RESTS_ON.includes(edge.kind)) walk(edge.to)
  }
  for (const root of roots) walk(root)
  return [...premises].sort(byNumber)
}

export const verifyExitCode = (rows, strict) => (strict && rows.some((row) => row.status === 'expired') ? 1 : 0)

export function formatVerify(rows) {
  const count = (status) => rows.filter((row) => row.status === status).length
  const lines = rows.map((row) => {
    const head = `${row.id} ${row.status.toUpperCase()} — ${row.title}`
    if (row.status !== 'expired') return row.reason ? `${head} (${row.reason})` : head
    const down = row.downstream?.length ? row.downstream.join(', ') : 'none'
    return `${head}\n  expect: ${row.expect}\n  output: ${row.output}\n  downstream: ${down}`
  })
  lines.push(`VERIFY: ${count('holds')} holds · ${count('expired')} expired · ${count('unverifiable')} unverifiable · ${count('manual')} manual · ${count('skipped')} skipped`)
  return `${lines.join('\n')}\n`
}

export function expiryIssue(premise, downstreamLabels) {
  const body = [
    `Premise ${premise.id} no longer holds.`,
    '',
    `Expect: \`${premise.expect}\``,
    `Output: \`${premise.output}\``,
    '',
    'Downstream:',
    ...(downstreamLabels.length ? downstreamLabels.map((item) => `- ${item}`) : ['- none']),
  ].join('\n')
  return { title: `Premise expired: ${premise.id} — ${premise.title}`, body, labels: ['project:lineage'] }
}

export function planExpiryUpserts(existing, issues) {
  return issues.map((issue) => {
    const open = existing.filter((item) => item.state !== 'closed' && item.title === issue.title)
    return open.length === 0
      ? { action: 'create', title: issue.title, body: issue.body, labels: issue.labels }
      : { action: 'update', number: open[0].number, body: issue.body }
  })
}
