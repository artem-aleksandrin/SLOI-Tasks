-- Разрешает создавать проект до назначения руководителя.
-- Внешний ключ projects.manager_id -> profiles.id сохраняется.
BEGIN;

ALTER TABLE public.projects
  ALTER COLUMN manager_id DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.validate_project_manager()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  lock_rows integer;
BEGIN
  -- Сохраняем сериализацию изменений manager_id и роли руководителя.
  UPDATE sloi_internal.admin_guard AS g
  SET guard_version = g.guard_version + 1
  WHERE g.singleton;
  GET DIAGNOSTICS lock_rows = ROW_COUNT;
  IF lock_rows <> 1 THEN
    RAISE EXCEPTION 'Не найдена внутренняя строка сериализации'
      USING ERRCODE = 'check_violation';
  END IF;

  -- NULL означает, что руководитель пока не назначен.
  IF NEW.manager_id IS NOT NULL AND NOT EXISTS (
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

ALTER FUNCTION public.validate_project_manager() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.validate_project_manager()
  FROM PUBLIC, anon, authenticated;

COMMIT;
