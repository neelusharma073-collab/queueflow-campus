import { describe, expect, it } from 'vitest'
import { queueAssistantProvider } from './assistantService'
import type { Queue, Token } from '@/types/database'

const sampleQueues: Queue[] = [
  {
    id: 'q-exm',
    name: 'Examination Department',
    code: 'EXM',
    description: 'Transcripts and grade cards',
    avg_service_minutes: 6,
    day: '2026-12-09',
    status: 'active',
    created_at: '2026-12-09T08:00:00Z',
  },
  {
    id: 'q-acc',
    name: 'Accounts Department',
    code: 'ACC',
    description: 'Fee receipts and scholarships',
    avg_service_minutes: 5,
    day: '2026-12-09',
    status: 'active',
    created_at: '2026-12-09T08:00:00Z',
  },
]

const sampleTokens: Token[] = [
  {
    id: 't-1',
    queue_id: 'q-exm',
    day: '2026-12-09',
    sequence: 1,
    user_id: 'u-other',
    status: 'waiting',
    counter_number: null,
    served_by: null,
    issued_at: '2026-12-09T09:00:00Z',
    called_at: null,
    served_at: null,
  },
  {
    id: 't-2',
    queue_id: 'q-exm',
    day: '2026-12-09',
    sequence: 2,
    user_id: 'u-me',
    status: 'waiting',
    counter_number: null,
    served_by: null,
    issued_at: '2026-12-09T09:01:00Z',
    called_at: null,
    served_at: null,
  },
]

describe('Queue Assistant (Mock Provider)', () => {
  it('identifies that it operates in mock rule-engine mode', () => {
    expect(queueAssistantProvider.modeLabel).toContain('Mock')
  })

  it('calculates people ahead using live token data', async () => {
    const reply = await queueAssistantProvider.reply('How many people are ahead of me?', {
      queues: sampleQueues,
      boardTokens: sampleTokens,
      myTokens: sampleTokens,
      userId: 'u-me',
    })
    expect(reply.provider).toBe('mock-rule-engine')
    expect(reply.text).toContain('EXM-002')
    expect(reply.text).toContain('1 person')
  })

  it('guides students to the right department', async () => {
    const reply = await queueAssistantProvider.reply('Where do I go for my transcript?', {
      queues: sampleQueues,
      boardTokens: sampleTokens,
      myTokens: sampleTokens,
      userId: 'u-me',
    })
    expect(reply.text).toContain('Examination Department')
  })

  it('explains token statuses', async () => {
    const reply = await queueAssistantProvider.reply('What does my token status mean?', {
      queues: sampleQueues,
      boardTokens: sampleTokens,
      myTokens: sampleTokens,
      userId: 'u-me',
    })
    expect(reply.text).toContain('Waiting')
    expect(reply.text).toContain('Called')
    expect(reply.text).toContain('Serving')
  })
})
