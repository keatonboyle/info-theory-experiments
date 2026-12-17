import { useMemo } from 'react'
import { type GroupAxis, segmentsWidth } from './microstates'
import { TickLabel } from './TickLabel'

export function Heatmap({
  matrix,
  rowAxis,
  colAxis,
  n,
}: {
  matrix: number[][]
  rowAxis: GroupAxis
  colAxis: GroupAxis
  n: number
}) {
  const rows = matrix.length
  const cols = matrix[0]?.length ?? 0

  const rowTickW = Math.max(...rowAxis.ticks.map(segmentsWidth), 8)
  const colTickW = Math.max(...colAxis.ticks.map(segmentsWidth), 8)
  const cell = Math.max(
    22,
    Math.min(36, 160 / Math.max(rows, cols, 1)),
    colTickW + 8,
  )
  const titleClearance = 18
  const margin = {
    top: 18,
    right: 12,
    bottom: 44,
    left: rowTickW + titleClearance + 16,
  }
  const width = margin.left + cols * cell + margin.right
  const height = margin.top + rows * cell + margin.bottom
  const inner = cell - 1.5

  const max = useMemo(
    () => Math.max(n, ...matrix.flatMap((row) => row), 1),
    [matrix, n],
  )

  return (
    <svg
      className="heatmap"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      <g transform={`translate(${margin.left},${margin.top})`}>
        {matrix.map((row, ri) =>
          row.map((value, ci) => {
            const opacity = value === 0 ? 0.04 : 0.12 + (0.88 * value) / max
            return (
              <g key={`${ri}-${ci}`}>
                <rect
                  className="heat-cell"
                  x={ci * cell}
                  y={(rows - 1 - ri) * cell}
                  width={inner}
                  height={inner}
                  style={{ fillOpacity: opacity }}
                />
                <text
                  className="heat-value"
                  x={ci * cell + inner / 2}
                  y={(rows - 1 - ri) * cell + inner / 2}
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  {value}
                </text>
              </g>
            )
          }),
        )}
        {colAxis.ticks.map((segments, ci) => (
          <TickLabel
            key={`cx-${ci}`}
            segments={segments}
            x={ci * cell + inner / 2}
            y={rows * cell + 14}
            anchor="middle"
          />
        ))}
        {rowAxis.ticks.map((segments, ri) => (
          <TickLabel
            key={`ry-${ri}`}
            segments={segments}
            x={-8}
            y={(rows - 1 - ri) * cell + inner / 2}
            anchor="end"
          />
        ))}
        <text
          className="hist-axis-label hist-x-label"
          x={(cols * cell) / 2}
          y={rows * cell + 32}
          textAnchor="middle"
        >
          {colAxis.title}
        </text>
        <text
          className="hist-axis-label"
          textAnchor="middle"
          transform={`translate(${-(rowTickW + titleClearance / 2 + 12)}, ${(rows * cell) / 2}) rotate(-90)`}
        >
          {rowAxis.title}
        </text>
      </g>
    </svg>
  )
}
