import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Ticket,
  Users,
  Clock,
  BellRing,
  XCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  History,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { cancelMyToken } from '@/services/queueService'
import { formatMinutes, formatTime, formatTokenCode } from '@/lib/utils'
import { TokenStatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import type { PublicBoardToken, Queue, Token } from '@/types/database'
import { toast } from 'sonner'

interface MyTokenPageProps {
  queues: Queue[]
  boardTokens: PublicBoardToken[]
  myTokens: Token[]
  loading: boolean
}

export function MyTokenPage({ queues, boardTokens, myTokens, loading }: MyTokenPageProps) {
  const { user } = useAuth()
  const [cancellingId, setCancellingId] = useState<string | null>(null)

  const ownTokens = useMemo(() => {
    if (!user) return []
    return myTokens
      .filter((t) => t.user_id === user.id)
      .sort((a, b) => b.issued_at.localeCompare(a.issued_at))
  }, [myTokens, user])

  const activeTokens = ownTokens.filter(
    (t) => t.status === 'waiting' || t.status === 'called' || t.status === 'serving'
  )
  const pastTokens = ownTokens.filter(
    (t) => t.status === 'served' || t.status === 'cancelled' || t.status === 'skipped'
  )

  const handleCancel = async (tokenId: string) => {
    setCancellingId(tokenId)
    try {
      await cancelMyToken(tokenId)
      toast.success('Your waiting token has been cancelled.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to cancel token')
    } finally {
      setCancellingId(null)
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-950">My Digital Tokens</h1>
          <p className="text-sm text-slate-500">
            Live position, serving counter, and estimated wait time updated automatically in real time.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to="/queues">
            Join Another Queue
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </div>

      {activeTokens.length === 0 ? (
        <Card className="p-12 text-center border-dashed border-2 border-slate-200 bg-white/80">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
            <Ticket className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900">
            No active queue tokens
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
            You are not currently waiting in any campus queue. Browse available university departments to get a sequential token.
          </p>
          <Button asChild className="mt-6">
            <Link to="/queues">
              Browse Campus Queues
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {activeTokens.map((token) => {
            const queue = queues.find((q) => q.id === token.queue_id)
            const queueTokens = boardTokens.filter((t) => t.queue_id === token.queue_id)

            const currentlyServing = queueTokens
              .filter((t) => t.status === 'serving' || t.status === 'called')
              .sort((a, b) => (b.called_at ?? '').localeCompare(a.called_at ?? ''))[0]

            const peopleAhead = queueTokens.filter(
              (t) => t.status === 'waiting' && t.sequence < token.sequence
            ).length

            const totalInLine = Math.max(
              1,
              queueTokens.filter(
                (t) => t.status === 'waiting' && t.sequence <= token.sequence
              ).length
            )
            const progressValue =
              token.status === 'called' || token.status === 'serving'
                ? 100
                : Math.max(12, Math.round(((totalInLine - peopleAhead) / (peopleAhead + 2)) * 100))

            const estWait = (peopleAhead + 1) * (queue?.avg_service_minutes ?? 5)
            const formattedCode = formatTokenCode(queue?.code, token.sequence)

            return (
              <Card
                key={token.id}
                className="overflow-hidden border-slate-200 shadow-lg shadow-slate-200/50"
              >
                {/* Top Navy Ticket Header */}
                <div className="bg-navy-950 p-6 text-white relative overflow-hidden">
                  <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-blue-500/20 blur-2xl" />
                  <div className="relative z-10 flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-widest text-blue-300">
                        {queue?.name ?? 'Department Queue'}
                      </p>
                      <div className="mt-2 font-mono text-5xl sm:text-6xl font-extrabold tracking-tight text-white">
                        {formattedCode}
                      </div>
                      <p className="mt-2 text-xs text-slate-400">
                        Issued at {formatTime(token.issued_at)}
                      </p>
                    </div>
                    <TokenStatusBadge status={token.status} />
                  </div>
                </div>

                {/* Callout Banner if Called or Serving */}
                {(token.status === 'called' || token.status === 'serving') && (
                  <div className="flex items-center gap-3 bg-amber-50 border-b border-amber-200 px-6 py-3 text-amber-900">
                    <BellRing className="h-5 w-5 text-amber-600 animate-bounce shrink-0" />
                    <div className="text-sm font-medium">
                      {token.status === 'called'
                        ? `Your number is being called! Proceed to Counter ${token.counter_number ?? 1}.`
                        : `Currently being served at Counter ${token.counter_number ?? 1}.`}
                    </div>
                  </div>
                )}

                <CardContent className="p-6 space-y-6">
                  {/* Live Metrics */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-100">
                      <p className="text-xs text-slate-500">Now Serving</p>
                      <p className="mt-1 font-mono text-lg font-bold text-navy-900">
                        {currentlyServing
                          ? formatTokenCode(queue?.code, currentlyServing.sequence)
                          : '—'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-100">
                      <p className="text-xs text-slate-500 flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 text-blue-600" />
                        Ahead
                      </p>
                      <p className="mt-1 text-lg font-bold text-slate-900">
                        {token.status === 'waiting' ? peopleAhead : 0}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-100">
                      <p className="text-xs text-slate-500 flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-blue-600" />
                        Est. Wait
                      </p>
                      <p className="mt-1 text-lg font-bold text-blue-600">
                        {token.status === 'waiting' ? formatMinutes(estWait) : 'Now'}
                      </p>
                    </div>
                  </div>

                  {/* Queue Progress Bar */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-600">Queue Progress</span>
                      <span className="font-semibold text-blue-600">
                        {token.status === 'waiting'
                          ? peopleAhead === 0
                            ? 'You are next in line!'
                            : `${peopleAhead} ${peopleAhead === 1 ? 'person' : 'people'} ahead`
                          : 'At Counter'}
                      </span>
                    </div>
                    <Progress value={progressValue} />
                  </div>

                  {/* Cancel Action (only while waiting) */}
                  {token.status === 'waiting' && (
                    <div className="pt-2 border-t border-slate-100 flex justify-end">
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                            disabled={cancellingId === token.id}
                          >
                            {cancellingId === token.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <XCircle className="h-4 w-4" />
                            )}
                            Cancel Token
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Cancel token {formattedCode}?</AlertDialogTitle>
                            <AlertDialogDescription>
                              You will lose your current position in the {queue?.name} queue. You can always rejoin later for a new token number.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Keep Token</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleCancel(token.id)}
                              className="bg-red-600 hover:bg-red-700"
                            >
                              Yes, Cancel Token
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Past / Completed Tokens Today */}
      {pastTokens.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <History className="h-4 w-4 text-slate-400" />
              Today’s Completed & Past Tokens
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100">
            {pastTokens.map((token) => {
              const queue = queues.find((q) => q.id === token.queue_id)
              return (
                <div
                  key={token.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold text-navy-900 bg-slate-100 px-2.5 py-1 rounded-lg">
                      {formatTokenCode(queue?.code, token.sequence)}
                    </span>
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        {queue?.name ?? 'Department'}
                      </p>
                      <p className="text-xs text-slate-500">
                        Issued {formatTime(token.issued_at)}
                        {token.served_at ? ` • Served ${formatTime(token.served_at)}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {token.status === 'served' && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    )}
                    <TokenStatusBadge status={token.status} />
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
