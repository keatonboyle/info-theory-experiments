import { binColorForDof, binLabel, type Dof, type Segment } from './microstates'

export function BinValue({
  dof,
  level,
  size = 12,
}: {
  dof: Dof
  level: number
  size?: number
}) {
  if (dof.format === 'color') {
    return (
      <span
        className="bin-swatch"
        title={`${level}`}
        style={{
          width: size,
          height: size,
          background: binColorForDof(dof, level),
        }}
      />
    )
  }
  return <span className="bin-text">{binLabel(dof, level)}</span>
}

/** HTML rendering of text/color-dot segments (popups, subscripts). */
export function Segments({
  segments,
  size = 10,
}: {
  segments: Segment[]
  size?: number
}) {
  return (
    <>
      {segments.map((segment, i) =>
        segment.kind === 'dot' ? (
          <span
            key={i}
            className="bin-swatch"
            style={{ width: size, height: size, background: segment.color }}
          />
        ) : (
          <span key={i} className="bin-text">
            {segment.text}
          </span>
        ),
      )}
    </>
  )
}
