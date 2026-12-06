import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, CircleCheck, ClipboardList, LoaderCircle, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase.js'

export const statuses = [
  ['backlog', 'Бэклог'],
  ['planned', 'Запланирована'],
  ['in_progress', 'В работе'],
  ['review', 'На проверке'],
  ['done', 'Готово'],
]
export const priorities = [['low', 'Низкий'], ['medium', 'Средний'], ['high', 'Высокий']]
export const statusNames = Object.fromEntries(statuses)
export const priorityNames = Object.fromEntries(priorities)

function showError(error) {
  if (error?.code === '23514') return 'Исполнитель должен быть участником проекта, а руководитель — иметь роль руководителя проекта.'
  if (error?.code === '42501') return 'Недостаточно прав для этой операции.'
  return error?.message || 'Не удалось выполнить запрос. Проверьте соединение и попробуйте снова.'
}

export function prettyDate(date) {
  if (!date) return 'Без срока'
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${date}T00:00:00`))
}

export function isOverdue(task) {
  return task.due_date && task.status !== 'done' && task.due_date < new Date().toISOString().slice(0, 10)
}

function TaskFields({ task, members, onSave, onClose }) {
  const [title, setTitle] = useState(task?.title ?? '')
  const [description, setDescription] = useState(task?.description ?? '')
  const [assigneeId, setAssigneeId] = useState(task?.assignee_id ?? '')
  const [priority, setPriority] = useState(task?.priority ?? 'medium')
  const [dueDate, setDueDate] = useState(task?.due_date ?? '')
  const [status, setStatus] = useState(task?.status ?? 'backlog')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    setPending(true)
    setError('')
    try {
      const result = await onSave({
        task,
        title: title.trim(),
        description: description.trim(),
        assigneeId: assigneeId || null,
        priority,
        dueDate: dueDate || null,
        status,
      })
      if (result?.error) setError(result.error)
      else onClose()
    } catch {
      setError('Не удалось сохранить задачу. Проверьте соединение и попробуйте снова.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="modal-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) onClose() }}>
      <section className="dialog-card task-form-dialog" role="dialog" aria-modal="true" aria-labelledby="task-form-title">
        <div className="dialog-heading"><div><p className="eyebrow">ЗАДАЧА · {task ? 'РЕДАКТИРОВАНИЕ' : 'НОВАЯ'}</p><h2 id="task-form-title">{task ? 'Редактировать задачу' : 'Создать задачу'}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Закрыть" disabled={pending}><X size={19} /></button></div>
        <form className="entity-form task-form" onSubmit={submit}>
          <label className="field-label" htmlFor="task-title">Название</label>
          <input className="field-input" id="task-title" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={200} />
          <label className="field-label" htmlFor="task-description">Описание</label>
          <textarea className="field-input field-textarea" id="task-description" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
          <div className="task-form-grid">
            <div><label className="field-label" htmlFor="task-assignee">Исполнитель</label><select className="field-input" id="task-assignee" value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}><option value="">Не назначен</option>{members.map((member) => <option key={member.user_id} value={member.user_id}>{member.profile?.full_name || 'Сотрудник'}</option>)}</select></div>
            <div><label className="field-label" htmlFor="task-priority">Приоритет</label><select className="field-input" id="task-priority" value={priority} onChange={(event) => setPriority(event.target.value)}>{priorities.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
            <div><label className="field-label" htmlFor="task-deadline">Дедлайн</label><input className="field-input" id="task-deadline" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></div>
            {task && <div><label className="field-label" htmlFor="task-status">Статус</label><select className="field-input" id="task-status" value={status} onChange={(event) => setStatus(event.target.value)}>{statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>}
          </div>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={pending}>Отмена</button><button type="submit" className="primary-button" disabled={pending}>{pending ? <><LoaderCircle className="auth-spinner" size={16} />Сохраняем…</> : 'Сохранить'}</button></div>
        </form>
      </section>
    </div>
  )
}

function TaskDetails({ task, projectName, canChangeStatus, profile, onClose, onChanged }) {
  const [status, setStatus] = useState(task.status)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  async function changeStatus(value) {
    if (value === task.status) return
    setStatus(value)
    setPending(true)
    setError('')
    setSaved(false)
    const rpc = profile.role === 'employee' ? 'change_my_task_status' : 'admin_manager_set_task_status'
    const params = profile.role === 'employee'
      ? { task_id: task.id, new_status: value }
      : { task_id: task.id, new_status: value }
    try {
      const { error: rpcError } = await supabase.rpc(rpc, params)
      if (rpcError) {
        setStatus(task.status)
        setError(showError(rpcError))
      } else {
        setSaved(true)
        onChanged({ ...task, status: value })
      }
    } catch {
      setStatus(task.status)
      setError('Не удалось изменить статус. Проверьте соединение и попробуйте снова.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="modal-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) onClose() }}>
      <section className="dialog-card task-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="task-detail-title">
        <div className="dialog-heading"><div><p className="eyebrow">{projectName}</p><h2 id="task-detail-title">{task.title}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Закрыть"><X size={19} /></button></div>
        {task.description ? <p className="task-detail-description">{task.description}</p> : <p className="task-detail-description muted">Описание не добавлено.</p>}
        <dl className="task-detail-grid">
          <div><dt>Приоритет</dt><dd><span className={`priority-badge priority-badge--${task.priority}`}>{priorityNames[task.priority]}</span></dd></div>
          <div><dt>Срок</dt><dd className={isOverdue(task) ? 'overdue-text' : ''}><CalendarDays size={14} />{prettyDate(task.due_date)}</dd></div>
          <div><dt>Исполнитель</dt><dd>{task.assignee?.full_name || 'Не назначен'}</dd></div>
          <div><dt>Статус</dt><dd>{canChangeStatus ? <select className="field-input task-status-select" value={status} onChange={(event) => changeStatus(event.target.value)} disabled={pending}>{statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select> : <span className={`status-badge status-badge--${task.status}`}>{statusNames[task.status]}</span>}</dd></div>
        </dl>
        {pending && <p className="form-hint">Сохраняем статус…</p>}
        {saved && <p className="task-success"><CircleCheck size={15} />Статус обновлён</p>}
        {error && <p className="inline-error" role="alert">{error}</p>}
      </section>
    </div>
  )
}

function TaskList({ tasks, onOpen, onEdit, onDelete, canManage }) {
  if (!tasks.length) return <div className="entity-empty task-empty"><ClipboardList size={23} /><h2>Задач пока нет</h2><p>Создайте задачу или измените фильтры.</p></div>
  return (
    <div className="task-list">
      {tasks.map((task) => (
        <article className="task-row" key={task.id}>
          <button type="button" className="task-open" onClick={() => onOpen(task)}>
            <span className="task-row-main"><strong>{task.title}</strong><small>{task.project?.name || task.projectName || 'Проект'} · {task.assignee?.full_name || 'Без исполнителя'}</small></span>
            <span className={`status-badge status-badge--${task.status}`}>{statusNames[task.status]}</span>
            <span className={`priority-badge priority-badge--${task.priority}`}>{priorityNames[task.priority]}</span>
            <span className={`task-date ${isOverdue(task) ? 'overdue-text' : ''}`}><CalendarDays size={14} />{prettyDate(task.due_date)}</span>
          </button>
          {canManage && <div className="task-row-actions"><button className="icon-button" type="button" onClick={() => onEdit(task)} aria-label={`Редактировать ${task.title}`}><Pencil size={15} /></button><button className="icon-button task-delete" type="button" onClick={() => onDelete(task)} aria-label={`Удалить ${task.title}`}><Trash2 size={15} /></button></div>}
        </article>
      ))}
    </div>
  )
}

function TaskFilters({ search, setSearch, status, setStatus, priority, setPriority, reset }) {
  return (
    <div className="task-filters">
      <label className="task-search"><Search size={16} /><input aria-label="Поиск по названию задачи" placeholder="Найти задачу" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <select className="field-input" aria-label="Фильтр по статусу" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Все статусы</option>{statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <select className="field-input" aria-label="Фильтр по приоритету" value={priority} onChange={(event) => setPriority(event.target.value)}><option value="">Все приоритеты</option>{priorities.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <button className="text-button" type="button" onClick={reset}>Сбросить</button>
    </div>
  )
}

export function ProjectTasksDialog({ project, profile, onClose }) {
  const [tasks, setTasks] = useState([])
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [formTask, setFormTask] = useState(undefined)
  const [detailsTask, setDetailsTask] = useState(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [priority, setPriority] = useState('')
  const canManage = profile.role === 'admin' || project.manager_id === profile.id

  async function loadProjectTasks() {
    setLoading(true)
    setError('')
    try {
      const [{ data: taskRows, error: taskError }, { data: memberRows, error: memberError }] = await Promise.all([
        supabase.from('tasks').select('id, project_id, title, description, status, priority, assignee_id, due_date, created_at, assignee:profiles!tasks_assignee_id_fkey(id, full_name)').eq('project_id', project.id).order('created_at', { ascending: false }),
        supabase.from('project_members').select('user_id, profile:profiles!project_members_user_id_fkey(id, full_name, role)').eq('project_id', project.id).order('created_at'),
      ])
      if (taskError || memberError) {
        setError(showError(taskError || memberError))
        return false
      }
      setTasks(taskRows ?? [])
      setMembers(memberRows ?? [])
      return true
    } catch {
      setError('Не удалось загрузить задачи проекта. Проверьте соединение и попробуйте снова.')
      return false
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadProjectTasks() }, [project.id])

  const visibleTasks = useMemo(() => tasks.filter((task) => (
    task.title.toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru'))
    && (!status || task.status === status)
    && (!priority || task.priority === priority)
  )), [tasks, search, status, priority])

  async function saveTask(values) {
    try {
      if (!values.task) {
        const { error: insertError } = await supabase.from('tasks').insert({
          project_id: project.id,
          title: values.title,
          description: values.description || null,
          status: 'backlog',
          priority: values.priority,
          assignee_id: values.assigneeId,
          due_date: values.dueDate,
        })
        if (insertError) return { error: showError(insertError) }
      } else {
        const { error: updateError } = await supabase.from('tasks').update({
          title: values.title,
          description: values.description || null,
          priority: values.priority,
          assignee_id: values.assigneeId,
          due_date: values.dueDate,
        }).eq('id', values.task.id)
        if (updateError) return { error: showError(updateError) }

        if (values.status !== values.task.status) {
          const { error: statusError } = await supabase.rpc('admin_manager_set_task_status', { task_id: values.task.id, new_status: values.status })
          if (statusError) {
            await loadProjectTasks()
            return { error: showError(statusError) }
          }
        }
      }
      await loadProjectTasks()
      return { error: null }
    } catch {
      return { error: 'Не удалось сохранить задачу. Проверьте соединение и попробуйте снова.' }
    }
  }

  async function deleteTask(task) {
    if (!window.confirm(`Удалить задачу «${task.title}»?`)) return
    setError('')
    try {
      const { error: deleteError } = await supabase.from('tasks').delete().eq('id', task.id)
      if (deleteError) setError(showError(deleteError))
      else await loadProjectTasks()
    } catch {
      setError('Не удалось удалить задачу. Проверьте соединение и попробуйте снова.')
    }
  }

  function updateTask(updatedTask) {
    setTasks((current) => current.map((task) => task.id === updatedTask.id ? { ...task, ...updatedTask } : task))
    setDetailsTask((current) => current ? { ...current, ...updatedTask } : current)
  }

  return (
    <div className="modal-overlay task-list-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="dialog-card project-tasks-dialog" role="dialog" aria-modal="true" aria-labelledby="project-tasks-title">
        <div className="dialog-heading"><div><p className="eyebrow">ЗАДАЧИ ПРОЕКТА</p><h2 id="project-tasks-title">{project.name}</h2></div><button className="icon-button" type="button" onClick={onClose} aria-label="Закрыть"><X size={19} /></button></div>
        <div className="task-toolbar"><TaskFilters search={search} setSearch={setSearch} status={status} setStatus={setStatus} priority={priority} setPriority={setPriority} reset={() => { setSearch(''); setStatus(''); setPriority('') }} />{canManage && <button className="primary-button" type="button" onClick={() => setFormTask(null)}><Plus size={15} />Новая задача</button>}</div>
        {error && <p className="inline-error" role="alert">{error}<button className="text-button" type="button" onClick={loadProjectTasks}>Повторить</button></p>}
        {loading ? <div className="inline-loading"><LoaderCircle className="auth-spinner" size={18} />Загружаем задачи…</div> : <TaskList tasks={visibleTasks.map((task) => ({ ...task, projectName: project.name }))} onOpen={setDetailsTask} onEdit={setFormTask} onDelete={deleteTask} canManage={canManage} />}
      </section>
      {formTask !== undefined && <TaskFields task={formTask} members={members} onSave={saveTask} onClose={() => setFormTask(undefined)} />}
      {detailsTask && <TaskDetails task={detailsTask} projectName={project.name} canChangeStatus={canManage || (profile.role === 'employee' && detailsTask.assignee_id === profile.id)} profile={profile} onClose={() => setDetailsTask(null)} onChanged={updateTask} />}
    </div>
  )
}

export function MyTasksPage({ profile }) {
  const [tasks, setTasks] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [detailsTask, setDetailsTask] = useState(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [priority, setPriority] = useState('')

  async function loadTasks() {
    setLoading(true)
    setError('')
    try {
      const { data, error: queryError } = await supabase
        .from('tasks')
        .select('id, project_id, title, description, status, priority, assignee_id, due_date, created_at, assignee:profiles!tasks_assignee_id_fkey(id, full_name), project:projects!tasks_project_id_fkey(id, name, manager_id)')
        .eq('assignee_id', profile.id)
        .order('due_date', { ascending: true, nullsFirst: false })
      if (queryError) {
        setError(showError(queryError))
        return
      }
      setTasks(data ?? [])
    } catch {
      setError('Не удалось загрузить ваши задачи. Проверьте соединение и попробуйте снова.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadTasks() }, [profile.id])

  const visibleTasks = useMemo(() => tasks.filter((task) => (
    task.title.toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru'))
    && (!status || task.status === status)
    && (!priority || task.priority === priority)
  )), [tasks, search, status, priority])

  function updateTask(updatedTask) {
    setTasks((current) => current.map((task) => task.id === updatedTask.id ? { ...task, ...updatedTask } : task))
    setDetailsTask((current) => current ? { ...current, ...updatedTask } : current)
  }

  return (
    <section className="page-content">
      <div className="page-heading"><div><p className="eyebrow">МОЯ РАБОТА</p><h1>Мои задачи</h1><p className="page-description">Задачи, назначенные вам</p></div></div>
      <TaskFilters search={search} setSearch={setSearch} status={status} setStatus={setStatus} priority={priority} setPriority={setPriority} reset={() => { setSearch(''); setStatus(''); setPriority('') }} />
      {error && <div className="inline-error page-error" role="alert">{error}<button className="text-button" type="button" onClick={loadTasks}>Повторить</button></div>}
      {loading ? <div className="inline-loading"><LoaderCircle className="auth-spinner" size={18} />Загружаем задачи…</div> : visibleTasks.length ? <TaskList tasks={visibleTasks} onOpen={setDetailsTask} canManage={false} /> : <div className="entity-empty task-empty"><ClipboardList size={23} /><h2>{tasks.length ? 'Задачи не найдены' : 'У вас пока нет задач'}</h2><p>{tasks.length ? 'Сбросьте фильтры или измените запрос.' : 'Назначенные вам задачи появятся здесь.'}</p></div>}
      {detailsTask && <TaskDetails task={detailsTask} projectName={detailsTask.project?.name || 'Проект'} canChangeStatus={profile.role === 'admin' || detailsTask.project?.manager_id === profile.id || (profile.role === 'employee' && detailsTask.assignee_id === profile.id)} profile={profile} onClose={() => setDetailsTask(null)} onChanged={updateTask} />}
    </section>
  )
}
