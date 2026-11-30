import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Resolve a store by the signed-in user's email. Used to repair older sessions
 * that have a store name but no store_id (which would otherwise make sync fall
 * back to a stale default store and show 0 products). Uses the service-role key
 * so it works regardless of RLS.
 */
export async function GET(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

  const email = new URL(request.url).searchParams.get('email')
  if (!email) {
    return NextResponse.json({ error: 'email is required' }, { status: 400 })
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

  try {
    // List auth users and find the one matching this email (admin API bypasses RLS).
    const { data: usersData, error: usersError } = await admin.auth.admin.listUsers()
    if (usersError) return NextResponse.json({ error: usersError.message }, { status: 500 })

    const user = usersData?.users?.find(
      (u) => (u.email || '').toLowerCase() === email.toLowerCase()
    )
    if (!user) {
      return NextResponse.json({ error: 'No auth user for that email' }, { status: 404 })
    }

    const { data: member, error: memberError } = await admin
      .from('store_members')
      .select('store_id, role')
      .eq('user_id', user.id)
      .maybeSingle()
    if (memberError) return NextResponse.json({ error: memberError.message }, { status: 500 })
    if (!member?.store_id) {
      return NextResponse.json({ error: 'No store membership for that user' }, { status: 404 })
    }

    const { data: store } = await admin
      .from('stores')
      .select('name')
      .eq('id', member.store_id)
      .maybeSingle()

    return NextResponse.json({
      storeId: member.store_id,
      storeName: store?.name || null,
      role: member.role || null,
    })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Unexpected error' }, { status: 500 })
  }
}
