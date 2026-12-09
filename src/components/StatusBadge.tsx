import { Badge } from '@/components/ui/badge'
import type { QueueStatus, TokenStatus } from '@/types/database'

export function QueueStatusBadge({ status }: { status: QueueStatus }) {
  switch (status) {
    case 'active':
      return (
        <Badge variant="success">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Active
        </Badge>
      )
    case 'paused':
      return (
        <Badge variant="warning">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Paused
        </Badge>
      )
    case 'inactive':
      return (
        <Badge variant="secondary">
          <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
          Inactive
        </Badge>
      )
  }
}

export function TokenStatusBadge({ status }: { status: TokenStatus }) {
  switch (status) {
    case 'waiting':
      return (
        <Badge variant="default">
          <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-pulse" />
          Waiting
        </Badge>
      )
    case 'called':
      return (
        <Badge variant="warning">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-ping" />
          Called
        </Badge>
      )
    case 'serving':
      return (
        <Badge variant="purple">
          <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
          Serving
        </Badge>
      )
    case 'served':
      return (
        <Badge variant="success">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Served
        </Badge>
      )
    case 'cancelled':
      return (
        <Badge variant="secondary">
          Cancelled
        </Badge>
      )
    case 'skipped':
      return (
        <Badge variant="destructive">
          Skipped
        </Badge>
      )
  }
}
