import { formatMinutes, formatTokenCode } from '@/lib/utils'
import type { PublicBoardToken, Queue, Token } from '@/types/database'

export interface AssistantContextData {
  queues: Queue[]
  boardTokens: PublicBoardToken[]
  myTokens: Token[]
  userId?: string | null
}

export interface AssistantReply {
  id: string
  role: 'assistant'
  text: string
  provider: 'mock-rule-engine'
  timestamp: string
}

/**
 * Modular assistant provider interface.
 * Replace `MockQueueAssistantProvider` with an API/Edge-Function-backed
 * provider when connecting a real LLM backend later.
 */
export interface QueueAssistantProvider {
  readonly modeLabel: string
  reply(question: string, context: AssistantContextData): Promise<AssistantReply>
}

class MockQueueAssistantProvider implements QueueAssistantProvider {
  readonly modeLabel = 'Mock AI Assistant (Rule-Based + Live Queue Data)'

  async reply(question: string, context: AssistantContextData): Promise<AssistantReply> {
    const q = question.toLowerCase().trim()
    const { queues, boardTokens, myTokens, userId } = context

    const userActiveToken = userId
      ? myTokens.find(
          (t) =>
            t.user_id === userId &&
            (t.status === 'waiting' || t.status === 'called' || t.status === 'serving')
        )
      : undefined

    let answer = ''

    // 1. People ahead / wait time / current position
    if (
      q.includes('ahead') ||
      q.includes('position') ||
      q.includes('wait') ||
      q.includes('how long')
    ) {
      if (userActiveToken) {
        const queue = queues.find((item) => item.id === userActiveToken.queue_id)
        const aheadCount = boardTokens.filter(
          (t) =>
            t.queue_id === userActiveToken.queue_id &&
            t.status === 'waiting' &&
            t.sequence < userActiveToken.sequence
        ).length
        const avgMin = queue?.avg_service_minutes ?? 5
        const tokenLabel = formatTokenCode(queue?.code, userActiveToken.sequence)

        if (userActiveToken.status === 'called' || userActiveToken.status === 'serving') {
          answer = `Your token ${tokenLabel} (${queue?.name ?? 'Department'}) is currently **${userActiveToken.status.toUpperCase()}**${
            userActiveToken.counter_number ? ` at Counter ${userActiveToken.counter_number}` : ''
          }. Please proceed to the service desk right away.`
        } else {
          answer = `For your active token **${tokenLabel}** in **${queue?.name ?? 'your queue'}**, there ${
            aheadCount === 1 ? 'is 1 person' : `are ${aheadCount} people`
          } ahead of you. Estimated waiting time is **${formatMinutes(
            (aheadCount + 1) * avgMin
          )}**.`
        }
      } else {
        const activeSummaries = queues
          .filter((item) => item.status === 'active')
          .map((item) => {
            const waiting = boardTokens.filter(
              (t) => t.queue_id === item.id && t.status === 'waiting'
            ).length
            return `• **${item.name}**: ${waiting} waiting (${formatMinutes(
              Math.max(1, waiting) * item.avg_service_minutes
            )})`
          })
          .join('\n')

        answer = userId
          ? `You do not currently have an active waiting token. Here is the live wait summary across active departments:\n\n${
              activeSummaries || 'No active queues found for today.'
            }`
          : `Sign in and join a queue to track your personal position. Current live queues:\n\n${
              activeSummaries || 'No active queues found for today.'
            }`
      }
    }
    // 2. Which department should I visit?
    else if (
      q.includes('department') ||
      q.includes('which') ||
      q.includes('exam') ||
      q.includes('transcript') ||
      q.includes('fee') ||
      q.includes('account') ||
      q.includes('admission') ||
      q.includes('library') ||
      q.includes('bonafide') ||
      q.includes('support')
    ) {
      if (q.includes('transcript') || q.includes('exam') || q.includes('grade') || q.includes('hall')) {
        answer =
          'Visit the **Examination Department (EXM)** for transcripts, hall tickets, grade cards, and exam verification.'
      } else if (q.includes('fee') || q.includes('refund') || q.includes('scholarship') || q.includes('account')) {
        answer =
          'Visit the **Accounts Department (ACC)** for tuition fee receipts, scholarship disbursements, and financial clearance.'
      } else if (q.includes('admission') || q.includes('enroll') || q.includes('id card')) {
        answer =
          'Visit the **Admission Office (ADM)** for new enrollment, document verification, and campus ID cards.'
      } else if (q.includes('book') || q.includes('library') || q.includes('thesis')) {
        answer =
          'Visit the **Library (LIB)** for book clearance, thesis submission, and digital library passes.'
      } else if (q.includes('bonafide') || q.includes('hostel') || q.includes('support')) {
        answer =
          'Visit **Student Support (SUP)** for bonafide certificates, hostel queries, and academic advising.'
      } else {
        const list = queues
          .map((item) => `• **${item.name} (${item.code})** — ${item.description || 'Campus service desk'}`)
          .join('\n')
        answer = `Here is a guide to our campus departments:\n\n${
          list ||
          '• **Examination Department** — Transcripts & exam records\n• **Accounts Department** — Fees & scholarships\n• **Admission Office** — Enrollment & ID cards\n• **Student Support** — Certificates & hostel queries\n• **Library** — Book clearance & passes'
        }`
      }
    }
    // 3. How can I join a queue?
    else if (q.includes('join') || q.includes('how') || q.includes('get a token')) {
      answer =
        'To join a queue:\n1. Sign in with your university visitor account.\n2. Open **Join Queue** from the sidebar.\n3. Choose an **Active** department card and click **Join Queue**.\n4. Your sequential token is generated atomically by the database and you are redirected to **My Token** with live updates.'
    }
    // 4. Token status explanation
    else if (q.includes('status') || q.includes('mean') || q.includes('called') || q.includes('skipped')) {
      const currentStatusNote = userActiveToken
        ? `\n\nYour current token is **${userActiveToken.status.toUpperCase()}**.`
        : ''
      answer = `Here is what each QueueFlow token status means:\n• **Waiting** — You are in line; position updates live.\n• **Called** — Staff called your number to a counter; please head there now.\n• **Serving** — You are currently being assisted at the counter.\n• **Served** — Service is completed.\n• **Cancelled** — You cancelled your waiting token.\n• **Skipped** — You missed your call; rejoin the queue if you still need service.${currentStatusNote}`
    }
    // Fallback
    else {
      answer =
        'I can help you with:\n• **Which department should I visit?** (e.g., transcripts, fees, ID card, library)\n• **How many people are ahead of me?** (uses live queue counts)\n• **How can I join a queue?**\n• **What does my token status mean?**\n\nTry clicking one of the quick questions below or ask about a specific campus service.'
    }

    return {
      id: crypto.randomUUID(),
      role: 'assistant',
      text: answer,
      provider: 'mock-rule-engine',
      timestamp: new Date().toISOString(),
    }
  }
}

export const queueAssistantProvider: QueueAssistantProvider = new MockQueueAssistantProvider()
