-- ============================================================================
-- QueueFlow — Digital Queue Management System
-- Hardened PostgreSQL Schema, Indexes, RLS Policies, Triggers, and RPCs
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------

-- User profiles & roles (linked 1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  university_id text,
  role text NOT NULL DEFAULT 'visitor' CHECK (role IN ('visitor', 'staff', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- University department queues
CREATE TABLE IF NOT EXISTS public.queues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL,
  description text NOT NULL DEFAULT '',
  avg_service_minutes integer NOT NULL DEFAULT 5 CHECK (avg_service_minutes > 0 AND avg_service_minutes <= 120),
  day date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT queues_name_day_unique UNIQUE (name, day),
  CONSTRAINT queues_code_day_unique UNIQUE (code, day)
);

-- Queue tokens (sensitive user_id / served_by protected by strict RLS)
CREATE TABLE IF NOT EXISTS public.tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id uuid NOT NULL REFERENCES public.queues(id) ON DELETE CASCADE,
  day date NOT NULL DEFAULT CURRENT_DATE,
  sequence integer NOT NULL CHECK (sequence > 0),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'called', 'serving', 'served', 'cancelled', 'skipped')),
  counter_number integer,
  served_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  called_at timestamptz,
  served_at timestamptz,
  CONSTRAINT tokens_queue_day_sequence_unique UNIQUE (queue_id, day, sequence)
);

-- Sanitized public display projection (contains ZERO user_id / served_by / PII)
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

-- Staff counter assignments
CREATE TABLE IF NOT EXISTS public.staff_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id uuid NOT NULL REFERENCES public.queues(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  counter_number integer NOT NULL CHECK (counter_number > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_assignments_queue_staff_unique UNIQUE (queue_id, staff_id),
  CONSTRAINT staff_assignments_queue_counter_unique UNIQUE (queue_id, counter_number)
);

-- ----------------------------------------------------------------------------
-- 2. INDEXES
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_queues_day_status
  ON public.queues (day, status);

CREATE INDEX IF NOT EXISTS idx_tokens_queue_day_status_seq
  ON public.tokens (queue_id, day, status, sequence);

CREATE INDEX IF NOT EXISTS idx_tokens_user_day_issued
  ON public.tokens (user_id, day, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_tokens_called_at
  ON public.tokens (day, called_at DESC)
  WHERE called_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_public_board_tokens_day_queue
  ON public.public_board_tokens (day, queue_id, sequence);

CREATE INDEX IF NOT EXISTS idx_staff_assignments_staff
  ON public.staff_assignments (staff_id);

CREATE INDEX IF NOT EXISTS idx_staff_assignments_queue
  ON public.staff_assignments (queue_id);

-- ----------------------------------------------------------------------------
-- 3. HELPER FUNCTIONS & TRIGGERS
-- ----------------------------------------------------------------------------

-- Auto-create profile when a new auth user signs up.
-- Always assigns role = 'visitor' so clients cannot self-escalate privileges.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, university_id, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''), split_part(COALESCE(NEW.email, 'User'), '@', 1)),
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'university_id'), ''),
    'visitor'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Role helper functions (SECURITY DEFINER to avoid recursive RLS checks)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT role = 'admin' FROM public.profiles WHERE id = auth.uid()), false);
$$;

CREATE OR REPLACE FUNCTION public.is_staff_for_queue(p_queue_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.staff_assignments sa
      JOIN public.profiles p ON p.id = sa.staff_id
      WHERE sa.queue_id = p_queue_id
        AND sa.staff_id = auth.uid()
        AND p.role = 'staff'
    );
$$;

-- Prevent non-admins from changing a profile's role via direct table UPDATE.
-- IMPORTANT: Must NOT be SECURITY DEFINER, otherwise current_user becomes 'postgres'!
-- Checking auth.uid() IS NOT NULL ensures direct PostgREST callers are checked,
-- while SQL Editor / admin RPCs (using admin_update_user_role or postgres session) work.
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

DROP TRIGGER IF EXISTS trg_prevent_role_self_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_role_self_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_role_self_escalation();

-- Keep public_board_tokens strictly synchronized with tokens (without user_id / served_by)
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

-- Ensure staff_assignments can only reference users with role 'staff' or 'admin'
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

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) & LEAST-PRIVILEGE GRANTS
-- ----------------------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Revoke broad defaults first
REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.queues FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.tokens FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.public_board_tokens FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.staff_assignments FROM PUBLIC, anon, authenticated;

-- Least-privilege table grants
GRANT SELECT ON public.queues TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.queues TO authenticated;

GRANT SELECT ON public.public_board_tokens TO anon, authenticated;

GRANT SELECT ON public.tokens TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_assignments TO authenticated;

GRANT SELECT ON public.profiles TO authenticated;
-- Column-level UPDATE grant: authenticated users can only update profile metadata directly, never role
GRANT UPDATE (full_name, university_id) ON public.profiles TO authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_board_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_assignments ENABLE ROW LEVEL SECURITY;

-- PROFILES policies
-- Visitors see ONLY their own profile.
-- Staff see ONLY their own profile + visitors who hold a token in the staff member's assigned queues.
-- Admins see all profiles.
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

-- QUEUES policies
DROP POLICY IF EXISTS "queues_select_public" ON public.queues;
CREATE POLICY "queues_select_public"
  ON public.queues FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "queues_admin_insert" ON public.queues;
CREATE POLICY "queues_admin_insert"
  ON public.queues FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "queues_admin_update" ON public.queues;
CREATE POLICY "queues_admin_update"
  ON public.queues FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "queues_admin_delete" ON public.queues;
CREATE POLICY "queues_admin_delete"
  ON public.queues FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- TOKENS policies
-- Visitors can ONLY read their own tokens.
-- Staff can ONLY read tokens in queues assigned to them.
-- Admins can read all tokens.
-- All mutations MUST go through SECURITY DEFINER RPC functions.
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

-- PUBLIC BOARD TOKENS policies (sanitized projection, zero PII)
DROP POLICY IF EXISTS "public_board_tokens_select" ON public.public_board_tokens;
CREATE POLICY "public_board_tokens_select"
  ON public.public_board_tokens FOR SELECT
  TO anon, authenticated
  USING (day >= CURRENT_DATE - INTERVAL '1 day');

-- STAFF ASSIGNMENTS policies
-- Only the assigned staff member or an admin can view staff assignments.
DROP POLICY IF EXISTS "staff_assignments_select" ON public.staff_assignments;
CREATE POLICY "staff_assignments_select"
  ON public.staff_assignments FOR SELECT
  TO authenticated
  USING (
    staff_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "staff_assignments_admin_insert" ON public.staff_assignments;
CREATE POLICY "staff_assignments_admin_insert"
  ON public.staff_assignments FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "staff_assignments_admin_update" ON public.staff_assignments;
CREATE POLICY "staff_assignments_admin_update"
  ON public.staff_assignments FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "staff_assignments_admin_delete" ON public.staff_assignments;
CREATE POLICY "staff_assignments_admin_delete"
  ON public.staff_assignments FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- 5. ATOMIC TRANSACTIONAL RPC FUNCTIONS
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.issue_token(p_queue_id uuid)
RETURNS public.tokens
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_queue public.queues;
  v_existing public.tokens;
  v_next_seq integer;
  v_new_token public.tokens;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to join a queue.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_queue
  FROM public.queues
  WHERE id = p_queue_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Queue not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_queue.status <> 'active' THEN
    RAISE EXCEPTION 'This queue is currently % and not accepting new tokens.', v_queue.status USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_existing
  FROM public.tokens
  WHERE queue_id = p_queue_id
    AND day = v_queue.day
    AND user_id = v_user_id
    AND status IN ('waiting', 'called', 'serving')
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'You already have an active token (#%) in this queue.', v_existing.sequence USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(MAX(sequence), 0) + 1
  INTO v_next_seq
  FROM public.tokens
  WHERE queue_id = p_queue_id
    AND day = v_queue.day;

  INSERT INTO public.tokens (queue_id, day, sequence, user_id, status)
  VALUES (p_queue_id, v_queue.day, v_next_seq, v_user_id, 'waiting')
  RETURNING * INTO v_new_token;

  RETURN v_new_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_my_token(p_token_id uuid)
RETURNS public.tokens
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_token public.tokens;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_token
  FROM public.tokens
  WHERE id = p_token_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Token not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_token.user_id <> v_user_id THEN
    RAISE EXCEPTION 'Unauthorized: you can only cancel your own token.' USING ERRCODE = '42501';
  END IF;

  IF v_token.status <> 'waiting' THEN
    RAISE EXCEPTION 'Only waiting tokens can be cancelled (current status: %).', v_token.status USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.tokens
  SET status = 'cancelled'
  WHERE id = p_token_id
  RETURNING * INTO v_token;

  RETURN v_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.call_next_token(p_queue_id uuid)
RETURNS public.tokens
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_queue public.queues;
  v_counter integer;
  v_active_token public.tokens;
  v_next_token public.tokens;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_user_id;

  IF v_role NOT IN ('staff', 'admin') THEN
    RAISE EXCEPTION 'Forbidden: only assigned counter staff or administrators can call visitors.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_queue FROM public.queues WHERE id = p_queue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Queue not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_queue.status = 'inactive' THEN
    RAISE EXCEPTION 'Cannot call visitors on an inactive queue.' USING ERRCODE = 'P0001';
  END IF;

  SELECT counter_number INTO v_counter
  FROM public.staff_assignments
  WHERE queue_id = p_queue_id AND staff_id = v_user_id;

  IF v_counter IS NULL THEN
    IF v_role = 'admin' THEN
      v_counter := 1;
    ELSE
      RAISE EXCEPTION 'Forbidden: you are not assigned to this queue.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_active_token
  FROM public.tokens
  WHERE queue_id = p_queue_id
    AND day = v_queue.day
    AND status IN ('called', 'serving')
    AND (served_by = v_user_id OR counter_number = v_counter)
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Finish or skip current token (#%) at Counter % before calling the next visitor.', v_active_token.sequence, v_counter USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_next_token
  FROM public.tokens
  WHERE queue_id = p_queue_id
    AND day = v_queue.day
    AND status = 'waiting'
  ORDER BY sequence ASC, issued_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No waiting visitors remaining in this queue.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.tokens
  SET
    status = 'called',
    counter_number = v_counter,
    served_by = v_user_id,
    called_at = now()
  WHERE id = v_next_token.id
  RETURNING * INTO v_next_token;

  RETURN v_next_token;
END;
$$;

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

  -- Prevent one staff member from closing/skipping another staff counter's active token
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

-- 5.5 Staff recalls a skipped token back to waiting or directly to called
CREATE OR REPLACE FUNCTION public.recall_skipped_token(
  p_token_id uuid,
  p_action text DEFAULT 'waiting'
)
RETURNS public.tokens
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_token public.tokens;
  v_queue public.queues;
  v_counter integer;
  v_active_token public.tokens;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('waiting', 'called') THEN
    RAISE EXCEPTION 'Invalid recall action: %. Must be waiting or called.', p_action USING ERRCODE = '22023';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_user_id;
  IF v_role NOT IN ('staff', 'admin') THEN
    RAISE EXCEPTION 'Forbidden: only counter staff or administrators can recall skipped tokens.' USING ERRCODE = '42501';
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

  IF v_token.status <> 'skipped' THEN
    RAISE EXCEPTION 'Only skipped tokens can be recalled (current status: %).', v_token.status USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_queue FROM public.queues WHERE id = v_token.queue_id;
  IF NOT FOUND OR v_queue.status = 'inactive' THEN
    RAISE EXCEPTION 'Cannot recall a token on an inactive queue.' USING ERRCODE = 'P0001';
  END IF;

  IF p_action = 'waiting' THEN
    UPDATE public.tokens
    SET
      status = 'waiting',
      counter_number = NULL,
      served_by = NULL,
      called_at = NULL
    WHERE id = p_token_id
    RETURNING * INTO v_token;

    RETURN v_token;
  END IF;

  SELECT counter_number INTO v_counter
  FROM public.staff_assignments
  WHERE queue_id = v_token.queue_id AND staff_id = v_user_id;

  IF v_counter IS NULL THEN
    IF v_role = 'admin' THEN
      v_counter := 1;
    ELSE
      RAISE EXCEPTION 'Forbidden: you are not assigned to this queue.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_active_token
  FROM public.tokens
  WHERE queue_id = v_token.queue_id
    AND day = v_queue.day
    AND status IN ('called', 'serving')
    AND (served_by = v_user_id OR counter_number = v_counter)
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Finish or skip current token (#%) at Counter % before calling another visitor.', v_active_token.sequence, v_counter USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.tokens
  SET
    status = 'called',
    counter_number = v_counter,
    served_by = v_user_id,
    called_at = now()
  WHERE id = p_token_id
  RETURNING * INTO v_token;

  RETURN v_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_user_role(p_user_id uuid, p_role text)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator access required.' USING ERRCODE = '42501';
  END IF;

  IF p_role NOT IN ('visitor', 'staff', 'admin') THEN
    RAISE EXCEPTION 'Invalid role: %.', p_role USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles
  SET role = p_role
  WHERE id = p_user_id
  RETURNING * INTO v_profile;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found.' USING ERRCODE = 'P0002';
  END IF;

  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_rollover_default_queues()
RETURNS SETOF public.queues
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator access required.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.queues (name, code, description, avg_service_minutes, day, status)
  VALUES
    ('Examination Department', 'EXM', 'Transcripts, hall tickets, grade cards, and exam verification', 6, CURRENT_DATE, 'active'),
    ('Accounts Department', 'ACC', 'Tuition fee receipts, scholarship disbursements, and refunds', 5, CURRENT_DATE, 'active'),
    ('Admission Office', 'ADM', 'New student enrollment, document verification, and ID issuance', 8, CURRENT_DATE, 'active'),
    ('Student Support', 'SUP', 'Bonafide certificates, hostel queries, and counseling desk', 4, CURRENT_DATE, 'active'),
    ('Library', 'LIB', 'Book clearance, thesis submission, and digital access passes', 3, CURRENT_DATE, 'active')
  ON CONFLICT (name, day) DO NOTHING;

  RETURN QUERY SELECT * FROM public.queues WHERE day = CURRENT_DATE ORDER BY created_at ASC;
END;
$$;

-- Least-privilege RPC execution grants
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.is_staff_for_queue(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff_for_queue(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.issue_token(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_token(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_my_token(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_my_token(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.call_next_token(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.call_next_token(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.update_token_status_staff(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_token_status_staff(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.recall_skipped_token(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recall_skipped_token(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_user_role(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_user_role(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_rollover_default_queues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_rollover_default_queues() TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. REALTIME PUBLICATION
-- ----------------------------------------------------------------------------

ALTER TABLE public.tokens REPLICA IDENTITY FULL;
ALTER TABLE public.public_board_tokens REPLICA IDENTITY FULL;
ALTER TABLE public.queues REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'queues'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.queues;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'tokens'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tokens;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'public_board_tokens'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.public_board_tokens;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'staff_assignments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_assignments;
  END IF;
END $$;
