-- ============================================================================
-- QueueFlow — Seed & Demonstration Data
-- Run this AFTER running schema.sql in Supabase SQL Editor.
-- ============================================================================

-- 1. Seed the five required university department queues for today
INSERT INTO public.queues (name, code, description, avg_service_minutes, day, status)
VALUES
  ('Examination Department', 'EXM', 'Transcripts, hall tickets, grade cards, and exam verification', 6, CURRENT_DATE, 'active'),
  ('Accounts Department', 'ACC', 'Tuition fee receipts, scholarship disbursements, and financial clearance', 5, CURRENT_DATE, 'active'),
  ('Admission Office', 'ADM', 'New student enrollment, document verification, and campus ID cards', 8, CURRENT_DATE, 'active'),
  ('Student Support', 'SUP', 'Bonafide certificates, hostel queries, and academic advising desk', 4, CURRENT_DATE, 'active'),
  ('Library', 'LIB', 'Book clearance, thesis submission, and digital library passes', 3, CURRENT_DATE, 'active')
ON CONFLICT (name, day) DO UPDATE
SET
  description = EXCLUDED.description,
  avg_service_minutes = EXCLUDED.avg_service_minutes;

-- 2. Promote demo accounts after signing them up via the app or Supabase Auth UI:
--    Example:
--      UPDATE public.profiles SET role = 'admin' WHERE email = 'admin@university.edu';
--      UPDATE public.profiles SET role = 'staff' WHERE email = 'staff.exam@university.edu';
--      UPDATE public.profiles SET role = 'staff' WHERE email = 'staff.accounts@university.edu';
--
-- 3. Assign staff members to counters (replace emails if using different demo emails):
--    INSERT INTO public.staff_assignments (queue_id, staff_id, counter_number)
--    SELECT q.id, p.id, 1
--    FROM public.queues q
--    JOIN public.profiles p ON p.email = 'staff.exam@university.edu'
--    WHERE q.name = 'Examination Department' AND q.day = CURRENT_DATE
--    ON CONFLICT DO NOTHING;
--
--    INSERT INTO public.staff_assignments (queue_id, staff_id, counter_number)
--    SELECT q.id, p.id, 2
--    FROM public.queues q
--    JOIN public.profiles p ON p.email = 'staff.accounts@university.edu'
--    WHERE q.name = 'Accounts Department' AND q.day = CURRENT_DATE
--    ON CONFLICT DO NOTHING;
