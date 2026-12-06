import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, ArrowRight, CalendarDays, CircleCheck, Clock3, ClipboardList, LoaderCircle } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { prettyDate } from './TasksPage.jsx'

export default function DashboardPage() {
  const [tasks, setTasks] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const { data, error: queryError } = await supabase.from('tasks')
          .select('id, title, status, due_date, project:projects!tasks_project_id_fkey(name)')
        if (queryError) throw queryError
        if (active) setTasks(data ?? [])
      } catch (loadError) {
        if (active) setError(loadError?.message || 'Не удалось загрузить задачи. Проверьте соединение и попробуйте снова.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [])

  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return [
      { label: 'Всего задач', value: tasks.length, icon: ClipboardList, tone: 'neutral' },
      { label: 'В работе', value: tasks.filter((task) => task.status === 'in_progress').length, icon: Clock3, tone: 'terracotta' },
      { label: 'На проверке', value: tasks.filter((task) => task.status === 'review').length, icon: AlertCircle, tone: 'mauve' },
      { label: 'Завершено', value: tasks.filter((task) => task.status === 'done').length, icon: CircleCheck, tone: 'sage' },
      { label: 'Просрочено', value: tasks.filter((task) => task.due_date && task.due_date < today && task.status !== 'done').length, icon: CalendarDays, tone: 'terracotta' },
    ]
  }, [tasks])
  const deadlines = useMemo(() => tasks.filter((task) => task.due_date && task.status !== 'done' && task.due_date >= new Date().toISOString().slice(0, 10)).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 5), [tasks])

  return <section className="page-content dashboard-page">
    <div className="page-heading"><div><p className="eyebrow">ОБЗОР</p><h1>Главная</h1><p className="page-description">Текущий ход работы команды и ближайшие сроки</p></div></div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {loading ? <div className="inline-loading"><LoaderCircle className="auth-spinner" size={18} />Загружаем обзор…</div> : <>
      <div className="dashboard-stats">{stats.map(({ label, value, icon: Icon, tone }) => <article key={label} className="dashboard-stat"><span className={`dashboard-stat-icon dashboard-stat-icon--${tone}`}><Icon size={17} /></span><span className="dashboard-stat-label">{label}</span><strong>{value}</strong></article>)}</div>
      <div className="dashboard-lower">
        <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><p className="eyebrow">ПЛАНИРОВАНИЕ</p><h2>Ближайшие дедлайны</h2></div><CalendarDays size={18} /></div>
          {deadlines.length ? <ul className="deadline-list">{deadlines.map((task) => <li key={task.id}><div><strong>{task.title}</strong><small>{task.project?.name || 'Проект'}</small></div><time>{prettyDate(task.due_date)}</time></li>)}</ul> : <div className="dashboard-empty">{tasks.length ? 'Ближайших дедлайнов нет.' : 'Задач пока нет. Создайте первую задачу в проекте.'}</div>}
        </section>
        <section className="dashboard-panel dashboard-quick"><div className="dashboard-panel-heading"><div><p className="eyebrow">НАВИГАЦИЯ</p><h2>Быстрый доступ</h2></div></div>
          <Link to="/projects">Проекты <ArrowRight size={16} /></Link><Link to="/board">Канбан-доска <ArrowRight size={16} /></Link><Link to="/my-tasks">Мои задачи <ArrowRight size={16} /></Link>
        </section>
      </div>
    </>}
  </section>
}
