import { useEffect, useState } from 'react'
import { LoaderCircle, UsersRound } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { roleLabel } from '../components/AuthViews.jsx'

const roles = [
  { value: 'admin', label: 'Администратор' },
  { value: 'project_manager', label: 'Руководитель проекта' },
  { value: 'employee', label: 'Сотрудник' },
]

function explainRoleError(error) {
  if (error?.code === '23514' && /последнего администратора/i.test(error.message || '')) {
    return 'Нельзя понизить роль последнего администратора.'
  }
  if (error?.code === '23514') return 'Сначала переназначьте проекты этого руководителя, затем измените его роль.'
  if (error?.code === '42501') return 'Менять роли может только администратор.'
  return error?.message || 'Не удалось изменить роль. Попробуйте ещё раз.'
}

export default function EmployeesPage({ profile }) {
  const isAdmin = profile.role === 'admin'
  const [employees, setEmployees] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingId, setSavingId] = useState('')

  async function loadEmployees() {
    setLoading(true)
    setError('')
    const { data, error: queryError } = await supabase
      .from('profiles')
      .select('id, full_name, role')
      .order('full_name')
    if (queryError) setError(queryError.message || 'Не удалось загрузить список сотрудников.')
    else setEmployees(data ?? [])
    setLoading(false)
  }

  useEffect(() => { loadEmployees() }, [profile.id, profile.role])

  async function changeRole(employee, role) {
    if (role === employee.role) return
    setSavingId(employee.id)
    setError('')
    const { error: rpcError } = await supabase.rpc('admin_set_user_role', {
      target_user_id: employee.id,
      new_role: role,
    })
    setSavingId('')
    if (rpcError) {
      setError(explainRoleError(rpcError))
      return
    }
    setEmployees((current) => current.map((person) => person.id === employee.id ? { ...person, role } : person))
  }

  return (
    <section className="page-content">
      <div className="page-heading">
        <div><p className="eyebrow">КОМАНДА</p><h1>Сотрудники</h1><p className="page-description">Профили, доступные вам согласно правилам проекта</p></div>
      </div>
      {error && <div className="inline-error page-error" role="alert">{error}<button className="text-button" type="button" onClick={loadEmployees}>Повторить</button></div>}
      {loading ? <div className="inline-loading"><LoaderCircle className="auth-spinner" size={18} />Загружаем сотрудников…</div> : employees.length ? (
        <div className="employee-list">
          <div className="employee-list-heading"><span>Сотрудник</span><span>Роль</span></div>
          {employees.map((employee) => (
            <div className="employee-row" key={employee.id}>
              <span className="employee-identity"><span className="profile-avatar">{employee.full_name.trim().charAt(0).toUpperCase()}</span><strong>{employee.full_name}</strong></span>
              {isAdmin && employee.id !== profile.id ? (
                <select
                  className="role-select"
                  aria-label={`Роль: ${employee.full_name}`}
                  value={employee.role}
                  disabled={savingId === employee.id}
                  onChange={(event) => changeRole(employee, event.target.value)}
                >
                  {roles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
                </select>
              ) : <span className={`role-badge role-badge--${employee.role}`}>{roleLabel(employee.role)}</span>}
              {savingId === employee.id && <LoaderCircle className="auth-spinner employee-saving" size={16} aria-label="Сохраняем роль" />}
            </div>
          ))}
        </div>
      ) : <div className="entity-empty"><UsersRound size={23} /><h2>Сотрудники не найдены</h2><p>Доступные профили появятся здесь.</p></div>}
    </section>
  )
}
