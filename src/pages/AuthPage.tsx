import React, { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Loader2, ArrowRight, ShieldCheck, Zap, Clock } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { QueueFlowLogo } from '@/components/QueueFlowLogo'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from 'sonner'

export function AuthPage() {
  const { user, signIn, signUp } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from || '/queues'

  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [regName, setRegName] = useState('')
  const [regUniversityId, setRegUniversityId] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regPassword, setRegPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  if (user) {
    return <Navigate to={from} replace />
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    if (!loginEmail.trim() || !loginPassword) {
      setErrorMsg('Please enter both email and password.')
      return
    }
    setSubmitting(true)
    try {
      await signIn(loginEmail, loginPassword)
      toast.success('Welcome back to QueueFlow')
      navigate(from, { replace: true })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in'
      setErrorMsg(msg)
      toast.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    if (!regName.trim() || !regEmail.trim() || regPassword.length < 6) {
      setErrorMsg('Please enter your full name, valid email, and a password of at least 6 characters.')
      return
    }
    setSubmitting(true)
    try {
      const { needsEmailConfirmation } = await signUp({
        email: regEmail,
        password: regPassword,
        fullName: regName,
        universityId: regUniversityId,
      })
      if (needsEmailConfirmation) {
        toast.success('Account created! Please check your email to verify your address before signing in.')
      } else {
        toast.success('Account created and signed in!')
        navigate('/queues', { replace: true })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed'
      setErrorMsg(msg)
      toast.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-50">
      {/* Left Brand Panel */}
      <div className="hidden lg:flex flex-col justify-between bg-navy-950 p-12 text-white relative overflow-hidden">
        <div className="absolute -top-24 -right-24 h-96 w-96 rounded-full bg-blue-600/20 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 h-96 w-96 rounded-full bg-blue-500/10 blur-3xl pointer-events-none" />

        <div className="relative z-10">
          <QueueFlowLogo dark size="lg" />
          <div className="mt-14 max-w-md">
            <span className="inline-flex items-center gap-2 rounded-full border border-blue-400/30 bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-300">
              University Campus Edition
            </span>
            <h1 className="mt-5 text-4xl font-bold tracking-tight leading-tight">
              Seamless Campus Queue Orchestration.
            </h1>
            <p className="mt-4 text-base text-slate-300 leading-relaxed">
              Eliminate physical waiting lines across Examination, Accounts, Admissions, Student Support, and Library counters with real-time digital tokens.
            </p>
          </div>
        </div>

        <div className="relative z-10 grid gap-4 max-w-md">
          <div className="flex items-start gap-3.5 rounded-xl border border-navy-800 bg-navy-900/70 p-4">
            <Zap className="h-5 w-5 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Atomic Sequential Tokens</p>
              <p className="text-xs text-slate-400 mt-0.5">
                Server-side PostgreSQL locking guarantees unique FIFO numbers even under concurrent requests.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3.5 rounded-xl border border-navy-800 bg-navy-900/70 p-4">
            <Clock className="h-5 w-5 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Live Realtime Updates</p>
              <p className="text-xs text-slate-400 mt-0.5">
                Token status, people ahead, and campus TV boards sync instantaneously without page reloads.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3.5 rounded-xl border border-navy-800 bg-navy-900/70 p-4">
            <ShieldCheck className="h-5 w-5 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Role-Based Access Control</p>
              <p className="text-xs text-slate-400 mt-0.5">
                Enforced at PostgreSQL Row Level Security for Visitors, Counter Staff, and Administrators.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="flex justify-center lg:hidden">
            <QueueFlowLogo size="lg" />
          </div>

          <Card className="border-slate-200/90 shadow-lg shadow-slate-200/50">
            <CardHeader className="pb-4">
              <CardTitle className="text-2xl font-bold text-navy-950">
                Access QueueFlow
              </CardTitle>
              <CardDescription>
                Sign in with your campus account or register as a student/visitor.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs defaultValue="signin" onValueChange={() => setErrorMsg(null)}>
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="signin">Sign In</TabsTrigger>
                  <TabsTrigger value="register">Create Account</TabsTrigger>
                </TabsList>

                {errorMsg && (
                  <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                    {errorMsg}
                  </div>
                )}

                <TabsContent value="signin">
                  <form onSubmit={handleLogin} className="space-y-4 mt-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="login-email">University Email</Label>
                      <Input
                        id="login-email"
                        type="email"
                        placeholder="student@university.edu"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="login-password">Password</Label>
                      <Input
                        id="login-password"
                        type="password"
                        placeholder="••••••••"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        required
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={submitting}>
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <>
                          Sign In
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </Button>
                  </form>
                </TabsContent>

                <TabsContent value="register">
                  <form onSubmit={handleRegister} className="space-y-4 mt-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="reg-name">Full Name</Label>
                      <Input
                        id="reg-name"
                        placeholder="Aarav Sharma"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="reg-uid">Student / Campus ID (Optional)</Label>
                      <Input
                        id="reg-uid"
                        placeholder="UNI-2026-0412"
                        value={regUniversityId}
                        onChange={(e) => setRegUniversityId(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="reg-email">University Email</Label>
                      <Input
                        id="reg-email"
                        type="email"
                        placeholder="student@university.edu"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="reg-password">Password (min 6 characters)</Label>
                      <Input
                        id="reg-password"
                        type="password"
                        placeholder="••••••••"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        minLength={6}
                        required
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={submitting}>
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <>
                          Create Visitor Account
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          <p className="text-center text-xs text-slate-500">
            Looking for the public display?{' '}
            <button
              type="button"
              onClick={() => navigate('/board')}
              className="font-semibold text-blue-600 hover:underline"
            >
              Open Live Queue Board
            </button>
          </p>
        </div>
      </div>
    </div>
  )
}
