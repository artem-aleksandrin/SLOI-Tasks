import { useEffect, useMemo, useState } from 'react'
import { FolderKanban, ListTodo, LoaderCircle, Pencil, Plus, UsersRound, X } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { roleLabel } from '../components/AuthViews.jsx'
import { ProjectTasksDialog } from './TasksPage.jsx'

function errorText(error) {
  if (error?.code === '23514') {
    return 'Назначить руководителем можно только пользователя с ролью «Руководитель проекта». Нельзя понизить руководителя, пока за ним закреплены проекты.'
  }
  if (error?.code === '23505') return 'Этот участник уже добавлен в проект.'
  if (error?.code === '42501') return 'Недостаточно прав для этой операции.'
  return error?.message || 'Не удалось выполнить запрос. Проверьте соединение и попробуйте снова.'
}

function ProjectForm({ project, managers, canAssignManager, onClose, onSave }) {
  const [name, setName] = useState(project?.name ?? '')
  const [description, setDescription] = useState(project?.description ?? '')
  const [managerId, setManagerId] = useState(project?.manager_id ?? '')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    setPending(true)
    setError('')
    try {
      const result = await onSave({
        project,
        name: name.trim(),
        description: description.trim(),
        managerId,
      })
      if (result?.error) setError(result.error)
      else onClose()
    } catch {
      setError('Не удалось сохранить проект. Проверьте соединение и попробуйте снова.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="modal-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="project-form-title">
        <div className="dialog-heading">
          <div><p className="eyebrow">ПРОЕКТ</p><h2 id="project-form-title">{project ? 'Редактировать проект' : 'Новый проект'}</h2></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Закрыть"><X size={19} /></button>
        </div>
        <form className="entity-form" onSubmit={submit}>
          <label className="field-label" htmlFor="project-name">Название</label>
          <input className="field-input" id="project-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} />
          <label className="field-label" htmlFor="project-description">Описание</label>
          <textarea className="field-input field-textarea" id="project-description" value={description} onChange={(event) => setDescription(event.target.value)} rows={4} />
          <label className="field-label" htmlFor="project-manager">Руководитель проекта</label>
          {canAssignManager ? (
            <>
              <select className="field-input" id="project-manager" value={managerId} onChange={(event) => setManagerId(event.target.value)}>
                <option value="">Без руководителя</option>
                {managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.full_name}</option>)}
              </select>
              {managers.length === 0 && <p className="form-hint">Руководителя можно назначить позднее, когда появится пользователь с соответствующей ролью.</p>}
            </>
          ) : <p className="readonly-manager">{project?.manager?.full_name || 'Ваш проект'}</p>}
          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="button" className="secondary-button" onClick={onClose} disabled={pending}>Отмена</button>
            <button type="submit" className="primary-button" disabled={pending}>
              {pending ? <><LoaderCircle className="auth-spinner" size={16} />Сохраняем…</> : 'Сохранить'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function TeamDialog({ project, canManage, isAdmin, managers, onClose, onManagerChanged }) {
  const [members, setMembers] = useState([])
  const [candidates, setCandidates] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [managerId, setManagerId] = useState(project.manager_id)

  async function loadTeam() {
    setLoading(true)
    setError('')
    const [{ data: memberRows, error: memberError }, { data: profiles, error: profileError }] = await Promise.all([
      supabase
        .from('project_members')
        .select('user_id, created_at, profile:profiles!project_members_user_id_fkey(id, full_name, role)')
        .eq('project_id', project.id)
        .order('created_at'),
      supabase.from('profiles').select('id, full_name, role').order('full_name'),
    ])

    if (memberError || profileError) {
      setError(errorText(memberError || profileError))
      setLoading(false)
      return
    }

    const nextMembers = memberRows ?? []
    const memberIds = new Set(nextMembers.map((member) => member.user_id))
    setMembers(nextMembers)
    setCandidates((profiles ?? []).filter((person) => !memberIds.has(person.id)))
    setLoading(false)
  }

  useEffect(() => { loadTeam() }, [project.id])

  async function addMember(event) {
    event.preventDefault()
    if (!selectedId) return
    setPending(true)
    setError('')
    const { error: insertError } = await supabase.from('project_members').insert({ project_id: project.id, user_id: selectedId })
    setPending(false)
    if (insertError) {
      setError(errorText(insertError))
      return
    }
    setSelectedId('')
    await loadTeam()
  }

  async function removeMember(userId) {
    setPending(true)
    setError('')
    const { error: deleteError } = await supabase.from('project_members').delete().eq('project_id', project.id).eq('user_id', userId)
    setPending(false)
    if (deleteError) {
      setError(errorText(deleteError))
      return
    }
    await loadTeam()
  }

  async function updateManager(event) {
    event.preventDefault()
    if (managerId === project.manager_id) return
    setPending(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('admin_set_project_manager', {
      target_project_id: project.id,
      new_manager_id: managerId,
    })
    setPending(false)
    if (rpcError) {
      setError(errorText(rpcError))
      setManagerId(project.manager_id)
      return
    }
    await onManagerChanged(managerId)
  }

  return (
    <div className="modal-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="dialog-card team-dialog" role="dialog" aria-modal="true" aria-labelledby="team-dialog-title">
        <div className="dialog-heading">
          <div><p className="eyebrow">КОМАНДА ПРОЕКТА</p><h2 id="team-dialog-title">{project.name}</h2></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Закрыть"><X size={19} /></button>
        </div>
        {isAdmin && (
          <form className="manager-form" onSubmit={updateManager}>
            <label className="field-label" htmlFor="team-project-manager">Руководитель проекта</label>
            <div className="manager-form-row">
              <select className="field-input" id="team-project-manager" value={managerId} onChange={(event) => setManagerId(event.target.value)}>
                {managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.full_name}</option>)}
              </select>
              {managerId !== project.manager_id && <button className="secondary-button" type="submit" disabled={pending}>Назначить</button>}
            </div>
          </form>
        )}
        {loading ? <div className="inline-loading"><LoaderCircle className="auth-spinner" size={18} />Загружаем команду…</div> : (
          <>
            <div className="team-list-heading"><h3>Участники</h3><span>{members.length}</span></div>
            {members.length ? (
              <ul className="team-list">
                {members.map((member) => (
                  <li className="team-member" key={member.user_id}>
                    <span className="profile-avatar">{(member.profile?.full_name || '?').trim().charAt(0).toUpperCase()}</span>
                    <span className="team-member-copy"><strong>{member.profile?.full_name || 'Профиль недоступен'}</strong><small>{roleLabel(member.profile?.role)}</small></span>
                    {canManage && <button className="text-button danger-text" type="button" onClick={() => removeMember(member.user_id)} disabled={pending}>Удалить</button>}
                  </li>
                ))}
              </ul>
            ) : <p className="subtle-empty">В проект пока не добавлены участники.</p>}
            {canManage && (
              <form className="add-member-form" onSubmit={addMember}>
                <label className="field-label" htmlFor="add-project-member">Добавить сотрудника</label>
                {candidates.length ? (
                  <div className="manager-form-row">
                    <select className="field-input" id="add-project-member" value={selectedId} onChange={(event) => setSelectedId(event.target.value)} required>
                      <option value="">Выберите сотрудника</option>
                      {candidates.map((person) => <option key={person.id} value={person.id}>{person.full_name} · {roleLabel(person.role)}</option>)}
                    </select>
                    <button className="primary-button" type="submit" disabled={pending || !selectedId}>{pending ? 'Добавляем…' : 'Добавить'}</button>
                  </div>
                ) : <p className="form-hint">Нет других профилей, доступных для добавления по текущим правилам доступа.</p>}
              </form>
            )}
          </>
        )}
        {error && <p className="inline-error" role="alert">{error}</p>}
      </section>
    </div>
  )
}

export default function ProjectsPage({ profile }) {
  const isAdmin = profile.role === 'admin'
  const [projects, setProjects] = useState([])
  const [managers, setManagers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [formProject, setFormProject] = useState(undefined)
  const [teamProject, setTeamProject] = useState(null)
  const [tasksProject, setTasksProject] = useState(null)

  async function loadData() {
    setLoading(true)
    setError('')
    try {
      const [{ data, error: projectsError }, { data: managerRows, error: managersError }] = await Promise.all([
        supabase
          .from('projects')
          .select('id, name, description, manager_id, created_at, manager:profiles!projects_manager_id_fkey(id, full_name, role)')
          .order('created_at', { ascending: false }),
        supabase.from('profiles').select('id, full_name, role').eq('role', 'project_manager').order('full_name'),
      ])

      if (projectsError || managersError) {
        setError(errorText(projectsError || managersError))
        return false
      }

      setProjects(data ?? [])
      setManagers(managerRows ?? [])
      return true
    } catch {
      setError('Не удалось загрузить список проектов. Проверьте соединение и попробуйте снова.')
      return false
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadData() }, [profile.id, profile.role])

  const canEdit = useMemo(() => (project) => isAdmin || project.manager_id === profile.id, [isAdmin, profile.id])

  async function saveProject({ project, name, description, managerId }) {
    try {
      if (project) {
        if (isAdmin && managerId !== project.manager_id) {
          const { error: managerError } = await supabase.rpc('admin_set_project_manager', {
            target_project_id: project.id,
            new_manager_id: managerId || null,
          })
          if (managerError) return { error: errorText(managerError) }
        }

        const { data, error: updateError } = await supabase
          .from('projects')
          .update({ name, description: description || null })
          .eq('id', project.id)
          .select('id')
          .maybeSingle()
        if (updateError) return { error: errorText(updateError) }
        if (!data) return { error: 'Проект недоступен или у вас нет права его редактировать.' }
      } else {
        const { error: insertError } = await supabase.from('projects').insert({
          name,
          description: description || null,
          manager_id: managerId || null,
        })
        if (insertError) return { error: errorText(insertError) }
      }

      if (!await loadData()) return { error: 'Проект сохранён, но список не удалось обновить. Закройте окно и нажмите «Повторить».' }
      return { error: null }
    } catch {
      return { error: 'Не удалось сохранить проект. Проверьте соединение и попробуйте снова.' }
    }
  }

  async function managerChanged(managerId) {
    setTeamProject((current) => current ? { ...current, manager_id: managerId } : current)
    await loadData()
  }

  return (
    <section className="page-content">
      <div className="page-heading page-heading-row">
        <div><p className="eyebrow">ПРОСТРАНСТВО</p><h1>Проекты</h1><p className="page-description">Проекты и команды SLOI Studio</p></div>
        {isAdmin && <button className="primary-button" type="button" onClick={() => setFormProject(null)}><Plus size={16} />Новый проект</button>}
      </div>

      {error && <div className="inline-error page-error" role="alert">{error}<button className="text-button" type="button" onClick={loadData}>Повторить</button></div>}
      {loading ? <div className="inline-loading"><LoaderCircle className="auth-spinner" size={18} />Загружаем проекты…</div> : projects.length ? (
        <div className="project-grid">
          {projects.map((project) => (
            <article className="project-card" key={project.id}>
              <div className="project-card-top"><span className="project-icon"><FolderKanban size={18} /></span>{canEdit(project) && <button className="icon-button" type="button" aria-label={`Редактировать ${project.name}`} onClick={() => setFormProject(project)}><Pencil size={16} /></button>}</div>
              <h2>{project.name}</h2>
              <p className="project-description">{project.description || 'Описание проекта пока не добавлено.'}</p>
              <div className="project-manager"><span className="project-manager-label">Руководитель</span><strong>{project.manager?.full_name || 'Профиль недоступен'}</strong></div>
              <div className="project-card-actions"><button className="project-team-button" type="button" onClick={() => setTasksProject(project)}><ListTodo size={16} />Задачи</button><button className="project-team-button" type="button" onClick={() => setTeamProject(project)}><UsersRound size={16} />Команда</button></div>
            </article>
          ))}
        </div>
      ) : <div className="entity-empty"><FolderKanban size={23} /><h2>Пока нет доступных проектов</h2><p>{isAdmin ? 'Создайте первый проект, чтобы начать работу.' : 'Когда вас добавят в команду проекта, он появится здесь.'}</p></div>}

      {formProject !== undefined && <ProjectForm project={formProject} managers={managers} canAssignManager={isAdmin} onClose={() => setFormProject(undefined)} onSave={saveProject} />}
      {teamProject && <TeamDialog project={teamProject} managers={managers} canManage={canEdit(teamProject)} isAdmin={isAdmin} onClose={() => setTeamProject(null)} onManagerChanged={managerChanged} />}
      {tasksProject && <ProjectTasksDialog project={tasksProject} profile={profile} onClose={() => setTasksProject(null)} />}
    </section>
  )
}
