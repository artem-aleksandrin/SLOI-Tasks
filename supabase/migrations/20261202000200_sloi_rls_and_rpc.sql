-- SLOI Tasks, этап 2 / миграция 2 из 2.
BEGIN;

REVOKE ALL ON TABLE public.profiles, public.projects, public.project_members, public.tasks
  FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (role) ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (manager_id) ON TABLE public.projects FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (status, project_id, created_by) ON TABLE public.tasks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.profiles, public.projects, public.project_members, public.tasks
  TO service_role;
GRANT USAGE ON TYPE public.app_role, public.task_status, public.task_priority
  TO authenticated, service_role;

-- Только нужные клиенту операции. Изменение ролей и назначение руководителя
-- делаются отдельными проверяемыми admin RPC ниже.
GRANT SELECT ON TABLE public.profiles, public.projects, public.project_members, public.tasks
  TO authenticated;
GRANT UPDATE (full_name) ON TABLE public.profiles TO authenticated;
GRANT INSERT (id, name, description, manager_id), UPDATE (name, description), DELETE
  ON TABLE public.projects TO authenticated;
GRANT INSERT (project_id, user_id), DELETE
  ON TABLE public.project_members TO authenticated;
GRANT INSERT (project_id, title, description, status, priority, assignee_id, due_date),
      UPDATE (title, description, priority, assignee_id, due_date), DELETE
  ON TABLE public.tasks TO authenticated;

CREATE POLICY profiles_select_allowed
  ON public.profiles FOR SELECT TO authenticated
  USING (public.can_read_profile(id));
CREATE POLICY profiles_update_own_name
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) OR public.is_admin())
  WITH CHECK (id = (SELECT auth.uid()) OR public.is_admin());

CREATE POLICY projects_select_allowed
  ON public.projects FOR SELECT TO authenticated
  USING (public.can_read_project(id));
CREATE POLICY projects_insert_admin
  ON public.projects FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());
CREATE POLICY projects_update_admin_or_manager
  ON public.projects FOR UPDATE TO authenticated
  USING (public.is_admin() OR public.manages_project(id))
  WITH CHECK (public.is_admin() OR public.manages_project(id));
CREATE POLICY projects_delete_admin_only
  ON public.projects FOR DELETE TO authenticated
  USING (public.is_admin());

CREATE POLICY project_members_select_allowed
  ON public.project_members FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR public.manages_project(project_id)
    OR public.is_project_member(project_id)
  );
CREATE POLICY project_members_insert_admin_or_manager
  ON public.project_members FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR public.manages_project(project_id));
CREATE POLICY project_members_delete_admin_or_manager
  ON public.project_members FOR DELETE TO authenticated
  USING (public.is_admin() OR public.manages_project(project_id));

CREATE POLICY tasks_select_allowed
  ON public.tasks FOR SELECT TO authenticated
  USING (public.can_read_task(project_id, assignee_id));
CREATE POLICY tasks_insert_admin_or_manager
  ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR public.manages_project(project_id));
CREATE POLICY tasks_update_admin_or_manager
  ON public.tasks FOR UPDATE TO authenticated
  USING (public.is_admin() OR public.manages_project(project_id))
  WITH CHECK (public.is_admin() OR public.manages_project(project_id));
CREATE POLICY tasks_delete_admin_or_manager
  ON public.tasks FOR DELETE TO authenticated
  USING (public.is_admin() OR public.manages_project(project_id));

-- Предикаты и RPC доступны аутентифицированным пользователям; anon не получает
-- ни table grants, ни EXECUTE. SECURITY DEFINER функции имеют владельца postgres.
GRANT EXECUTE ON FUNCTION public.current_app_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.manages_project(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_project_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_project(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_task(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_profile(uuid) TO authenticated;

CREATE FUNCTION public.change_my_task_status(task_id uuid, new_status public.task_status)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  caller_id uuid := auth.uid();
  changed_rows integer;
BEGIN
  IF caller_id IS NULL
     OR public.current_app_role() IS DISTINCT FROM 'employee'::public.app_role THEN
    RAISE EXCEPTION 'Недостаточно прав для смены статуса'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE public.tasks AS t
  SET status = new_status
  WHERE t.id = task_id
    AND t.assignee_id = caller_id;

  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> 1 THEN
    RAISE EXCEPTION 'Задача не назначена текущему сотруднику или не существует'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
END;
$$;

-- У authenticated отозван прямой UPDATE(status) для всех app-ролей. Менеджер
-- и администратор меняют статус через эту узкую RPC, остальные поля задач
-- редактируют через прямой UPDATE под RLS и column grants.
CREATE FUNCTION public.admin_manager_set_task_status(task_id uuid, new_status public.task_status)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  caller_id uuid := auth.uid();
  changed_rows integer;
BEGIN
  IF caller_id IS NULL
     OR (public.current_app_role() IS DISTINCT FROM 'admin'::public.app_role
         AND public.current_app_role() IS DISTINCT FROM 'project_manager'::public.app_role) THEN
    RAISE EXCEPTION 'Недостаточно прав для смены статуса задачи'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE public.tasks AS t
  SET status = new_status
  WHERE t.id = task_id
    AND (public.is_admin() OR public.manages_project(t.project_id));

  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> 1 THEN
    RAISE EXCEPTION 'Задача не относится к доступному проекту или не существует'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
END;
$$;

CREATE FUNCTION public.admin_set_user_role(target_user_id uuid, new_role public.app_role)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  changed_rows integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Только администратор может менять роли'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE public.profiles AS p
  SET role = new_role
  WHERE p.id = target_user_id;
  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> 1 THEN
    RAISE EXCEPTION 'Профиль пользователя не найден'
      USING ERRCODE = 'no_data_found';
  END IF;
END;
$$;

CREATE FUNCTION public.admin_set_project_manager(target_project_id uuid, new_manager_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  changed_rows integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Только администратор может назначать руководителя проекта'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE public.projects AS p
  SET manager_id = new_manager_id
  WHERE p.id = target_project_id;
  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> 1 THEN
    RAISE EXCEPTION 'Проект не найден'
      USING ERRCODE = 'no_data_found';
  END IF;
END;
$$;

ALTER FUNCTION public.change_my_task_status(uuid, public.task_status) OWNER TO postgres;
ALTER FUNCTION public.admin_manager_set_task_status(uuid, public.task_status) OWNER TO postgres;
ALTER FUNCTION public.admin_set_user_role(uuid, public.app_role) OWNER TO postgres;
ALTER FUNCTION public.admin_set_project_manager(uuid, uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.change_my_task_status(uuid, public.task_status) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_manager_set_task_status(uuid, public.task_status) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_set_user_role(uuid, public.app_role) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_set_project_manager(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_my_task_status(uuid, public.task_status) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_manager_set_task_status(uuid, public.task_status) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_project_manager(uuid, uuid) TO authenticated;

COMMIT;
