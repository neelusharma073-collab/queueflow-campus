-- ============================================================================
-- QueueFlow — Recall Skipped Token Migration (Idempotent)
-- Run this in Supabase SQL Editor to enable recalling skipped tokens securely.
-- ============================================================================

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

  -- p_action = 'called': assign to this staff member's counter immediately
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

REVOKE ALL ON FUNCTION public.recall_skipped_token(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recall_skipped_token(uuid, text) TO authenticated;
