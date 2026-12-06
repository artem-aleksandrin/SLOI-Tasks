import { NavLink } from 'react-router-dom'
import { LayoutDashboard, PanelsTopLeft, ListTodo, UsersRound, X } from 'lucide-react'
import Logo from './Logo.jsx'

const links = [
  { to: '/', label: 'Главная', icon: LayoutDashboard, end: true },
  { to: '/projects', label: 'Проекты', icon: PanelsTopLeft },
  { to: '/board', label: 'Доска', icon: PanelsTopLeft },
  { to: '/my-tasks', label: 'Мои задачи', icon: ListTodo },
  { to: '/team', label: 'Сотрудники', icon: UsersRound },
]

export default function Sidebar({ open, onClose }) {
  return (
    <>
      {open && <button className="sidebar-backdrop" onClick={onClose} aria-label="Закрыть меню" />}
      <aside className={`sidebar${open ? ' sidebar--open' : ''}`}>
        <div className="sidebar-brand">
          <Logo />
          <button className="icon-button sidebar-close" onClick={onClose} aria-label="Закрыть меню"><X size={19} /></button>
        </div>
        <div className="workspace-switcher">
          <span className="workspace-symbol">S</span>
          <span className="workspace-name"><strong>SLOI Studio</strong><small>Рабочее пространство</small></span>
          <span className="workspace-caret">⌄</span>
        </div>
        <nav className="side-nav" aria-label="Основная навигация">
          <span className="nav-caption">РАБОЧЕЕ ПРОСТРАНСТВО</span>
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-link${isActive ? ' nav-link--active' : ''}`} onClick={onClose}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="studio-note"><span className="note-mark">S.</span><span><strong>Создаём пространство</strong><small>вместе с командой</small></span></div>
          <div className="sidebar-footer"><span>© 2026 SLOI Studio</span><span>v0.1</span></div>
        </div>
      </aside>
    </>
  )
}
