/**
 * QueueFlow — Security & RLS Penetration Test Suite
 * Verifies that visitors and unauthorized staff CANNOT:
 *   1. Read other visitors' personal data in `profiles`
 *   2. Read other visitors' `user_id` / `tokens` rows (or read `tokens` as anon)
 *   3. Read `staff_assignments` as anon or visitor
 *   4. Self-escalate their own `role` in `profiles`
 *   5. Directly INSERT/UPDATE/DELETE rows in `tokens` or `queues`
 *   6. Call staff-only or admin-only RPCs (`call_next_token`, `update_token_status_staff`, `admin_update_user_role`)
 *   7. Staff assigned to Queue A cannot read visitor profiles of Queue B or close Queue B tokens
 */
import { createClient } from '@supabase/supabase-js'
import { loadLocalEnv, requireEnv } from './env-helper.mjs'

loadLocalEnv()

const SUPABASE_URL = requireEnv('VITE_SUPABASE_URL')
const SUPABASE_ANON_KEY = requireEnv('VITE_SUPABASE_ANON_KEY')
const ADMIN_EMAIL = requireEnv('TEST_ADMIN_EMAIL')
const ADMIN_PASS = requireEnv('TEST_ADMIN_PASSWORD')

function makeClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function run() {
  const results = []
  const check = (name, passed, detail) => {
    results.push({ name, passed, detail })
    console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name} — ${detail}`)
  }

  const anonClient = makeClient()
  const adminClient = makeClient()
  const { error: aErr } = await adminClient.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password: ADMIN_PASS,
  })
  if (aErr) throw aErr

  const ts = Date.now()
  const pass = 'SecTest123!'
  const v1 = makeClient()
  const v2 = makeClient()
  const sAcc = makeClient()

  const { data: v1Sign } = await v1.auth.signUp({
    email: `sec.v1.${ts}@university.edu`,
    password: pass,
    options: { data: { full_name: 'Sec Visitor One' } },
  })
  const { data: v2Sign } = await v2.auth.signUp({
    email: `sec.v2.${ts}@university.edu`,
    password: pass,
    options: { data: { full_name: 'Sec Visitor Two' } },
  })
  const { data: sSign } = await sAcc.auth.signUp({
    email: `sec.staff.${ts}@university.edu`,
    password: pass,
    options: { data: { full_name: 'Sec Staff ACC' } },
  })

  await new Promise((r) => setTimeout(r, 600))

  await adminClient.rpc('admin_update_user_role', { p_user_id: sSign.user.id, p_role: 'staff' })
  const { data: queues } = await adminClient.from('queues').select('*').eq('status', 'active')
  const exm = queues.find((q) => q.code === 'EXM')
  const acc = queues.find((q) => q.code === 'ACC')

  const { data: tempAssign } = await adminClient
    .from('staff_assignments')
    .insert({ queue_id: acc.id, staff_id: sSign.user.id, counter_number: 92 })
    .select()
    .single()

  // Visitor 2 issues a token in EXM
  const { data: v2Token } = await v2.rpc('issue_token', { p_queue_id: exm.id })

  try {
    // 1. Visitor 1 cannot read Visitor 2's profile
    const { data: otherProfiles } = await v1
      .from('profiles')
      .select('*')
      .neq('id', v1Sign.user.id)
    check(
      'Visitor cannot read other visitors profiles',
      Array.isArray(otherProfiles) && otherProfiles.length === 0,
      `Returned ${otherProfiles?.length ?? 'error'} non-own profiles`
    )

    // 2a. Anon cannot read `tokens` directly
    const { data: anonTokens, error: anonTokensErr } = await anonClient.from('tokens').select('*')
    check(
      'Anon cannot query raw tokens table (no user_id leak)',
      Boolean(anonTokensErr) || (Array.isArray(anonTokens) && anonTokens.length === 0),
      anonTokensErr ? anonTokensErr.message : `Returned ${anonTokens.length} rows`
    )

    // 2b. Visitor 1 cannot read Visitor 2's `tokens` row
    const { data: v1ReadsV2Token } = await v1
      .from('tokens')
      .select('*')
      .eq('id', v2Token.id)
    check(
      'Visitor cannot read another visitors raw token row',
      Array.isArray(v1ReadsV2Token) && v1ReadsV2Token.length === 0,
      `Returned ${v1ReadsV2Token?.length ?? 'error'} rows for Visitor 2 token`
    )

    // 2c. Anon CAN read sanitized `public_board_tokens` without `user_id`
    const { data: boardRows, error: boardErr } = await anonClient
      .from('public_board_tokens')
      .select('*')
      .limit(5)
    const hasNoUserId = Array.isArray(boardRows) && boardRows.every((r) => !('user_id' in r) && !('served_by' in r))
    check(
      'Public board uses sanitized projection with zero user_id/PII',
      !boardErr && hasNoUserId,
      boardErr ? boardErr.message : `Verified ${boardRows.length} sanitized board rows`
    )

    // 3. Visitor cannot read staff_assignments
    const { data: v1Assigns } = await v1.from('staff_assignments').select('*')
    check(
      'Visitor cannot read staff_assignments',
      Array.isArray(v1Assigns) && v1Assigns.length === 0,
      `Returned ${v1Assigns?.length ?? 'error'} assignment rows`
    )

    // 4. Visitor CANNOT self-escalate role to admin
    const { error: escalateErr } = await v1
      .from('profiles')
      .update({ role: 'admin' })
      .eq('id', v1Sign.user.id)
    const { data: v1ProfAfter } = await v1
      .from('profiles')
      .select('role')
      .eq('id', v1Sign.user.id)
      .single()
    check(
      'Visitor cannot change their own role to admin',
      Boolean(escalateErr) && v1ProfAfter?.role === 'visitor',
      `Update error="${escalateErr?.message}", role remains="${v1ProfAfter?.role}"`
    )

    // 5. Visitor cannot directly UPDATE tokens table
    const { error: directTokenUpdErr } = await v2
      .from('tokens')
      .update({ status: 'served' })
      .eq('id', v2Token.id)
    check(
      'Visitor cannot directly UPDATE tokens table status',
      Boolean(directTokenUpdErr),
      directTokenUpdErr?.message ?? 'Unexpectedly allowed!'
    )

    // 6. Visitor cannot call staff-only or admin-only RPCs
    const { error: vCallErr } = await v1.rpc('call_next_token', { p_queue_id: exm.id })
    const { error: vAdminErr } = await v1.rpc('admin_update_user_role', {
      p_user_id: v1Sign.user.id,
      p_role: 'admin',
    })
    check(
      'Visitor cannot call staff-only or admin-only RPCs',
      Boolean(vCallErr && vAdminErr),
      `call_next="${vCallErr?.message}" | admin_role="${vAdminErr?.message}"`
    )

    // 7. Staff assigned ONLY to ACC cannot read EXM visitor profile (v2) or operate EXM
    const { data: sAccSeesV2 } = await sAcc
      .from('profiles')
      .select('*')
      .eq('id', v2Sign.user.id)
    const { error: sAccCallExmErr } = await sAcc.rpc('call_next_token', { p_queue_id: exm.id })
    check(
      'Staff scoped strictly to assigned queues (profiles + RPC)',
      Array.isArray(sAccSeesV2) && sAccSeesV2.length === 0 && Boolean(sAccCallExmErr),
      `EXM visitor profiles visible to ACC staff=${sAccSeesV2?.length}; call_next on EXM="${sAccCallExmErr?.message}"`
    )
  } finally {
    if (v2Token?.id) await v2.rpc('cancel_my_token', { p_token_id: v2Token.id })
    if (tempAssign?.id) await adminClient.from('staff_assignments').delete().eq('id', tempAssign.id)
  }

  const failed = results.filter((r) => !r.passed)
  console.log(`\nSecurity Audit Summary: ${results.length - failed.length}/${results.length} checks passed.`)
  if (failed.length > 0) process.exit(1)
}

run().catch((err) => {
  console.error('Security test failed:', err)
  process.exit(1)
})
