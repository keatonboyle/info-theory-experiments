import { useMemo } from 'react'
import katex from 'katex'
import type { Segment } from './microstates'
import 'katex/dist/katex.min.css'

/** Inline LaTeX, rendered with KaTeX. */
export function Tex({ tex, display = false }: { tex: string; display?: boolean }) {
  const html = useMemo(
    () =>
      katex.renderToString(tex, {
        throwOnError: false,
        displayMode: display,
        output: 'html',
      }),
    [tex, display],
  )
  return <span className="math" dangerouslySetInnerHTML={{ __html: html }} />
}

/** LaTeX for a bin label (text runs and colored dots) usable inside math mode. */
export function segmentsTex(segments: Segment[]): string {
  return segments
    .map((seg) =>
      seg.kind === 'dot'
        ? `\\textcolor{${seg.color}}{\\bullet}`
        : `\\text{${seg.text.replace(/[\\${}&#%_^~]/g, (c) => (c === '\\' ? '\\textbackslash ' : `\\${c}`))}}`,
    )
    .join('')
}
