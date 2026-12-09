import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rpcMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: rpcMock,
  },
}))

import { recallSkippedToken } from './queueService'

describe('recallSkippedToken', () => {
  beforeEach(() => {
    rpcMock.mockReset()
  })

  it('calls recall_skipped_token RPC with action=waiting', async () => {
    const fakeToken = { id: 'tok-1', status: 'waiting', sequence: 4 }
    rpcMock.mockResolvedValueOnce({ data: fakeToken, error: null })

    const res = await recallSkippedToken('tok-1', 'waiting')
    expect(rpcMock).toHaveBeenCalledWith('recall_skipped_token', {
      p_token_id: 'tok-1',
      p_action: 'waiting',
    })
    expect(res).toEqual(fakeToken)
  })

  it('calls recall_skipped_token RPC with action=called', async () => {
    const fakeToken = { id: 'tok-1', status: 'called', sequence: 4, counter_number: 1 }
    rpcMock.mockResolvedValueOnce({ data: fakeToken, error: null })

    const res = await recallSkippedToken('tok-1', 'called')
    expect(rpcMock).toHaveBeenCalledWith('recall_skipped_token', {
      p_token_id: 'tok-1',
      p_action: 'called',
    })
    expect(res).toEqual(fakeToken)
  })

  it('throws clear error message when RPC rejects unauthorized caller', async () => {
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'Forbidden: only counter staff or administrators can recall skipped tokens.' },
    })

    await expect(recallSkippedToken('tok-1', 'waiting')).rejects.toThrow(
      'Forbidden: only counter staff or administrators can recall skipped tokens.'
    )
  })
})
