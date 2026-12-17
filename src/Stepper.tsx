import { Tex } from './Tex'

export function Stepper({
  label,
  symbol,
  value,
  onChange,
  min,
  max,
}: {
  label: string
  /** LaTeX for the symbol shown as "symbol = value". */
  symbol: string
  value: number
  onChange: (value: number) => void
  min: number
  max: number
}) {
  return (
    <div className="stepper">
      <span className="stepper-label">
        {label} <Tex tex={`${symbol} =`} />
      </span>
      <span className="stepper-field">
        <span className="stepper-value">
          <Tex tex={String(value)} />
        </span>
        <span className="stepper-buttons">
          <button
            type="button"
            aria-label={`Increase ${label} ${symbol}`}
            disabled={value >= max}
            onClick={() => onChange(value + 1)}
          >
            ▲
          </button>
          <button
            type="button"
            aria-label={`Decrease ${label} ${symbol}`}
            disabled={value <= min}
            onClick={() => onChange(value - 1)}
          >
            ▼
          </button>
        </span>
      </span>
    </div>
  )
}
