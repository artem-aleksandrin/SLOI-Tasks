import { useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AlertCircle, Bell, ChevronRight, LogOut, Menu, Search } from 'lucide-react'
import Sidebar from './components/Sidebar.jsx'
import Logo from './components/Logo.jsx'
import { LoginPage, ProfileErrorPage, roleLabel, SessionLoading } from './components/AuthViews.jsx'
import { useAuth } from './auth/AuthContext.jsx'
import ProjectsPage from './pages/ProjectsPage.jsx'
import EmployeesPage from './pages/EmployeesPage.jsx'
import { MyTasksPage } from './pages/TasksPage.jsx'
import BoardPage from './pages/BoardPage.jsx'
import DashboardPage from './pages/DashboardPage.jsx'

const pages = {
  '/': { title: 'Главная', eyebrow: 'ОБЗОР' },
  '/projects': { title: 'Проекты', eyebrow: 'ПРОСТРАНСТВО' },
  '/board': { title: 'Канбан-доска', eyebrow: 'ПРОСТРАНСТВО' },
  '/my-tasks': { title: 'Мои задачи', eyebrow: 'МОЯ РАБОТА' },
  '/team': { title: 'Сотрудники', eyebrow: 'КОМАНДА' },
}

function EmptyPage({ page }) {
  return (
    <section className="page-content">
      <div className="page-heading">
        <div><p className="eyebrow">{page.eyebrow}</p><h1>{page.title}</h1><p className="page-description">Ваше рабочее пространство SLOI Studio</p></div>
      </div>
      <div className="welcome-panel">
        <div className="welcome-copy">
          <span className="welcome-kicker">SLOI TASKS <span>·</span> ВАШЕ ПРОСТРАНСТВО ДЛЯ РАБОТЫ</span>
          <h2>Хорошая архитектура<br />начинается с ясного плана.</h2>
          <p>Проекты и задачи команды будут собраны здесь — спокойно, наглядно и в одном месте.</p>
        </div>
        <div className="architecture-art" aria-hidden="true">
          <div className="art-sun" /><div className="art-ground" />
          <div className="art-building art-building--left"><i /><i /><i /></div>
          <div className="art-building art-building--right"><i /><i /><i /><i /></div>
          <div className="art-plan" />
        </div>
      </div>
      <div className="section-title-row"><div><p className="eyebrow">НАЧАЛО РАБОТЫ</p><h2>Ваше пространство готово</h2></div><span className="section-index">01 — 03</span></div>
      <div className="empty-card">
        <div className="empty-icon"><Logo compact /></div>
        <h3>Здесь появятся ваши {page.title.toLowerCase()}</h3>
        <p>Сейчас это пространство пустое. Когда работа начнётся, всё важное будет под рукой.</p>
      </div>
      <footer className="page-footer"><span>SLOI STUDIO</span><span>Дизайн пространства. Порядок в работе.</span></footer>
    </section>
  )
}

function ApplicationShell() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const location = useLocation()
  const { profile, signOut } = useAuth()
  const page = pages[location.pathname] ?? pages['/']
  const displayName = profile.full_name || 'Пользователь SLOI'

  async function handleSignOut() {
    setSigningOut(true)
    setSignOutError('')
    const result = await signOut()
    setSigningOut(false)
    if (result.error) setSignOutError(result.error)
  }

  return (
    <div className="app-shell">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button menu-button" onClick={() => setSidebarOpen(true)} aria-label="Открыть меню"><Menu size={21} /></button>
            <div className="breadcrumbs"><span>Рабочее пространство</span><ChevronRight size={14} /><strong>{page.title}</strong></div>
          </div>
          <div className="topbar-actions">
            <button className="search-trigger" aria-label="Поиск"><Search size={17} /><span>Поиск</span><kbd>⌘ K</kbd></button>
            <span className="topbar-divider" />
            <button className="icon-button notification-button" aria-label="Уведомления"><Bell size={19} /></button>
            <div className="profile-chip" title={roleLabel(profile.role)}>
              <span className="profile-avatar">{displayName.trim().charAt(0).toUpperCase()}</span>
              <span className="profile-details"><strong className="profile-label">{displayName}</strong><small>{roleLabel(profile.role)}</small></span>
            </div>
            <button className="icon-button logout-button" type="button" onClick={handleSignOut} disabled={signingOut} aria-label="Выйти из аккаунта" title="Выйти из аккаунта">
              <LogOut size={18} />
            </button>
          </div>
        </header>
        {signOutError && <div className="topbar-error" role="alert"><AlertCircle size={16} />{signOutError}</div>}
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/projects" element={<ProjectsPage profile={profile} />} />
          <Route path="/board" element={<BoardPage profile={profile} />} />
          <Route path="/my-tasks" element={<MyTasksPage profile={profile} />} />
          <Route path="/team" element={<EmployeesPage profile={profile} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  )
}

export default function App() {
  const location = useLocation()
  const { status } = useAuth()

  if (status === 'loading_session') return <SessionLoading />
  if (status === 'loading_profile') return <SessionLoading label="Загружаем профиль…" />
  if (status === 'profile_error') return <ProfileErrorPage />

  if (status === 'authenticated') {
    if (location.pathname === '/login') return <Navigate to="/" replace />
    return <ApplicationShell />
  }

  if (location.pathname !== '/login') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}
