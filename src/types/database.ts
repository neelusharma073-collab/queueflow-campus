export type UserRole = 'visitor' | 'staff' | 'admin'

export type QueueStatus = 'active' | 'paused' | 'inactive'

export type TokenStatus =
  | 'waiting'
  | 'called'
  | 'serving'
  | 'served'
  | 'cancelled'
  | 'skipped'

export interface Profile {
  id: string
  email: string
  full_name: string
  university_id: string | null
  role: UserRole
  created_at: string
}

export interface Queue {
  id: string
  name: string
  code: string
  description: string
  avg_service_minutes: number
  day: string
  status: QueueStatus
  created_at: string
}

export interface PublicBoardToken {
  id: string
  queue_id: string
  day: string
  sequence: number
  status: TokenStatus
  counter_number: number | null
  issued_at: string
  called_at: string | null
  served_at: string | null
}

export interface Token extends PublicBoardToken {
  user_id: string
  served_by: string | null
}

export interface StaffAssignment {
  id: string
  queue_id: string
  staff_id: string
  counter_number: number
  created_at: string
}

export interface TokenWithDetails extends Token {
  queue?: Queue
  profile?: Pick<Profile, 'id' | 'full_name' | 'university_id' | 'email'>
}

export interface StaffAssignmentWithDetails extends StaffAssignment {
  queue?: Queue
  staff?: Pick<Profile, 'id' | 'full_name' | 'email' | 'role'>
}
