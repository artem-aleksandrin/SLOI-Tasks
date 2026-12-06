import { useEffect, useMemo, useState } from 'react'
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCorners, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { CalendarDays, GripVertical, LoaderCircle, Search } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { isOverdue, prettyDate, priorities, priorityNames, statuses } from './TasksPage.jsx'

function errorText(error) {
  if (error?.code === '42501') return 'Недостаточно прав для изменения статуса этой задачи.'
  return error?.message || 'Не удалось сохранить статус. Попробуйте ещё раз.'
}

function BoardCard({ task, profile, isOverlay = false }) {
  const canMove = profile.role === 'admin'
    || (profile.role === 'project_manager' && task.project?.manager_id === profile.id)
    || (profile.role === 'employee' && task.assignee_id === profile.id)
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `task:${task.id}`, disabled: !canMove || isOverlay })
  const style = transform && !isOverlay ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined

  return (
    <article ref={setNodeRef} style={style} className={`board-card${isDragging ? ' board-card--dragging' : ''}${isOverlay ? ' board-card--overlay' : ''}`}>
      <div className="board-card-heading">
        {canMove && <button type="button" className="board-drag-handle" aria-label={`Переместить задачу ${task.title}`} {...listeners} {...attributes}><GripVertical size={16} /></button>}
        <strong className="board-card-title">{task.title}</strong>
      </div>
      <span className="board-card-project">{task.project?.name || 'Проект'}</span>
      <div className="board-card-meta"><span className={`priority-badge priority-badge--${task.priority}`}>{priorityNames[task.priority] || task.priority}</span><span className="board-card-assignee">{task.assignee?.full_name || 'Без исполнителя'}</span></div>
      <div className={`task-date board-card-date${isOverdue(task) ? ' overdue-text' : ''}`}><CalendarDays size={13} />{prettyDate(task.due_date)}</div>
    </article>
  )
}

function BoardColumn({ status, label, tasks, profile }) {
  const { setNodeRef, isOver } = useDroppable({ id: `status:${status}` })
  return (
    <section ref={setNodeRef} className={`board-column${isOver ? ' board-column--over' : ''}`} aria-label={label}>
      <header className="board-column-heading"><div><span className={`board-status-dot board-status-dot--${status}`} /><h2>{label}</h2></div><span className="board-count">{tasks.length}</span></header>
      <div className="board-column-cards">{tasks.length ? tasks.map((task) => <BoardCard key={task.id} task={task} profile={profile} />) : <div className="board-column-empty">Нет задач</div>}</div>
    </section>
  )
}

export default function BoardPage({ profile }) {
  const [tasks, setTasks] = useState([])
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [projectId, setProjectId] = useState('')
  const [priority, setPriority] = useState('')
  const [activeTask, setActiveTask] = useState(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 7 } }), useSensor(KeyboardSensor))

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const { data, error: queryError } = await supabase.from('tasks')
          .select('id, project_id, title, status, priority, assignee_id, due_date, assignee:profiles!tasks_assignee_id_fkey(id, full_name), project:projects!tasks_project_id_fkey(id, name, manager_id)')
          .order('created_at', { ascending: false })
        if (queryError) throw queryError
        if (!active) return
        const rows = data ?? []
        setTasks(rows)
        setProjects([...new Map(rows.filter((task) => task.project).map((task) => [task.project.id, task.project])).values()])
      } catch (loadError) {
        if (active) setError(errorText(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [])

  const visibleTasks = useMemo(() => tasks.filter((task) =>
    task.title.toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru'))
    && (!projectId || task.project_id === projectId)
    && (!priority || task.priority === priority)), [tasks, search, projectId, priority])

  function getDropStatus(overId) {
    if (typeof overId !== 'string') return null
    if (overId.startsWith('status:')) return overId.slice('status:'.length)
    if (overId.startsWith('task:')) {
      const target = tasks.find((task) => `task:${task.id}` === overId)
      return target?.status ?? null
    }
    return null
  }

  async function handleDragEnd(event) {
    setActiveTask(null)
    const taskId = String(event.active.id).replace(/^task:/, '')
    const nextStatus = getDropStatus(event.over?.id)
    const task = tasks.find((item) => item.id === taskId)
    if (!task || !nextStatus || !statuses.some(([value]) => value === nextStatus) || task.status === nextStatus) return
    const previousStatus = task.status
    setError('')
    setTasks((current) => current.map((item) => item.id === taskId ? { ...item, status: nextStatus } : item))
    try {
      const rpc = profile.role === 'employee' ? 'change_my_task_status' : 'admin_manager_set_task_status'
      const { error: rpcError } = await supabase.rpc(rpc, { task_id: task.id, new_status: nextStatus })
      if (rpcError) throw rpcError
    } catch (saveError) {
      setTasks((current) => current.map((item) => item.id === taskId ? { ...item, status: previousStatus } : item))
      setError(errorText(saveError))
    }
  }

  return (
    <section className="page-content board-page">
      <div className="page-heading"><div><p className="eyebrow">ПРОСТРАНСТВО</p><h1>Канбан-доска</h1><p className="page-description">Ход работы по проектам SLOI Studio</p></div></div>
      <div className="board-toolbar">
        <label className="task-search"><Search size={16} /><input aria-label="Поиск по названию задачи" placeholder="Найти задачу" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <select className="field-input" aria-label="Фильтр по проекту" value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">Все проекты</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
        <select className="field-input" aria-label="Фильтр по приоритету" value={priority} onChange={(event) => setPriority(event.target.value)}><option value="">Все приоритеты</option>{priorities.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        <button className="text-button" type="button" onClick={() => { setSearch(''); setProjectId(''); setPriority('') }}>Сбросить</button>
      </div>
      {error && <p className="inline-error board-error" role="alert">{error}</p>}
      {loading ? <div className="inline-loading"><LoaderCircle className="auth-spinner" size={18} />Загружаем доску…</div> : (
        <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={({ active }) => setActiveTask(tasks.find((task) => `task:${task.id}` === active.id) ?? null)} onDragCancel={() => setActiveTask(null)} onDragEnd={handleDragEnd}>
          <div className="board-columns-scroll"><div className="board-columns">{statuses.map(([status, label]) => <BoardColumn key={status} status={status} label={label} tasks={visibleTasks.filter((task) => task.status === status)} profile={profile} />)}</div></div>
          <DragOverlay>{activeTask ? <BoardCard task={activeTask} profile={profile} isOverlay /> : null}</DragOverlay>
        </DndContext>
      )}
      {!loading && !error && !visibleTasks.length && tasks.length > 0 && <p className="board-filter-empty">По выбранным фильтрам задач нет.</p>}
    </section>
  )
}
