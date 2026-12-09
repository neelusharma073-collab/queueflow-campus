import { cn } from '@/lib/utils'

interface QueueFlowLogoProps {
  className?: string
  showWordmark?: boolean
  dark?: boolean
  size?: 'sm' | 'md' | 'lg'
}

export function QueueFlowLogo({
  className,
  showWordmark = true,
  dark = false,
  size = 'md',
}: QueueFlowLogoProps) {
  const iconSizes = {
    sm: 'h-8 w-8',
    md: 'h-9 w-9',
    lg: 'h-11 w-11',
  }

  const textSizes = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-xl',
  }

  return (
    <div className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <div
        className={cn(
          'relative flex items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 text-white shadow-md shadow-blue-600/25 ring-1 ring-white/15',
          iconSizes[size]
        )}
      >
        {/* Queue / sequential ticket inspired vector icon */}
        <svg
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-5 w-5"
          aria-hidden="true"
        >
          {/* Back queue cards */}
          <rect
            x="4"
            y="6"
            width="14"
            height="18"
            rx="3"
            fill="currentColor"
            fillOpacity="0.22"
          />
          <rect
            x="8"
            y="8"
            width="14"
            height="18"
            rx="3"
            fill="currentColor"
            fillOpacity="0.45"
          />
          {/* Front active token card with #1 mark */}
          <rect x="12" y="10" width="16" height="16" rx="3.5" fill="currentColor" />
          <path
            d="M17.5 15.2L19.6 13.8V21.5M17.4 21.5H21.8"
            stroke="#1D4ED8"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span
            className={cn(
              'font-bold tracking-tight',
              textSizes[size],
              dark ? 'text-white' : 'text-navy-900'
            )}
          >
            Queue<span className="text-blue-500">Flow</span>
          </span>
          <span
            className={cn(
              'text-[10px] font-medium uppercase tracking-widest mt-0.5',
              dark ? 'text-slate-400' : 'text-slate-500'
            )}
          >
            Campus Queue
          </span>
        </div>
      )}
    </div>
  )
}
