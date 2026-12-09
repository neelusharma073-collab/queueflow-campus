import { isSupabaseConfigured, supabase } from '@/lib/supabase'
import { getTodayIsoDate } from '@/lib/utils'
import type {
  Profile,
  PublicBoardToken,
  Queue,
  QueueStatus,
  StaffAssignment,
  Token,
  UserRole,
} from '@/types/database'

function ensureConfigured() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase credentials are not configured in .env')
  }
}

export async function fetchTodayQueues(): Promise<Queue[]> {
  ensureConfigured()
  const today = getTodayIsoDate()
  const { data, error } = await supabase
    .from('queues')
    .select('*')
    .eq('day', today)
    .order('created_at', { ascending: true })

  if (error) throw error
  return (data ?? []) as Queue[]
}

export async function fetchTodayBoardTokens(): Promise<PublicBoardToken[]> {
  ensureConfigured()
  const today = getTodayIsoDate()
  const { data, error } = await supabase
    .from('public_board_tokens')
    .select('*')
    .eq('day', today)
    .order('sequence', { ascending: true })

  if (error) throw error
  return (data ?? []) as PublicBoardToken[]
}

export async function fetchTodayTokens(): Promise<Token[]> {
  ensureConfigured()
  const today = getTodayIsoDate()
  const { data, error } = await supabase
    .from('tokens')
    .select('*')
    .eq('day', today)
    .order('sequence', { ascending: true })

  if (error) throw error
  return (data ?? []) as Token[]
}

export async function fetchStaffAssignments(): Promise<StaffAssignment[]> {
  ensureConfigured()
  const { data, error } = await supabase
    .from('staff_assignments')
    .select('*')
    .order('counter_number', { ascending: true })

  if (error) throw error
  return (data ?? []) as StaffAssignment[]
}

export async function fetchProfilesForStaffOrAdmin(): Promise<Profile[]> {
  ensureConfigured()
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as Profile[]
}

// Atomic server-side RPC: sequential token issuance
export async function issueToken(queueId: string): Promise<Token> {
  ensureConfigured()
  const { data, error } = await supabase.rpc('issue_token', {
    p_queue_id: queueId,
  })
  if (error) throw new Error(error.message)
  return data as Token
}

// Visitor cancels their own waiting token
export async function cancelMyToken(tokenId: string): Promise<Token> {
  ensureConfigured()
  const { data, error } = await supabase.rpc('cancel_my_token', {
    p_token_id: tokenId,
  })
  if (error) throw new Error(error.message)
  return data as Token
}

// Atomic server-side RPC: staff calls next waiting visitor in FIFO order
export async function callNextToken(queueId: string): Promise<Token> {
  ensureConfigured()
  const { data, error } = await supabase.rpc('call_next_token', {
    p_queue_id: queueId,
  })
  if (error) throw new Error(error.message)
  return data as Token
}

// Staff updates status of a called/serving token
export async function updateTokenStatusStaff(
  tokenId: string,
  newStatus: 'serving' | 'served' | 'skipped'
): Promise<Token> {
  ensureConfigured()
  const { data, error } = await supabase.rpc('update_token_status_staff', {
    p_token_id: tokenId,
    p_new_status: newStatus,
  })
  if (error) throw new Error(error.message)
  return data as Token
}

// Staff recalls a skipped token back to waiting or directly to called
export async function recallSkippedToken(
  tokenId: string,
  action: 'waiting' | 'called'
): Promise<Token> {
  ensureConfigured()
  const { data, error } = await supabase.rpc('recall_skipped_token', {
    p_token_id: tokenId,
    p_action: action,
  })
  if (error) throw new Error(error.message)
  return data as Token
}

// Admin operations
export async function createQueue(params: {
  name: string
  code: string
  description: string
  avgServiceMinutes: number
  status?: QueueStatus
}): Promise<Queue> {
  ensureConfigured()
  const { data, error } = await supabase
    .from('queues')
    .insert({
      name: params.name.trim(),
      code: params.code.trim().toUpperCase(),
      description: params.description.trim(),
      avg_service_minutes: params.avgServiceMinutes,
      day: getTodayIsoDate(),
      status: params.status ?? 'active',
    })
    .select()
    .single()

  if (error) throw new Error(error.message)
  return data as Queue
}

export async function updateQueueStatus(queueId: string, status: QueueStatus): Promise<Queue> {
  ensureConfigured()
  const { data, error } = await supabase
    .from('queues')
    .update({ status })
    .eq('id', queueId)
    .select()
    .single()

  if (error) throw new Error(error.message)
  return data as Queue
}

export async function deleteQueue(queueId: string): Promise<void> {
  ensureConfigured()
  const { error } = await supabase.from('queues').delete().eq('id', queueId)
  if (error) throw new Error(error.message)
}

export async function assignStaffToCounter(params: {
  queueId: string
  staffId: string
  counterNumber: number
}): Promise<StaffAssignment> {
  ensureConfigured()
  const { data, error } = await supabase
    .from('staff_assignments')
    .insert({
      queue_id: params.queueId,
      staff_id: params.staffId,
      counter_number: params.counterNumber,
    })
    .select()
    .single()

  if (error) throw new Error(error.message)
  return data as StaffAssignment
}

export async function removeStaffAssignment(assignmentId: string): Promise<void> {
  ensureConfigured()
  const { error } = await supabase
    .from('staff_assignments')
    .delete()
    .eq('id', assignmentId)
  if (error) throw new Error(error.message)
}

export async function adminUpdateUserRole(userId: string, role: UserRole): Promise<Profile> {
  ensureConfigured()
  const { data, error } = await supabase.rpc('admin_update_user_role', {
    p_user_id: userId,
    p_role: role,
  })
  if (error) throw new Error(error.message)
  return data as Profile
}

export async function adminRolloverDefaultQueues(): Promise<Queue[]> {
  ensureConfigured()
  const { data, error } = await supabase.rpc('admin_rollover_default_queues')
  if (error) throw new Error(error.message)
  return (data ?? []) as Queue[]
}
