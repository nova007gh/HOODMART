import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Server-side push endpoint.
 * Uses the service role key to bypass RLS and write data to Supabase.
 * The browser client (anon key) can't write to Supabase because RLS
 * blocks inserts/updates/deletes. This endpoint acts as a proxy so
 * sales made by cashiers reach Supabase and are visible to the admin.
 */
/**
 * Coerce numbers coming from older clients. Phones/PCs can send "" or a
 * locale-formatted value like "1,200", which Postgres rejects with
 * `invalid input syntax for type numeric`. That used to fail the whole
 * product upload (and leave it stuck in the retry queue forever).
 */
function toNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback
  const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : fallback
}

function toInteger(value: unknown, fallback = 0): number {
  return Math.trunc(toNumber(value, fallback))
}

function toBool(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1'
}

/** Normalise a row before it reaches Postgres. */
function sanitizePayload(table: string, payload: any): any {
  if (!payload || typeof payload !== 'object') return payload
  const clean: Record<string, any> = { ...payload }
  // Never send explicit undefined values.
  for (const key of Object.keys(clean)) {
    if (clean[key] === undefined) delete clean[key]
  }

  if (table === 'products') {
    if (typeof clean.name === 'string') clean.name = clean.name.trim()
    for (const key of ['price', 'cost', 'discountPercent']) {
      if (key in clean) clean[key] = toNumber(clean[key])
    }
    for (const key of ['stock', 'minStock', 'receivingQuantity', 'reorderLevel']) {
      if (key in clean) clean[key] = toInteger(clean[key])
    }
    if ('isSerialized' in clean) clean.isSerialized = toBool(clean.isSerialized)
    if ('deleted' in clean) clean.deleted = toBool(clean.deleted)
  }

  if (table === 'sales' || table === 'quotations') {
    for (const key of ['subtotal', 'discount', 'total']) {
      if (key in clean) clean[key] = toNumber(clean[key])
    }
    // Split payments: keep the per-method legs and coerce their amounts.
    if ('payments' in clean) {
      const legs = Array.isArray(clean.payments) ? clean.payments : []
      clean.payments = legs
        .filter((leg: any) => leg && typeof leg === 'object')
        .map((leg: any) => {
          const row: Record<string, any> = {
            method: String(leg.method || 'cash'),
            amount: toNumber(leg.amount),
          }
          for (const key of ['label', 'reference', 'network', 'number', 'last4']) {
            if (leg[key] != null && leg[key] !== '') row[key] = String(leg[key])
          }
          return row
        })
    }
  }

  if (table === 'expenses' && 'amount' in clean) clean.amount = toNumber(clean.amount)
  if (table === 'gift_cards' && 'balance' in clean) clean.balance = toNumber(clean.balance)

  return clean
}

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !serviceKey) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } })

  try {
    const body = await request.json()
    const { table, payload, op = 'upsert' } = body

    if (!table || !payload) {
      return NextResponse.json({ error: 'Missing table or payload' }, { status: 400 })
    }

    // Allowed tables for write operations
    const allowedTables = [
      'sales', 'products', 'customers', 'discounts', 'branches', 'suspended',
      'employees', 'suppliers', 'activities', 'gift_cards', 'expenses',
      'quotations', 'notifications',
    ]

    if (!allowedTables.includes(table)) {
      return NextResponse.json({ error: `Table '${table}' not allowed` }, { status: 400 })
    }

    // Stamp with store_id and updated_at
    const storeId = body.store_id || payload.store_id || process.env.DEFAULT_STORE_ID
    if (!storeId) {
      return NextResponse.json({ error: 'Missing store_id' }, { status: 400 })
    }
    const clean = sanitizePayload(table, payload)
    if (op !== 'delete' && (clean.id === undefined || clean.id === null || clean.id === '')) {
      return NextResponse.json({ error: 'Missing id' }, { status: 400 })
    }
    if (table === 'products' && op !== 'delete' && !clean.name) {
      return NextResponse.json({ error: 'Product name is required' }, { status: 400 })
    }

    // Reject duplicate barcodes before they reach the database. The UI also
    // checks locally, but two devices can race — this is the shared guard.
    if (table === 'products' && op !== 'delete' && !clean.deleted) {
      const code = String(clean.barcode ?? '').trim()
      clean.barcode = code
      if (code) {
        const { data: rows, error: lookupError } = await supabase
          .from('products')
          .select('id,name,barcode,deleted')
          .eq('store_id', storeId)
        if (lookupError) {
          return NextResponse.json({ error: lookupError.message }, { status: 500 })
        }
        const conflict = (rows || []).find(
          (row: any) =>
            String(row.id) !== String(clean.id) &&
            !row.deleted &&
            String(row.barcode ?? '').trim().toLowerCase() === code.toLowerCase()
        )
        if (conflict) {
          // A legacy product may already share a barcode with another row.
          // Editing its other fields must still work, so only reject when the
          // barcode is actually being introduced/changed on this product.
          const { data: current } = await supabase
            .from('products')
            .select('barcode')
            .eq('id', clean.id)
            .maybeSingle()
          const unchanged =
            current &&
            String(current.barcode ?? '').trim().toLowerCase() === code.toLowerCase()
          if (!unchanged) {
            return NextResponse.json(
              {
                error: conflict.name
                  ? `Barcode ${code} is already used by "${conflict.name}".`
                  : `Barcode ${code} is already used by another product.`,
                code: 'DUPLICATE_BARCODE',
              },
              { status: 409 }
            )
          }
        }
      }
    }

    const stamped = {
      ...clean,
      store_id: storeId,
      updated_at: new Date().toISOString(),
    }

    if (op === 'delete') {
      const id = payload?.id ?? payload
      if (!id) return NextResponse.json({ error: 'Missing id for delete' }, { status: 400 })
      const { error } = await supabase.from(table).delete().eq('id', id)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ success: true, op: 'delete', table, id })
    } else {
      // upsert
      let { data, error } = await supabase.from(table).upsert(stamped).select('id')
      // If the avatar column doesn't exist yet, retry without it
      if (error && error.message.includes('avatar') && table === 'employees') {
        const { avatar, ...withoutAvatar } = stamped
        const retry = await supabase.from(table).upsert(withoutAvatar).select('id')
        data = retry.data
        error = retry.error
      }
      if (error) {
        console.error('[push] upsert failed', { table, storeId, id: stamped?.id, error: error.message })
        return NextResponse.json({ error: error.message }, { status: 500 })
      }
      return NextResponse.json({ success: true, op: 'upsert', table, id: data?.[0]?.id })
    }
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
