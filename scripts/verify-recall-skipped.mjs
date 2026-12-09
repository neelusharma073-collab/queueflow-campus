/**
 * QueueFlow — Live Verification for "Recall Skipped Token" Feature
 * Tests both RLS security and Counter Console UI flows:
 *   1. Visitor joins EXM, staff calls and skips token -> status = 'skipped'
 *   2. Visitor and unauthorized ACC-assigned staff are BLOCKED from recalling the skipped token
 *   3. Authorized staff clicks "Return to Waiting" in Counter Console UI -> status = 'waiting'
 *   4. Staff calls & skips again, then clicks "Call Again" in Counter Console UI -> status = 'called'
 */
import { chromium } from 'playwright-core'
import { createClient } from '@supabase/supabase-js'
import { loadLocalEnv, requireEnv } from './env-helper.mjs'

loadLocalEnv()

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const APP_URL = process.env.APP_URL || 'http://localhost:5173'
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
  const adminClient = makeClient()
  const { error: aErr } = await adminClient.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password: ADMIN_PASS,
  })
  if (aErr) throw aErr

  const { data: queues } = await adminClient.from('queues').select('*').eq('status', 'active')
  const exm = queues.find((q) => q.code === 'EXM')
  const acc = queues.find((q) => q.code === 'ACC')

  const ts = Date.now()
  const pass = 'RecallTest123!'
  const vClient = makeClient()
  const sAccClient = makeClient()

  const { data: vSign } = await vClient.auth.signUp({
    email: `recall.v.${ts}@university.edu`,
    password: pass,
    options: { data: { full_name: 'Recall Test Visitor', university_id: 'UNI-REC-01' } },
  })
  const { data: sSign } = await sAccClient.auth.signUp({
    email: `recall.staff.${ts}@university.edu`,
    password: pass,
    options: { data: { full_name: 'Recall Unauth Staff' } },
  })

  await new Promise((r) => setTimeout(r, 600))

  await adminClient.rpc('admin_update_user_role', { p_user_id: sSign.user.id, p_role: 'staff' })
  const { data: tempAssign } = await adminClient
    .from('staff_assignments')
    .insert({ queue_id: acc.id, staff_id: sSign.user.id, counter_number: 93 })
    .select()
    .single()

  // Visitor joins EXM
  const { data: tok, error: issueErr } = await vClient.rpc('issue_token', { p_queue_id: exm.id })
  if (issueErr) throw issueErr

  const tokenCode = `EXM-${String(tok.sequence).padStart(3, '0')}`
  console.log(`Issued ${tokenCode} for recall test`)

  // Staff calls and skips the token
  await adminClient.rpc('call_next_token', { p_queue_id: exm.id })
  const { data: skippedTok, error: skipErr } = await adminClient.rpc('update_token_status_staff', {
    p_token_id: tok.id,
    p_new_status: 'skipped',
  })
  if (skipErr || skippedTok.status !== 'skipped') {
    throw new Error(`Failed to skip token: ${skipErr?.message}`)
  }
  console.log(`[PASS] Token ${tokenCode} skipped cleanly`)

  // Security check 1: Visitor cannot recall their skipped token
  const { error: visitorRecallErr } = await vClient.rpc('recall_skipped_token', {
    p_token_id: tok.id,
    p_action: 'waiting',
  })
  if (!visitorRecallErr) throw new Error('SECURITY FAIL: Visitor was allowed to recall skipped token!')
  console.log(`[PASS] Visitor blocked from recall_skipped_token: "${visitorRecallErr.message}"`)

  // Security check 2: Unauthorized ACC-assigned staff cannot recall EXM skipped token
  const { error: unauthStaffRecallErr } = await sAccClient.rpc('recall_skipped_token', {
    p_token_id: tok.id,
    p_action: 'called',
  })
  if (!unauthStaffRecallErr) {
    throw new Error('SECURITY FAIL: Unauthorized ACC staff recalled EXM skipped token!')
  }
  console.log(`[PASS] Unauthorized staff blocked: "${unauthStaffRecallErr.message}"`)

  // UI check in Counter Console
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox'],
  })

  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(`${APP_URL}/auth`, { waitUntil: 'networkidle' })
    await page.fill('#login-email', ADMIN_EMAIL)
    await page.fill('#login-password', ADMIN_PASS)
    await page.click('button[type="submit"]')
    await page.waitForURL((u) => !u.pathname.includes('/auth'), { timeout: 15000 })

    await page.goto(`${APP_URL}/counter`, { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Skipped Tokens', { timeout: 10000 })

    // Open Skipped Tokens tab
    await page.getByRole('tab', { name: /Skipped Tokens/i }).click()
    await page.waitForSelector(`text=${tokenCode}`, { timeout: 10000 })

    // Click "Return to Waiting" on the row containing tokenCode
    const row = page.locator('tr', { hasText: tokenCode })
    await row.getByRole('button', { name: /Return to Waiting/i }).click()
    await page.waitForSelector(`text=Token ${tokenCode} returned to waiting queue`, { timeout: 10000 })
    console.log(`[PASS] UI "Return to Waiting" returned ${tokenCode} to waiting queue`)

    // Call & skip again via RPC, then test "Call Again" button in UI
    await adminClient.rpc('call_next_token', { p_queue_id: exm.id })
    await adminClient.rpc('update_token_status_staff', {
      p_token_id: tok.id,
      p_new_status: 'skipped',
    })
    await page.waitForSelector(`text=${tokenCode}`, { timeout: 10000 })

    await row.getByRole('button', { name: /Call Again/i }).click()
    await page.waitForSelector(`text=Recalled ${tokenCode} to Counter 1`, { timeout: 10000 })
    console.log(`[PASS] UI "Call Again" called ${tokenCode} directly to Counter 1`)

    // Mark served to clean up
    await page.getByRole('button', { name: /Mark as Served/i }).click()
    await page.waitForTimeout(800)
  } finally {
    await browser.close()
    if (tempAssign?.id) {
      await adminClient.from('staff_assignments').delete().eq('id', tempAssign.id)
    }
  }

  console.log('\nRecall Skipped Token verification: ALL CHECKS PASSED.')
}

run().catch((err) => {
  console.error('Recall verification failed:', err)
  process.exit(1)
})
