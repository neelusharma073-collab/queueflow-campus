import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Users,
  Clock,
  ArrowRight,
  Search,
  Ticket,
  Loader2,
  Building2,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { issueToken } from '@/services/queueService'
import { formatMinutes, formatTokenCode } from '@/lib/utils'
import { QueueStatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { PublicBoardToken, Queue, Token } from '@/types/database'
import { toast } from 'sonner'

interface JoinQueuePageProps {
  queues: Queue[]
  boardTokens: PublicBoardToken[]
  myTokens: Token[]
  loading: boolean
  error: string | null
  onRefresh: () => void
}

export function JoinQueuePage({
  queues,
  boardTokens,
  myTokens,
  loading,
  error,
  onRefresh,
}: JoinQueuePageProps) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active'>('all')
  const [joiningQueueId, setJoiningQueueId] = useState<string | null>(null)

  const filteredQueues = useMemo(() => {
    return queues.filter((q) => {
      const matchesSearch =
        q.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        q.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
        q.description.toLowerCase().includes(searchQuery.toLowerCase())
      const matchesStatus = statusFilter === 'all' || q.status === 'active'
      return matchesSearch && matchesStatus
    })
  }, [queues, searchQuery, statusFilter])

  const handleJoin = async (queue: Queue) => {
    if (!user) {
      toast.info('Please sign in to join a queue and receive a token.')
      navigate('/auth', { state: { from: '/queues' } })
      return
    }

    setJoiningQueueId(queue.id)
    try {
      const newToken = await issueToken(queue.id)
      const formatted = formatTokenCode(queue.code, newToken.sequence)
      toast.success(`Token ${formatted} issued for ${queue.name}!`)
      navigate('/my-token')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not join queue'
      toast.error(msg)
    } finally {
      setJoiningQueueId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Hero */}
      <div className="rounded-2xl bg-navy-950 p-6 sm:p-8 text-white shadow-lg relative overflow-hidden">
        <div className="absolute right-0 top-0 h-full w-1/3 bg-gradient-to-l from-blue-600/20 to-transparent pointer-events-none" />
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-3 py-1 text-xs font-semibold text-blue-300 ring-1 ring-blue-400/30">
              Campus Service Desks
            </span>
            <h1 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight">
              Join a University Queue
            </h1>
            <p className="mt-1.5 text-sm text-slate-300 max-w-2xl">
              Select a campus department below to receive a real-time sequential digital token and track your waiting position from anywhere.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={onRefresh}
            className="border-navy-700 bg-navy-900/80 text-slate-200 hover:bg-navy-800 hover:text-white self-start sm:self-center"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh Queues
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search departments (e.g. Examination, Accounts, Library)..."
            className="pl-9 bg-white"
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={statusFilter === 'all' ? 'navy' : 'outline'}
            onClick={() => setStatusFilter('all')}
          >
            All Departments ({queues.length})
          </Button>
          <Button
            size="sm"
            variant={statusFilter === 'active' ? 'default' : 'outline'}
            onClick={() => setStatusFilter('active')}
          >
            Active Only ({queues.filter((q) => q.status === 'active').length})
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Queue Cards Grid */}
      {loading ? (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <Card key={idx} className="p-6 space-y-4">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <div className="grid grid-cols-3 gap-3 pt-2">
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
              </div>
              <Skeleton className="h-10 w-full" />
            </Card>
          ))}
        </div>
      ) : filteredQueues.length === 0 ? (
        <Card className="p-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <Building2 className="h-6 w-6" />
          </div>
          <h3 className="mt-4 text-lg font-semibold text-slate-900">No queues available</h3>
          <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
            {queues.length === 0
              ? 'No queues have been initialized for today yet. An Administrator can create or seed today’s campus queues in the Admin Dashboard.'
              : 'No departments matched your current search or filter.'}
          </p>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredQueues.map((queue) => {
            const queueTokens = boardTokens.filter((t) => t.queue_id === queue.id)
            const waitingTokens = queueTokens.filter((t) => t.status === 'waiting')
            const servingTokens = queueTokens
              .filter((t) => t.status === 'serving' || t.status === 'called')
              .sort((a, b) => (b.called_at ?? '').localeCompare(a.called_at ?? ''))

            const currentServing = servingTokens[0]
            const myActiveToken = user
              ? myTokens.find(
                  (t) =>
                    t.queue_id === queue.id &&
                    t.user_id === user.id &&
                    (t.status === 'waiting' || t.status === 'called' || t.status === 'serving')
                )
              : undefined

            const estWaitMinutes = (waitingTokens.length + 1) * queue.avg_service_minutes

            return (
              <Card
                key={queue.id}
                className="flex flex-col justify-between border-slate-200/90 hover:border-blue-300 hover:shadow-md transition-all duration-200"
              >
                <CardHeader className="pb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="inline-block rounded-md bg-navy-900 px-2 py-0.5 font-mono text-[11px] font-bold tracking-wider text-white">
                        {queue.code}
                      </span>
                      <CardTitle className="mt-2 text-lg">{queue.name}</CardTitle>
                    </div>
                    <QueueStatusBadge status={queue.status} />
                  </div>
                  <CardDescription className="line-clamp-2 min-h-[2.5rem]">
                    {queue.description || 'Campus department counter service'}
                  </CardDescription>
                </CardHeader>

                <CardContent className="pb-5">
                  <div className="grid grid-cols-3 gap-2.5 rounded-xl bg-slate-50 p-3 border border-slate-100">
                    <div>
                      <p className="text-[11px] font-medium text-slate-500">Now Serving</p>
                      <p className="mt-1 font-mono text-base font-bold text-navy-900">
                        {currentServing
                          ? formatTokenCode(queue.code, currentServing.sequence)
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                        <Users className="h-3 w-3 text-blue-600" />
                        Waiting
                      </p>
                      <p className="mt-1 text-base font-bold text-slate-900">
                        {waitingTokens.length}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                        <Clock className="h-3 w-3 text-blue-600" />
                        Est. Wait
                      </p>
                      <p className="mt-1 text-base font-bold text-blue-600">
                        {formatMinutes(estWaitMinutes)}
                      </p>
                    </div>
                  </div>
                </CardContent>

                <CardFooter className="pt-0">
                  {myActiveToken ? (
                    <Button
                      variant="navy"
                      className="w-full"
                      onClick={() => navigate('/my-token')}
                    >
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      Active Token: {formatTokenCode(queue.code, myActiveToken.sequence)}
                    </Button>
                  ) : (
                    <Button
                      className="w-full"
                      disabled={queue.status !== 'active' || joiningQueueId === queue.id}
                      onClick={() => handleJoin(queue)}
                    >
                      {joiningQueueId === queue.id ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Issuing Token...
                        </>
                      ) : queue.status !== 'active' ? (
                        `Queue ${queue.status}`
                      ) : (
                        <>
                          <Ticket className="h-4 w-4" />
                          Join Queue
                          <ArrowRight className="h-4 w-4 ml-auto" />
                        </>
                      )}
                    </Button>
                  )}
                </CardFooter>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
