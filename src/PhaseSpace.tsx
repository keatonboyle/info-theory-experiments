import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BinValue } from './BinValue'
import { Stepper } from './Stepper'
import { DofProbabilities } from './DofProbabilities'
import { Heatmap } from './Heatmap'
import { Histogram } from './Histogram'
import { MarginalManifold } from './MarginalManifold'
import { segmentsTex, Tex } from './Tex'
import {
  allDistributions,
  BIN_FORMATS,
  type BinFormat,
  compositions,
  type Dof,
  distributionDotColor,
  dofDisplayName,
  gammaCardinality,
  groupAxis,
  groupTitle,
  gridShape,
  indexToConfig,
  isUniformJoint,
  jointBins,
  jointProbabilities,
  levelSegment,
  microstateDotColor,
  multiplicity,
  nextDofFormat,
  occupation,
  occupancyProbability,
  occupationKey,
  occupancyMatrix,
  phiCardinality,
  probabilityTex,
  segmentsWidth,
  type Segment,
  tupleSegments,
  unpackJoint,
} from './microstates'
import {
  readSpacesSettings,
  usePopState,
  writeSpacesSettings,
  type AxisSide,
  type GammaArrangeMode,
  type GammaSizeMode,
  type PhiArrangeMode,
  type PhiSizeMode,
} from './urlSettings'

const MAX_N = 16
const MAX_BINS = 12
const MAX_DOFS = 3
const MAX_GAMMA = 19683
const MAX_PHI = 8008
const MAX_ARCS = 96

function fits(n: number, dofs: Dof[]) {
  if (n < 1 || n > MAX_N || dofs.length < 1 || dofs.length > MAX_DOFS) return false
  if (dofs.some((d) => d.bins < 2 || d.bins > MAX_BINS)) return false
  const k = jointBins(dofs)
  return gammaCardinality(n, k) <= MAX_GAMMA && phiCardinality(n, k) <= MAX_PHI
}

function clampModel(n: number, dofs: Dof[]) {
  let nextN = Math.min(MAX_N, Math.max(1, n))
  let nextDofs = dofs.map((d) => ({
    ...d,
    bins: Math.min(MAX_BINS, Math.max(2, d.bins)),
  }))
  while (!fits(nextN, nextDofs)) {
    const heaviest = nextDofs.reduce(
      (best, d, i) => (d.bins > nextDofs[best].bins ? i : best),
      0,
    )
    if (nextDofs[heaviest].bins > 2) {
      nextDofs = nextDofs.map((d, i) =>
        i === heaviest ? { ...d, bins: d.bins - 1 } : d,
      )
    } else if (nextN > 1) {
      nextN -= 1
    } else if (nextDofs.length > 1) {
      nextDofs = nextDofs.slice(0, -1)
    } else {
      break
    }
  }
  const count = nextDofs.length
  nextDofs = nextDofs.map((d) => {
    if (!d.givenOn) return d
    const givenOn = d.givenOn.filter((g) => g < count)
    return givenOn.length === d.givenOn.length
      ? d
      : { ...d, givenOn: givenOn.length > 0 ? givenOn : undefined }
  })
  return { n: nextN, dofs: nextDofs }
}

function maxNFor(dofs: Dof[]) {
  let n = MAX_N
  while (n > 1 && !fits(n, dofs)) n -= 1
  return n
}

function maxBinsFor(n: number, dofs: Dof[], index: number) {
  let bins = MAX_BINS
  while (bins > 2) {
    const trial = dofs.map((d, i) => (i === index ? { ...d, bins } : d))
    if (fits(n, trial)) return bins
    bins -= 1
  }
  return 2
}

/** a·(a−1)·…·(a−count+1) as LaTeX, abbreviated with an ellipsis when long. */
function fallingProduct(a: number, count: number): string {
  const terms = Array.from({ length: count }, (_, i) => a - i)
  if (terms.length <= 5) return terms.join('\\cdot ')
  return `${terms.slice(0, 3).join('\\cdot ')}\\cdot\\cdots\\cdot ${terms[terms.length - 1]}`
}

/** count·(count−1)·…·1 as LaTeX, abbreviated with an ellipsis when long. */
function risingProduct(count: number): string {
  const terms = Array.from({ length: count }, (_, i) => count - i)
  if (terms.length <= 5) return terms.join('\\cdot ')
  return `${terms.slice(0, 3).join('\\cdot ')}\\cdot\\cdots\\cdot 1`
}

type Hover =
  | { kind: 'gamma'; index: number; x: number; y: number }
  | { kind: 'phi'; index: number; x: number; y: number }

type PhiMetric = 'multiplicity' | 'probability'

/** Plain-text probability / multiplicity for canvas labels. */
function formatMetric(value: number, metric: PhiMetric): string {
  if (metric === 'multiplicity') return String(value)
  if (value === 0) return '0'
  if (value >= 0.001) return String(Number(value.toPrecision(3)))
  const [mantissa, exponent] = value.toExponential(2).split('e')
  const supers: Record<string, string> = {
    '-': '⁻',
    '0': '⁰',
    '1': '¹',
    '2': '²',
    '3': '³',
    '4': '⁴',
    '5': '⁵',
    '6': '⁶',
    '7': '⁷',
    '8': '⁸',
    '9': '⁹',
  }
  const power = String(Number(exponent))
    .split('')
    .map((c) => supers[c] ?? c)
    .join('')
  return `${Number(mantissa)}×10${power}`
}
/** A "nice" linear axis covering [0, max] with about five ticks. */
function niceAxis(max: number, metric: PhiMetric) {
  const safeMax = Math.max(max, Number.MIN_VALUE)
  const raw = safeMax / 5
  const exponent = Math.floor(Math.log10(raw))
  const base = 10 ** exponent
  const fraction = raw / base
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10
  let step = niceFraction * base
  if (metric === 'multiplicity') step = Math.max(1, step)
  const count = Math.max(1, Math.ceil(safeMax / step - 1e-9))
  const ticks = Array.from({ length: count + 1 }, (_, i) => Number((i * step).toPrecision(12)))
  return { max: ticks[count], ticks }
}

const MAX_PHI_INDEX_LABELS = 100

const BAR_TOP = 30
const BAR_VIEW_H = 320
const BAR_MIN_SLOT = 18
const BAR_MIN_THICKNESS = 10
/** First DOF → x, second → y, then alternate. */
function defaultAxis(index: number): AxisSide {
  return index % 2 === 1 ? 'y' : 'x'
}

function bootSpaces() {
  const parsed = readSpacesSettings()
  const clamped = clampModel(parsed.n, parsed.dofs)
  return { ...parsed, n: clamped.n, dofs: clamped.dofs }
}

function clientToLocal(
  el: HTMLCanvasElement | null,
  clientX: number,
  clientY: number,
  cssW: number,
  cssH: number,
) {
  if (!el) return { x: 0, y: 0 }
  const box = el.getBoundingClientRect()
  return {
    x: ((clientX - box.left) / Math.max(box.width, 1)) * cssW,
    y: ((clientY - box.top) / Math.max(box.height, 1)) * cssH,
  }
}

function canvasToParent(
  canvas: HTMLCanvasElement | null,
  parent: HTMLElement | null,
  x: number,
  y: number,
  cssW: number,
  cssH: number,
) {
  if (!canvas || !parent) return { x, y }
  const c = canvas.getBoundingClientRect()
  const p = parent.getBoundingClientRect()
  return {
    x: c.left - p.left + (x / cssW) * c.width,
    y: c.top - p.top + (y / cssH) * c.height,
  }
}

function prepareCanvas(canvas: HTMLCanvasElement, cssW: number, cssH: number) {
  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.max(1, Math.round(cssW * dpr))
  canvas.height = Math.max(1, Math.round(cssH * dpr))
  canvas.style.width = `${cssW}px`
  canvas.style.height = `${cssH}px`
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, cssW, cssH)
  return ctx
}

function arcPath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  i: number,
  count: number,
) {
  const mx = (from.x + to.x) / 2
  const my = (from.y + to.y) / 2
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const spread = (i - (count - 1) / 2) * 14
  const cx = mx - (dy / len) * spread
  const cy = my + (dx / len) * spread + 36
  return `M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`
}

/** Cubic arc whose end tangent is horizontal, so it enters a bar head-on. */
function barArcPath(
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  const dx = Math.max(to.x - from.x, 0)
  const lead = Math.max(36, dx * 0.4)
  return `M ${from.x} ${from.y} C ${from.x + dx * 0.5} ${from.y}, ${to.x - lead} ${to.y}, ${to.x} ${to.y}`
}

function orthogonalGamma(n: number, arrange: GammaArrangeMode) {
  return arrange === 'orthogonal' && n <= 2
}

function marginalAxesPhi(dofCount: number, arrange: PhiArrangeMode) {
  return arrange === 'marginal-axes' && dofCount >= 1 && dofCount <= 2
}

/** Occupancy vectors of one DOF, ordered to match that marginal manifold's usual scan. */
function orderMarginalOccupancies(n: number, bins: number): number[][] {
  const list = compositions(n, bins)
  if (bins === 2) return [...list].sort((a, b) => a[1] - b[1] || a[0] - b[0])
  return list
}

function occupancyMarginal(counts: number[], dofs: Dof[], dofIndex: number): number[] {
  const bins = Math.max(2, dofs[dofIndex].bins)
  const out = Array<number>(bins).fill(0)
  for (let joint = 0; joint < counts.length; joint++) {
    const c = counts[joint]
    if (c) out[unpackJoint(joint, dofs)[dofIndex]] += c
  }
  return out
}

type PhiMarginalAxes = {
  xLabels: string[]
  yLabels: string[]
  left: number
  top: number
  cellW: number
  cellH: number
  cols: number
  rows: number
  rotateTop: boolean
  xTitle: string
  yTitle: string
}

function layoutPhiMarginalAxes(
  countsList: number[][],
  radii: number[],
  n: number,
  dofs: Dof[],
  gammaByPhiIndex: boolean,
): {
  dists: ReturnType<typeof allDistributions>
  radii: number[]
  pad: number
  marginalAxes: PhiMarginalAxes
} {
  const xOcc = orderMarginalOccupancies(n, Math.max(2, dofs[0].bins))
  const yOcc =
    dofs.length === 2
      ? orderMarginalOccupancies(n, Math.max(2, dofs[1].bins))
      : [[]]
  const xMap = new Map(xOcc.map((counts, i) => [occupationKey(counts), i]))
  const yMap = new Map(yOcc.map((counts, i) => [occupationKey(counts), i]))
  const cells = Array.from({ length: yOcc.length }, () =>
    Array.from({ length: xOcc.length }, () => [] as number[]),
  )
  countsList.forEach((counts, index) => {
    const col = xMap.get(occupationKey(occupancyMarginal(counts, dofs, 0))) ?? 0
    const row =
      dofs.length === 2
        ? (yMap.get(occupationKey(occupancyMarginal(counts, dofs, 1))) ?? 0)
        : 0
    cells[row][col].push(index)
  })

  let nextRadii = radii
  let maxR = Math.max(...nextRadii, 1)
  const maxFiber = Math.max(1, ...cells.flatMap((row) => row.map((cell) => cell.length)))
  const fiberCols = Math.ceil(Math.sqrt(maxFiber))
  const fiberRows = Math.ceil(maxFiber / fiberCols)
  let dotPitch = 2 * maxR + 4
  let cellW = fiberCols * dotPitch + 6
  let cellH = fiberRows * dotPitch + 6
  const xLabels = xOcc.map((counts) => counts.join(','))
  const yLabels = dofs.length === 2 ? yOcc.map((counts) => counts.join(',')) : []
  const tickW =
    Math.max(
      ...xLabels.map((label) => label.length),
      ...yLabels.map((label) => label.length),
      1,
    ) * 6.6
  const maxExtent = 560
  const rawExtent = Math.max(xOcc.length * cellW, yOcc.length * cellH)
  if (rawExtent > maxExtent) {
    const scale = maxExtent / rawExtent
    nextRadii = nextRadii.map((radius) => radius * scale)
    maxR *= scale
    dotPitch *= scale
    cellW *= scale
    cellH *= scale
  }
  if (gammaByPhiIndex) {
    const minR = Math.min(...nextRadii)
    const floor = 9
    if (minR < floor) {
      const lift = floor - minR
      nextRadii = nextRadii.map((radius) => radius + lift)
      maxR += lift
      dotPitch += 2 * lift
      cellW += fiberCols * 2 * lift
      cellH += fiberRows * 2 * lift
    }
  }
  const rotateTop = tickW + 4 > cellW
  const left = dofs.length === 2 ? Math.ceil(tickW + 28) : Math.ceil(maxR + 8)
  const top = Math.ceil((rotateTop ? tickW + 8 : 18) + 16)
  const positions = Array<{ x: number; y: number }>(countsList.length)
  for (let row = 0; row < yOcc.length; row++) {
    for (let col = 0; col < xOcc.length; col++) {
      const members = cells[row][col]
      const cols = Math.max(1, Math.ceil(Math.sqrt(members.length)))
      const rows = Math.max(1, Math.ceil(members.length / cols))
      const cx = left + (col + 0.5) * cellW
      const cy = top + (row + 0.5) * cellH
      members.forEach((index, i) => {
        const fc = i % cols
        const fr = Math.floor(i / cols)
        positions[index] = {
          x: cx + (fc - (cols - 1) / 2) * dotPitch,
          y: cy + (fr - (rows - 1) / 2) * dotPitch,
        }
      })
    }
  }
  const dists = countsList.map((counts, index) => ({
    index,
    counts,
    key: occupationKey(counts),
    x: positions[index].x,
    y: positions[index].y,
  }))
  return {
    dists,
    radii: nextRadii,
    pad: Math.ceil(maxR + 8),
    marginalAxes: {
      xLabels,
      yLabels,
      left,
      top,
      cellW,
      cellH,
      cols: xOcc.length,
      rows: yOcc.length,
      rotateTop,
      xTitle: dofDisplayName(dofs, 0),
      yTitle: dofs.length === 2 ? dofDisplayName(dofs, 1) : '',
    },
  }
}

function gammaGridShape(n: number, k: number, arrange: GammaArrangeMode) {
  if (orthogonalGamma(n, arrange)) {
    return n === 1 ? { rows: 1, cols: k } : { rows: k, cols: k }
  }
  return gridShape(n, k)
}

/** Column/row of a micro-configuration in the current Γ arrangement. */
function gammaCellOf(
  index: number,
  n: number,
  k: number,
  cols: number,
  arrange: GammaArrangeMode,
) {
  if (orthogonalGamma(n, arrange)) {
    const config = indexToConfig(index, n, k)
    return n === 1
      ? { col: config[0], row: 0 }
      : { col: config[0], row: config[1] }
  }
  return { col: index % cols, row: Math.floor(index / cols) }
}

function gammaIndexAt(
  row: number,
  col: number,
  n: number,
  k: number,
  cols: number,
  arrange: GammaArrangeMode,
) {
  if (orthogonalGamma(n, arrange)) return n === 1 ? col : col * k + row
  return row * cols + col
}

function canvasSegmentsWidth(
  ctx: CanvasRenderingContext2D,
  segments: Segment[],
) {
  return segments.reduce((sum, seg) => {
    if (seg.kind === 'dot') return sum + 10
    return sum + ctx.measureText(seg.text).width
  }, 0)
}

function drawCanvasSegments(
  ctx: CanvasRenderingContext2D,
  segments: Segment[],
  x: number,
  y: number,
  anchor: 'middle' | 'end' | 'start',
) {
  const width = canvasSegmentsWidth(ctx, segments)
  let cursor =
    anchor === 'end' ? x - width : anchor === 'start' ? x : x - width / 2
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  for (const seg of segments) {
    if (seg.kind === 'dot') {
      ctx.beginPath()
      ctx.arc(cursor + 5, y, 4.2, 0, Math.PI * 2)
      ctx.fillStyle = seg.color
      ctx.fill()
      ctx.strokeStyle = '#000'
      ctx.lineWidth = 1
      ctx.stroke()
      cursor += 10
    } else {
      ctx.fillStyle = '#000'
      ctx.fillText(seg.text, cursor, y)
      cursor += ctx.measureText(seg.text).width
    }
  }
}

function matchingGammaIndices(n: number, k: number, key: string) {
  const total = gammaCardinality(n, k)
  const matches: number[] = []
  for (let index = 0; index < total; index++) {
    if (occupationKey(occupation(indexToConfig(index, n, k), k)) === key) {
      matches.push(index)
    }
  }
  if (matches.length <= MAX_ARCS) return matches
  const stride = Math.ceil(matches.length / MAX_ARCS)
  return matches.filter((_, i) => i % stride === 0).slice(0, MAX_ARCS)
}

export function PhaseSpace() {
  const [n, setN] = useState(() => bootSpaces().n)
  const [dofs, setDofs] = useState<Dof[]>(() => bootSpaces().dofs)
  const [phiSizeMode, setPhiSizeMode] = useState<PhiSizeMode>(
    () => bootSpaces().phiSizeMode,
  )
  const [gammaSizeMode, setGammaSizeMode] = useState<GammaSizeMode>(
    () => bootSpaces().gammaSizeMode,
  )
  const [gammaArrange, setGammaArrange] = useState<GammaArrangeMode>(
    () => bootSpaces().gammaArrange,
  )
  const [phiArrange, setPhiArrange] = useState<PhiArrangeMode>(
    () => bootSpaces().phiArrange,
  )
  /** Per-DOF axis assignment when ≥2 DOFs. Default: first→x, second→y (heatmap). */
  const [dofAxes, setDofAxes] = useState<AxisSide[]>(() => bootSpaces().dofAxes)
  const [hoverLive, setHover] = useState<Hover | null>(null)
  /** A dot the user clicked: its popup and arrows stay until it's unpinned. */
  const [marginalsOpen, setMarginalsOpen] = useState(
    () => bootSpaces().marginalsOpen,
  )
  /** Marginal-manifold vector under the pointer; x/y are workspace coordinates of its dot. */
  const [marginalHover, setMarginalHover] = useState<{
    dof: number
    counts: number[]
    key: string
    x: number
    y: number
  } | null>(null)
  const [pinned, setPinned] = useState<Hover | null>(null)
  // Live hovering takes precedence; otherwise show the pinned dot.
  const hover = hoverLive ?? pinned
  const workspaceRef = useRef<HTMLElement>(null)
  const gammaRef = useRef<HTMLCanvasElement>(null)
  const phiRef = useRef<HTMLCanvasElement>(null)
  const barsRef = useRef<HTMLCanvasElement>(null)
  const barsScrollRef = useRef<HTMLDivElement>(null)
  const [barViewW, setBarViewW] = useState(560)
  const [barScroll, setBarScroll] = useState(0)

  const { n: safeN, dofs: safeDofs } = useMemo(
    () => clampModel(n, dofs),
    [n, dofs],
  )

  useEffect(() => {
    writeSpacesSettings({
      n: safeN,
      dofs: safeDofs,
      phiSizeMode,
      gammaSizeMode,
      gammaArrange,
      phiArrange,
      dofAxes: safeDofs.map((_, index) => dofAxes[index] ?? defaultAxis(index)),
      marginalsOpen,
    })
  }, [
    safeN,
    safeDofs,
    phiSizeMode,
    gammaSizeMode,
    gammaArrange,
    phiArrange,
    dofAxes,
    marginalsOpen,
  ])

  usePopState(() => {
    const next = bootSpaces()
    setN(next.n)
    setDofs(next.dofs)
    setPhiSizeMode(next.phiSizeMode)
    setGammaSizeMode(next.gammaSizeMode)
    setGammaArrange(next.gammaArrange)
    setPhiArrange(next.phiArrange)
    setDofAxes(next.dofAxes)
    setMarginalsOpen(next.marginalsOpen)
    setHover(null)
    setPinned(null)
  })
  const k = jointBins(safeDofs)
  const jointP = useMemo(() => jointProbabilities(safeDofs), [safeDofs])
  const phiMetric: PhiMetric = phiSizeMode.endsWith('probability')
    ? 'probability'
    : 'multiplicity'
  const phiBars = phiSizeMode.startsWith('bars')
  const phiDotsScaled = phiSizeMode.startsWith('dots')
  const gammaCount = gammaCardinality(safeN, k)
  const phiCount = phiCardinality(safeN, k)
  const canShowPhiIndex = phiCount <= MAX_PHI_INDEX_LABELS
  const gammaByPhiIndex = gammaSizeMode === 'phi-index' && canShowPhiIndex
  const gammaOrthogonal = orthogonalGamma(safeN, gammaArrange)
  const { rows, cols } = gammaGridShape(safeN, k, gammaArrange)
  const gammaTicks = useMemo(
    () =>
      Array.from({ length: k }, (_, joint) =>
        tupleSegments(safeDofs, unpackJoint(joint, safeDofs)),
      ),
    [safeDofs, k],
  )
  const gammaTickW = Math.max(...gammaTicks.map(segmentsWidth), 8)

  const cell = gammaOrthogonal
    ? Math.max(
        gammaByPhiIndex ? 16 : 18,
        Math.min(28, 520 / Math.max(k, 1)),
      )
    : gammaByPhiIndex
      ? Math.max(11, Math.min(20, 560 / Math.max(rows, cols, 1)))
      : Math.max(3, Math.min(12, 480 / Math.max(rows, cols, 1)))
  const r = Math.max(0.9, Math.min(2.2, cell * 0.22))
  const gammaPad = gammaByPhiIndex || gammaOrthogonal ? 10 : 8
  const rotateTopTicks = gammaOrthogonal && gammaTickW + 4 > cell
  const gammaLeft = gammaOrthogonal && safeN === 2 ? gammaTickW + 28 : 0
  const gammaTop = gammaOrthogonal
    ? (rotateTopTicks ? gammaTickW + 8 : 18) + 16
    : 0
  const gammaX0 = gammaLeft + gammaPad
  const gammaY0 = gammaTop + gammaPad
  const gammaW = gammaX0 + cols * cell + gammaPad
  const gammaH = gammaY0 + rows * cell + gammaPad

  /** Dot radius per micro-configuration; area ∝ its joint probability. */
  const gammaRadii = useMemo(() => {
    if (gammaSizeMode !== 'probability') return null
    const probs = new Float64Array(gammaCount)
    let max = 0
    for (let index = 0; index < gammaCount; index++) {
      let prob = 1
      let rest = index
      for (let i = 0; i < safeN; i++) {
        prob *= jointP[rest % k]
        rest = Math.floor(rest / k)
      }
      probs[index] = prob
      if (prob > max) max = prob
    }
    const rMax = cell * 0.46
    const radii = new Float32Array(gammaCount)
    for (let index = 0; index < gammaCount; index++) {
      radii[index] =
        max > 0 ? Math.max(0.35, rMax * Math.sqrt(probs[index] / max)) : rMax
    }
    return radii
  }, [gammaSizeMode, gammaCount, safeN, k, jointP, cell])

  const phiLayout = useMemo(() => {
    const countsList = compositions(safeN, k)
    const values = countsList.map((counts) =>
      phiMetric === 'probability'
        ? occupancyProbability(counts, jointP)
        : multiplicity(counts),
    )
    const basePhiR = r + 0.3
    const useMarginalAxes = marginalAxesPhi(safeDofs.length, phiArrange)

    if (!phiDotsScaled) {
      const spacing = gammaByPhiIndex
        ? phiCount > 80
          ? 16
          : 22
        : phiCount > 400
          ? 8
          : phiCount > 80
            ? 12
            : 18
      const originR = gammaByPhiIndex ? 9 : basePhiR
      const radii = countsList.map(() => (gammaByPhiIndex ? 9 : basePhiR))
      if (useMarginalAxes) {
        return layoutPhiMarginalAxes(countsList, radii, safeN, safeDofs, gammaByPhiIndex)
      }
      const origin = { x: Math.ceil(originR + 6), y: Math.ceil(originR + 6) }
      const dists = allDistributions(safeN, k, origin, spacing)
      return {
        dists,
        radii,
        pad: Math.ceil(originR + 4),
        marginalAxes: null,
      }
    }

    // Area ∝ value, anchored so the largest dot matches the 𝕎-sized layout.
    const r1 = 2.4
    const maxMultiplicity = Math.max(
      ...countsList.map((counts) => multiplicity(counts)),
      1,
    )
    const maxValue = Math.max(...values, Number.MIN_VALUE)
    const rTop = r1 * Math.sqrt(maxMultiplicity)
    let radii = values.map((v) =>
      Math.max(0.6, rTop * Math.sqrt(Math.max(v, 0) / maxValue)),
    )
    // Index labels need a circle large enough to hold the number. Scale every
    // radius by the same factor so the smallest label still fits and area stays
    // proportional to multiplicity/probability.
    const indexFloor = gammaByPhiIndex ? 10 : 0
    if (indexFloor > 0) {
      const minScaled = Math.min(...radii)
      if (minScaled > 0 && minScaled < indexFloor) {
        const grow = indexFloor / minScaled
        radii = radii.map((radius) => radius * grow)
      }
    }
    if (useMarginalAxes) {
      return layoutPhiMarginalAxes(countsList, radii, safeN, safeDofs, gammaByPhiIndex)
    }
    let maxR = Math.max(...radii, r1)
    let spacing = 2 * maxR + 6
    const rawExtent =
      k === 3
        ? spacing * safeN
        : k === 2
          ? spacing * safeN
          : spacing * Math.ceil(Math.sqrt(countsList.length))
    const maxExtent = 560
    if (rawExtent > maxExtent) {
      const scale = maxExtent / rawExtent
      radii = radii.map((radius) => radius * scale)
      maxR *= scale
      spacing *= scale
    }
    if (indexFloor > 0) {
      const minR = Math.min(...radii)
      if (minR < indexFloor) {
        const lift = indexFloor - minR
        radii = radii.map((radius) => radius + lift)
        maxR += lift
        spacing += 2 * lift
      }
    }
    const origin = { x: Math.ceil(maxR + 8), y: Math.ceil(maxR + 8) }
    const dists = allDistributions(safeN, k, origin, spacing)
    return {
      dists,
      radii,
      pad: Math.ceil(maxR + 6),
      marginalAxes: null,
    }
  }, [
    safeN,
    k,
    phiDotsScaled,
    phiMetric,
    jointP,
    phiCount,
    r,
    gammaByPhiIndex,
    phiArrange,
    safeDofs,
  ])
  const { dists, radii: phiRadii, pad: phiPad, marginalAxes } = phiLayout
  const phiW = Math.max(...dists.map((d) => d.x), 0) + phiPad
  const phiH = Math.max(...dists.map((d) => d.y), 0) + phiPad

  const safeDofAxes = useMemo(() => {
    if (safeDofs.length < 2) return ['x'] as AxisSide[]
    return safeDofs.map((_, i) => dofAxes[i] ?? defaultAxis(i))
  }, [safeDofs, dofAxes])

  // DOFs sharing an axis form an ordered tuple on that axis. Both axes in use
  // → heatmap; everything on one axis → histogram in that direction.
  const xGroup = safeDofs.map((_, i) => i).filter((i) => safeDofAxes[i] === 'x')
  const yGroup = safeDofs.map((_, i) => i).filter((i) => safeDofAxes[i] === 'y')
  const phiPlot =
    xGroup.length > 0 && yGroup.length > 0
      ? ({ kind: 'heatmap' as const, xGroup, yGroup })
      : ({
          kind: 'histogram' as const,
          orientation:
            yGroup.length > 0 ? ('vertical' as const) : ('horizontal' as const),
        })

  const hoveredGamma =
    hover?.kind === 'gamma'
      ? {
          index: hover.index,
          config: indexToConfig(hover.index, safeN, k),
          ...gammaCellOf(hover.index, safeN, k, cols, gammaArrange),
        }
      : null
  const hoveredPhi = hover?.kind === 'phi' ? dists[hover.index] : null

  // Bars mode: horizontal bars, one per occupancy vector, length ∝ 𝕎, sorted
  // from highest to lowest multiplicity, in a vertically scrolling window.
  const barMults = useMemo(
    () =>
      dists.map((d) =>
        phiMetric === 'probability'
          ? occupancyProbability(d.counts, jointP)
          : multiplicity(d.counts),
      ),
    [dists, phiMetric, jointP],
  )
  const barOrder = useMemo(
    () =>
      barMults
        .map((_, i) => i)
        .sort((a, b) => barMults[b] - barMults[a] || a - b),
    [barMults],
  )
  const barRank = useMemo(() => {
    const rank = new Array<number>(barOrder.length)
    barOrder.forEach((distIndex, r) => {
      rank[distIndex] = r
    })
    return rank
  }, [barOrder])
  const barMax = Math.max(...barMults, phiMetric === 'probability' ? Number.MIN_VALUE : 1)
  const barAxis = useMemo(() => niceAxis(barMax, phiMetric), [barMax, phiMetric])
  const barSlot = Math.max(
    BAR_MIN_SLOT,
    Math.min(30, (BAR_VIEW_H - BAR_TOP) / Math.max(dists.length, 1)),
  )
  const barThickness = Math.max(BAR_MIN_THICKNESS, barSlot * 0.62)
  /** Room to the right of the longest bar for its 𝕎 value. */
  const barLabelChars = useMemo(
    () =>
      barMults.reduce(
        (longest, v) => Math.max(longest, formatMetric(v, phiMetric).length),
        0,
      ),
    [barMults, phiMetric],
  )
  const barLabelW = barLabelChars * 6.5 + 12
  const barTotalH = BAR_TOP + dists.length * barSlot
  const barCanvasH = Math.min(BAR_VIEW_H, barTotalH)
  const barRect = (distIndex: number) => {
    const h = barThickness
    return {
      x: 0,
      y: BAR_TOP + barRank[distIndex] * barSlot - barScroll + (barSlot - h) / 2,
      w: Math.max(2, (barMults[distIndex] / barAxis.max) * (barViewW - barLabelW - 6)),
      h,
    }
  }

  const supportKey = hoveredPhi?.key ?? null
  /** Joint occupancy vector under the pointer (from either Γ or Φ), for marginal highlights. */
  const highlightCounts = hoveredPhi
    ? hoveredPhi.counts
    : hoveredGamma
      ? occupation(hoveredGamma.config, k)
      : null

  /** Φ dist that the hovered Γ micro-configuration belongs to. */
  const gammaTargetIndex = useMemo(() => {
    if (hover?.kind !== 'gamma') return null
    const key = occupationKey(
      occupation(indexToConfig(hover.index, safeN, k), k),
    )
    return dists.find((d) => d.key === key)?.index ?? null
  }, [hover, dists, safeN, k])

  /** Φ index of each Γ micro-configuration, for the index display mode. */
  const phiIndexOfGamma = useMemo(() => {
    if (!gammaByPhiIndex) return null
    const keyToIndex = new Map(dists.map((d) => [d.key, d.index]))
    const out = new Int16Array(gammaCount)
    for (let index = 0; index < gammaCount; index++) {
      const key = occupationKey(
        occupation(indexToConfig(index, safeN, k), k),
      )
      out[index] = keyToIndex.get(key) ?? 0
    }
    return out
  }, [gammaByPhiIndex, dists, gammaCount, safeN, k])

  const arcIndices = useMemo(() => {
    if (!supportKey) return []
    return matchingGammaIndices(safeN, k, supportKey)
  }, [supportKey, safeN, k])

  /** Γ micro-configurations whose single-DOF occupancy matches the hovered marginal vector. */
  const marginalMatch = useMemo(() => {
    if (!marginalHover) return null
    const dofIndex = marginalHover.dof
    const bins = safeDofs[dofIndex]?.bins
    if (bins == null) return null
    const flags = new Uint8Array(gammaCount)
    const matches: number[] = []
    for (let index = 0; index < gammaCount; index++) {
      const counts = Array<number>(bins).fill(0)
      for (const joint of indexToConfig(index, safeN, k)) {
        counts[unpackJoint(joint, safeDofs)[dofIndex]] += 1
      }
      if (occupationKey(counts) === marginalHover.key) {
        flags[index] = 1
        matches.push(index)
      }
    }
    const stride = Math.max(1, Math.ceil(matches.length / MAX_ARCS))
    return {
      flags,
      arcs: matches.filter((_, i) => i % stride === 0).slice(0, MAX_ARCS),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marginalHover?.key, marginalHover?.dof, safeN, k, safeDofs, gammaCount])

  useLayoutEffect(() => {
    const ctx = gammaRef.current && prepareCanvas(gammaRef.current, gammaW, gammaH)
    if (!ctx) return
    const indexFont = Math.max(8, Math.min(13, cell * 0.62))
    if (gammaByPhiIndex) {
      ctx.font = `${indexFont}px 'Times New Roman', Times, serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
    }
    if (gammaOrthogonal) {
      ctx.font = "12px 'Times New Roman', Times, serif"
      ctx.fillStyle = '#000'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      if (safeN === 2) {
        ctx.save()
        ctx.translate(12, gammaY0 + (rows * cell) / 2)
        ctx.rotate(-Math.PI / 2)
        ctx.font = "italic 13px 'Times New Roman', Times, serif"
        ctx.fillText('m₁', 0, 0)
        ctx.restore()
      }
      ctx.font = "italic 13px 'Times New Roman', Times, serif"
      ctx.fillText('m₀', gammaX0 + (cols * cell) / 2, 12)
      ctx.font = "12px 'Times New Roman', Times, serif"
      for (let joint = 0; joint < k; joint++) {
        const colX = gammaX0 + (joint + 0.5) * cell
        const rowY = gammaY0 + (joint + 0.5) * cell
        if (rotateTopTicks) {
          ctx.save()
          ctx.translate(colX, gammaY0 - 8)
          ctx.rotate(-Math.PI / 2)
          drawCanvasSegments(ctx, gammaTicks[joint], 0, 0, 'start')
          ctx.restore()
        } else {
          drawCanvasSegments(ctx, gammaTicks[joint], colX, gammaY0 - 10, 'middle')
        }
        if (safeN === 2) {
          drawCanvasSegments(
            ctx,
            gammaTicks[joint],
            gammaX0 - 8,
            rowY,
            'end',
          )
        }
      }
    }
    if (gammaByPhiIndex) {
      ctx.font = `${indexFont}px 'Times New Roman', Times, serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
    }
    for (let index = 0; index < gammaCount; index++) {
      const { col, row } = gammaCellOf(index, safeN, k, cols, gammaArrange)
      const x = gammaX0 + (col + 0.5) * cell
      const y = gammaY0 + (row + 0.5) * cell
      const config = indexToConfig(index, safeN, k)
      const isHover = hover?.kind === 'gamma' && hover.index === index
      const isSupport = supportKey
        ? occupationKey(occupation(config, k)) === supportKey
        : marginalMatch
          ? marginalMatch.flags[index] === 1
          : false
      const dim = Boolean(supportKey || marginalMatch) && !isSupport
      const tint = microstateDotColor(config, safeDofs)
      if (gammaByPhiIndex && phiIndexOfGamma) {
        ctx.fillStyle = dim ? '#c8c8c8' : (tint ?? '#000')
        ctx.fillText(String(phiIndexOfGamma[index]), x, y)
        if (isHover || isSupport) {
          ctx.beginPath()
          ctx.arc(x, y, Math.max(cell * 0.42, indexFont * 0.72), 0, Math.PI * 2)
          ctx.strokeStyle = dim ? '#c8c8c8' : '#000'
          ctx.lineWidth = 1.15
          ctx.stroke()
        }
        continue
      }
      ctx.beginPath()
      const base = gammaRadii ? gammaRadii[index] : r
      ctx.arc(x, y, isHover || isSupport ? base + 0.8 : base, 0, Math.PI * 2)
      if (dim) ctx.fillStyle = '#c8c8c8'
      else ctx.fillStyle = tint ?? '#000'
      ctx.fill()
    }
  }, [
    gammaCount,
    gammaW,
    gammaH,
    cols,
    cell,
    r,
    gammaX0,
    gammaY0,
    hover,
    supportKey,
    marginalMatch,
    safeN,
    k,
    safeDofs,
    gammaRadii,
    gammaByPhiIndex,
    phiIndexOfGamma,
    gammaOrthogonal,
    gammaArrange,
    gammaTicks,
    rotateTopTicks,
    rows,
  ])

  useLayoutEffect(() => {
    const ctx = phiRef.current && prepareCanvas(phiRef.current, phiW, phiH)
    if (!ctx) return
    if (marginalAxes) {
      ctx.font = "12px 'Times New Roman', Times, serif"
      ctx.fillStyle = '#000'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      if (marginalAxes.yLabels.length > 0) {
        ctx.save()
        ctx.translate(12, marginalAxes.top + (marginalAxes.rows * marginalAxes.cellH) / 2)
        ctx.rotate(-Math.PI / 2)
        ctx.font = "italic 13px 'Times New Roman', Times, serif"
        ctx.fillText(marginalAxes.yTitle, 0, 0)
        ctx.restore()
      }
      ctx.font = "italic 13px 'Times New Roman', Times, serif"
      ctx.fillText(
        marginalAxes.xTitle,
        marginalAxes.left + (marginalAxes.cols * marginalAxes.cellW) / 2,
        12,
      )
      ctx.font = "11px 'Times New Roman', Times, serif"
      for (let col = 0; col < marginalAxes.cols; col++) {
        const x = marginalAxes.left + (col + 0.5) * marginalAxes.cellW
        const label = marginalAxes.xLabels[col]
        if (marginalAxes.rotateTop) {
          ctx.save()
          ctx.translate(x, marginalAxes.top - 8)
          ctx.rotate(-Math.PI / 2)
          ctx.textAlign = 'left'
          ctx.fillText(label, 0, 0)
          ctx.restore()
        } else {
          ctx.textAlign = 'center'
          ctx.fillText(label, x, marginalAxes.top - 10)
        }
      }
      ctx.textAlign = 'right'
      for (let row = 0; row < marginalAxes.yLabels.length; row++) {
        const y = marginalAxes.top + (row + 0.5) * marginalAxes.cellH
        ctx.fillText(marginalAxes.yLabels[row], marginalAxes.left - 8, y)
      }
    }
    if (gammaByPhiIndex) {
      ctx.font = "12px 'Times New Roman', Times, serif"
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
    }
    for (const dist of dists) {
      const isHover =
        (hover?.kind === 'phi' && hover.index === dist.index) ||
        gammaTargetIndex === dist.index
      const radius = phiRadii[dist.index] ?? r + 0.3
      const tint = distributionDotColor(dist.counts, safeDofs)
      if (gammaByPhiIndex) {
        const showCircle = phiDotsScaled || isHover
        if (showCircle) {
          ctx.beginPath()
          ctx.arc(
            dist.x,
            dist.y,
            Math.max(8.5, radius) + (isHover ? 1.1 : 0),
            0,
            Math.PI * 2,
          )
          ctx.strokeStyle = tint ?? '#000'
          ctx.lineWidth = 1.15
          ctx.stroke()
        }
        ctx.fillStyle = tint ?? '#000'
        ctx.fillText(String(dist.index), dist.x, dist.y)
        continue
      }
      ctx.beginPath()
      ctx.arc(dist.x, dist.y, isHover ? radius + 1.1 : radius, 0, Math.PI * 2)
      ctx.fillStyle = tint ?? '#000'
      ctx.fill()
    }
  }, [dists, phiRadii, phiW, phiH, hover, r, gammaTargetIndex, gammaByPhiIndex, phiDotsScaled, safeDofs, marginalAxes])

  useLayoutEffect(() => {
    if (!phiBars) return
    const el = barsScrollRef.current
    if (!el) return
    const sync = () => {
      setBarViewW(Math.max(120, el.clientWidth))
      setBarScroll(el.scrollTop)
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [phiBars])

  useLayoutEffect(() => {
    if (!phiBars) return
    const ctx = barsRef.current && prepareCanvas(barsRef.current, barViewW, barCanvasH)
    if (!ctx) return
    ctx.font = "12px 'Times New Roman', Times, serif"
    const plotWidth = barViewW - barLabelW - 6
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, BAR_TOP, barViewW, barCanvasH - BAR_TOP)
    ctx.clip()
    const first = Math.max(0, Math.floor(barScroll / barSlot) - 1)
    const last = Math.min(
      dists.length - 1,
      Math.ceil((barScroll + barCanvasH) / barSlot),
    )
    const plotW = barViewW - barLabelW - 6
    ctx.strokeStyle = '#e4e4e4'
    ctx.lineWidth = 1
    for (const tick of barAxis.ticks) {
      const x = Math.round((tick / barAxis.max) * plotW) + 0.5
      ctx.beginPath()
      ctx.moveTo(x, BAR_TOP)
      ctx.lineTo(x, barCanvasH)
      ctx.stroke()
    }
    for (let rank = first; rank <= last; rank++) {
      const distIndex = barOrder[rank]
      const bar = barRect(distIndex)
      const hoveredBar =
        (hover?.kind === 'phi' && hover.index === distIndex) ||
        gammaTargetIndex === distIndex
      const tint = distributionDotColor(dists[distIndex].counts, safeDofs)
      ctx.fillStyle = tint ?? (hoveredBar ? '#000' : '#555')
      ctx.fillRect(bar.x, bar.y, bar.w, bar.h)
      if (tint && hoveredBar) {
        ctx.strokeStyle = '#000'
        ctx.lineWidth = 1.15
        ctx.strokeRect(bar.x + 0.5, bar.y + 0.5, Math.max(bar.w - 1, 0), Math.max(bar.h - 1, 0))
      }
      ctx.fillStyle = '#000'
      ctx.textBaseline = 'middle'
      ctx.fillText(
        formatMetric(barMults[distIndex], phiMetric),
        bar.x + bar.w + 6,
        bar.y + bar.h / 2,
      )
    }
    ctx.restore()
    // Axis: always visible above the scrolling bars.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, barViewW, BAR_TOP - 1)
    ctx.strokeStyle = '#000'
    ctx.fillStyle = '#000'
    ctx.lineWidth = 1
    ctx.font = "11px 'Times New Roman', Times, serif"
    ctx.textBaseline = 'top'
    ctx.textAlign = 'center'
    ctx.beginPath()
    ctx.moveTo(0, BAR_TOP - 0.5)
    ctx.lineTo(plotWidth, BAR_TOP - 0.5)
    for (const tick of barAxis.ticks) {
      const x = Math.round((tick / barAxis.max) * plotWidth) + 0.5
      ctx.moveTo(x, BAR_TOP - 5)
      ctx.lineTo(x, BAR_TOP - 0.5)
      ctx.textAlign = tick === 0 ? 'left' : 'center'
      ctx.fillText(formatMetric(tick, phiMetric), tick === 0 ? 2 : x, 6)
    }
    ctx.stroke()
    ctx.textAlign = 'left'
    ctx.fillRect(0, BAR_TOP, 1, barCanvasH - BAR_TOP)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phiBars, phiMetric, barViewW, barCanvasH, barScroll, barSlot, dists, barOrder, barAxis, barLabelW, hover, gammaTargetIndex, safeDofs])

  function pointerInWorkspace(event: React.MouseEvent) {
    const box = workspaceRef.current?.getBoundingClientRect()
    if (!box) return { x: 0, y: 0 }
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  function hitGamma(event: React.MouseEvent) {
    const local = clientToLocal(
      gammaRef.current,
      event.clientX,
      event.clientY,
      gammaW,
      gammaH,
    )
    const col = Math.floor((local.x - gammaX0) / cell)
    const row = Math.floor((local.y - gammaY0) / cell)
    if (col < 0 || row < 0 || col >= cols || row >= rows) return null
    const index = gammaIndexAt(row, col, safeN, k, cols, gammaArrange)
    return index < gammaCount ? index : null
  }

  function hitPhi(event: React.MouseEvent) {
    const local = clientToLocal(
      phiRef.current,
      event.clientX,
      event.clientY,
      phiW,
      phiH,
    )
    let best = -1
    let bestScore = Infinity
    for (const dist of dists) {
      const radius = Math.max(phiRadii[dist.index] ?? 0, gammaByPhiIndex ? 10 : 6)
      const d =
        (dist.x - local.x) * (dist.x - local.x) +
        (dist.y - local.y) * (dist.y - local.y)
      if (d <= radius * radius && d < bestScore) {
        bestScore = d
        best = dist.index
      }
    }
    return best >= 0 ? best : null
  }

  function hitBars(event: React.MouseEvent) {
    const local = clientToLocal(
      barsRef.current,
      event.clientX,
      event.clientY,
      barViewW,
      barCanvasH,
    )
    if (local.y < BAR_TOP) return null
    const rank = Math.floor((local.y - BAR_TOP + barScroll) / barSlot)
    return rank >= 0 && rank < dists.length ? barOrder[rank] : null
  }

  const gammaDot = hoveredGamma
    ? canvasToParent(
        gammaRef.current,
        workspaceRef.current,
        gammaX0 + (hoveredGamma.col + 0.5) * cell,
        gammaY0 + (hoveredGamma.row + 0.5) * cell,
        gammaW,
        gammaH,
      )
    : null

  const barHoverRect =
    hoveredPhi && phiBars ? barRect(hoveredPhi.index) : null
  /** Arrow target: the left-most point of the bar, or the dot center. */
  const phiDot = hoveredPhi
    ? barHoverRect
      ? canvasToParent(
          barsRef.current,
          workspaceRef.current,
          barHoverRect.x,
          barHoverRect.y + barHoverRect.h / 2,
          barViewW,
          barCanvasH,
        )
      : canvasToParent(
          phiRef.current,
          workspaceRef.current,
          hoveredPhi.x,
          hoveredPhi.y,
          phiW,
          phiH,
        )
    : null
  /** Where the leader line to the popup starts (bar end in bars mode). */
  const phiLeader = hoveredPhi
    ? barHoverRect
      ? canvasToParent(
          barsRef.current,
          workspaceRef.current,
          barHoverRect.x + barHoverRect.w,
          barHoverRect.y + barHoverRect.h / 2,
          barViewW,
          barCanvasH,
        )
      : phiDot
    : null

  /**
   * Light-gray arrow target for a hovered Γ dot, in workspace coordinates.
   * In bars mode, if the bar is scrolled out of view the arrow points at a "…"
   * marker just outside the scroll window (above or below) instead.
   */
  const gammaTarget = (() => {
    if (gammaTargetIndex == null) return null
    if (!phiBars) {
      const dist = dists[gammaTargetIndex]
      return {
        point: canvasToParent(
          phiRef.current,
          workspaceRef.current,
          dist.x,
          dist.y,
          phiW,
          phiH,
        ),
        glyph: null,
      }
    }
    const bar = barRect(gammaTargetIndex)
    const above = bar.y + bar.h <= BAR_TOP
    const below = bar.y >= barCanvasH
    if (!above && !below) {
      return {
        point: canvasToParent(
          barsRef.current,
          workspaceRef.current,
          bar.x,
          bar.y + bar.h / 2,
          barViewW,
          barCanvasH,
        ),
        glyph: null,
      }
    }
    const box = barsScrollRef.current?.getBoundingClientRect()
    const parent = workspaceRef.current?.getBoundingClientRect()
    if (!box || !parent) return null
    const left = box.left - parent.left
    const y = above ? box.top - parent.top - 9 : box.bottom - parent.top + 9
    return {
      point: { x: left - 28, y },
      glyph: { x: left - 4, y, direction: above ? 'above' : 'below' },
    }
  })()

  const supportDots = arcIndices.map((index) => {
    const { col, row } = gammaCellOf(index, safeN, k, cols, gammaArrange)
    return canvasToParent(
      gammaRef.current,
      workspaceRef.current,
      gammaX0 + (col + 0.5) * cell,
      gammaY0 + (row + 0.5) * cell,
      gammaW,
      gammaH,
    )
  })

  const marginalSupportDots = (marginalMatch?.arcs ?? []).map((index) => {
    const { col, row } = gammaCellOf(index, safeN, k, cols, gammaArrange)
    return canvasToParent(
      gammaRef.current,
      workspaceRef.current,
      gammaX0 + (col + 0.5) * cell,
      gammaY0 + (row + 0.5) * cell,
      gammaW,
      gammaH,
    )
  })

  const cardX = hover ? hover.x + 16 : 0
  const cardY = hover ? hover.y + 18 : 0

  /** Number of terms after cancelling the larger factorial: min(k−1, N). */
  const phiReduceR = Math.min(k - 1, safeN)

  const sTex =
    safeDofs.length === 1
      ? 's_0'
      : `(${safeDofs.map((_, i) => `s_${i}`).join('\\cdot ')})`
  const sNumTex =
    safeDofs.length === 1
      ? String(safeDofs[0].bins)
      : `(${safeDofs.map((d) => d.bins).join('\\cdot ')})`
  /** Φ describes the joint distribution over all DOFs, so mark f and 𝕎 with them. */
  const phiSup = safeDofs.map((_, i) => `Y_{${i}}`).join(',\\,')
  const fTex = `f^{${phiSup}}`
  const wTex = `\\mathbb{W}^{${phiSup}}`

  const gammaTex =
    `|\\Gamma| = ${sTex}^{N} = ${sNumTex}^{${safeN}}` +
    (safeDofs.length > 1 ? ` = ${k}^{${safeN}}` : '') +
    ` = ${gammaCount}`
  const phiTex =
    `|\\Phi^{${phiSup}}| = \\dbinom{N+${sTex}-1}{${sTex}-1}` +
    ` = \\dbinom{${safeN}+${sNumTex}-1}{${sNumTex}-1}` +
    ` = \\dbinom{${safeN + k - 1}}{${k - 1}}` +
    ` = \\dfrac{${safeN + k - 1}!}{${k - 1}!\\,${safeN}!}` +
    (phiReduceR > 0
      ? ` = \\dfrac{${fallingProduct(safeN + k - 1, phiReduceR)}}{${risingProduct(phiReduceR)}}`
      : '') +
    ` = ${dists.length}`

  const categories = useMemo(
    () =>
      Array.from({ length: k }, (_, joint) =>
        tupleSegments(safeDofs, unpackJoint(joint, safeDofs)),
      ),
    [safeDofs, k],
  )

  const occupancyTex = hoveredPhi
    ? `${fTex} = \\{${hoveredPhi.counts
        .map((_, i) => `n_{${segmentsTex(categories[i])}}`)
        .join(',\\ ')}\\} = \\{${hoveredPhi.counts.join(',\\ ')}\\}`
    : ''
  const multiplicityTex = hoveredPhi
    ? (() => {
        const counts = hoveredPhi.counts
        const nonzero = counts.filter((c) => c > 0)
        const factorials =
          nonzero.length > 6
            ? `${nonzero.slice(0, 5).map((c) => `${c}!`).join('\\,')}\\cdots ${nonzero[nonzero.length - 1]}!`
            : nonzero.map((c) => `${c}!`).join('\\,')
        return (
          `${wTex}_{${counts.join(',')}}` +
          ` = \\dfrac{${safeN}!}{${factorials}}` +
          ` = ${multiplicity(counts)}`
        )
      })()
    : ''

  const uniformModel = isUniformJoint(jointP)

  const gammaSetTex = hoveredGamma
    ? (() => {
        const config = hoveredGamma.config
        const names = config.map((_, i) => `m_{${i}}`)
        const tuples = config.map(
          (joint) =>
            `(${unpackJoint(joint, safeDofs)
              .map((level, di) => segmentsTex([levelSegment(safeDofs[di], level)]))
              .join(',\\ ')})`,
        )
        const abbreviate = (items: string[]) =>
          items.length > 6
            ? [...items.slice(0, 4), '\\cdots', items[items.length - 1]]
            : items
        return (
          `G = \\{${abbreviate(names).join(',\\ ')}\\}` +
          ` = \\{${abbreviate(tuples).join(',\\ ')}\\}`
        )
      })()
    : ''

  /** (1/s)^N spelled out: symbolic, then numeric (then joint-bin count when several DOFs). */
  const uniformPowerTex =
    `\\left(\\dfrac{1}{${sTex}}\\right)^{N} = \\left(\\dfrac{1}{${sNumTex}}\\right)^{${safeN}}` +
    (safeDofs.length > 1 ? ` = \\left(\\dfrac{1}{${k}}\\right)^{${safeN}}` : '')

  const gammaProbTex = hoveredGamma
    ? (() => {
        if (uniformModel) {
          return (
            `P(G) = \\prod_{i} P(m_i) = ${uniformPowerTex}` +
            ` = \\dfrac{1}{${gammaCount}} \\approx ${probabilityTex(1 / gammaCount)}`
          )
        }
        const terms = hoveredGamma.config.map((joint) => jointP[joint])
        const product = terms.reduce((a, b) => a * b, 1)
        const shown =
          terms.length > 6
            ? [...terms.slice(0, 5).map(probabilityTex), '\\cdots', probabilityTex(terms[terms.length - 1])]
            : terms.map(probabilityTex)
        return `P(G) = \\prod_{i} P(m_i) = ${shown.join('\\cdot ')} \\approx ${probabilityTex(product)}`
      })()
    : ''

  const probabilityLine = hoveredPhi
    ? (() => {
        const counts = hoveredPhi.counts
        const w = multiplicity(counts)
        const subscript = counts.join(',')
        if (uniformModel) {
          return (
            `P(${fTex}) = ${wTex}_{${subscript}}\\prod_{j} p_j^{\\,n_j}` +
            ` = ${w}${uniformPowerTex}` +
            ` = \\dfrac{${w}}{${gammaCount}}` +
            ` \\approx ${probabilityTex(w / gammaCount)}`
          )
        }
        const used = counts
          .map((count, j) => ({ count, p: jointP[j] }))
          .filter((x) => x.count > 0)
        const value = used.reduce((acc, x) => acc * x.p ** x.count, w)
        const factors = (used.length > 5 ? used.slice(0, 4) : used).map((x) =>
          x.count === 1
            ? probabilityTex(x.p)
            : `(${probabilityTex(x.p)})^{${x.count}}`,
        )
        if (used.length > 5) factors.push('\\cdots')
        return (
          `P(${fTex}) = ${wTex}_{${subscript}}\\prod_{j} p_j^{\\,n_j}` +
          ` = ${w}\\cdot ${factors.join('\\cdot ')}` +
          ` \\approx ${probabilityTex(value)}`
        )
      })()
    : ''

  function clearHover() {
    setHover(null)
    setPinned(null)
  }

  /** Click toggles the pin: same dot unpins, empty space unpins, another dot re-pins. */
  function togglePin(next: Hover | null) {
    setPinned((current) =>
      next && !(current?.kind === next.kind && current.index === next.index)
        ? next
        : null,
    )
  }

  useEffect(() => {
    setPinned(null)
  }, [safeN, k, phiSizeMode, gammaSizeMode, gammaArrange, phiArrange])

  useEffect(() => {
    if (!canShowPhiIndex && gammaSizeMode === 'phi-index') {
      setGammaSizeMode('uniform')
    }
  }, [canShowPhiIndex, gammaSizeMode])

  useEffect(() => {
    if (safeN > 2 && gammaArrange === 'orthogonal') {
      setGammaArrange('auto')
    }
  }, [safeN, gammaArrange])

  useEffect(() => {
    if (safeDofs.length > 2 && phiArrange === 'marginal-axes') {
      setPhiArrange('auto')
    }
  }, [safeDofs.length, phiArrange])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPinned(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function updateDofs(next: Dof[], removedIndex?: number) {
    const reindexed =
      removedIndex == null
        ? next
        : next.map((d) => {
            if (!d.givenOn) return d
            const givenOn = d.givenOn
              .filter((g) => g !== removedIndex)
              .map((g) => (g > removedIndex ? g - 1 : g))
            return { ...d, givenOn: givenOn.length > 0 ? givenOn : undefined }
          })
    const clamped = clampModel(safeN, reindexed)
    setN(clamped.n)
    setDofs(clamped.dofs)
    clearHover()
    setDofAxes((prev) => {
      const base =
        removedIndex == null ? prev : prev.filter((_, i) => i !== removedIndex)
      if (clamped.dofs.length < 2) return ['x']
      return clamped.dofs.map((_, i) => base[i] ?? defaultAxis(i))
    })
  }

  return (
    <section className="workspace" ref={workspaceRef}>
      <div className="columns">
        <div className="gamma-column">
          <figure className="phase-space">
          <div className="space-heading">
            <span className="space-label">Γ</span>
            <span className="space-caption">phase space</span>
          </div>
          <p className="cardinality">
            <Tex tex={gammaTex} /> micro-configurations
          </p>
          <canvas
            ref={gammaRef}
            className="space-canvas"
            width={gammaW}
            height={gammaH}
            aria-label={`Phase space gamma with ${gammaCount} micro-configurations`}
            onPointerMove={(event) => {
              const index = hitGamma(event)
              const pos = pointerInWorkspace(event)
              if (index == null) {
                setHover((current) =>
                  current?.kind === 'gamma' ? null : current,
                )
                return
              }
              setHover({ kind: 'gamma', index, ...pos })
            }}
            onClick={(event) => {
              const index = hitGamma(event)
              togglePin(
                index == null ? null : { kind: 'gamma', index, ...pointerInWorkspace(event) },
              )
            }}
            onPointerLeave={() =>
              setHover((current) => (current?.kind === 'gamma' ? null : current))
            }
          />
          <fieldset className="phi-size">
            <legend>Display</legend>
            {(
              [
                ['uniform', 'uniform dots', null],
                ['probability', 'dots by joint probability', null],
                ['phi-index', 'index into', '\\Phi'],
              ] as const
            ).map(([mode, label, tex]) => {
              const unavailable = mode === 'phi-index' && !canShowPhiIndex
              return (
                <label
                  key={mode}
                  className={unavailable ? 'is-unavailable' : undefined}
                >
                  <input
                    type="radio"
                    name="gamma-size"
                    checked={gammaSizeMode === mode}
                    disabled={unavailable}
                    onChange={() => {
                      if (unavailable) return
                      setGammaSizeMode(mode)
                      clearHover()
                    }}
                  />
                  {label}
                  {tex && (
                    <>
                      {' '}
                      <Tex tex={tex} />
                    </>
                  )}
                  {unavailable && (
                    <span className="option-hint" role="tooltip">
                      only available when <Tex tex="|\Phi| < 100" />
                    </span>
                  )}
                </label>
              )
            })}
          </fieldset>
          <fieldset className="phi-size arrange-size">
            <legend>Arrange</legend>
            {(
              [
                ['auto', 'auto'],
                ['orthogonal', 'individuals on axes'],
              ] as const
            ).map(([mode, label]) => {
              const unavailable = mode === 'orthogonal' && safeN > 2
              return (
                <label
                  key={mode}
                  className={unavailable ? 'is-unavailable' : undefined}
                >
                  <input
                    type="radio"
                    name="gamma-arrange"
                    checked={gammaArrange === mode}
                    disabled={unavailable}
                    onChange={() => {
                      if (unavailable) return
                      setGammaArrange(mode)
                      clearHover()
                    }}
                  />
                  {label}
                  {unavailable && (
                    <span className="option-hint option-hint-below" role="tooltip">
                      only available when <Tex tex="N \le 2" />
                    </span>
                  )}
                </label>
              )
            })}
          </fieldset>
          </figure>
          <div className="controls">
        <Stepper
          label="Number of individuals"
          symbol="N"
          value={safeN}
          min={1}
          max={maxNFor(safeDofs)}
          onChange={(value) => {
            const next = clampModel(value, safeDofs)
            setN(next.n)
            setDofs(next.dofs)
            clearHover()
          }}
        />
        {safeDofs.map((dof, index) => (
          <div className="dof" key={index}>
            <span className="dof-symbol">
              <Tex tex={`Y_${index}`} />
            </span>
            <div className="dof-body">
              <input
                className="dof-name-input"
                type="text"
                value={dof.name}
                aria-label={`Degree of freedom Y${index} name`}
                onChange={(event) => {
                  const next = safeDofs.map((d, i) =>
                    i === index ? { ...d, name: event.target.value } : d,
                  )
                  setDofs(next)
                }}
              />
              <Stepper
                label="Number of bins"
                symbol={`s_${index}`}
                value={dof.bins}
                min={2}
                max={maxBinsFor(safeN, safeDofs, index)}
                onChange={(value) => {
                  updateDofs(
                    safeDofs.map((d, i) =>
                      i === index
                        ? { ...d, bins: value, probs: undefined, condProbs: undefined }
                        : d,
                    ),
                  )
                }}
              />
              <label className="dof-format">
                <span>Show as</span>
                <select
                  value={dof.format}
                  aria-label={`Bin format for Y${index}`}
                  onChange={(event) => {
                    const format = event.target.value as BinFormat
                    setDofs((prev) =>
                      prev.map((d, i) => (i === index ? { ...d, format } : d)),
                    )
                  }}
                >
                  {BIN_FORMATS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="dof-expand"
                aria-expanded={Boolean(dof.expanded)}
                onClick={() =>
                  setDofs((prev) =>
                    prev.map((d, i) =>
                      i === index ? { ...d, expanded: !d.expanded } : d,
                    ),
                  )
                }
              >
                <span className="dof-expand-caret">
                  {dof.expanded ? '▾' : '▸'}
                </span>{' '}
                Probabilities
              </button>
              {dof.expanded && (
                <>
                  <DofProbabilities
                    dofs={safeDofs}
                    index={index}
                    jointP={jointP}
                    update={(change) =>
                      setDofs((prev) =>
                        prev.map((d, i) => (i === index ? change(d) : d)),
                      )
                    }
                  />
                  <p className="dof-note">
                    Note: all individuals are independent
                  </p>
                </>
              )}
            </div>
            {safeDofs.length > 1 && (
              <button
                type="button"
                className="dof-remove"
                aria-label={`Remove degree of freedom Y${index}`}
                onClick={() =>
                  updateDofs(
                    safeDofs.filter((_, i) => i !== index),
                    index,
                  )
                }
              >
                remove
              </button>
            )}
          </div>
        ))}
        {safeDofs.length < MAX_DOFS && (
          <button
            type="button"
            className="add-dof"
            onClick={() => {
              updateDofs([
                ...safeDofs,
                { name: '', bins: 2, format: nextDofFormat(safeDofs) },
              ])
            }}
          >
            + degree of freedom
          </button>
        )}
          </div>
        </div>

        <figure className="phase-space">
          <div className="space-heading">
            <span className="space-label">Φ</span>
            <span className="space-caption">statistical manifold</span>
          </div>
          <p className="cardinality">
            <Tex tex={phiTex} /> possible occupancy vectors
          </p>
          {phiBars ? (
            <div
              className="phi-bars-scroll"
              ref={barsScrollRef}
              onScroll={(event) => {
                setBarScroll(event.currentTarget.scrollTop)
                setHover((current) => (current?.kind === 'phi' ? null : current))
                setPinned((current) => (current?.kind === 'phi' ? null : current))
              }}
            >
              <div
                className="phi-bars-inner"
                style={{ height: barTotalH }}
              >
                <canvas
                  ref={barsRef}
                  className="space-canvas phi-bars-canvas"
                  aria-label={`Multiplicity bars for ${dists.length} distributions`}
                  onPointerMove={(event) => {
                    const index = hitBars(event)
                    const pos = pointerInWorkspace(event)
                    if (index == null) {
                      setHover((current) =>
                        current?.kind === 'phi' ? null : current,
                      )
                      return
                    }
                    setHover({ kind: 'phi', index, ...pos })
                  }}
                  onClick={(event) => {
                    const index = hitBars(event)
                    togglePin(
                      index == null ? null : { kind: 'phi', index, ...pointerInWorkspace(event) },
                    )
                  }}
                  onPointerLeave={() =>
                    setHover((current) =>
                      current?.kind === 'phi' ? null : current,
                    )
                  }
                />
              </div>
            </div>
          ) : (
          <canvas
            ref={phiRef}
            className="space-canvas"
            width={phiW}
            height={phiH}
            aria-label={`Statistical manifold phi with ${dists.length} distributions`}
            onPointerMove={(event) => {
              const index = hitPhi(event)
              const pos = pointerInWorkspace(event)
              if (index == null) {
                setHover((current) =>
                  current?.kind === 'phi' ? null : current,
                )
                return
              }
              setHover({ kind: 'phi', index, ...pos })
            }}
            onClick={(event) => {
              const index = hitPhi(event)
              togglePin(
                index == null ? null : { kind: 'phi', index, ...pointerInWorkspace(event) },
              )
            }}
            onPointerLeave={() =>
              setHover((current) => (current?.kind === 'phi' ? null : current))
            }
          />
          )}
          <div className="marginal-box">
            <button
              type="button"
              className="dof-expand"
              aria-expanded={marginalsOpen}
              onClick={() => setMarginalsOpen((open) => !open)}
            >
              <span className="dof-expand-caret">{marginalsOpen ? '▾' : '▸'}</span> Show marginal
              manifolds
            </button>
            {marginalsOpen &&
              safeDofs.map((_, index) => (
                <MarginalManifold
                  key={index}
                  dofs={safeDofs}
                  index={index}
                  n={safeN}
                  jointP={jointP}
                  highlight={highlightCounts}
                  sizeMode={
                    phiSizeMode === 'uniform' ? 'uniform' : phiMetric === 'probability' ? 'probability' : 'multiplicity'
                  }
                  onHover={(info) => {
                    const box = workspaceRef.current?.getBoundingClientRect()
                    setMarginalHover(
                      info && box
                        ? {
                            dof: info.dof,
                            counts: info.counts,
                            key: info.key,
                            x: info.clientX - box.left,
                            y: info.clientY - box.top,
                          }
                        : null,
                    )
                  }}
                />
              ))}
          </div>
          <fieldset className="phi-size">
            <legend>Display</legend>
            {(
              [
                ['uniform', 'uniform dots', null],
                ['dots-multiplicity', 'dots by multiplicity', '\\mathbb{W}'],
                ['dots-probability', 'dots by probability', 'P(f)'],
                ['bars-multiplicity', 'bars by multiplicity', '\\mathbb{W}'],
                ['bars-probability', 'bars by probability', 'P(f)'],
              ] as const
            ).map(([mode, label, tex]) => (
              <label key={mode}>
                <input
                  type="radio"
                  name="phi-size"
                  checked={phiSizeMode === mode}
                  onChange={() => {
                    setPhiSizeMode(mode)
                    clearHover()
                  }}
                />
                {label}
                {tex && (
                  <>
                    {' '}
                    <Tex tex={tex} />
                  </>
                )}
              </label>
            ))}
          </fieldset>
          <fieldset className="phi-size arrange-size">
            <legend>Arrange</legend>
            {(
              [
                ['auto', 'auto'],
                ['marginal-axes', 'marginal manifolds on axes'],
              ] as const
            ).map(([mode, label]) => {
              const unavailable = mode === 'marginal-axes' && safeDofs.length > 2
              return (
                <label
                  key={mode}
                  className={unavailable ? 'is-unavailable' : undefined}
                >
                  <input
                    type="radio"
                    name="phi-arrange"
                    checked={phiArrange === mode}
                    disabled={unavailable}
                    onChange={() => {
                      if (unavailable) return
                      setPhiArrange(mode)
                      clearHover()
                    }}
                  />
                  {label}
                  {unavailable && (
                    <span className="option-hint option-hint-below" role="tooltip">
                      only available with one or two degrees of freedom
                    </span>
                  )}
                </label>
              )
            })}
          </fieldset>
          {safeDofs.length >= 2 && (
            <fieldset className="phi-axes">
              <legend>Popup axes</legend>
              {safeDofs.map((_, index) => (
                <div className="dof-axis-row" key={index}>
                  <span className="dof-axis-name">
                    {safeDofs[index].name.trim() || <Tex tex={`Y_${index}`} />}
                  </span>
                  <label>
                    <input
                      type="radio"
                      name={`dof-axis-${index}`}
                      checked={safeDofAxes[index] === 'x'}
                      onChange={() =>
                        setDofAxes((prev) => {
                          const next = [...prev]
                          next[index] = 'x'
                          return next
                        })
                      }
                    />
                    x
                  </label>
                  <label>
                    <input
                      type="radio"
                      name={`dof-axis-${index}`}
                      checked={safeDofAxes[index] === 'y'}
                      onChange={() =>
                        setDofAxes((prev) => {
                          const next = [...prev]
                          next[index] = 'y'
                          return next
                        })
                      }
                    />
                    y
                  </label>
                </div>
              ))}
              <p className="axis-hint">
                {phiPlot.kind === 'heatmap'
                  ? 'heatmap'
                  : phiPlot.orientation === 'horizontal'
                    ? 'histogram along x'
                    : 'histogram along y'}
              </p>
            </fieldset>
          )}
        </figure>
      </div>

      <svg className="leader-overlay" aria-hidden="true">
        <defs>
          <marker
            id="phi-arrow"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M 0 0 L 8 4 L 0 8 z" />
          </marker>
          <marker
            id="phi-arrow-gray"
            className="gray-marker"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M 0 0 L 8 4 L 0 8 z" />
          </marker>
        </defs>
        {hoveredGamma && gammaDot && (
          <line
            x1={gammaDot.x}
            y1={gammaDot.y}
            x2={cardX}
            y2={cardY + 40}
          />
        )}
        {hoveredGamma && gammaDot && gammaTarget && (
          <>
            <path
              className="gamma-to-phi"
              d={
                phiBars
                  ? barArcPath(gammaDot, gammaTarget.point)
                  : arcPath(gammaDot, gammaTarget.point, 0, 1)
              }
              markerEnd="url(#phi-arrow-gray)"
            />
            {gammaTarget.glyph && (
              <g className="gamma-offscreen">
                {[0, 1, 2].map((i) => (
                  <circle
                    key={i}
                    cx={gammaTarget.glyph.x - 2 - i * 7}
                    cy={gammaTarget.glyph.y}
                    r={2.2}
                  />
                ))}
              </g>
            )}
          </>
        )}
        {hoveredPhi && phiDot && (
          <g key={hoveredPhi.key}>
            {supportDots.map((dot, i) => (
              <path
                key={`${hoveredPhi.key}-${arcIndices[i]}`}
                className="support-arc"
                d={
                  barHoverRect
                    ? barArcPath(dot, phiDot)
                    : arcPath(dot, phiDot, i, supportDots.length)
                }
                markerEnd="url(#phi-arrow)"
              />
            ))}
          </g>
        )}
        {marginalHover && marginalMatch && (
          <g key={`marginal-${marginalHover.dof}-${marginalHover.key}`}>
            {marginalSupportDots.map((dot, i) => (
              <path
                key={marginalMatch.arcs[i]}
                className="support-arc"
                d={arcPath(dot, marginalHover, i, marginalSupportDots.length)}
                markerEnd="url(#phi-arrow)"
              />
            ))}
          </g>
        )}
        {hoveredPhi && phiDot && (
          <line
            x1={(phiLeader ?? phiDot).x}
            y1={(phiLeader ?? phiDot).y}
            x2={cardX}
            y2={cardY + 50}
          />
        )}
      </svg>

      {hoveredGamma && (
        <div
          className="hover-card gamma-card"
          style={{ left: cardX, top: cardY }}
        >
          <div
            className="gamma-table"
            style={{
              gridTemplateColumns: `auto ${safeDofs.map(() => 'auto').join(' ')}`,
            }}
          >
          <div className="hover-row hover-head">
            <span />
            {safeDofs.map((_, i) => (
              <span key={i} className="wealth">
                <Tex tex={`Y_${i}`} />
              </span>
            ))}
          </div>
          {hoveredGamma.config.map((joint, i) => {
            const levels = unpackJoint(joint, safeDofs)
            return (
              <div key={i} className="hover-row">
                <span>
                  <Tex tex={`m_${i}`} />
                </span>
                {levels.map((level, di) => (
                  <span key={di} className="wealth">
                    <BinValue dof={safeDofs[di]} level={level} />
                  </span>
                ))}
              </div>
            )
          })}
          </div>
          <p className="gamma-prob">
            <Tex tex={gammaSetTex} />
          </p>
          <p className="gamma-prob gamma-prob-next">
            <Tex tex={gammaProbTex} />
          </p>
        </div>
      )}

      {hoveredPhi && (
        <div className="hover-card histogram-card" style={{ left: cardX, top: cardY }}>
          {phiPlot.kind === 'heatmap' ? (
            <Heatmap
              matrix={occupancyMatrix(
                hoveredPhi.counts,
                safeDofs,
                phiPlot.yGroup,
                phiPlot.xGroup,
              )}
              rowAxis={groupAxis(safeDofs, phiPlot.yGroup)}
              colAxis={groupAxis(safeDofs, phiPlot.xGroup)}
              n={safeN}
            />
          ) : (
            <Histogram
              counts={hoveredPhi.counts}
              n={safeN}
              axisLabel={groupTitle(
                safeDofs,
                safeDofs.map((_, i) => i),
              )}
              categories={categories}
              orientation={phiPlot.orientation}
            />
          )}
          <p className="occupancy">
            <Tex tex={occupancyTex} />
          </p>
          <p className="multiplicity">
            <Tex tex={multiplicityTex} />
          </p>
          <p className="multiplicity">
            <Tex tex={probabilityLine} />
          </p>
        </div>
      )}
    </section>
  )
}
