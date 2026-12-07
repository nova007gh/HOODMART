import { NextRequest, NextResponse } from 'next/server'
import { createClient, SupabaseClient } from '@supabase/supabase-js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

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
    const { email, newEmail, password, name, role, permissions, storeId } = body

    if (!email) {
      return NextResponse.json({ error: 'Employee email is required' }, { status: 400 })
    }
    const currentEmail = String(email).trim().toLowerCase()
    const nextEmail = newEmail ? String(newEmail).trim().toLowerCase() : undefined
    if (nextEmail && !EMAIL_RE.test(nextEmail)) {
      return NextResponse.json({ error: 'Enter a full email address, e.g. name@gmail.com' }, { status: 400 })
    }
    if (password && String(password).length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters' }, { status: 400 })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json({ error: 'Server not configured for employee updates' }, { status: 500 })
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const existing = await findUserByEmail(admin, currentEmail)
    if (!existing) {
      return NextResponse.json(
        { error: 'No login account exists for this email. Delete and re-create the employee to create one.' },
        { status: 404 },
      )
    }

    const attributes: Record<string, any> = {}
    if (nextEmail && nextEmail !== currentEmail) {
      attributes.email = nextEmail
      // Admin-driven change: do not leave the account waiting for an email link.
      attributes.email_confirm = true
    }
    if (password) attributes.password = String(password)
    if (name || role || permissions) {
      attributes.user_metadata = {
        ...(existing.user_metadata || {}),
        ...(name ? { name } : {}),
        ...(role ? { role } : {}),
        ...(permissions ? { permissions } : {}),
      }
    }

    if (Object.keys(attributes).length) {
      const { error } = await admin.auth.admin.updateUserById(existing.id, attributes)
      if (error) {
        const message = /already|registered|exists/i.test(error.message)
          ? 'That email is already used by another login. Try a different email.'
          : error.message
        return NextResponse.json({ error: message }, { status: 400 })
      }
    }

    if (storeId && (role || permissions)) {
      const patch: Record<string, any> = {}
      if (role) patch.role = role
      if (permissions) patch.permissions = permissions
      const { error } = await admin
        .from('store_members')
        .update(patch)
        .eq('user_id', existing.id)
        .eq('store_id', storeId)
      if (error) {
        return NextResponse.json({ error: `Login updated, but store access failed: ${error.message}` }, { status: 400 })
      }
    }

    if (nextEmail && nextEmail !== currentEmail && storeId) {
      await admin.from('employees').update({ email: nextEmail }).eq('store_id', storeId).eq('email', currentEmail)
    }

    return NextResponse.json({ ok: true, userId: existing.id })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
