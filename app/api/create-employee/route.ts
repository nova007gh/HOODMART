import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { email, password, name, role, permissions, storeId } = body

    if (!email || !password || !name || !storeId) {
      return NextResponse.json({ error: 'Name, email, password and store are required' }, { status: 400 })
    }
    const normalized = String(email).trim().toLowerCase()
    if (!EMAIL_RE.test(normalized)) {
      return NextResponse.json({ error: 'Enter a full email address, e.g. name@gmail.com' }, { status: 400 })
    }
    if (String(password).length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters' }, { status: 400 })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json({ error: 'Server not configured for employee creation' }, { status: 500 })
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    // Create the auth user with employee metadata.
    // The database trigger also adds them to the existing store; the upsert
    // below keeps this working even if that trigger is missing or outdated.
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: normalized,
      password,
      email_confirm: true,
      user_metadata: {
        is_employee: true,
        store_id: storeId,
        role: role || 'cashier',
        permissions: permissions || [],
        name,
      },
    })

    if (error) {
      const duplicate = /already|registered|exists/i.test(error.message)
      return NextResponse.json(
        {
          error: duplicate
            ? 'This email already has a login. Use Edit Employee to reset its password instead.'
            : error.message,
        },
        { status: duplicate ? 409 : 400 },
      )
    }

    const { error: memberError } = await supabaseAdmin.from('store_members').upsert(
      {
        store_id: storeId,
        user_id: data.user.id,
        role: role || 'cashier',
        permissions: permissions || [],
      },
      { onConflict: 'store_id,user_id' },
    )
    if (memberError) {
      return NextResponse.json(
        { error: `Login created, but store access failed: ${memberError.message}` },
        { status: 400 },
      )
    }

    return NextResponse.json({ ok: true, userId: data.user.id })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 })
  }
}
