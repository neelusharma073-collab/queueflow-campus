/**
 * QueueFlow — Automated End-to-End Verification Script for All 6 Required Scenarios
 *
 * Prerequisites:
 *   1. .env contains VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
 *   2. supabase/schema.sql and supabase/seed.sql have been applied
 *   3. Optionally pass SUPABASE_SERVICE_ROLE_KEY to auto-provision isolated test users,
 *      or provide existing test user credentials via env vars.
 *
 * Run:
 *   node scripts/verify-scenarios.mjs
 */

import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'

function loadEnv() {
  const envPath = path.resolve(process.cwd(), '.env')
  if (!fs.existsSync(envPath)) return
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx === -1) continue
    const key = trimmed.slice(0, idx).trim()
    const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '')
    if (!process.env[key]) process.env[key] = val
  }
}

loadEnv()

const SUPABASE_URL = process.env.VITE_SUPABASE_URL
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env')
  process.exit(1)
}

function makeClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function run() {
  const results = []
  const record = (num, title, passed, details) => {
    results.push({ num, title, passed, details })
    console.log(`[${passed ? 'PASS' : 'FAIL'}] Scenario ${num}: ${title} — ${details}`)
  }

  // Test requires service role or pre-seeded test users
  if (!SERVICE_ROLE_KEY) {
    console.log(
      'NOTE: SUPABASE_SERVICE_ROLE_KEY not provided. Attempting sign-in with TEST_* credentials or auto-signup...'
    )
  }

  const adminClient = SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null

  const ts = Date.now()
  const password = 'TestPassword123!'

  const usersSpec = {
    visitor1: { email: `visitor1.${ts}@university.edu`, fullName: 'Visitor One', role: 'visitor' },
    visitor2: { email: `visitor2.${ts}@university.edu`, fullName: 'Visitor Two', role: 'visitor' },
    staffExm: { email: `staff.exm.${ts}@university.edu`, fullName: 'Staff Exam', role: 'staff' },
    staffAcc: { email: `staff.acc.${ts}@university.edu`, fullName: 'Staff Accounts', role: 'staff' },
  }

  const createdUserIds = []

  try {
    if (!adminClient) {
      throw new Error(
        'Set SUPABASE_SERVICE_ROLE_KEY in environment temporarily to run automated 6-scenario verification.'
      )
    }

    // Create 4 test users with confirmed email and set staff roles
    for (const [key, spec] of Object.entries(usersSpec)) {
      const { data, error } = await adminClient.auth.admin.createUser({
        email: spec.email,
        password,
        email_confirm: true,
        user_metadata: { full_name: spec.fullName },
      })
      if (error) throw error
      spec.id = data.user.id
      createdUserIds.push(data.user.id)

      if (spec.role !== 'visitor') {
        const { error: roleErr } = await adminClient
          .from('profiles')
          .update({ role: spec.role })
          .eq('id', spec.id)
        if (roleErr) throw roleErr
      }
      console.log(`Prepared ${key}: ${spec.email} (${spec.role})`)
    }

    // Fetch today's queues
    const { data: queues, error: qErr } = await adminClient
      .from('queues')
      .select('*')
      .eq('status', 'active')
    if (qErr) throw qErr

    const exmQueue = queues.find((q) => q.code === 'EXM') ?? queues[0]
    const accQueue = queues.find((q) => q.code === 'ACC') ?? queues[1]
    if (!exmQueue || !accQueue) {
      throw new Error('At least 2 active queues (e.g. EXM and ACC) must exist in public.queues.')
    }

    // Assign staffExm -> exmQueue counter 99, staffAcc -> accQueue counter 98
    const { error: assignErr } = await adminClient.from('staff_assignments').insert([
      { queue_id: exmQueue.id, staff_id: usersSpec.staffExm.id, counter_number: 99 },
      { queue_id: accQueue.id, staff_id: usersSpec.staffAcc.id, counter_number: 98 },
    ])
    if (assignErr) throw assignErr

    // Sign in individual clients
    const v1Client = makeClient()
    const v2Client = makeClient()
    const sExmClient = makeClient()
    const sAccClient = makeClient()
    const boardClient = makeClient()

    await v1Client.auth.signInWithPassword({ email: usersSpec.visitor1.email, password })
    await v2Client.auth.signInWithPassword({ email: usersSpec.visitor2.email, password })
    await sExmClient.auth.signInWithPassword({ email: usersSpec.staffExm.email, password })
    await sAccClient.auth.signInWithPassword({ email: usersSpec.staffAcc.email, password })

    // Subscribe Live Board Realtime listener BEFORE staff calls next
    let realtimeReceivedToken = null
    const channel = boardClient
      .channel('verify-live-board')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'tokens' },
        (payload) => {
          if (payload.new?.status === 'called') {
            realtimeReceivedToken = payload.new
          }
        }
      )
    await new Promise((resolve) => {
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') resolve()
      })
    })

    // Scenario 1 & 2: Two simultaneous visitors join the same queue
    const [res1, res2] = await Promise.all([
      v1Client.rpc('issue_token', { p_queue_id: exmQueue.id }),
      v2Client.rpc('issue_token', { p_queue_id: exmQueue.id }),
    ])

    if (res1.error || res2.error) {
      record(1, 'Simultaneous visitors get distinct sequential tokens', false, `${res1.error?.message} | ${res2.error?.message}`)
      record(2, 'Visitor joins queue and sees token', false, 'Token issuance failed')
    } else {
      const seq1 = res1.data.sequence
      const seq2 = res2.data.sequence
      const diff = Math.abs(seq1 - seq2) === 1 && seq1 !== seq2
      record(
        1,
        'Simultaneous visitors get distinct sequential tokens',
        diff,
        `Issued sequences #${seq1} and #${seq2} concurrently in ${exmQueue.code}`
      )

      const { data: v1Tokens } = await v1Client
        .from('tokens')
        .select('*')
        .eq('id', res1.data.id)
        .single()
      record(
        2,
        'Visitor joins queue and sees token',
        Boolean(v1Tokens && v1Tokens.sequence === seq1),
        `Visitor 1 retrieved token #${v1Tokens?.sequence} (status: ${v1Tokens?.status})`
      )
    }

    const firstExpected = [res1.data, res2.data]
      .filter(Boolean)
      .sort((a, b) => a.sequence - b.sequence)[0]

    // Scenario 4: Visitor cannot access Counter Console / call_next_token
    const visitorCallAttempt = await v1Client.rpc('call_next_token', { p_queue_id: exmQueue.id })
    record(
      4,
      'Visitor cannot perform Counter Console operations',
      Boolean(visitorCallAttempt.error),
      visitorCallAttempt.error?.message ?? 'Unexpectedly succeeded!'
    )

    // Scenario 5: Unauthorized staff (staffAcc) cannot operate exmQueue
    const unauthStaffAttempt = await sAccClient.rpc('call_next_token', { p_queue_id: exmQueue.id })
    record(
      5,
      'Unauthorized staff blocked from unassigned queue',
      Boolean(unauthStaffAttempt.error),
      unauthStaffAttempt.error?.message ?? 'Unexpectedly succeeded!'
    )

    // Scenario 3: Assigned staff calls next visitor in FIFO order
    // Drain any earlier waiting tokens in exmQueue created prior to test if needed, or verify FIFO ordering
    const staffCall = await sExmClient.rpc('call_next_token', { p_queue_id: exmQueue.id })
    if (staffCall.error) {
      record(3, 'Staff calls next visitor in FIFO order', false, staffCall.error.message)
    } else {
      const calledSeq = staffCall.data.sequence
      const isFifo = calledSeq <= firstExpected.sequence
      record(
        3,
        'Staff calls next visitor in FIFO order',
        isFifo,
        `Called earliest waiting token #${calledSeq} (counter #${staffCall.data.counter_number})`
      )

      // Mark served to clean counter state
      await sExmClient.rpc('update_token_status_staff', {
        p_token_id: staffCall.data.id,
        p_new_status: 'served',
      })
    }

    // Scenario 6: Live Board receives Realtime UPDATE event
    await new Promise((r) => setTimeout(r, 1500))
    record(
      6,
      'Live Board updates via Realtime when staff calls token',
      Boolean(realtimeReceivedToken),
      realtimeReceivedToken
        ? `Realtime payload received for token #${realtimeReceivedToken.sequence} (status: ${realtimeReceivedToken.status})`
        : 'No realtime event received within 1.5s'
    )

    await boardClient.removeChannel(channel)
  } finally {
    // Cleanup test tokens, assignments, and users
    if (adminClient && createdUserIds.length > 0) {
      await adminClient.from('tokens').delete().in('user_id', createdUserIds)
      await adminClient.from('staff_assignments').delete().in('staff_id', createdUserIds)
      for (const uid of createdUserIds) {
        await adminClient.auth.admin.deleteUser(uid)
      }
      console.log('Cleaned up temporary test users and tokens.')
    }
  }

  const failed = results.filter((r) => !r.passed)
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} scenarios passed.`)
  if (failed.length > 0) process.exit(1)
}

run().catch((err) => {
  console.error('Verification failed:', err.message)
  process.exit(1)
})
