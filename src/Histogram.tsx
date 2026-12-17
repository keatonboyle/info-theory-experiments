import { useMemo } from 'react'
import * as d3 from 'd3'
import { type Segment, segmentsWidth } from './microstates'
import { TickLabel } from './TickLabel'

export function Histogram({
  counts,
  n,
  axisLabel,
  categories,
  orientation = 'horizontal',
}: {
  counts: number[]
  n: number
  axisLabel: string
  categories: Segment[][]
  orientation?: 'horizontal' | 'vertical'
}) {
  const label = axisLabel.trim() || 'bin'
  const vertical = orientation === 'vertical'

  const layout = useMemo(() => {
    const tickWidths = categories.map(segmentsWidth)
    const maxTick = Math.max(...tickWidths, 8)

    if (vertical) {
      const band = Math.max(22, Math.min(48, 320 / Math.max(counts.length, 1)))
      const titleClearance = 18
      const left = maxTick + titleClearance + 24
      const innerW = 110
      const margin = { top: 16, right: 28, bottom: 28, left }
      const width = margin.left + innerW + margin.right
      const height = Math.max(168, counts.length * band + 44)
      const innerH = height - margin.top - margin.bottom
      const y = d3
        .scaleBand<number>()
        .domain(counts.map((_, i) => i))
        .range([0, innerH])
        .padding(0.28)
      const x = d3.scaleLinear().domain([0, n]).range([0, innerW])
      return {
        vertical: true as const,
        width,
        height,
        margin,
        innerW,
        innerH,
        titleX: -(maxTick + titleClearance / 2 + 14),
        ticks: x.ticks(Math.min(n, 4)),
        tickAt: (t: number) => x(t),
        bars: counts.map((_, i) => ({
          bandStart: y(i) ?? 0,
          bandSize: y.bandwidth(),
          mid: (y(i) ?? 0) + y.bandwidth() / 2,
          length: x(counts[i]),
          valuePos: 0,
        })),
      }
    }

    const slot = Math.max(28, Math.min(48, 320 / Math.max(counts.length, 1)), maxTick + 8)
    const width = Math.max(168, counts.length * slot + 44)
    const height = 132
    const margin = { top: 16, right: 12, bottom: 40, left: 28 }
    const innerW = width - margin.left - margin.right
    const innerH = height - margin.top - margin.bottom
    const x = d3
      .scaleBand<number>()
      .domain(counts.map((_, i) => i))
      .range([0, innerW])
      .padding(0.28)
    const y = d3.scaleLinear().domain([0, n]).range([innerH, 0])
    return {
      vertical: false as const,
      width,
      height,
      margin,
      innerW,
      innerH,
      titleX: 0,
      ticks: y.ticks(Math.min(n, 4)),
      tickAt: (t: number) => y(t),
      bars: counts.map((value, i) => ({
        bandStart: x(i) ?? 0,
        bandSize: x.bandwidth(),
        mid: (x(i) ?? 0) + x.bandwidth() / 2,
        length: innerH - y(value),
        valuePos: y(value),
      })),
    }
  }, [counts, n, categories, vertical])

  const { width, height, margin, innerW, innerH, ticks, bars, titleX, tickAt } =
    layout

  return (
    <svg
      className="histogram"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      <g transform={`translate(${margin.left},${margin.top})`}>
        {layout.vertical ? (
          <>
            <text
              className="hist-axis-label"
              x={innerW / 2}
              y={-6}
              textAnchor="middle"
            >
              n
            </text>
            <line className="hist-axis" x1={0} y1={0} x2={0} y2={innerH} />
            <line
              className="hist-axis"
              x1={0}
              y1={innerH}
              x2={innerW}
              y2={innerH}
            />
            {ticks.map((tick) => (
              <text
                key={tick}
                className="hist-tick"
                x={tickAt(tick)}
                y={innerH + 14}
                textAnchor="middle"
              >
                {tick}
              </text>
            ))}
            {bars.map((bar, i) => (
              <g key={i}>
                <rect
                  className="hist-bar"
                  x={0}
                  y={bar.bandStart}
                  width={bar.length}
                  height={bar.bandSize}
                />
                <TickLabel
                  segments={categories[i]}
                  x={-8}
                  y={bar.mid}
                  anchor="end"
                />
              </g>
            ))}
            <text
              className="hist-axis-label"
              textAnchor="middle"
              transform={`translate(${titleX}, ${innerH / 2}) rotate(-90)`}
            >
              {label}
            </text>
          </>
        ) : (
          <>
            <text className="hist-axis-label" x={-16} y={-6}>
              n
            </text>
            <line className="hist-axis" x1={0} y1={0} x2={0} y2={innerH} />
            <line
              className="hist-axis"
              x1={0}
              y1={innerH}
              x2={innerW}
              y2={innerH}
            />
            {ticks.map((tick) => (
              <text
                key={tick}
                className="hist-tick"
                x={-6}
                y={tickAt(tick)}
                textAnchor="end"
                dominantBaseline="middle"
              >
                {tick}
              </text>
            ))}
            {bars.map((bar, i) => (
              <g key={i}>
                <rect
                  className="hist-bar"
                  x={bar.bandStart}
                  y={bar.valuePos}
                  width={bar.bandSize}
                  height={bar.length}
                />
                <TickLabel
                  segments={categories[i]}
                  x={bar.mid}
                  y={innerH + 14}
                  anchor="middle"
                />
              </g>
            ))}
            <text
              className="hist-axis-label hist-x-label"
              x={innerW / 2}
              y={innerH + 30}
              textAnchor="middle"
            >
              {label}
            </text>
          </>
        )}
      </g>
    </svg>
  )
}
