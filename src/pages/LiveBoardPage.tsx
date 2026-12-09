import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Maximize2,
  Minimize2,
  Radio,
  ArrowLeft,
  Users,
  CheckCircle2,
  Clock,
  Volume2,
} from 'lucide-react'
import { QueueFlowLogo } from '@/components/QueueFlowLogo'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { formatTime, formatTokenCode } from '@/lib/utils'
import type { RealtimeStatus } from '@/hooks/useQueueRealtime'
import type { PublicBoardToken, Queue } from '@/types/database'

interface LiveBoardPageProps {
  queues: Queue[]
  tokens: PublicBoardToken[]
  realtimeStatus: RealtimeStatus
}

export function LiveBoardPage({ queues, tokens, realtimeStatus }: LiveBoardPageProps) {
  const [clock, setClock] = useState(new Date())
  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen()
    } else {
      await document.exitFullscreen()
    }
  }

  const activeNow = tokens
    .filter((t) => t.status === 'called' || t.status === 'serving')
    .sort((a, b) => (b.called_at ?? '').localeCompare(a.called_at ?? ''))

  const recentlyCalled = tokens
    .filter((t) => t.called_at && (t.status === 'called' || t.status === 'serving' || t.status === 'served'))
    .sort((a, b) => (b.called_at ?? '').localeCompare(a.called_at ?? ''))
    .slice(0, 6)

  const nextWaiting = tokens
    .filter((t) => t.status === 'waiting')
    .sort((a, b) => a.sequence - b.sequence || a.issued_at.localeCompare(b.issued_at))
    .slice(0, 8)

  const totalWaiting = tokens.filter((t) => t.status === 'waiting').length
  const totalServed = tokens.filter((t) => t.status === 'served').length

  return (
    <div className="min-h-screen bg-navy-950 text-white p-4 sm:p-6 lg:p-8 flex flex-col gap-6">
      {/* TV Header Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-navy-800 bg-navy-900/90 px-6 py-4 shadow-lg">
        <div className="flex items-center gap-4">
          <QueueFlowLogo dark size="lg" />
          <div className="hidden sm:block h-8 w-px bg-navy-800" />
          <div className="hidden sm:block">
            <h1 className="text-lg font-bold tracking-tight text-white">
              Live Campus Queue Display
            </h1>
            <p className="text-xs text-slate-400">
              Watch your token number and counter assignment
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-full border border-navy-700 bg-navy-950 px-3.5 py-1.5 text-xs font-semibold">
            <Radio
              className={`h-3.5 w-3.5 ${
                realtimeStatus === 'connected'
                  ? 'text-emerald-400 animate-pulse'
                  : 'text-amber-400'
              }`}
            />
            <span className={realtimeStatus === 'connected' ? 'text-emerald-300' : 'text-amber-300'}>
              {realtimeStatus === 'connected' ? 'LIVE SYNC' : realtimeStatus.toUpperCase()}
            </span>
          </div>

          <div className="font-mono text-lg sm:text-xl font-bold text-blue-300 tabular-nums">
            {clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={toggleFullscreen}
            className="border-navy-700 bg-navy-800 text-white hover:bg-navy-700"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            <span className="hidden md:inline">{isFullscreen ? 'Exit TV Mode' : 'Fullscreen'}</span>
          </Button>

          <Button
            asChild
            variant="ghost"
            size="sm"
            className="text-slate-300 hover:bg-navy-800 hover:text-white"
          >
            <Link to="/queues">
              <ArrowLeft className="h-4 w-4" />
              Portal
            </Link>
          </Button>
        </div>
      </header>

      {/* Live Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-navy-800 bg-navy-900/70 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Now Serving</p>
            <p className="mt-1 text-3xl font-extrabold text-blue-400">{activeNow.length}</p>
          </div>
          <Volume2 className="h-8 w-8 text-blue-500/50" />
        </div>
        <div className="rounded-2xl border border-navy-800 bg-navy-900/70 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Waiting Visitors</p>
            <p className="mt-1 text-3xl font-extrabold text-white">{totalWaiting}</p>
          </div>
          <Users className="h-8 w-8 text-slate-500/60" />
        </div>
        <div className="rounded-2xl border border-navy-800 bg-navy-900/70 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Served Today</p>
            <p className="mt-1 text-3xl font-extrabold text-emerald-400">{totalServed}</p>
          </div>
          <CheckCircle2 className="h-8 w-8 text-emerald-500/50" />
        </div>
        <div className="rounded-2xl border border-navy-800 bg-navy-900/70 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Active Counters</p>
            <p className="mt-1 text-3xl font-extrabold text-white">
              {queues.filter((q) => q.status === 'active').length}
            </p>
          </div>
          <Clock className="h-8 w-8 text-blue-500/50" />
        </div>
      </div>

      {/* Main TV Grid */}
      <div className="grid flex-1 gap-6 lg:grid-cols-12">
        {/* Left 7 Cols: Currently Serving Spotlight */}
        <section className="lg:col-span-7 flex flex-col gap-4 rounded-2xl border border-blue-500/30 bg-gradient-to-b from-navy-900 to-navy-950 p-6 shadow-xl">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold uppercase tracking-wider text-blue-300">
              Currently Serving
            </h2>
            <Badge className="bg-blue-600/20 border-blue-400/30 text-blue-200">
              Proceed to Counter
            </Badge>
          </div>

          {activeNow.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
              <p className="text-2xl font-bold text-slate-400">No tokens currently at counter</p>
              <p className="mt-2 text-sm text-slate-500">
                Waiting tokens will appear here immediately when staff calls the next visitor.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {activeNow.map((token, idx) => {
                const queue = queues.find((q) => q.id === token.queue_id)
                return (
                  <div
                    key={token.id}
                    className={`rounded-2xl border p-6 transition-all ${
                      idx === 0
                        ? 'border-blue-400 bg-blue-600/15 shadow-lg shadow-blue-600/15 sm:col-span-2'
                        : 'border-navy-700 bg-navy-900/90'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold uppercase tracking-wider text-blue-300">
                          {queue?.name ?? 'Department'}
                        </p>
                        <p
                          className={`mt-2 font-mono font-extrabold tracking-tight text-white ${
                            idx === 0 ? 'text-6xl sm:text-7xl' : 'text-4xl sm:text-5xl'
                          }`}
                        >
                          {formatTokenCode(queue?.code, token.sequence)}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="inline-block rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold uppercase tracking-wider text-white shadow">
                          Counter {token.counter_number ?? 1}
                        </span>
                        <p className="mt-2 text-xs font-medium uppercase tracking-wider text-emerald-300">
                          {token.status === 'called' ? 'Calling Now' : 'Serving'}
                        </p>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Recently Called Strip */}
          <div className="mt-auto pt-4 border-t border-navy-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
              Recently Called Tokens
            </h3>
            {recentlyCalled.length === 0 ? (
              <p className="text-sm text-slate-500">No calls recorded yet today.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {recentlyCalled.map((token) => {
                  const queue = queues.find((q) => q.id === token.queue_id)
                  return (
                    <div
                      key={token.id}
                      className="flex items-center justify-between rounded-xl border border-navy-800 bg-navy-900/80 px-3.5 py-2.5"
                    >
                      <div>
                        <p className="font-mono text-base font-bold text-white">
                          {formatTokenCode(queue?.code, token.sequence)}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate max-w-[120px]">
                          {queue?.name}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-semibold text-blue-300">
                          C-{token.counter_number ?? 1}
                        </span>
                        <p className="text-[10px] text-slate-500">{formatTime(token.called_at)}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right 5 Cols: Next Waiting Tokens & Department Breakdown */}
        <section className="lg:col-span-5 flex flex-col gap-4 rounded-2xl border border-navy-800 bg-navy-900/70 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold uppercase tracking-wider text-slate-200">
              Next Waiting
            </h2>
            <span className="text-xs font-semibold text-slate-400">FIFO Queue Order</span>
          </div>

          {nextWaiting.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-12 text-center text-slate-500">
              No visitors currently waiting in line.
            </div>
          ) : (
            <div className="space-y-2.5">
              {nextWaiting.map((token, idx) => {
                const queue = queues.find((q) => q.id === token.queue_id)
                return (
                  <div
                    key={token.id}
                    className="flex items-center justify-between rounded-xl border border-navy-800 bg-navy-950/70 px-4 py-3"
                  >
                    <div className="flex items-center gap-3.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-navy-800 text-xs font-bold text-slate-300">
                        {idx + 1}
                      </span>
                      <div>
                        <p className="font-mono text-xl font-bold text-white">
                          {formatTokenCode(queue?.code, token.sequence)}
                        </p>
                        <p className="text-xs text-slate-400">{queue?.name}</p>
                      </div>
                    </div>
                    <span className="text-xs font-medium text-blue-300">
                      Issued {formatTime(token.issued_at)}
                    </span>
                  </div>
                )
              })}
            </div>
          )}

          {/* Department Waiting Totals */}
          <div className="mt-auto pt-4 border-t border-navy-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
              Department Queue Load
            </h3>
            <div className="space-y-2">
              {queues.map((q) => {
                const waiting = tokens.filter(
                  (t) => t.queue_id === q.id && t.status === 'waiting'
                ).length
                return (
                  <div key={q.id} className="flex items-center justify-between text-sm">
                    <span className="text-slate-300 truncate">{q.name}</span>
                    <span className="font-mono font-bold text-white">
                      {waiting} <span className="text-xs font-normal text-slate-400">waiting</span>
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
