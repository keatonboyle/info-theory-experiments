import { useEffect, useMemo, useState } from 'react'
import { DofProbabilities } from './DofProbabilities'
import { Stepper } from './Stepper'
import { Tex } from './Tex'
import {
  BIN_FORMATS,
  type BinFormat,
  type Dof,
  jointProbabilities,
  nextDofFormat,
} from './microstates'
import {
  readMultivariateSettings,
  usePopState,
  writeMultivariateSettings,
} from './urlSettings'

const MAX_BINS = 12
const MAX_VARS = 4


function reindexAfterRemove(dofs: Dof[], removedIndex: number): Dof[] {
  return dofs.map((d) => {
    if (!d.givenOn) return d
    const givenOn = d.givenOn
      .filter((g) => g !== removedIndex)
      .map((g) => (g > removedIndex ? g - 1 : g))
    return { ...d, givenOn: givenOn.length > 0 ? givenOn : undefined }
  })
}

/** Multivariate-information tab: one boxed column per random variable. */
export function MultivariateInfo() {
  const [dofs, setDofs] = useState<Dof[]>(() => readMultivariateSettings().dofs)
  const jointP = useMemo(() => jointProbabilities(dofs), [dofs])

  useEffect(() => {
    writeMultivariateSettings({ dofs })
  }, [dofs])

  usePopState(() => setDofs(readMultivariateSettings().dofs))

  function updateAt(index: number, change: (dof: Dof) => Dof) {
    setDofs((prev) => prev.map((d, i) => (i === index ? change(d) : d)))
  }

  return (
    <section className="multivariate-info">
      <div className="multivariate-columns">
        {dofs.map((variable, index) => (
          <div className="multivariate-column" key={index}>
            <div className="dof">
              <span className="dof-symbol">
                <Tex tex={`Y_${index}`} />
              </span>
              <div className="dof-body">
                <input
                  className="dof-name-input"
                  type="text"
                  value={variable.name}
                  aria-label={`Variable Y${index} name`}
                  onChange={(event) =>
                    updateAt(index, (d) => ({ ...d, name: event.target.value }))
                  }
                />
                <Stepper
                  label="Number of bins"
                  symbol={`s_${index}`}
                  value={variable.bins}
                  min={2}
                  max={MAX_BINS}
                  onChange={(bins) =>
                    updateAt(index, (d) => ({
                      ...d,
                      bins,
                      probs: undefined,
                      condProbs: undefined,
                    }))
                  }
                />
                <label className="dof-format">
                  <span>Show as</span>
                  <select
                    value={variable.format}
                    aria-label={`Bin format for Y${index}`}
                    onChange={(event) =>
                      updateAt(index, (d) => ({
                        ...d,
                        format: event.target.value as BinFormat,
                      }))
                    }
                  >
                    {BIN_FORMATS.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="dof-probs-heading">Probabilities</p>
                <DofProbabilities
                  dofs={dofs}
                  index={index}
                  jointP={jointP}
                  update={(change) => updateAt(index, change)}
                />
              </div>
              {dofs.length > 1 && (
                <button
                  type="button"
                  className="dof-remove"
                  aria-label={`Remove variable Y${index}`}
                  onClick={() =>
                    setDofs((prev) =>
                      reindexAfterRemove(
                        prev.filter((_, i) => i !== index),
                        index,
                      ),
                    )
                  }
                >
                  remove
                </button>
              )}
            </div>
          </div>
        ))}
        {dofs.length < MAX_VARS && (
          <button
            type="button"
            className="add-dof add-variable"
            onClick={() =>
              setDofs((prev) => [
                ...prev,
                {
                  name: '',
                  bins: 2,
                  format: nextDofFormat(prev),
                  expanded: true,
                },
              ])
            }
          >
            + variable
          </button>
        )}
      </div>
    </section>
  )
}
