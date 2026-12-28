export type BinFormat = 'integer' | 'symbol_$' | 'symbol_*' | 'color'

export type Dof = {
  name: string
  bins: number
  format: BinFormat
  /** P(value) per level; absent or the wrong length means uniform. */
  probs?: number[]
  /** Indices of the DOFs this one is conditioned on (jointly); absent/empty means marginal. */
  givenOn?: number[]
  /** P(own level | parent combination), indexed [parentCombo][ownLevel]; absent means uniform. */
  condProbs?: number[][]
  /** Probability editor expanded in the DOF panel. */
  expanded?: boolean
}

export const BIN_FORMATS: { id: BinFormat; label: string }[] = [
  { id: 'integer', label: 'integer [0, s−1]' },
  { id: 'symbol_$', label: 'symbol $' },
  { id: 'symbol_*', label: 'symbol *' },
  { id: 'color', label: 'color' },
]

export const DEFAULT_DOFS: Dof[] = [
  { name: 'wealth', bins: 3, format: 'symbol_$' },
]

/** Pure, saturated colors: R, G, B first, then secondaries and in-between hues. */
const COLOR_PALETTE = [
  '#ff0000',
  '#00ff00',
  '#0000ff',
  '#ffff00',
  '#00ffff',
  '#ff00ff',
  '#ff8000',
  '#80ff00',
  '#00ff80',
  '#0080ff',
  '#8000ff',
  '#ff0080',
]

/** Probability of each level of a DOF (uniform unless explicitly set). */
export function dofProbs(dof: Dof): number[] {
  const bins = Math.max(2, dof.bins)
  if (dof.probs && dof.probs.length === bins) return dof.probs
  return Array<number>(bins).fill(1 / bins)
}

export function isUniformDof(dof: Dof): boolean {
  const probs = dofProbs(dof)
  return probs.every((p) => Math.abs(p - probs[0]) < 1e-9)
}

/** Set one level of a probability vector, rescaling the others so the total stays 1. */
function setLevel(probs: number[], level: number, value: number): number[] {
  const v = Math.min(1, Math.max(0, value))
  const others = probs.reduce((sum, p, i) => (i === level ? sum : sum + p), 0)
  const remaining = 1 - v
  return probs.map((p, i) => {
    if (i === level) return v
    if (others > 1e-12) return (p / others) * remaining
    return remaining / (probs.length - 1)
  })
}

/** Set one level's probability, rescaling the others so the total stays 1. */
export function withLevelProb(dof: Dof, level: number, value: number): Dof {
  return { ...dof, probs: setLevel(dofProbs(dof), level, value) }
}

/**
 * The parents each DOF is conditioned on (sorted), ignoring out-of-range,
 * self and cyclic references.
 */
export function effectiveParents(dofs: Dof[]): number[][] {
  const raw = dofs.map((d) => d.givenOn ?? [])
  return dofs.map((_, i) => {
    const candidates = [...new Set(raw[i])]
      .filter((c) => c !== i && c >= 0 && c < dofs.length)
      .sort((a, b) => a - b)
    if (candidates.length === 0) return []
    const seen = new Set<number>()
    const stack = [...candidates]
    while (stack.length > 0) {
      const x = stack.pop()!
      if (x === i) return []
      if (seen.has(x)) continue
      seen.add(x)
      for (const y of raw[x] ?? []) stack.push(y)
    }
    return candidates
  })
}

/** Whether DOF `i` may be conditioned on the DOFs in `given` without creating a cycle. */
export function canCondition(dofs: Dof[], i: number, given: number[]): boolean {
  if (given.length === 0 || given.includes(i)) return false
  const parents = effectiveParents(dofs)
  const seen = new Set<number>()
  const stack = [...given]
  while (stack.length > 0) {
    const x = stack.pop()!
    if (x === i) return false
    if (seen.has(x)) continue
    seen.add(x)
    for (const y of parents[x] ?? []) stack.push(y)
  }
  return true
}

/** Number of joint parent combinations. */
export function parentCombos(dofs: Dof[], parents: number[]): number {
  return parents.reduce((product, p) => product * Math.max(2, dofs[p].bins), 1)
}

/** Index of the parent combination for the given per-DOF levels. */
export function comboIndex(levels: number[], parents: number[], dofs: Dof[]): number {
  return parents.reduce((acc, p) => acc * dofs[p].bins + levels[p], 0)
}

/** Per-parent levels (aligned with `parents`) for a parent-combination index. */
export function comboLevels(combo: number, parents: number[], dofs: Dof[]): number[] {
  const levels = Array<number>(parents.length)
  let rest = combo
  for (let k = parents.length - 1; k >= 0; k--) {
    const b = dofs[parents[k]].bins
    levels[k] = rest % b
    rest = Math.floor(rest / b)
  }
  return levels
}

/** P(own level | parent combination) as [combo][ownLevel] (uniform unless set). */
export function condTable(dof: Dof, parentBins: number): number[][] {
  const bins = Math.max(2, dof.bins)
  const parentLevels = Math.max(2, parentBins)
  const table = dof.condProbs
  if (table && table.length === parentLevels && table.every((col) => col.length === bins)) {
    return table
  }
  return Array.from({ length: parentLevels }, () => Array<number>(bins).fill(1 / bins))
}

export function isUniformCond(dof: Dof, parentBins: number): boolean {
  return condTable(dof, parentBins).every((col) =>
    col.every((p) => Math.abs(p - col[0]) < 1e-9),
  )
}

/** Set one conditional probability, rescaling the rest of that column. */
export function withCondProb(
  dof: Dof,
  parentBins: number,
  parentLevel: number,
  level: number,
  value: number,
): Dof {
  const table = condTable(dof, parentBins)
  return {
    ...dof,
    condProbs: table.map((col, i) => (i === parentLevel ? setLevel(col, level, value) : col)),
  }
}

/**
 * Joint-bin probabilities: roots use their marginal, conditioned DOFs use
 * P(own | parent). Individuals are independent copies of this distribution.
 */
export function jointProbabilities(dofs: Dof[]): number[] {
  const parents = effectiveParents(dofs)
  const marginals = dofs.map(dofProbs)
  const tables = dofs.map((d, i) =>
    parents[i].length === 0 ? null : condTable(d, parentCombos(dofs, parents[i])),
  )
  const k = jointBins(dofs)
  return Array.from({ length: k }, (_, joint) => {
    const levels = unpackJoint(joint, dofs)
    return levels.reduce((product, level, i) => {
      const p =
        parents[i].length === 0
          ? marginals[i][level]
          : tables[i]![comboIndex(levels, parents[i], dofs)][level]
      return product * p
    }, 1)
  })
}

/** Marginal distribution over the kept DOFs (packed in `keep` order). */
export function marginalOver(dofs: Dof[], jointP: number[], keep: number[]): number[] {
  const size = keep.reduce((product, d) => product * Math.max(2, dofs[d].bins), 1)
  const out = Array<number>(size).fill(0)
  jointP.forEach((p, joint) => {
    const levels = unpackJoint(joint, dofs)
    const idx = keep.reduce((acc, d) => acc * dofs[d].bins + levels[d], 0)
    out[idx] += p
  })
  return out
}

export function isUniformJoint(jointP: number[]): boolean {
  const first = jointP[0] ?? 0
  return jointP.every((p) => Math.abs(p - first) <= 1e-9 * first)
}

export function jointBins(dofs: Dof[]): number {
  return dofs.reduce((product, dof) => product * Math.max(2, dof.bins), 1)
}

export function unpackJoint(joint: number, dofs: Dof[]): number[] {
  const levels = Array<number>(dofs.length)
  let rest = joint
  for (let i = dofs.length - 1; i >= 0; i--) {
    const b = dofs[i].bins
    levels[i] = rest % b
    rest = Math.floor(rest / b)
  }
  return levels
}

export function packJoint(levels: number[], dofs: Dof[]): number {
  return levels.reduce((acc, level, i) => acc * dofs[i].bins + level, 0)
}

export function indexToConfig(index: number, n: number, k: number): number[] {
  const config = Array<number>(n)
  let rest = index
  for (let i = n - 1; i >= 0; i--) {
    config[i] = rest % k
    rest = Math.floor(rest / k)
  }
  return config
}

/** Level 0 → red, 1 → green, 2 → blue, then further saturated hues. */
export function binColor(level: number): string {
  return COLOR_PALETTE[level % COLOR_PALETTE.length]
}

export function binColorForDof(_dof: Dof, level: number): string {
  return binColor(level)
}

export function binLabel(dof: Dof, level: number): string {
  switch (dof.format) {
    case 'integer':
      return String(level)
    case 'symbol_$':
      return '$'.repeat(level + 1)
    case 'symbol_*':
      return '*'.repeat(level + 1)
    case 'color':
      return binColorForDof(dof, level)
  }
}

export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'dot'; color: string }

export const TICK_CHAR_W = 6.6
export const TICK_DOT_D = 10

export function levelSegment(dof: Dof, level: number): Segment {
  if (dof.format === 'color') {
    return { kind: 'dot', color: binColorForDof(dof, level) }
  }
  return { kind: 'text', text: binLabel(dof, level) }
}

/** Single level as itself; several levels as an ordered tuple "(a,b,c)". */
export function tupleSegments(dofs: Dof[], levels: number[]): Segment[] {
  if (dofs.length === 1) return [levelSegment(dofs[0], levels[0])]
  const out: Segment[] = [{ kind: 'text', text: '(' }]
  dofs.forEach((dof, i) => {
    if (i > 0) out.push({ kind: 'text', text: ',' })
    out.push(levelSegment(dof, levels[i]))
  })
  out.push({ kind: 'text', text: ')' })
  return out
}

export function segmentsWidth(segments: Segment[]): number {
  return segments.reduce(
    (sum, seg) =>
      sum + (seg.kind === 'text' ? seg.text.length * TICK_CHAR_W : TICK_DOT_D),
    0,
  )
}

/** Index of a combination of levels within a group of DOFs (last varies fastest). */
export function groupIndex(
  levels: number[],
  group: number[],
  dofs: Dof[],
): number {
  return group.reduce((acc, d) => acc * dofs[d].bins + levels[d], 0)
}

export function groupSize(group: number[], dofs: Dof[]): number {
  return group.reduce((product, d) => product * dofs[d].bins, 1)
}

export function decodeGroup(
  index: number,
  group: number[],
  dofs: Dof[],
): number[] {
  const levels = Array<number>(group.length)
  let rest = index
  for (let i = group.length - 1; i >= 0; i--) {
    const b = dofs[group[i]].bins
    levels[i] = rest % b
    rest = Math.floor(rest / b)
  }
  return levels
}

export function dofDisplayName(dofs: Dof[], index: number): string {
  return dofs[index].name.trim() || `Y${subscript(index)}`
}

/** Axis title: a name, or an ordered tuple of names. */
export function groupTitle(dofs: Dof[], group: number[]): string {
  if (group.length === 1) return dofDisplayName(dofs, group[0])
  return `(${group.map((d) => dofDisplayName(dofs, d)).join(', ')})`
}

export type GroupAxis = {
  title: string
  ticks: Segment[][]
}

export function groupAxis(dofs: Dof[], group: number[]): GroupAxis {
  const size = groupSize(group, dofs)
  const groupDofs = group.map((d) => dofs[d])
  return {
    title: groupTitle(dofs, group),
    ticks: Array.from({ length: size }, (_, i) =>
      tupleSegments(groupDofs, decodeGroup(i, group, dofs)),
    ),
  }
}

export function subscript(n: number): string {
  return String(n).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)])
}

export function occupation(config: number[], k: number): number[] {
  const counts = Array<number>(k).fill(0)
  for (const value of config) counts[value] += 1
  return counts
}

export function occupationKey(counts: number[]): string {
  return counts.join(',')
}

export function occupancyMatrix(
  counts: number[],
  dofs: Dof[],
  rowGroup: number[],
  colGroup: number[],
): number[][] {
  const rows = groupSize(rowGroup, dofs)
  const cols = groupSize(colGroup, dofs)
  const matrix = Array.from({ length: rows }, () => Array<number>(cols).fill(0))
  for (let joint = 0; joint < counts.length; joint++) {
    const levels = unpackJoint(joint, dofs)
    matrix[groupIndex(levels, rowGroup, dofs)][
      groupIndex(levels, colGroup, dofs)
    ] = counts[joint]
  }
  return matrix
}

export function binomial(n: number, k: number): number {
  if (k < 0 || k > n) return 0
  const kk = Math.min(k, n - k)
  let result = 1
  for (let i = 1; i <= kk; i++) result = (result * (n - kk + i)) / i
  return Math.round(result)
}

export function multiplicity(counts: number[]): number {
  const n = counts.reduce((sum, c) => sum + c, 0)
  let result = 1
  let taken = 0
  for (const c of counts) {
    result *= binomial(n - taken, c)
    taken += c
  }
  return result
}

export function gammaCardinality(n: number, k: number): number {
  return k ** n
}

export function phiCardinality(n: number, k: number): number {
  return binomial(n + k - 1, k - 1)
}

export function compositions(n: number, bins: number): number[][] {
  const out: number[][] = []
  const walk = (left: number, i: number, acc: number[]) => {
    if (i === bins - 1) {
      out.push([...acc, left])
      return
    }
    // Highest count in the earliest bin first, so the all-lowest micro-configuration
    // (upper left of Γ) lands on Φ index 0.
    for (let c = left; c >= 0; c--) walk(left - c, i + 1, [...acc, c])
  }
  walk(n, 0, [])
  return out
}

export function gridShape(n: number, k: number): { rows: number; cols: number } {
  const colVars = Math.floor(n / 2)
  const rowVars = n - colVars
  return {
    rows: k ** rowVars,
    cols: Math.max(1, k ** colVars),
  }
}

export type Distribution = {
  index: number
  counts: number[]
  key: string
  x: number
  y: number
}

export function allDistributions(
  n: number,
  k: number,
  origin: { x: number; y: number },
  spacing: number,
): Distribution[] {
  const countsList = compositions(n, k)
  if (k === 3) {
    const side = spacing * n
    const h = side * (Math.sqrt(3) / 2)
    return countsList.map((counts, index) => ({
      index,
      counts,
      key: occupationKey(counts),
      x: origin.x + ((counts[1] + counts[2] * 0.5) / n) * side,
      y: origin.y + h * (1 - counts[2] / n),
    }))
  }
  if (k === 2) {
    return countsList.map((counts, index) => ({
      index,
      counts,
      key: occupationKey(counts),
      x: origin.x + counts[1] * spacing,
      y: origin.y,
    }))
  }
  const cols = Math.ceil(Math.sqrt(countsList.length))
  return countsList.map((counts, index) => ({
    index,
    counts,
    key: occupationKey(counts),
    x: origin.x + (index % cols) * spacing,
    y: origin.y + Math.floor(index / cols) * spacing,
  }))
}

export function nextDofFormat(existing: Dof[]): BinFormat {
  const used = new Set(existing.map((d) => d.format))
  if (!used.has('symbol_*')) return 'symbol_*'
  if (!used.has('integer')) return 'integer'
  if (!used.has('color')) return 'color'
  return 'symbol_$'
}

function parseHex(color: string) {
  const hex = color.replace('#', '')
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
  }
}

function toHex(r: number, g: number, b: number) {
  const h = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}`
}

/** Average color of a microstate under the first color-formatted DOF, if any. */
export function microstateDotColor(
  config: number[],
  dofs: Dof[],
): string | null {
  return distributionDotColor(occupation(config, jointBins(dofs)), dofs)
}

/** Occupancy-weighted average color of a distribution, if some DOF is color-formatted. */
export function distributionDotColor(
  counts: number[],
  dofs: Dof[],
): string | null {
  const colorDof = dofs.findIndex((d) => d.format === 'color')
  if (colorDof < 0) return null
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  for (let joint = 0; joint < counts.length; joint++) {
    const count = counts[joint]
    if (count === 0) continue
    const level = unpackJoint(joint, dofs)[colorDof]
    const c = parseHex(binColorForDof(dofs[colorDof], level))
    r += c.r * count
    g += c.g * count
    b += c.b * count
    n += count
  }
  if (n === 0) return null
  return toHex(r / n, g / n, b / n)
}

/** Shannon entropy in bits of a probability vector (0·log 0 = 0). */
export function entropyBits(probs: number[]): number {
  return probs.reduce((sum, p) => (p > 0 ? sum + p * Math.log2(1 / p) : sum), 0)
}

/** P(f) = 𝕎 ∏ pⱼ^nⱼ for an occupancy vector. */
export function occupancyProbability(counts: number[], jointP: number[]): number {
  return counts.reduce(
    (acc, count, j) => (count > 0 ? acc * jointP[j] ** count : acc),
    multiplicity(counts),
  )
}

/** LaTeX for a probability to ~3 significant figures. */
export function probabilityTex(p: number): string {
  if (p === 0) return '0'
  if (p >= 0.001) return String(Number(p.toPrecision(3)))
  const [mantissa, exponent] = p.toExponential(2).split('e')
  return `${Number(mantissa)}\\times 10^{${Number(exponent)}}`
}

