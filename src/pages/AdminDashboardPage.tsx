import React, { useEffect, useMemo, useState } from 'react'
import {
  Users,
  CheckCircle2,
  Clock,
  Activity,
  Plus,
  UserPlus,
  Trash2,
  Loader2,
  Sparkles,
  Shield,
} from 'lucide-react'
import {
  adminRolloverDefaultQueues,
  adminUpdateUserRole,
  assignStaffToCounter,
  createQueue,
  deleteQueue,
  fetchProfilesForStaffOrAdmin,
  removeStaffAssignment,
  updateQueueStatus,
} from '@/services/queueService'
import { formatMinutes } from '@/lib/utils'
import { QueueStatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import type { Profile, Queue, QueueStatus, StaffAssignment, Token, UserRole } from '@/types/database'
import { toast } from 'sonner'

interface AdminDashboardPageProps {
  queues: Queue[]
  tokens: Token[]
  assignments: StaffAssignment[]
  onRefresh: () => void
}

export function AdminDashboardPage({
  queues,
  tokens,
  assignments,
  onRefresh,
}: AdminDashboardPageProps) {
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newCode, setNewCode] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newAvgMin, setNewAvgMin] = useState('5')
  const [creating, setCreating] = useState(false)

  const [assignQueueId, setAssignQueueId] = useState('')
  const [assignStaffId, setAssignStaffId] = useState('')
  const [assignCounter, setAssignCounter] = useState('1')
  const [assigning, setAssigning] = useState(false)

  const loadProfiles = async () => {
    try {
      const list = await fetchProfilesForStaffOrAdmin()
      setProfiles(list)
    } catch (err) {
      console.error(err)
    }
  }

  useEffect(() => {
    loadProfiles()
  }, [])

  const stats = useMemo(() => {
    const totalVisitors = tokens.length
    const served = tokens.filter((t) => t.status === 'served').length
    const waiting = tokens.filter((t) => t.status === 'waiting').length
    const activeQueues = queues.filter((q) => q.status === 'active').length

    const waitDurationsMs = tokens
      .filter((t) => t.called_at)
      .map((t) => new Date(t.called_at!).getTime() - new Date(t.issued_at).getTime())
      .filter((ms) => ms >= 0)

    const avgWaitMin =
      waitDurationsMs.length > 0
        ? Math.round(
            waitDurationsMs.reduce((acc, v) => acc + v, 0) / waitDurationsMs.length / 60000
          )
        : 0

    return { totalVisitors, served, waiting, activeQueues, avgWaitMin }
  }, [queues, tokens])

  const staffCandidates = useMemo(
    () => profiles.filter((p) => p.role === 'staff' || p.role === 'admin'),
    [profiles]
  )

  const handleCreateQueue = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newName.trim() || !newCode.trim()) {
      toast.error('Queue name and short code are required.')
      return
    }
    setCreating(true)
    try {
      await createQueue({
        name: newName,
        code: newCode,
        description: newDesc,
        avgServiceMinutes: Math.max(1, Number(newAvgMin) || 5),
      })
      toast.success(`Queue "${newName}" created`)
      setNewName('')
      setNewCode('')
      setNewDesc('')
      setNewAvgMin('5')
      setCreateOpen(false)
      onRefresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create queue')
    } finally {
      setCreating(false)
    }
  }

  const handleSeedDefaults = async () => {
    try {
      await adminRolloverDefaultQueues()
      toast.success('Default university department queues initialized for today')
      onRefresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to seed default queues')
    }
  }

  const handleStatusChange = async (queueId: string, nextStatus: QueueStatus) => {
    try {
      await updateQueueStatus(queueId, nextStatus)
      toast.success(`Queue status updated to ${nextStatus}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update status')
    }
  }

  const handleDeleteQueue = async (queue: Queue) => {
    try {
      await deleteQueue(queue.id)
      toast.success(`Deleted queue "${queue.name}"`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete queue')
    }
  }

  const handleAssignStaff = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!assignQueueId || !assignStaffId) {
      toast.error('Select both a queue and a staff member.')
      return
    }
    setAssigning(true)
    try {
      await assignStaffToCounter({
        queueId: assignQueueId,
        staffId: assignStaffId,
        counterNumber: Math.max(1, Number(assignCounter) || 1),
      })
      toast.success('Staff assigned to counter')
      onRefresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to assign staff')
    } finally {
      setAssigning(false)
    }
  }

  const handleRemoveAssignment = async (id: string) => {
    try {
      await removeStaffAssignment(id)
      toast.success('Staff assignment removed')
      onRefresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove assignment')
    }
  }

  const handleRoleChange = async (userId: string, role: UserRole) => {
    try {
      await adminUpdateUserRole(userId, role)
      toast.success(`User role updated to ${role}`)
      await loadProfiles()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update role')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-950">Admin Dashboard</h1>
          <p className="text-sm text-slate-500">
            Monitor campus-wide queue throughput, configure departments, and assign counter staff.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" onClick={handleSeedDefaults}>
            <Sparkles className="h-4 w-4 text-blue-600" />
            Seed 5 Campus Queues
          </Button>

          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4" />
                Create Queue
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create Department Queue</DialogTitle>
                <DialogDescription>
                  Add a new university service desk queue for today.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreateQueue} className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2 space-y-1.5">
                    <Label htmlFor="q-name">Department Name</Label>
                    <Input
                      id="q-name"
                      placeholder="e.g. Scholarship Cell"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="q-code">Code</Label>
                    <Input
                      id="q-code"
                      placeholder="SCH"
                      maxLength={5}
                      value={newCode}
                      onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                      required
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="q-desc">Description</Label>
                  <Input
                    id="q-desc"
                    placeholder="Services handled at this counter"
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="q-avg">Avg Service Time (minutes)</Label>
                  <Input
                    id="q-avg"
                    type="number"
                    min={1}
                    max={60}
                    value={newAvgMin}
                    onChange={(e) => setNewAvgMin(e.target.value)}
                    required
                  />
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={creating}>
                    {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                    Create Queue
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* KPI Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            Total Visitors Today
            <Users className="h-4 w-4 text-blue-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-navy-950">{stats.totalVisitors}</p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            Total Served
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-emerald-600">{stats.served}</p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            Currently Waiting
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">{stats.waiting}</p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            Avg Wait Time
            <Clock className="h-4 w-4 text-blue-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-blue-600">
            {stats.avgWaitMin > 0 ? formatMinutes(stats.avgWaitMin) : '0 min'}
          </p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            Active Queues
            <Activity className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-navy-950">
            {stats.activeQueues} <span className="text-sm font-normal text-slate-400">/ {queues.length}</span>
          </p>
        </Card>
      </div>

      {/* Management Tabs */}
      <Tabs defaultValue="queues">
        <TabsList>
          <TabsTrigger value="queues">Queue Management</TabsTrigger>
          <TabsTrigger value="staff">Staff Assignments</TabsTrigger>
          <TabsTrigger value="users">User Roles</TabsTrigger>
        </TabsList>

        {/* Tab 1: Queues */}
        <TabsContent value="queues">
          <Card>
            <CardHeader>
              <CardTitle>Campus Department Queues</CardTitle>
              <CardDescription>
                Activate, pause, or deactivate service queues in real time.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Waiting</TableHead>
                    <TableHead>Served</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Controls</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {queues.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-slate-500">
                        No queues for today. Click “Seed 5 Campus Queues” or “Create Queue”.
                      </TableCell>
                    </TableRow>
                  ) : (
                    queues.map((q) => {
                      const qTokens = tokens.filter((t) => t.queue_id === q.id)
                      const waitingCount = qTokens.filter((t) => t.status === 'waiting').length
                      const servedCount = qTokens.filter((t) => t.status === 'served').length
                      return (
                        <TableRow key={q.id}>
                          <TableCell className="font-mono font-bold text-navy-900">{q.code}</TableCell>
                          <TableCell>
                            <p className="font-semibold text-slate-900">{q.name}</p>
                            <p className="text-xs text-slate-500">{q.description}</p>
                          </TableCell>
                          <TableCell className="font-semibold">{waitingCount}</TableCell>
                          <TableCell className="font-semibold text-emerald-600">{servedCount}</TableCell>
                          <TableCell>
                            <QueueStatusBadge status={q.status} />
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center gap-2">
                              <Select
                                value={q.status}
                                onValueChange={(val) => handleStatusChange(q.id, val as QueueStatus)}
                              >
                                <SelectTrigger className="h-8 w-28 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="active">Active</SelectItem>
                                  <SelectItem value="paused">Paused</SelectItem>
                                  <SelectItem value="inactive">Inactive</SelectItem>
                                </SelectContent>
                              </Select>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-red-500 hover:bg-red-50 hover:text-red-700"
                                onClick={() => handleDeleteQueue(q)}
                                title="Delete queue"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Staff Assignments */}
        <TabsContent value="staff" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-blue-600" />
                Assign Staff to Counter
              </CardTitle>
              <CardDescription>
                Only assigned staff can call or process visitors for that specific queue (enforced by PostgreSQL RLS & RPC).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAssignStaff} className="grid gap-4 sm:grid-cols-4 items-end">
                <div className="space-y-1.5">
                  <Label>Department Queue</Label>
                  <Select value={assignQueueId} onValueChange={setAssignQueueId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choose queue" />
                    </SelectTrigger>
                    <SelectContent>
                      {queues.map((q) => (
                        <SelectItem key={q.id} value={q.id}>
                          {q.name} ({q.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Staff Account</Label>
                  <Select value={assignStaffId} onValueChange={setAssignStaffId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choose staff" />
                    </SelectTrigger>
                    <SelectContent>
                      {staffCandidates.length === 0 ? (
                        <SelectItem value="none" disabled>
                          Promote a user to Staff first
                        </SelectItem>
                      ) : (
                        staffCandidates.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.full_name || p.email} ({p.role})
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Counter Number</Label>
                  <Input
                    type="number"
                    min={1}
                    max={50}
                    value={assignCounter}
                    onChange={(e) => setAssignCounter(e.target.value)}
                  />
                </div>

                <Button type="submit" disabled={assigning}>
                  {assigning && <Loader2 className="h-4 w-4 animate-spin" />}
                  Assign Counter
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Active Counter Assignments</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Department</TableHead>
                    <TableHead>Staff Member</TableHead>
                    <TableHead>Counter</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {assignments.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center py-8 text-slate-500">
                        No staff assignments configured yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    assignments.map((a) => {
                      const q = queues.find((item) => item.id === a.queue_id)
                      const staff = profiles.find((item) => item.id === a.staff_id)
                      return (
                        <TableRow key={a.id}>
                          <TableCell className="font-semibold text-slate-900">
                            {q?.name ?? a.queue_id}
                          </TableCell>
                          <TableCell>
                            <p className="font-medium text-slate-900">{staff?.full_name || 'Staff User'}</p>
                            <p className="text-xs text-slate-500">{staff?.email}</p>
                          </TableCell>
                          <TableCell>
                            <Badge variant="navy">Counter #{a.counter_number}</Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-red-600 hover:bg-red-50"
                              onClick={() => handleRemoveAssignment(a.id)}
                            >
                              <Trash2 className="h-4 w-4" />
                              Remove
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: User Role Management */}
        <TabsContent value="users">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-5 w-5 text-blue-600" />
                User Role Directory
              </CardTitle>
              <CardDescription>
                Promote registered accounts to Counter Staff or Administrator.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Campus ID</TableHead>
                    <TableHead>Current Role</TableHead>
                    <TableHead className="text-right">Change Role</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {profiles.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium text-slate-900">{p.full_name || '—'}</TableCell>
                      <TableCell>{p.email}</TableCell>
                      <TableCell className="font-mono text-xs">{p.university_id || '—'}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            p.role === 'admin'
                              ? 'purple'
                              : p.role === 'staff'
                                ? 'default'
                                : 'secondary'
                          }
                          className="capitalize"
                        >
                          {p.role}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Select
                          value={p.role}
                          onValueChange={(val) => handleRoleChange(p.id, val as UserRole)}
                        >
                          <SelectTrigger className="h-8 w-32 ml-auto text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="visitor">Visitor</SelectItem>
                            <SelectItem value="staff">Staff</SelectItem>
                            <SelectItem value="admin">Admin</SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
