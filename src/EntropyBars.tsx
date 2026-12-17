import { useMemo } from 'react'
import * as d3 from 'd3'
import { TickLabel } from './TickLabel'
import {
  binColorForDof,
  type Segment,
  levelSegment,
  type Dof,
} from './microstates'

const WIDTH = 280
const HEIGHT = 148
const MARGIN = { top: 14, right: 12, bottom: 36, left: 36 }

type Props = {
  dof: Dof
  dofIndex: number
  probs: number[]
}

/**
 * Bars whose widths partition [0,1] by P(Y=y) and whose heights are log₂(1/P).
 * Total area equals the Shannon entropy H(Y).
 */
export function EntropyBars({ dof, dofIndex, probs }: Props) {
  const layout = useMemo(() => {
    const innerW = WIDTH - MARGIN.left - MARGIN.right
    const innerH = HEIGHT - MARGIN.top - MARGIN.bottom
    const colored = dof.format === 'color'
    const bars: {
      x: number
      w: number
      h: number
      mid: number
      p: number
      surprise: number
      color: string | null
      segments: Segment[]
    }[] = []
    let cursor = 0
    let maxSurprise = 0
    probs.forEach((p, level) => {
      if (p <= 0) return
      const surprise = Math.log2(1 / p)
      maxSurprise = Math.max(maxSurprise, surprise)
      const w = p * innerW
      bars.push({
        x: cursor,
        w,
        h: 0,
        mid: cursor + w / 2,
        p,
        surprise,
        color: colored ? binColorForDof(dof, level) : null,
        segments: [levelSegment(dof, level)],
      })
      cursor += w
    })
    // Nice y domain covering the tallest bar.
    const yMax =
      maxSurprise <= 0
        ? 1
        : Math.max(1, Math.ceil(maxSurprise * 2) / 2)
    const y = d3.scaleLinear().domain([0, yMax]).range([innerH, 0])
    const ticks = y.ticks(4)
    return {
      innerW,
      innerH,
      yMax,
      ticks,
      y,
      bars: bars.map((bar) => ({
        ...bar,
        h: innerH - y(bar.surprise),
        top: y(bar.surprise),
      })),
    }
  }, [dof, probs])

  return (
    <div className="entropy-bars">
      <svg
        className="entropy-bars-svg"
        width={WIDTH}
        height={HEIGHT}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        aria-label={`Entropy bar chart for Y${dofIndex}: bar area equals H(Y${dofIndex})`}
      >
        <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
          <text
            className="hist-axis-label"
            textAnchor="middle"
            transform={`translate(-26, ${layout.innerH / 2}) rotate(-90)`}
          >
            log₂(1/P)
          </text>
          <line className="hist-axis" x1={0} y1={0} x2={0} y2={layout.innerH} />
          <line
            className="hist-axis"
            x1={0}
            y1={layout.innerH}
            x2={layout.innerW}
            y2={layout.innerH}
          />
          {layout.ticks.map((tick) => (
            <g key={tick}>
              <line
                className="hist-grid"
                x1={0}
                y1={layout.y(tick)}
                x2={layout.innerW}
                y2={layout.y(tick)}
              />
              <text
                className="hist-tick"
                x={-6}
                y={layout.y(tick)}
                dy="0.35em"
                textAnchor="end"
              >
                {Number(tick.toPrecision(3))}
              </text>
            </g>
          ))}
          {layout.bars.map((bar, i) => (
            <g key={i}>
              <rect
                className={bar.color ? 'entropy-bar-colored' : 'hist-bar'}
                x={bar.x}
                y={bar.top}
                width={Math.max(bar.w, 0.5)}
                height={bar.h}
                fill={bar.color ?? undefined}
              />
              <TickLabel
                segments={bar.segments}
                x={bar.mid}
                y={layout.innerH + 14}
                anchor="middle"
              />
            </g>
          ))}
          <text
            className="hist-axis-label"
            x={layout.innerW / 2}
            y={layout.innerH + 30}
            textAnchor="middle"
          >
            {`Y${'₀₁₂₃₄₅₆₇₈₉'[dofIndex] ?? dofIndex} (width ∝ P)`}
          </text>
        </g>
      </svg>
    </div>
  )
}
