import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase/admin'
import {
  buildBillingMessage,
  queueBillingSMS,
  deliverBillingSMS,
  DEFAULT_BILLING_PHONE,
  normalizeGhanaPhone,
} from '@/lib/billing-sms'
import { smsConfigured } from '@/lib/reporting/sms'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Daily renewal-reminder job.
 *
 * Queues one SMS per store when its trial/paid period is 7 days away and again
 * 1 day away (and catches up if a run was missed). Dedupe keys make repeated
 * runs on the same day a no-op, so this is safe to call from cron every hour.
 *
 * Auth: `Authorization: Bearer $CRON_SECRET` or `?secret=$CRON_SECRET`.
 */

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const header = req.headers.get('authorization') || ''
  const query = new URL(req.url).searchParams.get('secret')
  return header === `Bearer ${secret}` || query === secret
}

function accraDay(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Accra',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

/** Whole calendar days between two instants, measured in Africa/Accra. */
function daysBetween(from: Date, to: Date): number {
  const a = Date.parse(accraDay(from) + 'T00:00:00Z')
  const b = Date.parse(accraDay(to) + 'T00:00:00Z')
  return Math.round((b - a) / 86_400_000)
}

async function run(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = getSupabaseAdmin()
  const now = new Date()

  const { data: stores, error } = await admin
    .from('stores')
    .select('id, name, subscription_status, trial_ends_at, current_period_end')
    .in('subscription_status', ['trialing', 'active'])

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const { data: contacts } = await admin
    .from('store_billing_contacts')
    .select('store_id, phone')

  const phoneByStore: Record<string, string> = {}
  for (const c of contacts || []) phoneByStore[c.store_id] = c.phone

  const results: Array<Record<string, unknown>> = []
  let queued = 0
  let sent = 0
  let skipped = 0

  for (const store of stores || []) {
    const endRaw =
      store.subscription_status === 'trialing' ? store.trial_ends_at : store.current_period_end
    if (!endRaw) {
      skipped++
      continue
    }

    const endDate = new Date(endRaw)
    if (!Number.isFinite(endDate.getTime())) {
      skipped++
      continue
    }

    const daysLeft = daysBetween(now, endDate)
    if (daysLeft > 7 || daysLeft < 0) {
      skipped++
      continue
    }

    const stage = daysLeft <= 1 ? '1d' : '7d'
    const key = `renewal:${accraDay(endDate)}:${stage}`
    const phone = normalizeGhanaPhone(phoneByStore[store.id]) || DEFAULT_BILLING_PHONE
    const message = buildBillingMessage({ storeName: store.name, daysLeft, endDate })

    const job = await queueBillingSMS(admin, { storeId: store.id, phone, key, message })
    if (!job) {
      skipped++
      results.push({ store: store.name, daysLeft, stage, status: 'already-queued' })
      continue
    }

    queued++
    const status = await deliverBillingSMS(admin, job)
    if (status === 'accepted') sent++
    results.push({ store: store.name, daysLeft, stage, status })
  }

  // Anything still queued (e.g. the provider key was added after queueing)
  // gets another delivery attempt on the next run.
  let retried = 0
  if (smsConfigured()) {
    const { data: pending } = await admin
      .from('sms_report_outbox')
      .select('*')
      .eq('kind', 'renewal')
      .eq('status', 'queued')
      .order('created_at')
      .limit(20)
    for (const job of pending || []) {
      const status = await deliverBillingSMS(admin, job)
      if (status === 'accepted') retried++
    }
  }

  return NextResponse.json({
    ok: true,
    providerConfigured: smsConfigured(),
    checked: stores?.length ?? 0,
    queued,
    sent,
    retried,
    skipped,
    results,
  })
}

export async function GET(req: NextRequest) {
  return run(req)
}

export async function POST(req: NextRequest) {
  return run(req)
}
