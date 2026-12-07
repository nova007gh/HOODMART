import { NextRequest, NextResponse } from 'next/server'
import { createClient, SupabaseClient } from '@supabase/supabase-js'

export type EmployeeAdminContext = {
  admin: SupabaseClient
  callerId: string
  storeId: string
}

/**
 * Employee management routes are powerful (they can reset passwords and delete
 * logins), so they must verify that the caller is an admin of the store they
 * claim to manage. Never trust a storeId sent by the browser on its own.
 */
export async function requireStoreAdmin(
  req: NextRequest,
  requestedStoreId?: string,
): Promise<{ ok: true; ctx: EmployeeAdminContext } | { ok: false; response: NextResponse }> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceRoleKey) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Server not configured for employee management' }, { status: 500 }),
    }
  }

  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!token) {
    return { ok: false, response: NextResponse.json({ error: 'Sign in again to manage employees.' }, { status: 401 }) }
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: authData, error: authError } = await admin.auth.getUser(token)
  if (authError || !authData?.user) {
    return { ok: false, response: NextResponse.json({ error: 'Your session expired. Sign in again.' }, { status: 401 }) }
  }

  const { data: memberships, error: memberError } = await admin
    .from('store_members')
    .select('store_id, role')
    .eq('user_id', authData.user.id)
  if (memberError) {
    return { ok: false, response: NextResponse.json({ error: memberError.message }, { status: 500 }) }
  }

  const adminMemberships = (memberships || []).filter((m: any) => ['admin', 'manager'].includes(m.role))
  const membership = requestedStoreId
    ? adminMemberships.find((m: any) => m.store_id === requestedStoreId)
    : adminMemberships[0]

  if (!membership) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Only a store admin can manage employee logins.' }, { status: 403 }),
    }
  }

  return { ok: true, ctx: { admin, callerId: authData.user.id, storeId: membership.store_id } }
}

export async function findUserByEmail(admin: SupabaseClient, email: string) {
  const target = email.trim().toLowerCase()
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const found = data.users.find((user) => (user.email || '').toLowerCase() === target)
    if (found) return found
    if (data.users.length < 200) break
  }
  return null
}

export async function userBelongsToStore(admin: SupabaseClient, userId: string, storeId: string) {
  const { data, error } = await admin
    .from('store_members')
    .select('id')
    .eq('user_id', userId)
    .eq('store_id', storeId)
    .limit(1)
  if (error) throw error
  return Boolean(data && data.length)
}
