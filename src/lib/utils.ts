import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatTokenCode(code: string | undefined, sequence: number): string {
  const prefix = (code || 'Q').toUpperCase()
  return `${prefix}-${String(sequence).padStart(3, '0')}`
}

export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return '< 1 min'
  if (minutes < 60) return `~${minutes} min`
  const hrs = Math.floor(minutes / 60)
  const mins = minutes % 60
  return mins === 0 ? `~${hrs} hr` : `~${hrs}h ${mins}m`
}

export function formatTime(isoString: string | null | undefined): string {
  if (!isoString) return '—'
  return new Date(isoString).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function getTodayIsoDate(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
