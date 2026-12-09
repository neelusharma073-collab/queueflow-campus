import { useEffect, useMemo, useState } from 'react'
import {
  PhoneCall,
  CheckCircle2,
  SkipForward,
  Play,
  Users,
  Headset,
  Loader2,
  AlertCircle,
  RotateCcw,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import {
  callNextToken,
  fetchProfilesForStaffOrAdmin,
  recallSkippedToken,
  updateTokenStatusStaff,
} from '@/services/queueService'
import { formatTime, formatTokenCode } from '@/lib/utils'
import { QueueStatusBadge, TokenStatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Profile, Queue, StaffAssignment, Token } from '@/types/database'
import { toast } from 'sonner'

interface CounterConsolePageProps {
  queues: Queue[]
  tokens: Token[]
  assignments: StaffAssignment[]
}

export function CounterConsolePage({
  queues,
  tokens,
  assignments,
}: CounterConsolePageProps) {
  const { user, profile } = useAuth()
  const [selectedQueueId, setSelectedQueueId] = useState<string>('')
  const [visitorProfiles, setVisitorProfiles] = useState<Record<string, Profile>>({})
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const isAdmin = profile?.role === 'admin'

  // Determine which queues this staff member is allowed to operate
  const myAssignments = useMemo(() => {
    if (!user) return []
    return assignments.filter((a) => a.staff_id === user.id)
  }, [assignments, user])

  const operableQueues = useMemo(() => {
    if (isAdmin) return queues
    const assignedIds = new Set(myAssignments.map((a) => a.queue_id))
    return queues.filter((q) => assignedIds.has(q.id))
  }, [queues, myAssignments, isAdmin])

  useEffect(() => {
    if (operableQueues.length > 0 && !operableQueues.some((q) => q.id === selectedQueueId)) {
      setSelectedQueueId(operableQueues[0].id)
    }
  }, [operableQueues, selectedQueueId])

  useEffect(() => {
    fetchProfilesForStaffOrAdmin()
      .then((list) => {
        const map: Record<string, Profile> = {}
        for (const p of list) map[p.id] = p
        setVisitorProfiles(map)
      })
      .catch(() => {
        // Non-fatal: fallback to anonymous visitor label if profiles query fails
      })
  }, [tokens.length])

  const activeQueue = operableQueues.find((q) => q.id === selectedQueueId)
  const myAssignment = myAssignments.find((a) => a.queue_id === selectedQueueId)
  const counterNumber = myAssignment?.counter_number ?? (isAdmin ? 1 : null)

  const queueTokens = useMemo(
    () => tokens.filter((t) => t.queue_id === selectedQueueId),
    [tokens, selectedQueueId]
  )

  const currentToken = useMemo(() => {
    if (!user) return undefined
    // Show token currently called/serving by this staff member or on this counter
    return queueTokens.find(
      (t) =>
        (t.status === 'called' || t.status === 'serving') &&
        (t.served_by === user.id || (counterNumber !== null && t.counter_number === counterNumber))
    )
  }, [queueTokens, user, counterNumber])

  const waitingTokens = useMemo(
    () =>
      queueTokens
        .filter((t) => t.status === 'waiting')
        .sort((a, b) => a.sequence - b.sequence || a.issued_at.localeCompare(b.issued_at)),
    [queueTokens]
  )

  const skippedTokens = useMemo(
    () =>
      queueTokens
        .filter((t) => t.status === 'skipped')
        .sort((a, b) => a.sequence - b.sequence || a.issued_at.localeCompare(b.issued_at)),
    [queueTokens]
  )

  const nextWaiting = waitingTokens[0]

  const handleCallNext = async () => {
    if (!activeQueue) return
    setActionLoading('call')
    try {
      const called = await callNextToken(activeQueue.id)
      toast.success(
        `Called ${formatTokenCode(activeQueue.code, called.sequence)} to Counter ${called.counter_number ?? 1}`
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to call next visitor')
    } finally {
      setActionLoading(null)
    }
  }

  const handleUpdateStatus = async (
    tokenId: string,
    newStatus: 'serving' | 'served' | 'skipped'
  ) => {
    setActionLoading(newStatus)
    try {
      const updated = await updateTokenStatusStaff(tokenId, newStatus)
      const label = activeQueue
        ? formatTokenCode(activeQueue.code, updated.sequence)
        : `#${updated.sequence}`
      toast.success(`Token ${label} marked as ${newStatus}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to mark token as ${newStatus}`)
    } finally {
      setActionLoading(null)
    }
  }

  const handleRecallSkipped = async (tokenId: string, action: 'waiting' | 'called') => {
    setActionLoading(`recall-${action}-${tokenId}`)
    try {
      const updated = await recallSkippedToken(tokenId, action)
      const label = activeQueue
        ? formatTokenCode(activeQueue.code, updated.sequence)
        : `#${updated.sequence}`
      toast.success(
        action === 'waiting'
          ? `Token ${label} returned to waiting queue`
          : `Recalled ${label} to Counter ${updated.counter_number ?? 1}`
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to recall skipped token')
    } finally {
      setActionLoading(null)
    }
  }

  if (operableQueues.length === 0) {
    return (
      <Card className="p-12 text-center max-w-xl mx-auto mt-8">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <AlertCircle className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-slate-900">No Assigned Counter Queue</h2>
        <p className="mt-2 text-sm text-slate-500">
          Your staff account does not have a counter assignment for today yet. Ask an Administrator to assign you to a department counter in the Admin Dashboard.
        </p>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-950">Counter Console</h1>
          <p className="text-sm text-slate-500">
            FIFO queue processing with atomic server-side visitor claiming.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Select value={selectedQueueId} onValueChange={setSelectedQueueId}>
            <SelectTrigger className="w-[260px] bg-white">
              <SelectValue placeholder="Select assigned queue" />
            </SelectTrigger>
            <SelectContent>
              {operableQueues.map((q) => (
                <SelectItem key={q.id} value={q.id}>
                  {q.name} ({q.code})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {activeQueue && <QueueStatusBadge status={activeQueue.status} />}
        </div>
      </div>

      {/* Counter Status + Current & Next Cards */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Active Counter Card */}
        <Card className="lg:col-span-7 overflow-hidden border-slate-200 shadow-md">
          <div className="bg-navy-950 px-6 py-4 text-white flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/20 text-blue-400 ring-1 ring-blue-400/30">
                <Headset className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                  {activeQueue?.name}
                </p>
                <p className="text-sm font-bold">Counter #{counterNumber ?? 1}</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {currentToken ? 'Busy' : 'Ready for Next'}
            </span>
          </div>

          <CardContent className="p-6 space-y-6">
            {currentToken ? (
              <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                      Current Serving Token
                    </p>
                    <p className="mt-1 font-mono text-5xl font-extrabold text-navy-950">
                      {formatTokenCode(activeQueue?.code, currentToken.sequence)}
                    </p>
                    <p className="mt-2 text-sm text-slate-600">
                      Visitor:{' '}
                      <span className="font-semibold text-slate-900">
                        {visitorProfiles[currentToken.user_id]?.full_name || 'Campus Visitor'}
                      </span>
                      {visitorProfiles[currentToken.user_id]?.university_id && (
                        <span className="ml-2 font-mono text-xs text-slate-500">
                          ({visitorProfiles[currentToken.user_id].university_id})
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Called at {formatTime(currentToken.called_at)}
                    </p>
                  </div>
                  <TokenStatusBadge status={currentToken.status} />
                </div>

                {/* Staff Controls for Active Token */}
                <div className="mt-6 flex flex-wrap gap-3">
                  {currentToken.status === 'called' && (
                    <Button
                      variant="navy"
                      onClick={() => handleUpdateStatus(currentToken.id, 'serving')}
                      disabled={actionLoading !== null}
                    >
                      {actionLoading === 'serving' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Play className="h-4 w-4" />
                      )}
                      Start Serving
                    </Button>
                  )}

                  <Button
                    variant="success"
                    onClick={() => handleUpdateStatus(currentToken.id, 'served')}
                    disabled={actionLoading !== null}
                  >
                    {actionLoading === 'served' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Mark as Served
                  </Button>

                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="outline"
                        className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                        disabled={actionLoading !== null}
                      >
                        <SkipForward className="h-4 w-4" />
                        Skip Visitor
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          Skip token {formatTokenCode(activeQueue?.code, currentToken.sequence)}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          This marks the visitor as <strong>Skipped</strong> and frees your counter to call the next waiting visitor. This action cannot be undone.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => handleUpdateStatus(currentToken.id, 'skipped')}
                          className="bg-red-600 hover:bg-red-700"
                        >
                          Confirm Skip
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center">
                <p className="text-sm font-medium text-slate-600">
                  No visitor currently called at Counter #{counterNumber ?? 1}.
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Click “Call Next Visitor” to claim the earliest waiting token in FIFO order.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
              <div className="text-sm text-slate-600">
                Waiting in queue:{' '}
                <span className="font-bold text-slate-900">{waitingTokens.length}</span>
              </div>
              <Button
                size="lg"
                onClick={handleCallNext}
                disabled={
                  Boolean(currentToken) ||
                  waitingTokens.length === 0 ||
                  activeQueue?.status === 'inactive' ||
                  actionLoading !== null
                }
              >
                {actionLoading === 'call' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PhoneCall className="h-4 w-4" />
                )}
                Call Next Visitor
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Next Waiting Preview Card */}
        <Card className="lg:col-span-5 flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-blue-600" />
              Next Waiting Visitor
            </CardTitle>
            <CardDescription>
              Next eligible token selected strictly by arrival sequence (FIFO).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col justify-center">
            {nextWaiting ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Next in Line
                  </span>
                  <TokenStatusBadge status={nextWaiting.status} />
                </div>
                <p className="mt-2 font-mono text-4xl font-extrabold text-navy-900">
                  {formatTokenCode(activeQueue?.code, nextWaiting.sequence)}
                </p>
                <p className="mt-2 text-sm font-medium text-slate-800">
                  {visitorProfiles[nextWaiting.user_id]?.full_name || 'Campus Visitor'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Joined at {formatTime(nextWaiting.issued_at)}
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
                Queue is currently clear. No waiting visitors.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Waiting & Skipped Queue Tables */}
      <Tabs defaultValue="waiting" className="space-y-4">
        <TabsList>
          <TabsTrigger value="waiting">Waiting Queue ({waitingTokens.length})</TabsTrigger>
          <TabsTrigger value="skipped">Skipped Tokens ({skippedTokens.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="waiting" className="mt-0">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Waiting Queue ({waitingTokens.length})</CardTitle>
              <CardDescription>
                Ordered sequentially by token issuance for {activeQueue?.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {waitingTokens.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No waiting tokens in this queue right now.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Position</TableHead>
                      <TableHead>Token</TableHead>
                      <TableHead>Visitor</TableHead>
                      <TableHead>Campus ID</TableHead>
                      <TableHead>Issued At</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {waitingTokens.map((token, idx) => {
                      const visitor = visitorProfiles[token.user_id]
                      return (
                        <TableRow key={token.id}>
                          <TableCell className="font-semibold text-slate-500">#{idx + 1}</TableCell>
                          <TableCell className="font-mono font-bold text-navy-900">
                            {formatTokenCode(activeQueue?.code, token.sequence)}
                          </TableCell>
                          <TableCell className="font-medium text-slate-900">
                            {visitor?.full_name || 'Campus Visitor'}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-slate-500">
                            {visitor?.university_id || '—'}
                          </TableCell>
                          <TableCell>{formatTime(token.issued_at)}</TableCell>
                          <TableCell>
                            <TokenStatusBadge status={token.status} />
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="skipped" className="mt-0">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Skipped Tokens ({skippedTokens.length})</CardTitle>
              <CardDescription>
                Return a skipped visitor to the waiting queue or call them directly to your counter.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {skippedTokens.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No skipped tokens in {activeQueue?.name} today.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Token</TableHead>
                      <TableHead>Visitor</TableHead>
                      <TableHead>Campus ID</TableHead>
                      <TableHead>Issued At</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Recall Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {skippedTokens.map((token) => {
                      const visitor = visitorProfiles[token.user_id]
                      const isWaitingRecall = actionLoading === `recall-waiting-${token.id}`
                      const isCallRecall = actionLoading === `recall-called-${token.id}`
                      return (
                        <TableRow key={token.id}>
                          <TableCell className="font-mono font-bold text-navy-900">
                            {formatTokenCode(activeQueue?.code, token.sequence)}
                          </TableCell>
                          <TableCell className="font-medium text-slate-900">
                            {visitor?.full_name || 'Campus Visitor'}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-slate-500">
                            {visitor?.university_id || '—'}
                          </TableCell>
                          <TableCell>{formatTime(token.issued_at)}</TableCell>
                          <TableCell>
                            <TokenStatusBadge status={token.status} />
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={actionLoading !== null || activeQueue?.status === 'inactive'}
                                onClick={() => handleRecallSkipped(token.id, 'waiting')}
                              >
                                {isWaitingRecall ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-3.5 w-3.5" />
                                )}
                                Return to Waiting
                              </Button>
                              <Button
                                size="sm"
                                disabled={
                                  Boolean(currentToken) ||
                                  activeQueue?.status === 'inactive' ||
                                  actionLoading !== null
                                }
                                onClick={() => handleRecallSkipped(token.id, 'called')}
                                title={
                                  currentToken
                                    ? 'Finish or skip your current token before calling again'
                                    : 'Call this visitor directly to your counter'
                                }
                              >
                                {isCallRecall ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <PhoneCall className="h-3.5 w-3.5" />
                                )}
                                Call Again
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
