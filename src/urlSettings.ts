import { useEffect, useRef } from 'react'
import {
  BIN_FORMATS,
  DEFAULT_DOFS,
  type BinFormat,
  type Dof,
} from './microstates'

export type TabId = 'spaces' | 'multivariate'
export type PhiSizeMode =
  | 'uniform'
  | 'dots-multiplicity'
  | 'dots-probability'
  | 'bars-multiplicity'
  | 'bars-probability'
export type GammaSizeMode = 'uniform' | 'probability' | 'phi-index'
export type GammaArrangeMode = 'auto' | 'orthogonal'
export type PhiArrangeMode = 'auto' | 'marginal-axes'
export type AxisSide = 'x' | 'y'

export type SpacesSettings = {
  n: number
  dofs: Dof[]
  phiSizeMode: PhiSizeMode
  gammaSizeMode: GammaSizeMode
  gammaArrange: GammaArrangeMode
  phiArrange: PhiArrangeMode
  dofAxes: AxisSide[]
  marginalsOpen: boolean
}

export type MultivariateSettings = {
  dofs: Dof[]
}

const DEFAULT_MULTIVARIATE: Dof[] = [
  { name: 'wealth', bins: 3, format: 'symbol_$', expanded: true },
]

const PHI_MODES: PhiSizeMode[] = [
  'uniform',
  'dots-multiplicity',
  'dots-probability',
  'bars-multiplicity',
  'bars-probability',
]
const GAMMA_MODES: GammaSizeMode[] = ['uniform', 'probability', 'phi-index']
const GAMMA_ARRANGE: GammaArrangeMode[] = ['auto', 'orthogonal']
const PHI_ARRANGE: PhiArrangeMode[] = ['auto', 'marginal-axes']
const FORMATS = new Set(BIN_FORMATS.map((format) => format.id))

const SPACE_KEYS = [
  'n',
  'gamma',
  'phi',
  'gammaArrange',
  'phiArrange',
  'axes',
  'marginals',
  'y',
]
const MV_KEYS = ['m']

function currentParams() {
  return new URLSearchParams(window.location.search)
}

function replaceParams(params: URLSearchParams) {
  const search = params.toString()
  const next = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (next !== current) window.history.replaceState(null, '', next)
}

function clearKeys(params: URLSearchParams, keys: string[], prefixes: string[]) {
  for (const key of keys) params.delete(key)
  for (const key of params.keys()) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) params.delete(key)
  }
}

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

function parseIntParam(raw: string | null): number | null {
  if (raw == null || raw === '') return null
  const value = Number(raw)
  return Number.isInteger(value) ? value : null
}

function formatProb(value: number) {
  const text = value.toFixed(6).replace(/\.?0+$/, '')
  return text === '' || text === '-0' ? '0' : text
}

function parseProbList(raw: string | null, bins: number): number[] | undefined {
  if (!raw) return undefined
  const parts = raw.split(',').map(Number)
  if (parts.length !== bins || parts.some((p) => !Number.isFinite(p) || p < 0)) {
    return undefined
  }
  const sum = parts.reduce((total, p) => total + p, 0)
  if (sum <= 0) return undefined
  return parts.map((p) => p / sum)
}

function parseCond(raw: string | null, bins: number): number[][] | undefined {
  if (!raw) return undefined
  const rows = raw.split(';').map((row) => parseProbList(row, bins))
  if (rows.length < 2 || rows.some((row) => !row)) return undefined
  return rows as number[][]
}

function parseGiven(raw: string | null, count: number, self: number): number[] | undefined {
  if (!raw) return undefined
  const given = [...new Set(raw.split(',').map(Number))].filter(
    (index) => Number.isInteger(index) && index >= 0 && index < count && index !== self,
  )
  return given.length > 0 ? given : undefined
}

function readDof(params: URLSearchParams, prefix: string, index: number, count: number, fallback: Dof): Dof {
  const binsRaw = parseIntParam(params.get(`${prefix}${index}.bins`))
  const bins = binsRaw == null ? fallback.bins : Math.min(12, Math.max(2, binsRaw))
  const formatRaw = params.get(`${prefix}${index}.format`)
  const format = formatRaw && FORMATS.has(formatRaw as BinFormat) ? (formatRaw as BinFormat) : fallback.format
  const name = params.has(`${prefix}${index}.name`)
    ? (params.get(`${prefix}${index}.name`) ?? '')
    : fallback.name
  const dof: Dof = { name, bins, format }
  const probs = parseProbList(params.get(`${prefix}${index}.probs`), bins)
  if (probs) dof.probs = probs
  const givenOn = parseGiven(params.get(`${prefix}${index}.given`), count, index)
  if (givenOn) dof.givenOn = givenOn
  const condProbs = parseCond(params.get(`${prefix}${index}.cond`), bins)
  if (condProbs) dof.condProbs = condProbs
  if (params.get(`${prefix}${index}.open`) === '1') dof.expanded = true
  else if (params.get(`${prefix}${index}.open`) === '0') dof.expanded = false
  else if (fallback.expanded) dof.expanded = true
  return dof
}

function writeDof(params: URLSearchParams, prefix: string, index: number, dof: Dof, fallback?: Dof) {
  const base = `${prefix}${index}`
  if (!fallback || dof.name !== fallback.name) params.set(`${base}.name`, dof.name)
  if (!fallback || dof.bins !== fallback.bins) params.set(`${base}.bins`, String(dof.bins))
  if (!fallback || dof.format !== fallback.format) params.set(`${base}.format`, dof.format)
  if (dof.probs && dof.probs.length === dof.bins) {
    params.set(`${base}.probs`, dof.probs.map(formatProb).join(','))
  }
  if (dof.givenOn && dof.givenOn.length > 0) {
    params.set(`${base}.given`, dof.givenOn.join(','))
  }
  if (dof.condProbs && dof.condProbs.length > 0) {
    params.set(
      `${base}.cond`,
      dof.condProbs.map((row) => row.map(formatProb).join(',')).join(';'),
    )
  }
  const expanded = Boolean(dof.expanded)
  if (expanded !== Boolean(fallback?.expanded)) {
    params.set(`${base}.open`, expanded ? '1' : '0')
  }
}

function readDofs(
  params: URLSearchParams,
  countKey: string,
  prefix: string,
  defaults: Dof[],
  maxCount: number,
): Dof[] {
  const countRaw = parseIntParam(params.get(countKey))
  const count = countRaw == null
    ? defaults.length
    : Math.min(maxCount, Math.max(1, countRaw))
  return Array.from({ length: count }, (_, index) =>
    readDof(params, prefix, index, count, defaults[index] ?? { name: '', bins: 2, format: 'integer' }),
  )
}

function writeDofs(
  params: URLSearchParams,
  countKey: string,
  prefix: string,
  dofs: Dof[],
  defaults: Dof[],
) {
  if (dofs.length !== defaults.length) params.set(countKey, String(dofs.length))
  dofs.forEach((dof, index) => writeDof(params, prefix, index, dof, defaults[index]))
}

function defaultAxis(index: number): AxisSide {
  return index % 2 === 1 ? 'y' : 'x'
}

export function readTab(params = currentParams()): TabId {
  return params.get('tab') === 'multivariate' ? 'multivariate' : 'spaces'
}

export function readSpacesSettings(params = currentParams()): SpacesSettings {
  const dofs = readDofs(params, 'y', 'y', DEFAULT_DOFS, 3)
  const nRaw = parseIntParam(params.get('n'))
  const axesRaw = params.get('axes')
  const dofAxes = dofs.map((_, index) => {
    const side = axesRaw?.[index]
    return side === 'x' || side === 'y' ? side : defaultAxis(index)
  })
  return {
    n: nRaw ?? 4,
    dofs,
    phiSizeMode: oneOf(params.get('phi'), PHI_MODES, 'uniform'),
    gammaSizeMode: oneOf(params.get('gamma'), GAMMA_MODES, 'uniform'),
    gammaArrange: oneOf(params.get('gammaArrange'), GAMMA_ARRANGE, 'auto'),
    phiArrange: oneOf(params.get('phiArrange'), PHI_ARRANGE, 'auto'),
    dofAxes: dofs.length < 2 ? ['x'] : dofAxes,
    marginalsOpen: params.get('marginals') === '1',
  }
}

export function readMultivariateSettings(params = currentParams()): MultivariateSettings {
  return { dofs: readDofs(params, 'm', 'm', DEFAULT_MULTIVARIATE, 4) }
}

export function writeTab(tab: TabId) {
  const params = currentParams()
  if (tab === 'spaces') params.delete('tab')
  else params.set('tab', tab)
  replaceParams(params)
}

export function writeSpacesSettings(settings: SpacesSettings) {
  const params = currentParams()
  clearKeys(params, SPACE_KEYS, ['y0.', 'y1.', 'y2.'])
  if (settings.n !== 4) params.set('n', String(settings.n))
  if (settings.gammaSizeMode !== 'uniform') params.set('gamma', settings.gammaSizeMode)
  if (settings.phiSizeMode !== 'uniform') params.set('phi', settings.phiSizeMode)
  if (settings.gammaArrange !== 'auto') params.set('gammaArrange', settings.gammaArrange)
  if (settings.phiArrange !== 'auto') params.set('phiArrange', settings.phiArrange)
  const defaultAxes = settings.dofs.map((_, index) => defaultAxis(index)).join('')
  const axes = settings.dofAxes.join('')
  if (settings.dofs.length >= 2 && axes !== defaultAxes) params.set('axes', axes)
  if (settings.marginalsOpen) params.set('marginals', '1')
  writeDofs(params, 'y', 'y', settings.dofs, DEFAULT_DOFS)
  replaceParams(params)
}

export function writeMultivariateSettings(settings: MultivariateSettings) {
  const params = currentParams()
  clearKeys(params, MV_KEYS, ['m0.', 'm1.', 'm2.', 'm3.'])
  writeDofs(params, 'm', 'm', settings.dofs, DEFAULT_MULTIVARIATE)
  replaceParams(params)
}

export function usePopState(onPop: () => void) {
  const onPopRef = useRef(onPop)
  onPopRef.current = onPop
  useEffect(() => {
    const handler = () => onPopRef.current()
    window.addEventListener('popstate', handler)
    return () => window.removeEventListener('popstate', handler)
  }, [])
}
