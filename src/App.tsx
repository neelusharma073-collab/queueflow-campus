import { useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Toaster } from 'sonner'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { useQueueRealtime } from '@/hooks/useQueueRealtime'
import { AppShell } from '@/components/AppShell'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { QueueAssistantDialog } from '@/components/QueueAssistantDialog'
import { AuthPage } from '@/pages/AuthPage'
import { JoinQueuePage } from '@/pages/JoinQueuePage'
import { MyTokenPage } from '@/pages/MyTokenPage'
import { LiveBoardPage } from '@/pages/LiveBoardPage'
import { CounterConsolePage } from '@/pages/CounterConsolePage'
import { AdminDashboardPage } from '@/pages/AdminDashboardPage'

function AppRoutes() {
  const { user } = useAuth()
  const { queues, boardTokens, tokens, assignments, loading, error, realtimeStatus, refresh } =
    useQueueRealtime()
  const [assistantOpen, setAssistantOpen] = useState(false)

  return (
    <>
      <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route
          path="/board"
          element={
            <LiveBoardPage
              queues={queues}
              tokens={boardTokens}
              realtimeStatus={realtimeStatus}
            />
          }
        />

        <Route
          path="/queues"
          element={
            <AppShell
              realtimeStatus={realtimeStatus}
              onOpenAssistant={() => setAssistantOpen(true)}
            >
              <JoinQueuePage
                queues={queues}
                boardTokens={boardTokens}
                myTokens={tokens}
                loading={loading}
                error={error}
                onRefresh={refresh}
              />
            </AppShell>
          }
        />

        <Route
          path="/my-token"
          element={
            <AppShell
              realtimeStatus={realtimeStatus}
              onOpenAssistant={() => setAssistantOpen(true)}
            >
              <ProtectedRoute>
                <MyTokenPage
                  queues={queues}
                  boardTokens={boardTokens}
                  myTokens={tokens}
                  loading={loading}
                />
              </ProtectedRoute>
            </AppShell>
          }
        />

        <Route
          path="/counter"
          element={
            <AppShell
              realtimeStatus={realtimeStatus}
              onOpenAssistant={() => setAssistantOpen(true)}
            >
              <ProtectedRoute allowedRoles={['staff', 'admin']}>
                <CounterConsolePage
                  queues={queues}
                  tokens={tokens}
                  assignments={assignments}
                />
              </ProtectedRoute>
            </AppShell>
          }
        />

        <Route
          path="/admin"
          element={
            <AppShell
              realtimeStatus={realtimeStatus}
              onOpenAssistant={() => setAssistantOpen(true)}
            >
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminDashboardPage
                  queues={queues}
                  tokens={tokens}
                  assignments={assignments}
                  onRefresh={refresh}
                />
              </ProtectedRoute>
            </AppShell>
          }
        />

        <Route path="*" element={<Navigate to="/queues" replace />} />
      </Routes>

      <QueueAssistantDialog
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        queues={queues}
        boardTokens={boardTokens}
        myTokens={tokens}
        userId={user?.id}
      />
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
        <Toaster position="top-right" richColors closeButton />
      </AuthProvider>
    </BrowserRouter>
  )
}
