/**
 * QueueFlow — 30-Visitor Simultaneous Join Concurrency Stress Test
 *
 * Signs in 30 distinct visitor accounts, then fires 30 `issue_token` RPC
 * calls simultaneously via `Promise.all` on the same queue and verifies:
 *   - 30/30 succeeded
 *   - 0 duplicate sequence numbers
 *   - Strictly contiguous sequential token numbers (step = 1)
 */
import { createClient } from '@supabase/supabase-js'
import { loadLocalEnv, requireEnv } from './env-helper.mjs'

loadLocalEnv()

const SUPABASE_URL = requireEnv('VITE_SUPABASE_URL')
const SUPABASE_ANON_KEY = requireEnv('VITE_SUPABASE_ANON_KEY')
const VISITOR_COUNT = 30

function makeClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function signUpVisitor(index, ts) {
  const client = makeClient()
  const email = `stress.v${index}.${ts}@university.edu`
  const password = 'StressTest123!'

  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { data: { full_name: `Stress Visitor ${index}` } },
    })
    if (!error && data.session) {
      return { index, email, client, userId: data.user.id }
    }
    if (error?.status === 429 || error?.message?.toLowerCase().includes('rate')) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
      continue
    }
    throw new Error(`Visitor ${index} signup failed: ${error?.message ?? 'no session'}`)
  }
  throw new Error(`Visitor ${index} signup rate-limited after retries`)
}

async function run() {
  const publicClient = makeClient()
  const { data: queues, error: qErr } = await publicClient
    .from('queues')
    .select('*')
    .eq('status', 'active')
  if (qErr) throw qErr

  const targetQueue = queues.find((q) => q.code === 'LIB') ?? queues[0]
  if (!targetQueue) throw new Error('No active queue found')

  // Check current max sequence in targetQueue before the burst
  const { data: preRows } = await publicClient
    .from('public_board_tokens')
    .select('sequence')
    .eq('queue_id', targetQueue.id)
    .order('sequence', { ascending: false })
    .limit(1)
  const preMaxSeq = preRows?.[0]?.sequence ?? 0

  console.log(
    `Target Queue: ${targetQueue.name} (${targetQueue.code}) | Starting max sequence: ${preMaxSeq}`
  )
  console.log(`Provisioning ${VISITOR_COUNT} distinct visitor sessions...`)

  const ts = Date.now()
  const visitors = []
  // Provision in small batches of 5 to respect Auth signup rate limits
  for (let i = 0; i < VISITOR_COUNT; i += 5) {
    const batch = []
    for (let j = i; j < Math.min(i + 5, VISITOR_COUNT); j++) {
      batch.push(signUpVisitor(j + 1, ts))
    }
    const created = await Promise.all(batch)
    visitors.push(...created)
    if (i + 5 < VISITOR_COUNT) {
      await new Promise((r) => setTimeout(r, 250))
    }
  }

  // Allow handle_new_user trigger to commit for all 30 profiles
  await new Promise((r) => setTimeout(r, 700))

  console.log(`Firing ${VISITOR_COUNT} simultaneous issue_token RPC calls via Promise.all...`)
  const t0 = Date.now()
  const responses = await Promise.all(
    visitors.map(async (v) => {
      const { data, error } = await v.client.rpc('issue_token', {
        p_queue_id: targetQueue.id,
      })
      return { visitorIndex: v.index, client: v.client, data, error }
    })
  )
  const elapsedMs = Date.now() - t0

  const failures = responses.filter((r) => r.error || !r.data)
  const successes = responses.filter((r) => !r.error && r.data)

  const sequences = successes.map((r) => r.data.sequence)
  const sorted = [...sequences].sort((a, b) => a - b)
  const uniqueCount = new Set(sequences).size

  let contiguous = sorted.length === VISITOR_COUNT && sorted[0] === preMaxSeq + 1
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] !== sorted[i - 1] + 1) {
      contiguous = false
      break
    }
  }

  console.log('\n--- 30-VISITOR CONCURRENCY TEST RESULTS ---')
  console.log(`Elapsed time for simultaneous burst: ${elapsedMs} ms`)
  console.log(`Succeeded: ${successes.length}/${VISITOR_COUNT}`)
  console.log(`Failed:    ${failures.length}/${VISITOR_COUNT}`)
  if (failures.length > 0) {
    console.log('Failure details:', failures.map((f) => `#${f.visitorIndex}: ${f.error?.message}`))
  }
  console.log(`Unique sequence numbers: ${uniqueCount}/${successes.length}`)
  console.log(`Sequence range issued:   ${sorted[0]} .. ${sorted[sorted.length - 1]}`)
  console.log(`Strictly sequential & gap-free: ${contiguous ? 'YES' : 'NO'}`)
  console.log(
    'Issued tokens (arrival order of responses):',
    successes
      .map((r) => `${targetQueue.code}-${String(r.data.sequence).padStart(3, '0')}`)
      .join(', ')
  )

  // Cleanup: cancel the 30 waiting stress-test tokens so the queue stays clean
  await Promise.all(
    successes.map((r) => r.client.rpc('cancel_my_token', { p_token_id: r.data.id }))
  )
  console.log('Cleaned up (cancelled) the 30 stress-test tokens.')

  if (failures.length > 0 || uniqueCount !== VISITOR_COUNT || !contiguous) {
    process.exit(1)
  }
}

run().catch((err) => {
  console.error('Stress test failed:', err)
  process.exit(1)
})
