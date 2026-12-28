import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

function pagesBase(path: string | undefined): string {
  if (!path || path === '/') return '/'
  const withLeadingSlash = path.startsWith('/') ? path : `/${path}`
  return withLeadingSlash.endsWith('/')
    ? withLeadingSlash
    : `${withLeadingSlash}/`
}

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages project sites are served from /<repo>/.
  // The deploy workflow passes that path from actions/configure-pages.
  base: pagesBase(process.env.PAGES_BASE_PATH),
  plugins: [react()],
})
