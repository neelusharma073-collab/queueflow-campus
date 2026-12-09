import fs from 'node:fs'
import path from 'node:path'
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

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'docs', 'screenshots')

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })

function makeClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

function formatTokenCode(code, seq) {
  return `${code.toUpperCase()}-${String(seq).padStart(3, '0')}`
}

async function signInInBrowser(page, email, password) {
  await page.goto(`${APP_URL}/auth`, { waitUntil: 'networkidle' })
  await page.fill('#login-email', email)
  await page.fill('#login-password', password)
  await page.click('button[type="submit"]')
  await page.waitForURL((url) => !url.pathname.includes('/auth'), { timeout: 15000 })
}

async function run() {
  const results = []
  const consoleErrors = []
  const record = (num, title, passed, details) => {
    results.push({ num, title, passed, details })
    console.log(`[${passed ? 'PASS' : 'FAIL'}] Scenario ${num}: ${title} — ${details}`)
  }

  const adminClient = makeClient()
  const { data: adminAuth, error: adminAuthErr } = await adminClient.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password: ADMIN_PASS,
  })
  if (adminAuthErr) throw new Error(`Admin sign-in failed: ${adminAuthErr.message}`)

  // Fetch queues
  const { data: queues, error: qErr } = await adminClient
    .from('queues')
    .select('*')
    .eq('status', 'active')
  if (qErr) throw qErr

  const exmQueue = queues.find((q) => q.code === 'EXM')
  const accQueue = queues.find((q) => q.code === 'ACC')
  if (!exmQueue || !accQueue) throw new Error('EXM or ACC queue missing')

  // Create 3 fresh test users via public signup (Confirm email is OFF)
  const ts = Date.now()
  const testPass = 'CampusTest123!'
  const v1Email = `v1.${ts}@university.edu`
  const v2Email = `v2.${ts}@university.edu`
  const staffAccEmail = `staff.acc.${ts}@university.edu`

  const v1Client = makeClient()
  const v2Client = makeClient()
  const staffAccClient = makeClient()

  const { data: v1Sign, error: v1Err } = await v1Client.auth.signUp({
    email: v1Email,
    password: testPass,
    options: { data: { full_name: 'Aarav Patel', university_id: 'UNI-2026-101' } },
  })
  if (v1Err || !v1Sign.session) throw new Error(`Visitor 1 signup failed: ${v1Err?.message}`)

  const { data: v2Sign, error: v2Err } = await v2Client.auth.signUp({
    email: v2Email,
    password: testPass,
    options: { data: { full_name: 'Maya Verma', university_id: 'UNI-2026-102' } },
  })
  if (v2Err || !v2Sign.session) throw new Error(`Visitor 2 signup failed: ${v2Err?.message}`)

  const { data: sSign, error: sErr } = await staffAccClient.auth.signUp({
    email: staffAccEmail,
    password: testPass,
    options: { data: { full_name: 'Counter Staff Accounts' } },
  })
  if (sErr || !sSign.session) throw new Error(`Staff signup failed: ${sErr?.message}`)

  // Wait briefly for handle_new_user trigger
  await new Promise((r) => setTimeout(r, 600))

  // Admin promotes staffAccEmail -> 'staff' and assigns ONLY to ACC queue (Counter 91)
  const { error: roleErr } = await adminClient.rpc('admin_update_user_role', {
    p_user_id: sSign.user.id,
    p_role: 'staff',
  })
  if (roleErr) throw new Error(`Failed to promote test staff: ${roleErr.message}`)

  const { data: tempAssign, error: assignErr } = await adminClient
    .from('staff_assignments')
    .insert({
      queue_id: accQueue.id,
      staff_id: sSign.user.id,
      counter_number: 91,
    })
    .select()
    .single()
  if (assignErr) throw new Error(`Failed to assign test staff to ACC: ${assignErr.message}`)

  // Launch Chromium for UI & Realtime verification + screenshots
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox'],
  })

  let token1 = null
  let token2 = null

  try {
    // -------------------------------------------------------------------------
    // SCENARIO 1: Two simultaneous visitors join EXM and get distinct sequential tokens
    // -------------------------------------------------------------------------
    const [res1, res2] = await Promise.all([
      v1Client.rpc('issue_token', { p_queue_id: exmQueue.id }),
      v2Client.rpc('issue_token', { p_queue_id: exmQueue.id }),
    ])

    if (res1.error || res2.error) {
      record(1, 'Two simultaneous visitors get different sequential tokens', false, `${res1.error?.message} | ${res2.error?.message}`)
    } else {
      token1 = res1.data
      token2 = res2.data
      const distinctSeq = token1.sequence !== token2.sequence && Math.abs(token1.sequence - token2.sequence) === 1
      record(
        1,
        'Two simultaneous visitors get different sequential tokens',
        distinctSeq,
        `Visitor 1 got ${formatTokenCode('EXM', token1.sequence)} and Visitor 2 got ${formatTokenCode('EXM', token2.sequence)} simultaneously`
      )
    }

    const earliestToken = [token1, token2].filter(Boolean).sort((a, b) => a.sequence - b.sequence)[0]
    const secondToken = [token1, token2].filter(Boolean).sort((a, b) => a.sequence - b.sequence)[1]

    // -------------------------------------------------------------------------
    // SCENARIO 2 & SCREENSHOT 1: Visitor sees Join Queue and their My Token page
    // -------------------------------------------------------------------------
    const visitorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const visitorPage = await visitorCtx.newPage()
    visitorPage.on('pageerror', (err) => consoleErrors.push(`Visitor pageerror: ${err.message}`))

    await signInInBrowser(visitorPage, v1Email, testPass)
    await visitorPage.goto(`${APP_URL}/queues`, { waitUntil: 'networkidle' })
    await visitorPage.waitForSelector('text=Examination Department', { timeout: 10000 })
    await visitorPage.waitForTimeout(800)

    // Save Join Queue screenshot
    const joinQueuePath = path.join(SCREENSHOT_DIR, 'join-queue.png')
    await visitorPage.screenshot({ path: joinQueuePath, fullPage: false })

    await visitorPage.goto(`${APP_URL}/my-token`, { waitUntil: 'networkidle' })
    const expectedCode1 = formatTokenCode('EXM', token1.sequence)
    await visitorPage.waitForSelector(`text=${expectedCode1}`, { timeout: 10000 })
    const myTokenBody = await visitorPage.textContent('body')
    const seesToken = Boolean(myTokenBody?.includes(expectedCode1) && myTokenBody?.includes('Examination Department'))
    record(
      2,
      'Visitor successfully joins queue and sees their token',
      seesToken,
      `Verified token ${expectedCode1} rendered in My Token UI`
    )

    const myTokenPath = path.join(SCREENSHOT_DIR, 'my-token.png')
    await visitorPage.screenshot({ path: myTokenPath, fullPage: false })

    // -------------------------------------------------------------------------
    // SCENARIO 4: Visitor cannot access Counter Console (UI + DB)
    // -------------------------------------------------------------------------
    await visitorPage.goto(`${APP_URL}/counter`, { waitUntil: 'networkidle' })
    await visitorPage.waitForSelector('text=Access Restricted', { timeout: 10000 })
    const visitorRpcAttempt = await v1Client.rpc('call_next_token', { p_queue_id: exmQueue.id })
    const s4Pass = Boolean(visitorRpcAttempt.error)
    record(
      4,
      'Visitor cannot access Counter Console',
      s4Pass,
      `UI displayed "Access Restricted" & DB rejected RPC: "${visitorRpcAttempt.error?.message}"`
    )
    await visitorCtx.close()

    // -------------------------------------------------------------------------
    // SCENARIO 5: Unauthorized staff (assigned to ACC) cannot operate EXM queue
    // -------------------------------------------------------------------------
    const unauthStaffAttempt = await staffAccClient.rpc('call_next_token', { p_queue_id: exmQueue.id })
    record(
      5,
      'Unauthorized staff cannot operate another assigned queue',
      Boolean(unauthStaffAttempt.error),
      `ACC-assigned staff blocked on EXM: "${unauthStaffAttempt.error?.message}"`
    )

    // -------------------------------------------------------------------------
    // SCENARIO 3 & 6: Live Board open via Realtime + Staff calls next visitor in FIFO order
    // -------------------------------------------------------------------------
    const boardCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const boardPage = await boardCtx.newPage()
    boardPage.on('pageerror', (err) => consoleErrors.push(`Board pageerror: ${err.message}`))
    await boardPage.goto(`${APP_URL}/board`, { waitUntil: 'networkidle' })
    await boardPage.waitForSelector('text=LIVE SYNC', { timeout: 15000 })

    const staffCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const staffPage = await staffCtx.newPage()
    staffPage.on('pageerror', (err) => consoleErrors.push(`Staff pageerror: ${err.message}`))
    await signInInBrowser(staffPage, ADMIN_EMAIL, ADMIN_PASS)
    await staffPage.goto(`${APP_URL}/counter`, { waitUntil: 'networkidle' })
    await staffPage.waitForSelector('text=Counter Console', { timeout: 10000 })
    await staffPage.waitForTimeout(800)

    // Click "Call Next Visitor" button in UI
    const callBtn = staffPage.getByRole('button', { name: /Call Next Visitor/i })
    await callBtn.click()

    const earliestCode = formatTokenCode('EXM', earliestToken.sequence)
    await staffPage.waitForSelector(`text=Current Serving Token`, { timeout: 10000 })
    await staffPage.waitForSelector(`text=${earliestCode}`, { timeout: 10000 })
    await staffPage.waitForTimeout(600)

    // Capture Counter Console screenshot while serving earliestCode and next token is waiting!
    const counterPath = path.join(SCREENSHOT_DIR, 'counter-console.png')
    await staffPage.screenshot({ path: counterPath, fullPage: false })

    const staffText = await staffPage.textContent('body')
    const fifoPassed = Boolean(staffText?.includes(earliestCode))
    record(
      3,
      'Staff calls next visitor in FIFO order',
      fifoPassed,
      `Counter Console called earliest waiting token ${earliestCode}`
    )

    // Scenario 6: Check Live Board updated automatically via Realtime (no reload!)
    await boardPage.waitForSelector(`text=${earliestCode}`, { timeout: 10000 })
    // Ensure it shows inside Currently Serving spotlight (Calling Now)
    await boardPage.waitForSelector('text=Calling Now', { timeout: 8000 })
    const boardPath = path.join(SCREENSHOT_DIR, 'live-board.png')
    await boardPage.screenshot({ path: boardPath, fullPage: false })

    const boardText = await boardPage.textContent('body')
    const realtimeBoardPass = Boolean(boardText?.includes(earliestCode) && boardText?.includes('Calling Now'))
    record(
      6,
      'Live Board updates automatically when staff calls a new token',
      realtimeBoardPass,
      `Live Queue Board received Realtime update for ${earliestCode} ("Calling Now")`
    )

    // Complete serving earliestToken via UI button "Mark as Served"
    await staffPage.getByRole('button', { name: /Mark as Served/i }).click()
    await staffPage.waitForTimeout(800)

    await boardCtx.close()
    await staffCtx.close()

    // Cancel the second test waiting token so queue is left clean
    if (secondToken) {
      const ownerClient = secondToken.user_id === v1Sign.user.id ? v1Client : v2Client
      await ownerClient.rpc('cancel_my_token', { p_token_id: secondToken.id })
    }
  } finally {
    await browser.close()
    // Clean up temporary test staff assignment
    if (tempAssign?.id) {
      await adminClient.from('staff_assignments').delete().eq('id', tempAssign.id)
    }
  }

  console.log('\nConsole/Page errors:', consoleErrors.length)
  if (consoleErrors.length > 0) console.error(consoleErrors)

  const failed = results.filter((r) => !r.passed)
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} scenarios passed.`)
  if (failed.length > 0) process.exit(1)
}

run().catch((err) => {
  console.error('E2E Verification Error:', err)
  process.exit(1)
})
