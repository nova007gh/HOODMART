import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Server-side subscription lookup.
 *
 * The billing banner used to read `stores` directly from the browser with the
 * anon key. That depends on RLS and on Supabase Auth being fully restored at
 * the exact moment the banner mounts, which made it intermittently show
 * "Subscription status could not be verified" even though the row existed.
 *
 * This endpoint uses the service-role key (like /api/sync and /api/push) so the
 * banner is reliable on both Supabase Cloud and the self-hosted N&G database.
 */
export async function GET(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !serviceKey) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

  const { searchParams } = new URL(req.url)
  const storeId =
    searchParams.get('store_id') ||
    req.headers.get('x-store-id') ||
    process.env.DEFAULT_STORE_ID ||
    ''

  if (!storeId) {
    return NextResponse.json(
      { error: 'store_id is required (set DEFAULT_STORE_ID on the server)' },
      { status: 400 }
    )
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

  const { data, error } = await admin
    .from('stores')
    .select('plan, subscription_status, trial_ends_at, current_period_end')
    .eq('id', storeId)
    .single()

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message || 'Store not found' },
      { status: 404 }
    )
  }

  return NextResponse.json(data, {
    headers: { 'Cache-Control': 'no-store' },
  })
}
