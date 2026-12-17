import {
  type Segment,
  segmentsWidth,
  TICK_CHAR_W,
  TICK_DOT_D,
} from './microstates'

/** SVG tick label made of text runs and color dots, e.g. "($,●)". */
export function TickLabel({
  segments,
  x,
  y,
  anchor,
}: {
  segments: Segment[]
  x: number
  y: number
  anchor: 'middle' | 'end'
}) {
  const width = segmentsWidth(segments)
  let cursor = anchor === 'end' ? x - width : x - width / 2
  return (
    <>
      {segments.map((segment, i) => {
        if (segment.kind === 'dot') {
          const cx = cursor + TICK_DOT_D / 2
          cursor += TICK_DOT_D
          return (
            <circle
              key={i}
              cx={cx}
              cy={y}
              r={TICK_DOT_D / 2 - 0.5}
              fill={segment.color}
              stroke="#000"
              strokeWidth={1}
            />
          )
        }
        const start = cursor
        cursor += segment.text.length * TICK_CHAR_W
        return (
          <text
            key={i}
            className="hist-tick"
            x={start}
            y={y}
            textAnchor="start"
            dominantBaseline="middle"
          >
            {segment.text}
          </text>
        )
      })}
    </>
  )
}
