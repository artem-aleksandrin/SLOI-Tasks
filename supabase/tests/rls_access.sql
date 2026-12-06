-- Автономная проверка этапа 2. Запускать в Supabase SQL Editor после миграций.
-- Все fixture-строки откатываются в конце транзакции. Не запускать одновременно.
BEGIN;

INSERT INTO auth.users
  (id, aud, role, email, encrypted_password, email_confirmed_at,
   raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('f2000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'rls-admin@sloi.test', '', pg_catalog.now(), '{}', '{"full_name":"RLS Admin","role":"admin"}', pg_catalog.now(), pg_catalog.now()),
  ('f2000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'rls-manager-1@sloi.test', '', pg_catalog.now(), '{}', '{"full_name":"RLS Manager One"}', pg_catalog.now(), pg_catalog.now()),
  ('f2000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'rls-manager-2@sloi.test', '', pg_catalog.now(), '{}', '{"full_name":"RLS Manager Two"}', pg_catalog.now(), pg_catalog.now()),
  ('f2000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'rls-assigned@sloi.test', '', pg_catalog.now(), '{}', '{"full_name":"RLS Assigned Employee","role":"admin"}', pg_catalog.now(), pg_catalog.now()),
  ('f2000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 'rls-member@sloi.test', '', pg_catalog.now(), '{}', '{"full_name":"RLS Member Employee"}', pg_catalog.now(), pg_catalog.now()),
  ('f2000000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 'rls-outsider@sloi.test', '', pg_catalog.now(), '{}', '{"full_name":"RLS Outside Employee"}', pg_catalog.now(), pg_catalog.now()),
  ('f2000000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', 'rls-admin-two@sloi.test', '', pg_catalog.now(), '{}', '{"full_name":"RLS Admin Two","role":"admin"}', pg_catalog.now(), pg_catalog.now())
ON CONFLICT (id) DO NOTHING;

-- Проверяем, что Auth metadata.role не назначила admin при регистрации.
DO $$
BEGIN
  IF (SELECT p.role FROM public.profiles AS p
      WHERE p.id = 'f2000000-0000-0000-0000-000000000004') <> 'employee'::public.app_role THEN
    RAISE EXCEPTION 'Профиль из user metadata получил повышенную роль';
  END IF;
END;
$$;

-- Первая admin role назначается существующему Auth-профилю доверенным bootstrap.
DO $$
BEGIN
  IF (SELECT admin_count FROM sloi_internal.admin_guard WHERE singleton) <> 0 THEN
    RAISE EXCEPTION 'Счётчик admin должен начинаться с нуля';
  END IF;
END;
$$;
UPDATE public.profiles SET role = 'admin' WHERE id = 'f2000000-0000-0000-0000-000000000001';
DO $$
BEGIN
  IF (SELECT admin_count FROM sloi_internal.admin_guard WHERE singleton) <> 1 THEN
    RAISE EXCEPTION 'Назначение первого admin не увеличило счётчик до 1';
  END IF;
END;
$$;

-- Назначение второго admin через роль увеличивает общий счётчик ещё на единицу.
UPDATE public.profiles SET role = 'admin' WHERE id = 'f2000000-0000-0000-0000-000000000007';
DO $$
BEGIN
  IF (SELECT admin_count FROM sloi_internal.admin_guard WHERE singleton) <> 2 THEN
    RAISE EXCEPTION 'Назначение дополнительного admin не увеличило счётчик до 2';
  END IF;
END;
$$;
UPDATE public.profiles SET role = 'project_manager' WHERE id IN (
  'f2000000-0000-0000-0000-000000000002',
  'f2000000-0000-0000-0000-000000000003'
);

INSERT INTO public.projects (id, name, description, manager_id) VALUES
  ('f3000000-0000-0000-0000-000000000001', 'RLS project one', 'Manager one project', 'f2000000-0000-0000-0000-000000000002'),
  ('f3000000-0000-0000-0000-000000000002', 'RLS project two', 'Manager two project', 'f2000000-0000-0000-0000-000000000003');

INSERT INTO public.project_members (project_id, user_id) VALUES
  ('f3000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000004'),
  ('f3000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000005'),
  ('f3000000-0000-0000-0000-000000000002', 'f2000000-0000-0000-0000-000000000005');

INSERT INTO public.tasks (id, project_id, title, status, priority, assignee_id, created_by) VALUES
  ('f4000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000001', 'Assigned to E1', 'backlog', 'medium', 'f2000000-0000-0000-0000-000000000004', 'f2000000-0000-0000-0000-000000000001'),
  ('f4000000-0000-0000-0000-000000000002', 'f3000000-0000-0000-0000-000000000001', 'Assigned to E2', 'planned', 'low', 'f2000000-0000-0000-0000-000000000005', 'f2000000-0000-0000-0000-000000000001'),
  ('f4000000-0000-0000-0000-000000000003', 'f3000000-0000-0000-0000-000000000002', 'Second project task', 'review', 'high', 'f2000000-0000-0000-0000-000000000005', 'f2000000-0000-0000-0000-000000000001');

-- anon не имеет ни table grants, ни EXECUTE на внутренние функции.
SET LOCAL ROLE anon;
DO $$
DECLARE denied boolean := false;
BEGIN
  BEGIN
    PERFORM 1 FROM public.profiles LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'anon неожиданно прочитал profiles'; END IF;
  denied := false;
  BEGIN
    PERFORM public.current_app_role();
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'anon неожиданно вызвал current_app_role'; END IF;
  denied := false;
  BEGIN
    PERFORM public.admin_manager_set_task_status('f4000000-0000-0000-0000-000000000003', 'done');
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'anon неожиданно вызвал admin_manager_set_task_status'; END IF;
END;
$$;
RESET ROLE;

-- Администратор видит данные и может управлять ролями/руководителями.
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000001', true);
DO $$
DECLARE
  denied boolean := false;
  changed integer;
BEGIN
  IF (SELECT count(*) FROM public.projects) <> 2 THEN RAISE EXCEPTION 'Администратор не видит все проекты'; END IF;
  IF (SELECT count(*) FROM public.profiles) <> 7 THEN RAISE EXCEPTION 'Администратор не видит все профили'; END IF;
  IF (SELECT count(*) FROM public.tasks) <> 3 THEN RAISE EXCEPTION 'Администратор не видит все задачи'; END IF;
  UPDATE public.tasks SET title = 'Admin edit is allowed'
  WHERE id = 'f4000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 1 THEN RAISE EXCEPTION 'Администратор не смог редактировать задачу'; END IF;
  BEGIN
    UPDATE public.tasks SET status = 'review'
    WHERE id = 'f4000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Администратор использовал прямой UPDATE status'; END IF;
  PERFORM public.admin_manager_set_task_status('f4000000-0000-0000-0000-000000000001', 'planned');
  IF (SELECT status FROM public.tasks WHERE id = 'f4000000-0000-0000-0000-000000000001') <> 'planned'::public.task_status THEN
    RAISE EXCEPTION 'Администратор не смог сменить status через RPC';
  END IF;
  PERFORM public.admin_set_user_role('f2000000-0000-0000-0000-000000000006', 'project_manager');
  PERFORM public.admin_set_user_role('f2000000-0000-0000-0000-000000000006', 'employee');
  PERFORM public.admin_set_user_role('f2000000-0000-0000-0000-000000000007', 'employee');
  PERFORM public.admin_set_project_manager('f3000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000003');
  PERFORM public.admin_set_project_manager('f3000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000002');
END;
$$;
RESET ROLE;

-- Понижение второго admin должно уменьшить счётчик; повторное повышение — вернуть его.
DO $$
BEGIN
  IF (SELECT admin_count FROM sloi_internal.admin_guard WHERE singleton) <> 1 THEN
    RAISE EXCEPTION 'Понижение дополнительного admin не уменьшило счётчик до 1';
  END IF;
END;
$$;
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000001', true);
SELECT public.admin_set_user_role('f2000000-0000-0000-0000-000000000007', 'admin');
RESET ROLE;
DO $$
BEGIN
  IF (SELECT admin_count FROM sloi_internal.admin_guard WHERE singleton) <> 2 THEN
    RAISE EXCEPTION 'Повышение пользователя до admin не увеличило счётчик до 2';
  END IF;
END;
$$;

-- Удаление admin допустимо, пока остаётся второй; его счётчик уменьшается атомарно.
DELETE FROM public.profiles WHERE id = 'f2000000-0000-0000-0000-000000000007';
DO $$
BEGIN
  IF (SELECT admin_count FROM sloi_internal.admin_guard WHERE singleton) <> 1 THEN
    RAISE EXCEPTION 'Удаление дополнительного admin не уменьшило счётчик до 1';
  END IF;
END;
$$;
-- INSERT профиля admin под доверенной ролью тоже сопровождается триггером.
INSERT INTO public.profiles (id, full_name, role)
VALUES ('f2000000-0000-0000-0000-000000000007', 'RLS Admin Two', 'admin');
DO $$
BEGIN
  IF (SELECT admin_count FROM sloi_internal.admin_guard WHERE singleton) <> 2 THEN
    RAISE EXCEPTION 'Вставка профиля admin не увеличила счётчик до 2';
  END IF;
END;
$$;
DELETE FROM public.profiles WHERE id = 'f2000000-0000-0000-0000-000000000007';
DO $$
BEGIN
  IF (SELECT admin_count FROM sloi_internal.admin_guard WHERE singleton) <> 1 THEN
    RAISE EXCEPTION 'Повторное разрешённое удаление admin не вернуло счётчик к 1';
  END IF;
END;
$$;

-- Понижение или удаление последнего администратора запрещено триггером.
DO $$
DECLARE denied boolean := false;
BEGIN
  BEGIN
    UPDATE public.profiles SET role = 'employee'
    WHERE id = 'f2000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN check_violation THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Удалось понизить последнего администратора'; END IF;
  denied := false;
  BEGIN
    DELETE FROM public.profiles WHERE id = 'f2000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN check_violation THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Удалось удалить последнего администратора'; END IF;
END;
$$;
DO $$
BEGIN
  IF (SELECT admin_count FROM sloi_internal.admin_guard WHERE singleton) <> 1 THEN
    RAISE EXCEPTION 'Отказ последнему admin изменил счётчик';
  END IF;
END;
$$;

-- Руководитель видит свою команду, но не чужой проект; менять manager_id
-- напрямую и удалять проект он не может.
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000002', true);
DO $$
DECLARE changed integer;
        denied boolean := false;
BEGIN
  IF (SELECT count(*) FROM public.projects) <> 1 THEN RAISE EXCEPTION 'M1 видит чужой проект'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = 'f2000000-0000-0000-0000-000000000005') THEN
    RAISE EXCEPTION 'M1 не видит участника своего проекта';
  END IF;
  UPDATE public.projects SET name = 'Manager can edit own project'
  WHERE id = 'f3000000-0000-0000-0000-000000000001';
  UPDATE public.projects SET name = 'Unauthorized change'
  WHERE id = 'f3000000-0000-0000-0000-000000000002';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN RAISE EXCEPTION 'M1 изменил чужой проект'; END IF;
  DELETE FROM public.projects WHERE id = 'f3000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN RAISE EXCEPTION 'M1 удалил проект'; END IF;
  BEGIN
    UPDATE public.projects SET manager_id = 'f2000000-0000-0000-0000-000000000003'
    WHERE id = 'f3000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'M1 изменил manager_id'; END IF;
  denied := false;
  BEGIN
    UPDATE public.tasks SET status = 'review'
    WHERE id = 'f4000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'M1 сменил status прямым UPDATE'; END IF;
  denied := false;
  BEGIN
    PERFORM public.admin_manager_set_task_status('f4000000-0000-0000-0000-000000000003', 'done');
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'M1 сменил status задачи проекта M2'; END IF;
  PERFORM public.admin_manager_set_task_status('f4000000-0000-0000-0000-000000000001', 'review');
  IF (SELECT status FROM public.tasks WHERE id = 'f4000000-0000-0000-0000-000000000001') <> 'review'::public.task_status THEN
    RAISE EXCEPTION 'M1 не смог сменить status через RPC';
  END IF;
  UPDATE public.tasks SET title = 'Manager edit is allowed'
  WHERE id = 'f4000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 1 THEN RAISE EXCEPTION 'M1 не смог редактировать задачу'; END IF;
  denied := false;
  BEGIN
    PERFORM public.admin_set_user_role('f2000000-0000-0000-0000-000000000005', 'admin');
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'M1 изменил роль'; END IF;
END;
$$;
RESET ROLE;

-- Администратор подтверждает, что отказ M1 оставил задачу проекта M2 без изменений.
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000001', true);
DO $$
BEGIN
  IF (SELECT status FROM public.tasks WHERE id = 'f4000000-0000-0000-0000-000000000003') <> 'review'::public.task_status THEN
    RAISE EXCEPTION 'Попытка M1 изменила статус задачи проекта M2';
  END IF;
END;
$$;
RESET ROLE;

-- Второй руководитель не может читать/изменять проект M1.
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000003', true);
DO $$
DECLARE changed integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = 'f3000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'M2 прочитал проект M1';
  END IF;
  UPDATE public.projects SET name = 'Unauthorized change'
  WHERE id = 'f3000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN RAISE EXCEPTION 'M2 изменил проект M1'; END IF;
END;
$$;
RESET ROLE;

-- E1 видит участников доступного проекта, обновляет свою задачу только через
-- RPC, не редактирует поля и не меняет чужую назначенную задачу.
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000004', true);
DO $$
DECLARE changed integer;
        denied boolean := false;
BEGIN
  IF (SELECT count(*) FROM public.projects) <> 1 THEN RAISE EXCEPTION 'E1 видит не тот набор проектов'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = 'f2000000-0000-0000-0000-000000000005') THEN
    RAISE EXCEPTION 'E1 не видит коллегу своего проекта';
  END IF;
  PERFORM public.change_my_task_status('f4000000-0000-0000-0000-000000000001', 'in_progress');
  IF (SELECT status FROM public.tasks WHERE id = 'f4000000-0000-0000-0000-000000000001') <> 'in_progress'::public.task_status THEN
    RAISE EXCEPTION 'RPC не сменила статус назначенной задачи';
  END IF;
  denied := false;
  BEGIN
    UPDATE public.tasks SET status = 'review'
    WHERE id = 'f4000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Сотрудник сменил status прямым UPDATE'; END IF;
  denied := false;
  BEGIN
    PERFORM public.admin_manager_set_task_status('f4000000-0000-0000-0000-000000000001', 'review');
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Сотрудник вызвал admin_manager_set_task_status'; END IF;
  denied := false;
  changed := 0;
  BEGIN
    UPDATE public.tasks
    SET title = 'Unauthorized title',
        description = 'Unauthorized description',
        priority = 'high',
        assignee_id = 'f2000000-0000-0000-0000-000000000005',
        due_date = DATE '2026-01-02'
    WHERE id = 'f4000000-0000-0000-0000-000000000001';
    GET DIAGNOSTICS changed = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied AND changed <> 0 THEN
    RAISE EXCEPTION 'Сотрудник изменил поля title/description/priority/assignee_id/due_date';
  END IF;
  denied := false;
  BEGIN
    UPDATE public.tasks SET project_id = 'f3000000-0000-0000-0000-000000000002'
    WHERE id = 'f4000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Сотрудник изменил project_id'; END IF;
  denied := false;
  BEGIN
    UPDATE public.tasks SET created_by = 'f2000000-0000-0000-0000-000000000005'
    WHERE id = 'f4000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Сотрудник изменил created_by'; END IF;
  denied := false;
  BEGIN
    UPDATE public.tasks SET status = 'done'
    WHERE id = 'f4000000-0000-0000-0000-000000000002';
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Сотрудник выполнил прямой UPDATE status для чужой задачи'; END IF;
  denied := false;
  BEGIN
    PERFORM public.change_my_task_status('f4000000-0000-0000-0000-000000000002', 'done');
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'RPC изменила чужую задачу'; END IF;
  denied := false;
  BEGIN
    UPDATE public.profiles SET role = 'admin'
    WHERE id = 'f2000000-0000-0000-0000-000000000004';
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Сотрудник изменил свою роль'; END IF;
  denied := false;
  BEGIN
    PERFORM public.admin_set_user_role('f2000000-0000-0000-0000-000000000004', 'admin');
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Сотрудник повысил собственную роль через RPC'; END IF;
END;
$$;
RESET ROLE;

-- E2 состоит в проекте 1, но не назначен на задачу E1: RPC отказывает.
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000005', true);
DO $$
DECLARE denied boolean := false;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tasks WHERE id = 'f4000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'Член проекта не видит задачу команды';
  END IF;
  BEGIN
    PERFORM public.change_my_task_status('f4000000-0000-0000-0000-000000000001', 'review');
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'E2 изменил чужую задачу через RPC'; END IF;
  PERFORM public.change_my_task_status('f4000000-0000-0000-0000-000000000002', 'review');
END;
$$;
RESET ROLE;

-- Пользователь вне команды не видит приватные данные и не может менять задачу.
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000006', true);
DO $$
DECLARE changed integer;
        denied boolean := false;
BEGIN
  IF EXISTS (SELECT 1 FROM public.projects) THEN RAISE EXCEPTION 'Посторонний видит проекты'; END IF;
  IF EXISTS (SELECT 1 FROM public.tasks) THEN RAISE EXCEPTION 'Посторонний видит задачи'; END IF;
  IF (SELECT count(*) FROM public.profiles) <> 1 THEN RAISE EXCEPTION 'Посторонний видит чужие профили'; END IF;
  BEGIN
    PERFORM public.change_my_task_status('f4000000-0000-0000-0000-000000000001', 'done');
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Посторонний сменил статус'; END IF;
  denied := false;
  BEGIN
    UPDATE public.tasks SET status = 'done'
    WHERE id = 'f4000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Посторонний выполнил прямой UPDATE status'; END IF;
END;
$$;
RESET ROLE;

-- Менеджер не назначит исполнителем пользователя вне проекта (server trigger).
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000002', true);
DO $$
DECLARE denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.tasks (project_id, title, assignee_id)
    VALUES ('f3000000-0000-0000-0000-000000000001', 'Invalid assignee', 'f2000000-0000-0000-0000-000000000006');
  EXCEPTION WHEN check_violation THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Задача назначена пользователю вне проекта'; END IF;
END;
$$;

-- При удалении участника его незакрытые назначения очищаются тем же сервером.
DELETE FROM public.project_members
WHERE project_id = 'f3000000-0000-0000-0000-000000000001'
  AND user_id = 'f2000000-0000-0000-0000-000000000004';
DO $$
BEGIN
  IF (SELECT assignee_id FROM public.tasks
      WHERE id = 'f4000000-0000-0000-0000-000000000001') IS NOT NULL THEN
    RAISE EXCEPTION 'Удаление участника оставило исполнителя вне команды';
  END IF;
END;
$$;
RESET ROLE;

-- Администратор — единственная роль, удаляющая проекты.
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000001', true);
DO $$
DECLARE
  changed integer;
  denied boolean := false;
BEGIN
  BEGIN
    PERFORM public.admin_set_user_role('f2000000-0000-0000-0000-000000000002', 'employee');
  EXCEPTION WHEN check_violation THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Менеджера понизили до переназначения его проекта'; END IF;
  IF (SELECT role FROM public.profiles WHERE id = 'f2000000-0000-0000-0000-000000000002') <> 'project_manager'::public.app_role THEN
    RAISE EXCEPTION 'Неудачная попытка понижения изменила роль';
  END IF;
  PERFORM public.admin_set_project_manager('f3000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000003');
  PERFORM public.admin_set_user_role('f2000000-0000-0000-0000-000000000002', 'employee');
  IF (SELECT role FROM public.profiles WHERE id = 'f2000000-0000-0000-0000-000000000002') <> 'employee'::public.app_role
     OR EXISTS (SELECT 1 FROM public.projects WHERE manager_id = 'f2000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'Понижение после переназначения не прошло корректно';
  END IF;

  DELETE FROM public.projects WHERE id = 'f3000000-0000-0000-0000-000000000002';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 1 THEN RAISE EXCEPTION 'Администратор не смог удалить проект'; END IF;
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = 'f3000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'После удаления проекта осталась запись проекта';
  END IF;
  IF EXISTS (SELECT 1 FROM public.project_members WHERE project_id = 'f3000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'После удаления проекта остались участники';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tasks WHERE project_id = 'f3000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'После удаления проекта остались задачи';
  END IF;
END;
$$;
RESET ROLE;

ROLLBACK;
-- При успехе SQL Editor не показал исключений; ROLLBACK удалил все test fixtures.
