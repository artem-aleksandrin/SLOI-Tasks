-- SLOI Tasks, этап 2 / миграция 1 из 2.
-- Выполнять доверенно в Supabase SQL Editor (роль postgres), не из браузера.
BEGIN;

CREATE TYPE public.app_role AS ENUM ('admin', 'project_manager', 'employee');
CREATE TYPE public.task_status AS ENUM ('backlog', 'planned', 'in_progress', 'review', 'done');
CREATE TYPE public.task_priority AS ENUM ('low', 'medium', 'high');

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(full_name)) > 0),
  role public.app_role NOT NULL DEFAULT 'employee',
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE TABLE public.projects (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  name text NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(name)) > 0),
  description text,
  manager_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE TABLE public.project_members (
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(title)) > 0),
  description text,
  status public.task_status NOT NULL DEFAULT 'backlog',
  priority public.task_priority NOT NULL DEFAULT 'medium',
  assignee_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  due_date date,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX project_members_user_id_idx ON public.project_members (user_id);
CREATE INDEX tasks_project_status_idx ON public.tasks (project_id, status);
CREATE INDEX tasks_assignee_status_idx ON public.tasks (assignee_id, status);
CREATE INDEX tasks_due_date_idx ON public.tasks (due_date);

-- Приватная сериализующая строка для параллельных операций над ролями admin.
-- UPDATE одной строки с условием admin_count > 1 атомарно сериализует вызовы;
-- это не проверка COUNT(*) по snapshot таблицы profiles.
CREATE SCHEMA sloi_internal AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA sloi_internal FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE sloi_internal.admin_guard (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  admin_count integer NOT NULL CHECK (admin_count >= 0),
  guard_version bigint NOT NULL DEFAULT 0
);
ALTER TABLE sloi_internal.admin_guard OWNER TO postgres;
INSERT INTO sloi_internal.admin_guard (singleton, admin_count) VALUES (true, 0);
REVOKE ALL ON TABLE sloi_internal.admin_guard FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

-- Эти функции читают таблицы с владельцем postgres и обходят RLS только внутри
-- предиката. У них фиксированный пустой search_path и все объекты квалифицированы.
CREATE FUNCTION public.current_app_role()
RETURNS public.app_role
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT p.role
  FROM public.profiles AS p
  WHERE p.id = (SELECT auth.uid())
  LIMIT 1
$$;

CREATE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT COALESCE(public.current_app_role() = 'admin'::public.app_role, false)
$$;

CREATE FUNCTION public.manages_project(target_project_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects AS p
    WHERE p.id = target_project_id
      AND p.manager_id = (SELECT auth.uid())
  )
$$;

CREATE FUNCTION public.is_project_member(target_project_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.project_members AS pm
    WHERE pm.project_id = target_project_id
      AND pm.user_id = (SELECT auth.uid())
  )
$$;

CREATE FUNCTION public.can_read_project(target_project_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT public.is_admin()
      OR public.manages_project(target_project_id)
      OR public.is_project_member(target_project_id)
$$;

CREATE FUNCTION public.can_read_task(target_project_id uuid, target_assignee_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT public.is_admin()
      OR public.manages_project(target_project_id)
      OR public.is_project_member(target_project_id)
      OR target_assignee_id = (SELECT auth.uid())
$$;

CREATE FUNCTION public.can_read_profile(target_profile_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT public.is_admin()
      OR target_profile_id = (SELECT auth.uid())
      -- Участники одного проекта видят профили друг друга.
      OR EXISTS (
        SELECT 1
        FROM public.project_members AS viewer
        JOIN public.project_members AS teammate
          ON teammate.project_id = viewer.project_id
        WHERE viewer.user_id = (SELECT auth.uid())
          AND teammate.user_id = target_profile_id
      )
      -- Руководители видят участников управляемого проекта,
      -- даже если сами не добавлены в project_members.
      OR EXISTS (
        SELECT 1
        FROM public.project_members AS teammate
        JOIN public.projects AS p ON p.id = teammate.project_id
        WHERE p.manager_id = (SELECT auth.uid())
          AND teammate.user_id = target_profile_id
      )
      -- Участники видят назначенного руководителя своего проекта.
      OR EXISTS (
        SELECT 1
        FROM public.project_members AS viewer
        JOIN public.projects AS p ON p.id = viewer.project_id
        WHERE viewer.user_id = (SELECT auth.uid())
          AND p.manager_id = target_profile_id
      )
$$;

-- Создание профиля Auth всегда назначает employee; metadata.role игнорируется.
CREATE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, role)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
      'Пользователь'
    ),
    'employee'::public.app_role
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created_profile
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

CREATE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER projects_set_updated_at
BEFORE UPDATE ON public.projects
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER tasks_set_updated_at
BEFORE UPDATE ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Защита от понижения/удаления последнего администратора, включая каскад
-- удаления профиля при удалении Auth-пользователя доверенным процессом.
CREATE FUNCTION public.guard_last_admin_profile()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  changed_rows integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.role = 'admin'::public.app_role THEN
      UPDATE sloi_internal.admin_guard AS g
      SET admin_count = g.admin_count - 1
      WHERE g.singleton AND g.admin_count > 1;
      GET DIAGNOSTICS changed_rows = ROW_COUNT;
      IF changed_rows <> 1 THEN
        RAISE EXCEPTION 'Нельзя удалить последнего администратора'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN OLD;
  ELSIF TG_OP = 'INSERT' THEN
    IF NEW.role = 'admin'::public.app_role THEN
      UPDATE sloi_internal.admin_guard AS g
      SET admin_count = g.admin_count + 1
      WHERE g.singleton;
      GET DIAGNOSTICS changed_rows = ROW_COUNT;
      IF changed_rows <> 1 THEN
        RAISE EXCEPTION 'Не найдена внутренняя строка счётчика администраторов'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  ELSE
    IF OLD.role = 'project_manager'::public.app_role
       AND NEW.role IS DISTINCT FROM OLD.role THEN
      -- Изменяем общую строку до проверки, чтобы также сериализовать транзакции
      -- с более строгим уровнем изоляции и не читать устаревший manager_id.
      UPDATE sloi_internal.admin_guard AS g
      SET guard_version = g.guard_version + 1
      WHERE g.singleton;
      GET DIAGNOSTICS changed_rows = ROW_COUNT;
      IF changed_rows <> 1 THEN
        RAISE EXCEPTION 'Не найдена внутренняя строка сериализации'
          USING ERRCODE = 'check_violation';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.projects AS p WHERE p.manager_id = OLD.id
      ) THEN
        RAISE EXCEPTION 'Сначала переназначьте все проекты этого руководителя'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    IF OLD.role = 'admin'::public.app_role
       AND NEW.role IS DISTINCT FROM OLD.role THEN
      UPDATE sloi_internal.admin_guard AS g
      SET admin_count = g.admin_count - 1
      WHERE g.singleton AND g.admin_count > 1;
      GET DIAGNOSTICS changed_rows = ROW_COUNT;
      IF changed_rows <> 1 THEN
        RAISE EXCEPTION 'Нельзя понизить последнего администратора'
          USING ERRCODE = 'check_violation';
      END IF;
    ELSIF OLD.role IS DISTINCT FROM 'admin'::public.app_role
       AND NEW.role = 'admin'::public.app_role THEN
      UPDATE sloi_internal.admin_guard AS g
      SET admin_count = g.admin_count + 1
      WHERE g.singleton;
      GET DIAGNOSTICS changed_rows = ROW_COUNT;
      IF changed_rows <> 1 THEN
        RAISE EXCEPTION 'Не найдена внутренняя строка счётчика администраторов'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
END;
$$;

CREATE TRIGGER profiles_track_admin_insert
AFTER INSERT ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_last_admin_profile();

CREATE TRIGGER profiles_guard_last_admin_update
BEFORE UPDATE OF role ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_last_admin_profile();

CREATE TRIGGER profiles_guard_last_admin_delete
BEFORE DELETE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_last_admin_profile();

CREATE FUNCTION public.validate_project_manager()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  lock_rows integer;
BEGIN
  -- Не допускаем параллельного назначения проекта пользователю, роль которого понижается.
  UPDATE sloi_internal.admin_guard AS g
  SET guard_version = g.guard_version + 1
  WHERE g.singleton;
  GET DIAGNOSTICS lock_rows = ROW_COUNT;
  IF lock_rows <> 1 THEN
    RAISE EXCEPTION 'Не найдена внутренняя строка сериализации'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = NEW.manager_id
      AND p.role = 'project_manager'::public.app_role
  ) THEN
    RAISE EXCEPTION 'Руководитель проекта должен иметь роль project_manager'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER projects_validate_manager
BEFORE INSERT OR UPDATE OF manager_id ON public.projects
FOR EACH ROW EXECUTE FUNCTION public.validate_project_manager();

-- Исполнитель обязан быть явным участником проекта. Нахождения в профиле
-- или одной роли руководителя недостаточно.
CREATE FUNCTION public.validate_task_assignee_membership()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.assignee_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.project_members AS pm
    WHERE pm.project_id = NEW.project_id
      AND pm.user_id = NEW.assignee_id
  ) THEN
    RAISE EXCEPTION 'Исполнитель должен быть участником проекта'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER tasks_validate_assignee_membership
BEFORE INSERT OR UPDATE OF project_id, assignee_id ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.validate_task_assignee_membership();

-- При удалении участника сначала снимаем его назначения, чтобы база не
-- оставила assignee_id, который больше не состоит в проекте.
CREATE FUNCTION public.unassign_tasks_before_member_removal()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE public.tasks AS t
  SET assignee_id = NULL
  WHERE t.project_id = OLD.project_id
    AND t.assignee_id = OLD.user_id;
  RETURN OLD;
END;
$$;

CREATE TRIGGER project_members_unassign_tasks
BEFORE DELETE ON public.project_members
FOR EACH ROW EXECUTE FUNCTION public.unassign_tasks_before_member_removal();

-- created_by и project_id неизменяемы через API; employee может менять
-- только status. Проверка выполняется и для прямого UPDATE, и для RPC.
CREATE FUNCTION public.guard_task_update_fields()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'project_id и created_by задачи неизменяемы'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF public.current_app_role() = 'employee'::public.app_role
     AND (
       NEW.title IS DISTINCT FROM OLD.title
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.priority IS DISTINCT FROM OLD.priority
       OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
       OR NEW.due_date IS DISTINCT FROM OLD.due_date
     ) THEN
    RAISE EXCEPTION 'Сотрудник может менять только статус назначенной задачи'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER tasks_guard_update_fields
BEFORE UPDATE ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.guard_task_update_fields();

-- SECURITY DEFINER должен быть владельцем postgres, который обходит RLS.
ALTER FUNCTION public.current_app_role() OWNER TO postgres;
ALTER FUNCTION public.is_admin() OWNER TO postgres;
ALTER FUNCTION public.manages_project(uuid) OWNER TO postgres;
ALTER FUNCTION public.is_project_member(uuid) OWNER TO postgres;
ALTER FUNCTION public.can_read_project(uuid) OWNER TO postgres;
ALTER FUNCTION public.can_read_task(uuid, uuid) OWNER TO postgres;
ALTER FUNCTION public.can_read_profile(uuid) OWNER TO postgres;
ALTER FUNCTION public.handle_new_auth_user() OWNER TO postgres;
ALTER FUNCTION public.guard_last_admin_profile() OWNER TO postgres;
ALTER FUNCTION public.validate_project_manager() OWNER TO postgres;
ALTER FUNCTION public.validate_task_assignee_membership() OWNER TO postgres;
ALTER FUNCTION public.unassign_tasks_before_member_removal() OWNER TO postgres;
ALTER FUNCTION public.guard_task_update_fields() OWNER TO postgres;

REVOKE ALL ON FUNCTION public.current_app_role() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.manages_project(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_project_member(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_read_project(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_read_task(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_read_profile(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_last_admin_profile() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_project_manager() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_task_assignee_membership() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.unassign_tasks_before_member_removal() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_task_update_fields() FROM PUBLIC, anon, authenticated;

COMMIT;
