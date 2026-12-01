import { NextRequest, NextResponse } from 'next/server'
import { requireOwner } from '@/lib/owner-auth'
import { getSupabaseAdmin } from '@/lib/supabase/admin'
import {
  buildBillingMessage,
  queueBillingSMS,
  deliverBillingSMS,
  displayPhone,
  normalizeGhanaPhone,
  DEFAULT_BILLING_PHONE,
} from '@/lib/billing-sms'
import { smsConfigured } from '@/lib/reporting/sms'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Owner-only: queue and send a sample renewal SMS so the platform owner can see
 * exactly what a store receives before its plan ends.
 *
 * Body: { store_id?: string, phone?: string }
 */
export async function POST(req: NextRequest) {
  const auth = await requireOwner(req)
  if (!auth.ok) return auth.response

  const admin = getSupabaseAdmin()
  const body = await req.json().catch(() => ({}))

  let store: { id: string; name: string } | null = null
  if (body.store_id) {
    const { data } = await admin
      .from('stores')
      .select('id, name')
      .eq('id', body.store_id)
      .maybeSingle()
    store = data
  } else {
    const { data } = await admin
      .from('stores')
      .select('id, name')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    store = data
  }

  if (!store) {
    return NextResponse.json({ error: 'No store found' }, { status: 404 })
  }

  const { data: contact } = await admin
    .from('store_billing_contacts')
    .select('phone')
    .eq('store_id', store.id)
    .maybeSingle()

  const phone =
    normalizeGhanaPhone(body.phone) ||
    normalizeGhanaPhone(contact?.phone) ||
    DEFAULT_BILLING_PHONE

  const message = buildBillingMessage({ storeName: store.name, sample: true })
  const key = `test:${Date.now()}`

  try {
    const job = await queueBillingSMS(admin, { storeId: store.id, phone, key, message })
    const status = job ? await deliverBillingSMS(admin, job) : 'queued'
    return NextResponse.json({
      ok: true,
      store: store.name,
      recipient: displayPhone(phone),
      message,
      status,
      providerConfigured: smsConfigured(),
    })
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Could not queue SMS' }, { status: 500 })
  }
}
