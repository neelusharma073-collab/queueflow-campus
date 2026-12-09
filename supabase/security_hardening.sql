-- ============================================================================
-- QueueFlow — Security Hardening Migration (Idempotent)
-- Run this in Supabase SQL Editor to apply all RLS & privilege fixes.
-- ============================================================================

-- 1. Create sanitized public_board_tokens projection (no user_id / served_by / PII)
CREATE TABLE IF NOT EXISTS public.public_board_tokens (
  id uuid PRIMARY KEY REFERENCES public.tokens(id) ON DELETE CASCADE,
  queue_id uuid NOT NULL REFERENCES public.queues(id) ON DELETE CASCADE,
  day date NOT NULL,
  sequence integer NOT NULL,
  status text NOT NULL,
  counter_number integer,
  issued_at timestamptz NOT NULL,
  called_at timestamptz,
  served_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_public_board_tokens_day_queue
  ON public.public_board_tokens (day, queue_id, sequence);

-- Backfill existing tokens into public_board_tokens
INSERT INTO public.public_board_tokens (
  id, queue_id, day, sequence, status, counter_number, issued_at, called_at, served_at
)
SELECT id, queue_id, day, sequence, status, counter_number, issued_at, called_at, served_at
FROM public.tokens
ON CONFLICT (id) DO UPDATE
SET
  queue_id = EXCLUDED.queue_id,
  day = EXCLUDED.day,
  sequence = EXCLUDED.sequence,
  status = EXCLUDED.status,
  counter_number = EXCLUDED.counter_number,
  issued_at = EXCLUDED.issued_at,
  called_at = EXCLUDED.called_at,
  served_at = EXCLUDED.served_at;

-- Sync trigger
CREATE OR REPLACE FUNCTION public.sync_public_board_tokens()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.public_board_tokens WHERE id = OLD.id;
    RETURN OLD;
  END IF;

  INSERT INTO public.public_board_tokens (
    id, queue_id, day, sequence, status, counter_number, issued_at, called_at, served_at
  )
  VALUES (
    NEW.id, NEW.queue_id, NEW.day, NEW.sequence, NEW.status, NEW.counter_number, NEW.issued_at, NEW.called_at, NEW.served_at
  )
  ON CONFLICT (id) DO UPDATE
  SET
    queue_id = EXCLUDED.queue_id,
    day = EXCLUDED.day,
    sequence = EXCLUDED.sequence,
    status = EXCLUDED.status,
    counter_number = EXCLUDED.counter_number,
    issued_at = EXCLUDED.issued_at,
    called_at = EXCLUDED.called_at,
    served_at = EXCLUDED.served_at;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_public_board_tokens ON public.tokens;
CREATE TRIGGER trg_sync_public_board_tokens
  AFTER INSERT OR UPDATE OR DELETE ON public.tokens
  FOR EACH ROW EXECUTE FUNCTION public.sync_public_board_tokens();

-- 2. Fix role self-escalation trigger (MUST NOT be SECURITY DEFINER!)
CREATE OR REPLACE FUNCTION public.prevent_role_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Forbidden: only administrators can change user roles.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Ensure staff_assignments can only reference staff/admin profiles
CREATE OR REPLACE FUNCTION public.validate_staff_assignment_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  SELECT role INTO v_role FROM public.profiles WHERE id = NEW.staff_id;
  IF v_role NOT IN ('staff', 'admin') THEN
    RAISE EXCEPTION 'Assigned user must have role staff or admin.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_staff_assignment_role ON public.staff_assignments;
CREATE TRIGGER trg_validate_staff_assignment_role
  BEFORE INSERT OR UPDATE ON public.staff_assignments
  FOR EACH ROW EXECUTE FUNCTION public.validate_staff_assignment_role();

-- 4. Lock down table & column privileges
REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.queues FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.tokens FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.public_board_tokens FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.staff_assignments FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.queues TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.queues TO authenticated;

GRANT SELECT ON public.public_board_tokens TO anon, authenticated;
GRANT SELECT ON public.tokens TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_assignments TO authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, university_id) ON public.profiles TO authenticated;

-- 5. Hardened RLS Policies
ALTER TABLE public.public_board_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_policy" ON public.profiles;
CREATE POLICY "profiles_select_policy"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.is_admin()
    OR (
      public.current_user_role() = 'staff'
      AND EXISTS (
        SELECT 1
        FROM public.tokens t
        JOIN public.staff_assignments sa ON sa.queue_id = t.queue_id
        WHERE t.user_id = profiles.id
          AND sa.staff_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "profiles_update_own_policy" ON public.profiles;
CREATE POLICY "profiles_update_own_policy"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (
    public.is_admin()
    OR (id = auth.uid() AND role = public.current_user_role())
  );

DROP POLICY IF EXISTS "tokens_select_public" ON public.tokens;
DROP POLICY IF EXISTS "tokens_select_policy" ON public.tokens;
CREATE POLICY "tokens_select_policy"
  ON public.tokens FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_staff_for_queue(queue_id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "public_board_tokens_select" ON public.public_board_tokens;
CREATE POLICY "public_board_tokens_select"
  ON public.public_board_tokens FOR SELECT
  TO anon, authenticated
  USING (day >= CURRENT_DATE - INTERVAL '1 day');

DROP POLICY IF EXISTS "staff_assignments_select" ON public.staff_assignments;
CREATE POLICY "staff_assignments_select"
  ON public.staff_assignments FOR SELECT
  TO authenticated
  USING (
    staff_id = auth.uid()
    OR public.is_admin()
  );

-- 6. Prevent staff from closing/skipping another counter's active token
CREATE OR REPLACE FUNCTION public.update_token_status_staff(p_token_id uuid, p_new_status text)
RETURNS public.tokens
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_token public.tokens;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_new_status NOT IN ('serving', 'served', 'skipped') THEN
    RAISE EXCEPTION 'Invalid status transition target: %.', p_new_status USING ERRCODE = '22023';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_user_id;
  IF v_role NOT IN ('staff', 'admin') THEN
    RAISE EXCEPTION 'Forbidden: only counter staff or administrators can update token status.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_token
  FROM public.tokens
  WHERE id = p_token_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Token not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_staff_for_queue(v_token.queue_id) THEN
    RAISE EXCEPTION 'Forbidden: you are not assigned to this token''s queue.' USING ERRCODE = '42501';
  END IF;

  IF v_role <> 'admin' AND v_token.served_by IS NOT NULL AND v_token.served_by <> v_user_id THEN
    RAISE EXCEPTION 'Forbidden: this token is assigned to another counter staff member.' USING ERRCODE = '42501';
  END IF;

  IF p_new_status = 'serving' AND v_token.status <> 'called' THEN
    RAISE EXCEPTION 'Only a called token can transition to serving.' USING ERRCODE = 'P0001';
  END IF;

  IF p_new_status IN ('served', 'skipped') AND v_token.status NOT IN ('called', 'serving') THEN
    RAISE EXCEPTION 'Only a called or serving token can be marked as %.', p_new_status USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.tokens
  SET
    status = p_new_status,
    served_by = COALESCE(served_by, v_user_id),
    served_at = CASE WHEN p_new_status = 'served' THEN now() ELSE served_at END
  WHERE id = p_token_id
  RETURNING * INTO v_token;

  RETURN v_token;
END;
$$;

-- 7. Revoke helper RPCs from anon/PUBLIC
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.is_staff_for_queue(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff_for_queue(uuid) TO authenticated;

-- 8. Enable Realtime on public_board_tokens
ALTER TABLE public.public_board_tokens REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'public_board_tokens'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.public_board_tokens;
  END IF;
END $$;
