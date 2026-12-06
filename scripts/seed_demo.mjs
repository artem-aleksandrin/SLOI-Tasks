// Доверенный серверный seed. Не импортировать из React и не запускать в браузере.
// Нужны SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY и DEMO_USER_PASSWORD в env.

const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, '')
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const demoPassword = process.env.DEMO_USER_PASSWORD

if (!supabaseUrl || !serviceRoleKey || !demoPassword) {
  throw new Error('Задайте SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY и DEMO_USER_PASSWORD в окружении.')
}
if (demoPassword.length < 12) {
  throw new Error('DEMO_USER_PASSWORD должен содержать не менее 12 символов.')
}

const users = [
  { key: 'admin', email: 'admin@sloi-studio.example.com', fullName: 'Александра Волкова', role: 'admin' },
  { key: 'manager1', email: 'anna@sloi-studio.example.com', fullName: 'Анна Миронова', role: 'project_manager' },
  { key: 'manager2', email: 'mikhail@sloi-studio.example.com', fullName: 'Михаил Орлов', role: 'project_manager' },
  { key: 'employee1', email: 'elena@sloi-studio.example.com', fullName: 'Елена Смирнова', role: 'employee' },
  { key: 'employee2', email: 'artem@sloi-studio.example.com', fullName: 'Артём Кузнецов', role: 'employee' },
  { key: 'employee3', email: 'maria@sloi-studio.example.com', fullName: 'Мария Белова', role: 'employee' },
  { key: 'employee4', email: 'pavel@sloi-studio.example.com', fullName: 'Павел Соколов', role: 'employee' },
  { key: 'employee5', email: 'daria@sloi-studio.example.com', fullName: 'Дарья Лебедева', role: 'employee' },
]

const projects = [
  { key: 'house', id: '60000000-0000-0000-0000-000000000001', name: 'Дом на берегу', description: 'Частный дом · загородная архитектура', manager: 'manager1' },
  { key: 'interior', id: '60000000-0000-0000-0000-000000000002', name: 'Тихий интерьер', description: 'Интерьер · квартира в центре Москвы', manager: 'manager2' },
  { key: 'atelier', id: '60000000-0000-0000-0000-000000000003', name: 'Ателье SLOI', description: 'Коммерческое пространство · офис студии', manager: 'manager1' },
]

const memberships = {
  house: ['employee1', 'employee2', 'employee3'],
  interior: ['employee2', 'employee4', 'employee5'],
  atelier: ['employee1', 'employee4'],
}

async function request(path, { method = 'GET', body, prefer } = {}) {
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (prefer) headers.Prefer = prefer

  const response = await fetch(`${supabaseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const details = await response.text()
    throw new Error(`${method} ${path} failed (${response.status}): ${details}`)
  }
  if (response.status === 204) return null
  const text = await response.text()
  return text ? JSON.parse(text) : null
}

async function ensureAuthUsers() {
  const result = await request('/auth/v1/admin/users?page=1&per_page=1000')
  const existing = new Map((result.users ?? []).map((user) => [user.email?.toLowerCase(), user]))
  const ids = {}

  for (const user of users) {
    let authUser = existing.get(user.email.toLowerCase())
    if (!authUser) {
      const created = await request('/auth/v1/admin/users', {
        method: 'POST',
        body: {
          email: user.email,
          password: demoPassword,
          email_confirm: true,
          user_metadata: { full_name: user.fullName },
        },
      })
      authUser = created.user ?? created
    }
    if (!authUser?.id) throw new Error(`Не удалось получить Auth id для ${user.email}`)
    ids[user.key] = authUser.id
  }
  return ids
}

async function seed() {
  const userIds = await ensureAuthUsers()

  // Триггер Auth уже создал профили с employee. Upsert сохраняет текущую роль;
  // роль далее назначается доверенным service_role запросом.
  await request('/rest/v1/profiles?on_conflict=id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: users.map((user) => ({ id: userIds[user.key], full_name: user.fullName })),
  })
  for (const user of users) {
    await request(`/rest/v1/profiles?id=eq.${encodeURIComponent(userIds[user.key])}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { role: user.role },
    })
  }

  const projectIds = Object.fromEntries(projects.map((project) => [project.key, project.id]))
  await request('/rest/v1/projects?on_conflict=id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: projects.map((project) => ({
      id: project.id,
      name: project.name,
      description: project.description,
      manager_id: userIds[project.manager],
    })),
  })

  const memberRows = projects.flatMap((project) => memberships[project.key].map((memberKey) => ({
    project_id: projectIds[project.key],
    user_id: userIds[memberKey],
  })))
  await request('/rest/v1/project_members?on_conflict=project_id%2Cuser_id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: memberRows,
  })

  const titles = [
    'Собрать исходные обмеры участка', 'Подготовить концептуальные планы', 'Согласовать фасадные материалы',
    'Разработать узел остекления', 'Сверить инженерные шахты', 'Подготовить ведомость отделки',
    'Проверить сценарии освещения', 'Собрать альбом для заказчика', 'Уточнить спецификацию дверей',
  ]
  const statuses = ['in_progress', 'review', 'planned', 'backlog', 'done']
  const priorities = ['high', 'medium', 'low']
  const overdueDays = [11, 7, 4, 2]
  const taskRows = Array.from({ length: 27 }, (_, index) => {
    const project = projects[Math.floor(index / 9)]
    const projectMembers = memberships[project.key]
    const dueDate = index < overdueDays.length
      ? new Date(Date.now() - overdueDays[index] * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      : index % 4 === 0
        ? new Date(Date.now() + (index + 2) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : null

    return {
      id: `70000000-0000-0000-0000-${String(index + 1).padStart(12, '0')}`,
      project_id: project.id,
      title: `${titles[index % titles.length]} · ${project.name}`,
      description: 'Демонстрационная задача SLOI Studio.',
      status: statuses[index % statuses.length],
      priority: priorities[index % priorities.length],
      assignee_id: userIds[projectMembers[index % projectMembers.length]],
      due_date: dueDate,
      created_by: userIds.admin,
    }
  })
  await request('/rest/v1/tasks?on_conflict=id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: taskRows,
  })

  console.log(`Создано/обновлено: ${users.length} пользователей, ${projects.length} проектов, ${taskRows.length} задач.`)
  console.log('Демо-пользователи:')
  for (const user of users) console.log(`  ${user.email} — ${user.role}`)
  console.log('Пароль не выводится; используйте значение DEMO_USER_PASSWORD из локального окружения.')
}

await seed()
