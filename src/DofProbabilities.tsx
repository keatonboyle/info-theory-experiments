import { EntropyBars } from './EntropyBars'
import { Tex, segmentsTex } from './Tex'
import {
  canCondition,
  comboLevels,
  condTable,
  dofProbs,
  effectiveParents,
  entropyBits,
  isUniformCond,
  isUniformDof,
  levelSegment,
  marginalOver,
  parentCombos,
  withCondProb,
  withLevelProb,
  type Dof,
} from './microstates'

const SUBSCRIPTS = '₀₁₂₃₄₅₆₇₈₉'
const sub = (i: number) =>
  String(i)
    .split('')
    .map((c) => SUBSCRIPTS[Number(c)])
    .join('')

/** Every non-empty subset of the DOFs other than `index`, smallest first. */
function candidateSets(count: number, index: number): number[][] {
  const others = Array.from({ length: count }, (_, j) => j).filter((j) => j !== index)
  const sets: number[][] = []
  for (let mask = 1; mask < 1 << others.length; mask++) {
    sets.push(others.filter((_, b) => mask & (1 << b)))
  }
  return sets.sort((a, b) => a.length - b.length || a[0] - b[0])
}

type Props = {
  dofs: Dof[]
  index: number
  jointP: number[]
  update: (change: (dof: Dof) => Dof) => void
}

/** Probability editor for one DOF: marginal sliders or a table conditioned on other DOFs. */
export function DofProbabilities({ dofs, index, jointP, update }: Props) {
  const dof = dofs[index]
  const parents = effectiveParents(dofs)[index]
  const conditioned = parents.length > 0
  const combos = conditioned ? parentCombos(dofs, parents) : 0
  const options = candidateSets(dofs.length, index).filter((set) =>
    canCondition(dofs, index, set),
  )

  const levelTex = (d: number, level: number) =>
    `Y_{${d}} = ${segmentsTex([levelSegment(dofs[d], level)])}`
  const names = (set: number[]) => set.map((j) => `Y_{${j}}`).join(',\\, ')
  const plainNames = (set: number[]) => set.map((j) => `Y${sub(j)}`).join(', ')

  const marginal = marginalOver(dofs, jointP, [index])
  const entropyChart = (
    <EntropyBars dof={dof} dofIndex={index} probs={marginal} />
  )
  const entropyTex = (
    <>
      {entropyChart}
      <Tex
        tex={`H(Y_{${index}}) = \\displaystyle\\sum_{y_{${index},i}} P(Y_{${index}} = y_{${index},i})\\,\\log_2\\dfrac{1}{P(Y_{${index}} = y_{${index},i})}`}
      />
      <Tex tex={`= ${entropyBits(marginal).toFixed(3)}\\text{ bits}`} />
    </>
  )

  const resetButton = (
    <div className="dof-prob-head">
      <button
        type="button"
        className="dof-prob-reset"
        onClick={() =>
          update((d) => (conditioned ? { ...d, condProbs: undefined } : { ...d, probs: undefined }))
        }
      >
        reset to uniform
      </button>
    </div>
  )

  const table = conditioned ? condTable(dof, combos) : []
  const keep = [index, ...parents]
  const sumVars = keep.map((d) => `y_{${d}}`).join(',\\, ')
  const jointArgs = keep.map((d) => `y_{${d}}`).join(', ')
  const parentVars = parents.map((d) => `y_{${d}}`).join(',\\, ')
  const givenEq = parents.map((d) => `Y_{${d}} = y_{${d}}`).join(',\\, ')
  const parentArgs = parents.map((d) => `y_{${d}}`).join(', ')
  const parentMarginal = conditioned ? marginalOver(dofs, jointP, parents) : []
  const expectedConditional = table.reduce(
    (sum, col, combo) => sum + (parentMarginal[combo] ?? 0) * entropyBits(col),
    0,
  )

  return (
    <div className="dof-probs">
      {options.length > 0 && (
        <label className="dof-format dof-given">
          <span>Distribution</span>
          <select
            value={conditioned ? parents.join(',') : 'marginal'}
            aria-label={`Probability model for Y${index}`}
            onChange={(event) => {
              const value = event.target.value
              update((d) => ({
                ...d,
                givenOn: value === 'marginal' ? undefined : value.split(',').map(Number),
              }))
            }}
          >
            <option value="marginal">{`marginal P(Y${sub(index)})`}</option>
            {options.map((set) => (
              <option key={set.join(',')} value={set.join(',')}>
                {set.length === 1
                  ? `conditioned on ${plainNames(set)}: P(Y${sub(index)} | ${plainNames(set)})`
                  : `conditioned on ${plainNames(set)} jointly: P(Y${sub(index)} | ${plainNames(set)})`}
              </option>
            ))}
          </select>
        </label>
      )}

      {!conditioned ? (
        <>
          {!isUniformDof(dof) && resetButton}
          {dofProbs(dof).map((prob, level) => (
            <label key={level} className="dof-prob-row">
              <span className="dof-prob-label">
                <Tex tex={`P(${levelTex(index, level)})`} />
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={prob}
                aria-label={`Probability of level ${level} of Y${index}`}
                onChange={(event) =>
                  update((d) => withLevelProb(d, level, Number(event.target.value)))
                }
              />
              <span className="dof-prob-number">{prob.toFixed(3)}</span>
            </label>
          ))}
          <div className="dof-entropy">{entropyTex}</div>
        </>
      ) : (
        <>
          {!isUniformCond(dof, combos) && resetButton}
          <div className="dof-cond-wrap">
            <table className="dof-cond">
              <thead>
                <tr>
                  <th />
                  {table.map((_, combo) => (
                    <th key={combo}>
                      {comboLevels(combo, parents, dofs).map((level, k) => (
                        <div key={k}>
                          <Tex tex={levelTex(parents[k], level)} />
                        </div>
                      ))}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: dof.bins }, (_, level) => (
                  <tr key={level}>
                    <th>
                      <Tex tex={levelTex(index, level)} />
                    </th>
                    {table.map((col, combo) => (
                      <td key={combo}>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={col[level]}
                          aria-label={`P(Y${index} level ${level} | ${parents
                            .map((p, k) => `Y${p} level ${comboLevels(combo, parents, dofs)[k]}`)
                            .join(', ')})`}
                          onChange={(event) =>
                            update((d) =>
                              withCondProb(d, combos, combo, level, Number(event.target.value)),
                            )
                          }
                        />
                        <span className="dof-prob-number">{col[level].toFixed(2)}</span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th>
                    <Tex
                      tex={`H(Y_{${index}} \\mid ${names(parents)} = ${parents.map((j) => `y_{${j}}`).join(',\\, ')})`}
                    />
                  </th>
                  {table.map((col, combo) => (
                    <td key={combo} className="dof-cond-entropy-cell">
                      {entropyBits(col).toFixed(3)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="dof-cond-unit">conditional entropies in bits</p>
          <div className="dof-entropy">
            {entropyTex}
            <Tex
              tex={`H(Y_{${index}} \\mid ${names(parents)}) = \\displaystyle\\sum_{${parentVars}} P(${parentArgs})\\,H(Y_{${index}} \\mid ${givenEq})`}
            />
            <Tex tex={`= ${expectedConditional.toFixed(3)}\\text{ bits}`} />
            <Tex
              tex={`H(${names(keep)})\\text{ (joint)} = \\displaystyle\\sum_{${sumVars}} P(${jointArgs})\\,\\log_2\\dfrac{1}{P(${jointArgs})}`}
            />
            <Tex tex={`= ${entropyBits(marginalOver(dofs, jointP, keep)).toFixed(3)}\\text{ bits}`} />
          </div>
        </>
      )}
    </div>
  )
}
