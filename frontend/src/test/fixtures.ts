import type { Profile, Role } from '@/types/api'

export function makeProfile(role: Role, overrides: Partial<Profile> = {}): Profile {
  return {
    id: `${role}-id`,
    full_name: role === 'worker' ? 'Lakshmi Devi' : role === 'employer' ? 'Ravi Kumar' : 'Anita Shah',
    email: `${role}@example.com`,
    phone: '+919876543210',
    preferred_language: 'en',
    role,
    account_status: 'active',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  }
}

const zeroMonth = (month: string) => ({
  month,
  active: true,
  salary_set: true,
  agreed_salary: '12000.00',
  adjustments: '0.00',
  due: '12000.00',
  payments: '7000.00',
  advance_deductions: '1000.00',
  outstanding: '4000.00',
  bonuses: '500.00',
  advances_given: '0.00',
  total_received: '7500.00',
})

export const monthSummary = zeroMonth('2026-12')

export const monthTotals = { ...monthSummary, total_outstanding_all_months: '4000.00' } as Omit<typeof monthSummary, 'month' | 'active' | 'salary_set'> & {
  total_outstanding_all_months: string
}

export const partyWorker = {
  id: 'worker-id',
  full_name: 'Lakshmi Devi',
  phone: '+919876543210',
  general_location: 'Madhapur, Hyderabad',
  verification_status: 'unverified' as const,
}

export const partyEmployer = {
  id: 'employer-id',
  full_name: 'Ravi Kumar',
  phone: '+919812345678',
  household_name: 'Kumar family',
  household_address: 'Flat 402, Green Meadows',
  society_name: 'Green Meadows',
  city: 'Hyderabad',
}

export const employmentSummary = {
  id: 'emp-1',
  status: 'active' as const,
  work_description: 'Cooking and cleaning',
  start_date: '2026-11-01',
  end_date: null,
  work_schedule: 'Mon–Sat, 8–11 am',
  payment_day: 5,
  current_salary: '12000.00',
  worker: partyWorker,
  employer: partyEmployer,
}

export const transaction = {
  id: 'txn-1',
  employment_id: 'emp-1',
  transaction_type: 'salary_payment' as const,
  amount: '7000.00',
  period_month: '2026-12-01',
  transaction_date: '2026-12-05',
  payment_method: 'cash' as const,
  advance_id: null,
  reason: null,
  notes: null,
  worker_status: 'pending' as const,
  worker_note: null,
  worker_responded_at: null,
  voided_at: null,
  void_reason: null,
  created_at: '2026-12-05T10:00:00Z',
}

export const advance = {
  id: 'adv-1',
  employment_id: 'emp-1',
  amount: '3000.00',
  given_on: '2026-11-20',
  reason: 'Medical',
  status: 'partially_recovered' as const,
  recovered: '1000.00',
  remaining: '2000.00',
  worker_status: 'acknowledged' as const,
  worker_note: null,
  voided_at: null,
  void_reason: null,
  created_at: '2026-11-20T10:00:00Z',
}

export const consolidatedMonth = {
  month: '2026-12',
  rows: [
    {
      employment_id: 'emp-1',
      status: 'active' as const,
      counterpart_name: 'Ravi Kumar',
      household_name: 'Kumar family',
      work_description: 'Cooking and cleaning',
      summary: monthSummary,
      total_outstanding: '4000.00',
    },
  ],
  totals: monthTotals,
}

export const emptyMonth = {
  month: '2026-12',
  rows: [],
  totals: {
    agreed_salary: '0.00',
    adjustments: '0.00',
    due: '0.00',
    payments: '0.00',
    advance_deductions: '0.00',
    outstanding: '0.00',
    bonuses: '0.00',
    advances_given: '0.00',
    total_received: '0.00',
    total_outstanding_all_months: '0.00',
  },
}

export const notifications = {
  unread: 1,
  items: [
    {
      id: 'n-1',
      code: 'payment_recorded',
      params: { employer_name: 'Ravi Kumar', amount: '7000.00', month: '2026-12' },
      link: '/worker/work/emp-1',
      read_at: null,
      created_at: '2026-12-05T10:00:00Z',
    },
  ],
}

export const workerDashboard = {
  profile: makeProfile('worker'),
  worker: { general_location: 'Madhapur, Hyderabad', profile_information: null, verification_status: 'unverified' as const, updated_at: '2026-12-01T10:00:00Z' },
  alerts: [{ code: 'worker_not_verified', level: 'info' as const }],
  households: [],
  this_month: emptyMonth,
  recent_records: [],
  pending_requests: 0,
  pending_acknowledgements: 0,
  notifications: { unread: 0, items: [] },
}

export const employer = {
  household_name: 'Kumar family',
  household_size: 4,
  household_address: null,
  additional_information: null,
  society: null,
  connection_code: 'ABCD2345',
  updated_at: '2026-12-01T10:00:00Z',
}

export const employerDashboard = {
  profile: makeProfile('employer'),
  employer,
  alerts: [{ code: 'employer_no_society', level: 'info' as const }],
  connected_workers: [],
  this_month: emptyMonth,
  recent_records: [],
  pending_requests: 0,
  open_disputes: 0,
  notifications: { unread: 0, items: [] },
}

export const society = {
  id: 'society-1',
  society_name: 'Green Meadows',
  address: 'Plot 12, MG Road',
  city: 'Hyderabad',
  state: 'Telangana',
  created_at: '2026-12-01T10:00:00Z',
}

export const societyDashboard = {
  profile: makeProfile('society_admin'),
  society,
  stats: {
    registered_workers: 0,
    active_workers: 0,
    pending_workers: 0,
    housekeeping_staff: 0,
    affiliated_households: 1,
    administrators: 1,
    workers_in_households: 1,
    active_employments: 1,
  },
  affiliated_households: [{ full_name: 'Ravi Kumar', affiliated_since: '2026-12-02T10:00:00Z', active_workers: 1 }],
  alerts: [],
}
