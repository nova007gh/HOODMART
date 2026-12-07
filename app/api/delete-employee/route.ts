import { NextRequest, NextResponse } from 'next/server'
import { createClient, SupabaseClient } from '@supabase/supabase-js'

async function findUserByEmail(admin: SupabaseClient, email: string) {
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

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { email, storeId } = body

    if (!email) {
      return NextResponse.json({ error: 'Employee email is required' }, { status: 400 })
    }
    const targetEmail = String(email).trim().toLowerCase()

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json({ error: 'Server not configured for employee removal' }, { status: 500 })
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const existing = await findUserByEmail(admin, targetEmail)
    if (!existing) {
      // Nothing in Auth to remove; the local/DB employee row is cleaned by sync.
      return NextResponse.json({ ok: true, removedLogin: false })
    }

    if (storeId) {
      const { error } = await admin
        .from('store_members')
        .delete()
        .eq('user_id', existing.id)
        .eq('store_id', storeId)
      if (error) {
        return NextResponse.json({ error: `Could not remove store access: ${error.message}` }, { status: 400 })
      }
    }

    const { data: remaining, error: remainingError } = await admin
      .from('store_members')
      .select('id')
      .eq('user_id', existing.id)
      .limit(1)
    if (remainingError) {
      return NextResponse.json({ error: `Could not verify remaining store access: ${remainingError.message}` }, { status: 400 })
    }

    // Only delete the login when this was its last store. Otherwise the person
    // keeps access to the other store they belong to.
    if (!remaining || remaining.length === 0) {
      const { error } = await admin.auth.admin.deleteUser(existing.id)
      if (error) {
        return NextResponse.json({ error: `Employee removed from this store, but the login could not be deleted: ${error.message}` }, { status: 400 })
      }
      return NextResponse.json({ ok: true, removedLogin: true })
    }

    return NextResponse.json({ ok: true, removedLogin: false })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
