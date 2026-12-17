import { useState, type ReactNode } from 'react'
import { MultivariateInfo } from './MultivariateInfo'
import { PhaseSpace } from './PhaseSpace'
import { Tex } from './Tex'
import './App.css'

type TabId = 'spaces' | 'multivariate'

const TABS: { id: TabId; label: ReactNode }[] = [
  {
    id: 'spaces',
    label: (
      <>
        <Tex tex="\Gamma" /> and <Tex tex="\Phi" /> spaces
      </>
    ),
  },
  { id: 'multivariate', label: 'Multivariate information' },
]

function App() {
  const [tab, setTab] = useState<TabId>('spaces')

  return (
    <div className="app-shell">
      <nav className="app-tabs" aria-label="Sections">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={`app-tab${tab === id ? ' is-active' : ''}`}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'spaces' ? <PhaseSpace /> : <MultivariateInfo />}
      </main>
    </div>
  )
}

export default App
