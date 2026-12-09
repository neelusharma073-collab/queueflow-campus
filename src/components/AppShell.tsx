import React, { useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import {
  LayoutGrid,
  Ticket,
  Tv,
  Headset,
  ShieldCheck,
  LogOut,
  LogIn,
  Menu,
  X,
  Radio,
  AlertTriangle,
  Bot,
} from 'lucide-react'
import { QueueFlowLogo } from '@/components/QueueFlowLogo'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useAuth } from '@/contexts/AuthContext'
import { isSupabaseConfigured } from '@/lib/supabase'
import type { RealtimeStatus } from '@/hooks/useQueueRealtime'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

interface AppShellProps {
  children: React.ReactNode
  realtimeStatus: RealtimeStatus
  onOpenAssistant: () => void
}

export function AppShell({ children, realtimeStatus, onOpenAssistant }: AppShellProps) {
  const { user, profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)

  const handleSignOut = async () => {
    try {
      await signOut()
      toast.success('Signed out successfully')
      navigate('/auth')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to sign out')
    }
  }

  const navItems = [
    {
      to: '/queues',
      label: 'Join Queue',
      icon: LayoutGrid,
      visible: true,
    },
    {
      to: '/my-token',
      label: 'My Token',
      icon: Ticket,
      visible: Boolean(user),
    },
    {
      to: '/board',
      label: 'Live Queue Board',
      icon: Tv,
      visible: true,
    },
    {
      to: '/counter',
      label: 'Counter Console',
      icon: Headset,
      visible: profile?.role === 'staff' || profile?.role === 'admin',
    },
    {
      to: '/admin',
      label: 'Admin Dashboard',
      icon: ShieldCheck,
      visible: profile?.role === 'admin',
    },
  ].filter((item) => item.visible)

  const roleBadge = profile?.role ? (
    <Badge
      variant={
        profile.role === 'admin'
          ? 'purple'
          : profile.role === 'staff'
            ? 'default'
            : 'secondary'
      }
      className="capitalize"
    >
      {profile.role}
    </Badge>
  ) : null

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar (Dark Navy Theme) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-navy-950 text-slate-200 border-r border-navy-800">
        <div className="flex h-16 items-center px-5 border-b border-navy-800/80">
          <Link to="/queues" className="focus:outline-none">
            <QueueFlowLogo dark size="md" />
          </Link>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-5">
          <p className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Workspace
          </p>
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all',
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                      : 'text-slate-300 hover:bg-navy-800/70 hover:text-white'
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            )
          })}

          <div className="pt-4 mt-4 border-t border-navy-800/80">
            <button
              type="button"
              onClick={onOpenAssistant}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-blue-300 hover:bg-navy-800/70 hover:text-white transition-all"
            >
              <Bot className="h-4 w-4 shrink-0 text-blue-400" />
              <span>Queue Assistant</span>
              <span className="ml-auto rounded-md bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-blue-300">
                Help
              </span>
            </button>
          </div>
        </nav>

        {/* Realtime + User card */}
        <div className="p-4 border-t border-navy-800/80 space-y-3">
          <div className="flex items-center justify-between rounded-lg bg-navy-900/90 px-3 py-2 text-xs border border-navy-800">
            <span className="flex items-center gap-2 text-slate-300">
              <Radio
                className={cn(
                  'h-3.5 w-3.5',
                  realtimeStatus === 'connected'
                    ? 'text-emerald-400 animate-pulse'
                    : realtimeStatus === 'connecting'
                      ? 'text-amber-400'
                      : 'text-slate-500'
                )}
              />
              Realtime Sync
            </span>
            <span
              className={cn(
                'font-semibold capitalize',
                realtimeStatus === 'connected'
                  ? 'text-emerald-400'
                  : realtimeStatus === 'connecting'
                    ? 'text-amber-400'
                    : 'text-slate-400'
              )}
            >
              {realtimeStatus === 'connected' ? 'Live' : realtimeStatus}
            </span>
          </div>

          {user ? (
            <div className="rounded-xl bg-navy-900 p-3 border border-navy-800">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">
                    {profile?.full_name || user.email}
                  </p>
                  <p className="truncate text-xs text-slate-400">{user.email}</p>
                </div>
                {roleBadge}
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleSignOut}
                className="mt-3 w-full justify-start text-slate-300 hover:bg-navy-800 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </Button>
            </div>
          ) : (
            <Button asChild className="w-full" size="sm">
              <Link to="/auth">
                <LogIn className="h-4 w-4" />
                Sign In / Register
              </Link>
            </Button>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Top Mobile/Tablet + Desktop Context Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/90 px-4 sm:px-6 backdrop-blur-md">
          <div className="flex items-center gap-3 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Toggle navigation menu"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <Link to="/queues">
              <QueueFlowLogo size="sm" />
            </Link>
          </div>

          <div className="hidden lg:flex items-center gap-2 text-xs text-slate-500">
            <span className="font-medium text-slate-700">University Campus Portal</span>
            <span>•</span>
            <span>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</span>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenAssistant}
              className="border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100"
            >
              <Bot className="h-4 w-4" />
              <span className="hidden sm:inline">Queue Assistant</span>
            </Button>

            {user ? (
              <div className="hidden sm:flex items-center gap-2">
                {roleBadge}
                <Button variant="ghost" size="sm" onClick={handleSignOut}>
                  <LogOut className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <Button asChild size="sm">
                <Link to="/auth">
                  <LogIn className="h-4 w-4" />
                  Sign In
                </Link>
              </Button>
            )}
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="lg:hidden border-b border-navy-800 bg-navy-950 px-4 py-3 text-slate-200 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium',
                      isActive ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-navy-800'
                    )
                  }
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </NavLink>
              )
            })}
            {user && (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false)
                  handleSignOut()
                }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-red-300 hover:bg-navy-800"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            )}
          </div>
        )}

        {/* Missing Supabase .env Banner */}
        {!isSupabaseConfigured && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 sm:px-6">
            <div className="mx-auto flex max-w-7xl items-center gap-3 text-sm">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
              <p>
                <strong>Supabase credentials required:</strong> Copy{' '}
                <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">.env.example</code>{' '}
                to <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">.env</code> and set{' '}
                <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">VITE_SUPABASE_URL</code> and{' '}
                <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">VITE_SUPABASE_ANON_KEY</code>.
              </p>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  )
}
