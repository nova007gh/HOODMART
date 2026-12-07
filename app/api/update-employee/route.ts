import { NextRequest, NextResponse } from 'next/server'
import { findUserByEmail, requireStoreAdmin, userBelongsToStore } from '@/lib/server/employee-auth'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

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

    const auth = await requireStoreAdmin(req, storeId)
    if (!auth.ok) return auth.response
    const { admin, storeId: verifiedStoreId } = auth.ctx

    const existing = await findUserByEmail(admin, currentEmail)
    if (!existing) {
      return NextResponse.json(
        { error: 'No login account exists for this email. Delete and re-create the employee to create one.' },
        { status: 404 },
      )
    }
    if (!(await userBelongsToStore(admin, existing.id, verifiedStoreId))) {
      return NextResponse.json({ error: 'That employee does not belong to your store.' }, { status: 403 })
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

    if (role || permissions) {
      const patch: Record<string, any> = {}
      if (role) patch.role = role
      if (permissions) patch.permissions = permissions
      const { error } = await admin
        .from('store_members')
        .update(patch)
        .eq('user_id', existing.id)
        .eq('store_id', verifiedStoreId)
      if (error) {
        return NextResponse.json({ error: `Login updated, but store access failed: ${error.message}` }, { status: 400 })
      }
    }

    if (nextEmail && nextEmail !== currentEmail) {
      await admin
        .from('employees')
        .update({ email: nextEmail })
        .eq('store_id', verifiedStoreId)
        .eq('email', currentEmail)
    }

    return NextResponse.json({ ok: true, userId: existing.id })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
