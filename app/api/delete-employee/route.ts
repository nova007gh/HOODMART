import { NextRequest, NextResponse } from 'next/server'
import { findUserByEmail, requireStoreAdmin, userBelongsToStore } from '@/lib/server/employee-auth'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { email, storeId } = body

    if (!email) {
      return NextResponse.json({ error: 'Employee email is required' }, { status: 400 })
    }
    const targetEmail = String(email).trim().toLowerCase()

    const auth = await requireStoreAdmin(req, storeId)
    if (!auth.ok) return auth.response
    const { admin, storeId: verifiedStoreId } = auth.ctx

    const existing = await findUserByEmail(admin, targetEmail)
    if (!existing) {
      // Nothing in Auth to remove; the local/DB employee row is cleaned by sync.
      return NextResponse.json({ ok: true, removedLogin: false })
    }
    if (!(await userBelongsToStore(admin, existing.id, verifiedStoreId))) {
      return NextResponse.json({ error: 'That employee does not belong to your store.' }, { status: 403 })
    }

    const { error } = await admin
      .from('store_members')
      .delete()
      .eq('user_id', existing.id)
      .eq('store_id', verifiedStoreId)
    if (error) {
      return NextResponse.json({ error: `Could not remove store access: ${error.message}` }, { status: 400 })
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
      const { error: deleteError } = await admin.auth.admin.deleteUser(existing.id)
      if (deleteError) {
        return NextResponse.json(
          { error: `Employee removed from this store, but the login could not be deleted: ${deleteError.message}` },
          { status: 400 },
        )
      }
      return NextResponse.json({ ok: true, removedLogin: true })
    }

    return NextResponse.json({ ok: true, removedLogin: false })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
