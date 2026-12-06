-- Исправление для баз, в которых уже применены миграции 001 и 002.
-- При самостоятельном удалении участника проект существует, поэтому очищаем
-- назначения. При каскаде удаления проекта его строка уже удалена текущей
-- транзакцией: пропускаем UPDATE, иначе проверка FK tasks.project_id падает.
BEGIN;

CREATE OR REPLACE FUNCTION public.unassign_tasks_before_member_removal()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.projects AS p
    WHERE p.id = OLD.project_id
  ) THEN
    RETURN OLD;
  END IF;

  UPDATE public.tasks AS t
  SET assignee_id = NULL
  WHERE t.project_id = OLD.project_id
    AND t.assignee_id = OLD.user_id;

  RETURN OLD;
END;
$$;

ALTER FUNCTION public.unassign_tasks_before_member_removal() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.unassign_tasks_before_member_removal()
  FROM PUBLIC, anon, authenticated;

COMMIT;
