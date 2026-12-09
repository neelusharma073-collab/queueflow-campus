import { useCallback, useEffect, useState } from 'react'
import { isSupabaseConfigured, supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import {
  fetchStaffAssignments,
  fetchTodayBoardTokens,
  fetchTodayQueues,
  fetchTodayTokens,
} from '@/services/queueService'
import type { PublicBoardToken, Queue, StaffAssignment, Token } from '@/types/database'

export type RealtimeStatus = 'connected' | 'connecting' | 'disconnected'

export function useQueueRealtime() {
  const { user, profile } = useAuth()
  const [queues, setQueues] = useState<Queue[]>([])
  const [boardTokens, setBoardTokens] = useState<PublicBoardToken[]>([])
  const [tokens, setTokens] = useState<Token[]>([])
  const [assignments, setAssignments] = useState<StaffAssignment[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting')

  const isStaffOrAdmin = profile?.role === 'staff' || profile?.role === 'admin'

  const refresh = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false)
      setRealtimeStatus('disconnected')
      return
    }

    try {
      setError(null)
      const [qData, bData, tData, aData] = await Promise.all([
        fetchTodayQueues(),
        fetchTodayBoardTokens(),
        user ? fetchTodayTokens() : Promise.resolve([] as Token[]),
        isStaffOrAdmin ? fetchStaffAssignments() : Promise.resolve([] as StaffAssignment[]),
      ])
      setQueues(qData)
      setBoardTokens(bData)
      setTokens(tData)
      setAssignments(aData)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load queue data'
      setError(msg)
    } finally {
      setLoading(false)
    }
  }, [user, isStaffOrAdmin])

  useEffect(() => {
    refresh()
  }, [refresh])

  useEffect(() => {
    if (!isSupabaseConfigured) return

    setRealtimeStatus('connecting')

    const channel = supabase
      .channel(`queueflow-realtime-${user?.id ?? 'anon'}-${profile?.role ?? 'public'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'public_board_tokens' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const inserted = payload.new as PublicBoardToken
            setBoardTokens((prev) => {
              if (prev.some((t) => t.id === inserted.id)) return prev
              return [...prev, inserted].sort((a, b) => a.sequence - b.sequence)
            })
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as PublicBoardToken
            setBoardTokens((prev) =>
              prev.map((t) => (t.id === updated.id ? updated : t))
            )
          } else if (payload.eventType === 'DELETE') {
            const removed = payload.old as { id: string }
            setBoardTokens((prev) => prev.filter((t) => t.id !== removed.id))
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'queues' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const inserted = payload.new as Queue
            setQueues((prev) => {
              if (prev.some((q) => q.id === inserted.id)) return prev
              return [...prev, inserted]
            })
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Queue
            setQueues((prev) =>
              prev.map((q) => (q.id === updated.id ? updated : q))
            )
          } else if (payload.eventType === 'DELETE') {
            const removed = payload.old as { id: string }
            setQueues((prev) => prev.filter((q) => q.id !== removed.id))
          }
        }
      )

    if (user) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tokens' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const inserted = payload.new as Token
            setTokens((prev) => {
              if (prev.some((t) => t.id === inserted.id)) return prev
              return [...prev, inserted].sort((a, b) => a.sequence - b.sequence)
            })
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Token
            setTokens((prev) =>
              prev.map((t) => (t.id === updated.id ? updated : t))
            )
          } else if (payload.eventType === 'DELETE') {
            const removed = payload.old as { id: string }
            setTokens((prev) => prev.filter((t) => t.id !== removed.id))
          }
        }
      )
    }

    if (isStaffOrAdmin) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'staff_assignments' },
        () => {
          fetchStaffAssignments().then(setAssignments).catch(console.error)
        }
      )
    }

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        setRealtimeStatus('connected')
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
        setRealtimeStatus('disconnected')
      }
    })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user, profile?.role, isStaffOrAdmin])

  return {
    queues,
    boardTokens,
    tokens,
    assignments,
    loading,
    error,
    realtimeStatus,
    refresh,
  }
}
