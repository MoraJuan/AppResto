import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Brand } from './Brand'

export function WorkspaceSidebar({ software = false, children }: { software?: boolean; children: ReactNode }) {
  
  const [expanded, setExpanded] = useState(false)
  const location = useLocation()
  useEffect(() => { setExpanded(false) }, [location.pathname, location.search])
  return <aside className={`sidebar workspace-sidebar ${software ? 'software-sidebar' : ''}`}>
    <div className="sidebar-heading"><Link className="brand" to="/comercios"><Brand /></Link><button className="button secondary menu-toggle" aria-expanded={expanded} aria-controls="workspace-menu" onClick={() => setExpanded(!expanded)}>Menú</button></div>
    <p className="sidebar-label">{software ? 'SOFTWARE GASTRONÓMICO' : 'ADMINISTRACIÓN'}</p>
    <div id="workspace-menu" className={`workspace-menu ${expanded ? 'expanded' : ''}`}>{children}</div>
  </aside>
}

export function Breadcrumbs({ children }: { children: ReactNode }) {
  return <nav className="breadcrumbs" aria-label="Ubicación actual">{children}</nav>
}

export function FutureModules({ title, modules }: { title: string; modules: string[] }) {
  return <div className="navigation-group">{title && <p className="sidebar-label">{title}</p>}{modules.map(name => <button type="button" className="future-module" disabled key={name}><span>{name}</span><span className="future-label">Próximamente</span></button>)}</div>
}
