import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Histogram } from './Histogram'
import { Tex, segmentsTex } from './Tex'
import {
  allDistributions,
  compositions,
  distributionDotColor,
  dofDisplayName,
  levelSegment,
  marginalOver,
  multiplicity,
  occupancyProbability,
  occupationKey,
  phiCardinality,
  probabilityTex,
  unpackJoint,
  type Dof,
} from './microstates'

const DOT_R = 3.3

type Props = {
  dofs: Dof[]
  index: number
  n: number
  jointP: number[]
  /** Joint occupancy vector currently hovered in Γ or Φ, if any. */
  highlight: number[] | null
  /** Dot sizing: uniform, or area ∝ marginal multiplicity / probability. Always dots. */
  sizeMode: 'uniform' | 'multiplicity' | 'probability'
  /** Reports the hovered marginal vector and its dot's screen position (or null). */
  onHover?: (
    info: { dof: number; counts: number[]; key: string; clientX: number; clientY: number } | null,
  ) => void
}

/** Statistical manifold of one DOF alone: occupancy vectors over its own bins. */
export function MarginalManifold({ dofs, index, n, jointP, highlight, sizeMode, onHover }: Props) {
  const dof = dofs[index]
  const bins = dof.bins
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<{ dist: number; x: number; y: number } | null>(null)

  const count = phiCardinality(n, bins)
  const marginal = useMemo(() => marginalOver(dofs, jointP, [index]), [dofs, jointP, index])

  const layout = useMemo(() => {
    if (sizeMode === 'uniform') {
      const spacing = count > 400 ? 8 : count > 80 ? 12 : 18
      const origin = { x: Math.ceil(DOT_R + 8), y: Math.ceil(DOT_R + 8) }
      const dists = allDistributions(n, bins, origin, spacing)
      const pad = Math.ceil(DOT_R + 6)
      return {
        dists,
        radii: dists.map(() => DOT_R),
        width: Math.max(...dists.map((d) => d.x), 0) + pad,
        height: Math.max(...dists.map((d) => d.y), 0) + pad,
      }
    }

    // Area ∝ value, anchored so the largest dot matches the 𝕎-sized layout.
    const countsList = compositions(n, bins)
    const values = countsList.map((counts) =>
      sizeMode === 'probability'
        ? occupancyProbability(counts, marginal)
        : multiplicity(counts),
    )
    const r1 = 2.4
    const maxMultiplicity = Math.max(...countsList.map((c) => multiplicity(c)), 1)
    const maxValue = Math.max(...values, Number.MIN_VALUE)
    const rTop = r1 * Math.sqrt(maxMultiplicity)
    let radii = values.map((v) => Math.max(0.6, rTop * Math.sqrt(Math.max(v, 0) / maxValue)))
    let maxR = Math.max(...radii, r1)
    let spacing = 2 * maxR + 6
    const rawExtent =
      bins === 3 || bins === 2
        ? spacing * n
        : spacing * Math.ceil(Math.sqrt(countsList.length))
    const maxExtent = 360
    if (rawExtent > maxExtent) {
      const scale = maxExtent / rawExtent
      radii = radii.map((radius) => radius * scale)
      maxR *= scale
      spacing *= scale
    }
    const origin = { x: Math.ceil(maxR + 8), y: Math.ceil(maxR + 8) }
    const dists = allDistributions(n, bins, origin, spacing)
    const pad = Math.ceil(maxR + 6)
    return {
      dists,
      radii,
      width: Math.max(...dists.map((d) => d.x), 0) + pad,
      height: Math.max(...dists.map((d) => d.y), 0) + pad,
    }
  }, [n, bins, count, sizeMode, marginal])
  const { dists, radii, width, height } = layout

  const highlightKey = useMemo(() => {
    if (!highlight) return null
    const counts = Array<number>(bins).fill(0)
    highlight.forEach((c, joint) => {
      if (c > 0) counts[unpackJoint(joint, dofs)[index]] += c
    })
    return occupationKey(counts)
  }, [highlight, dofs, index, bins])

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    for (const dist of dists) {
      const active = hover?.dist === dist.index
      const marked = dist.key === highlightKey
      ctx.beginPath()
      const radius = radii[dist.index] ?? DOT_R
      ctx.arc(dist.x, dist.y, active || marked ? radius + 1.1 : radius, 0, Math.PI * 2)
      ctx.fillStyle = distributionDotColor(dist.counts, [dof]) ?? '#000'
      ctx.fill()
      if (marked) {
        ctx.beginPath()
        ctx.arc(dist.x, dist.y, radius + 3, 0, Math.PI * 2)
        ctx.strokeStyle = '#000'
        ctx.lineWidth = 1
        ctx.stroke()
      }
    }
  }, [dists, radii, width, height, hover, highlightKey, dof])

  function hit(event: React.PointerEvent) {
    const canvas = canvasRef.current
    if (!canvas) return null
    const box = canvas.getBoundingClientRect()
    const x = ((event.clientX - box.left) / Math.max(box.width, 1)) * width
    const y = ((event.clientY - box.top) / Math.max(box.height, 1)) * height
    let best: number | null = null
    let bestD = Infinity
    for (const dist of dists) {
      const reach = (radii[dist.index] ?? DOT_R) + 4
      const d = (dist.x - x) ** 2 + (dist.y - y) ** 2
      if (d <= reach ** 2 && d < bestD) {
        bestD = d
        best = dist.index
      }
    }
    return best
  }

  const hovered = hover ? dists[hover.dist] : null

  const hoveredDist = hover?.dist ?? null
  useEffect(() => {
    const canvas = canvasRef.current
    const dist = hoveredDist == null ? null : dists[hoveredDist]
    if (!onHover || !canvas || !dist) {
      onHover?.(null)
      return
    }
    const box = canvas.getBoundingClientRect()
    onHover({
      dof: index,
      counts: dist.counts,
      key: dist.key,
      clientX: box.left + (dist.x / width) * box.width,
      clientY: box.top + (dist.y / height) * box.height,
    })
    return () => onHover(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoveredDist, dists, index, width, height])
  const levelTex = (level: number) => segmentsTex([levelSegment(dof, level)])
  const sup = `Y_{${index}}`

  const cardTex = useMemo(() => {
    if (!hovered) return null
    const counts = hovered.counts
    const w = multiplicity(counts)
    const subscript = counts.join(',')
    const uniform = marginal.every((p) => Math.abs(p - marginal[0]) <= 1e-9 * marginal[0])
    const value = occupancyProbability(counts, marginal)
    const probability = uniform
      ? `P(f^{${sup}}) = \\mathbb{W}^{${sup}}_{${subscript}}\\prod_{j} p_j^{\\,n_j}` +
        ` = ${w}\\left(\\dfrac{1}{s_{${index}}}\\right)^{N}` +
        ` = ${w}\\left(\\dfrac{1}{${bins}}\\right)^{${n}}` +
        ` = \\dfrac{${w}}{${bins ** n}} \\approx ${probabilityTex(value)}`
      : (() => {
          const used = counts
            .map((c, j) => ({ c, p: marginal[j] }))
            .filter((x) => x.c > 0)
          const factors = (used.length > 5 ? used.slice(0, 4) : used).map((x) =>
            x.c === 1 ? probabilityTex(x.p) : `(${probabilityTex(x.p)})^{${x.c}}`,
          )
          if (used.length > 5) factors.push('\\cdots')
          return (
            `P(f^{${sup}}) = \\mathbb{W}^{${sup}}_{${subscript}}\\prod_{j} p_j^{\\,n_j}` +
            ` = ${w}\\cdot ${factors.join('\\cdot ')} \\approx ${probabilityTex(value)}`
          )
        })()
    return {
      occupancy:
        `f^{${sup}} = \\{${counts.map((_, i) => `n_{${levelTex(i)}}`).join(',\\ ')}\\}` +
        ` = \\{${counts.join(',\\ ')}\\}`,
      multiplicity:
        `\\mathbb{W}^{${sup}}_{${subscript}} = \\dfrac{${n}!}{${counts
          .filter((c) => c > 0)
          .map((c) => `${c}!`)
          .join('\\,')}} = ${w}`,
      probability,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hovered, marginal, n, bins, index])

  const categories = useMemo(
    () => Array.from({ length: bins }, (_, level) => [levelSegment(dof, level)]),
    [dof, bins],
  )

  const sTex = `s_{${index}}`
  const title =
    `|\\Phi^{${sup}}| = \\dbinom{N+${sTex}-1}{${sTex}-1}` +
    ` = \\dbinom{${n}+${bins}-1}{${bins}-1} = ${count}`

  return (
    <div className="marginal-manifold" ref={wrapRef}>
      <div className="space-heading marginal-heading">
        <span className="space-label">
          <Tex tex={`\\Phi^{${sup}}`} />
        </span>
        <span className="space-caption">marginal manifold of {dofDisplayName(dofs, index)}</span>
      </div>
      <p className="cardinality">
        <Tex tex={title} /> possible occupancy vectors
      </p>
      <canvas
        ref={canvasRef}
        className="space-canvas"
        aria-label={`Marginal statistical manifold for Y${index}`}
        onPointerMove={(event) => {
          const dist = hit(event)
          const box = wrapRef.current?.getBoundingClientRect()
          if (dist == null || !box) {
            setHover(null)
            return
          }
          setHover({ dist, x: event.clientX - box.left, y: event.clientY - box.top })
        }}
        onPointerLeave={() => setHover(null)}
      />
      {hovered && cardTex && hover && (
        <div
          className="hover-card histogram-card marginal-card"
          style={{ left: hover.x - 16, top: hover.y + 18, transform: 'translateX(-100%)' }}
        >
          <Histogram
            counts={hovered.counts}
            n={n}
            axisLabel={dofDisplayName(dofs, index)}
            categories={categories}
          />
          <p className="occupancy">
            <Tex tex={cardTex.occupancy} />
          </p>
          <p className="multiplicity">
            <Tex tex={cardTex.multiplicity} />
          </p>
          <p className="multiplicity">
            <Tex tex={cardTex.probability} />
          </p>
        </div>
      )}
    </div>
  )
}
