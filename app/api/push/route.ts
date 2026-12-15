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

/**
 * Postgres column limits. A handful of devices hold corrupted product rows
 * (a barcode landed in an integer or numeric column) and retried the same
 * push forever — thousands of "out of range for type integer" and "numeric
 * field overflow" errors. Such pushes are now acknowledged and skipped (see
 * impossibleField), so the device stops retrying and the next authoritative
 * resync replaces the corrupted local row with the server copy.
 */
const INT_MAX = 2147483647
const NUMERIC_MAX = 9999999999999.99 // numeric(15,2)

/** Integer for a 32-bit column, or null when the value cannot fit. */
function safeInteger(value: unknown, fallback = 0): number | null {
  const n = toInteger(value, fallback)
  if (!Number.isFinite(n) || n > INT_MAX || n < -INT_MAX) return null
  return n
}

/** Number for a numeric(15,2) column, or null when the value cannot fit. */
function safeNumeric(value: unknown, fallback = 0): number | null {
  const n = toNumber(value, fallback)
  if (!Number.isFinite(n) || Math.abs(n) > NUMERIC_MAX) return null
  return n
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
      if (!(key in clean)) continue
      const n = safeNumeric(clean[key])
      if (n === null) delete clean[key]
      else clean[key] = n
    }
    for (const key of ['stock', 'minStock', 'receivingQuantity', 'reorderLevel']) {
      if (!(key in clean)) continue
      const n = safeInteger(clean[key])
      if (n === null) delete clean[key]
      else clean[key] = n
    }
    if ('isSerialized' in clean) clean.isSerialized = toBool(clean.isSerialized)
    if ('deleted' in clean) clean.deleted = toBool(clean.deleted)
  }

  if (table === 'sales' || table === 'quotations') {
    for (const key of ['subtotal', 'discount', 'total', 'amountPaid', 'changeDue']) {
      if (!(key in clean)) continue
      const n = safeNumeric(clean[key])
      if (n === null) delete clean[key]
      else clean[key] = n
    }
    // Split payments: keep the per-method legs and coerce their amounts.
    if ('payments' in clean) {
      const legs = Array.isArray(clean.payments) ? clean.payments : []
      clean.payments = legs
        .filter((leg: any) => leg && typeof leg === 'object')
        .map((leg: any) => {
          const row: Record<string, any> = {
            method: String(leg.method || 'cash'),
            amount: safeNumeric(leg.amount) ?? 0,
          }
          for (const key of ['label', 'reference', 'network', 'number', 'last4']) {
            if (leg[key] != null && leg[key] !== '') row[key] = String(leg[key])
          }
          return row
        })
    }
  }

  if (table === 'expenses' && 'amount' in clean) {
    const n = safeNumeric(clean.amount)
    if (n === null) delete clean.amount
    else clean.amount = n
  }
  if (table === 'gift_cards' && 'balance' in clean) {
    const n = safeNumeric(clean.balance)
    if (n === null) delete clean.balance
    else clean.balance = n
  }

  return clean
}

/**
 * Report a field that Postgres cannot store, without changing any data.
 *
 * A device holding a corrupted local row (for example a barcode copied into
 * `stock`) would otherwise retry the same push forever and flood the error
 * log. Rather than writing a half-valid row, the caller answers success with
 * `skipped: true`: the device drops the change from its retry queue and the
 * next authoritative resync replaces the corrupted local row with the server
 * copy.
 */
function impossibleField(table: string, payload: Record<string, any>): string | null {
  const intKeys =
    table === 'products' ? ['stock', 'minStock', 'receivingQuantity', 'reorderLevel'] : []
  const numericKeys =
    table === 'products'
      ? ['price', 'cost', 'discountPercent']
      : table === 'sales' || table === 'quotations'
        ? ['subtotal', 'discount', 'total', 'amountPaid', 'changeDue']
        : table === 'expenses'
          ? ['amount']
          : table === 'gift_cards'
            ? ['balance']
            : []

  for (const key of intKeys) {
    if (!(key in payload) || payload[key] === null || payload[key] === '') continue
    const n = toInteger(payload[key])
    if (!Number.isFinite(n) || n > INT_MAX || n < -INT_MAX) return key
  }
  for (const key of numericKeys) {
    if (!(key in payload) || payload[key] === null || payload[key] === '') continue
    const n = toNumber(payload[key])
    if (!Number.isFinite(n) || Math.abs(n) > NUMERIC_MAX) return key
  }
  if (table === 'sales' && Array.isArray(payload.payments)) {
    for (const leg of payload.payments) {
      if (!leg || typeof leg !== 'object') continue
      if (leg.amount === null || leg.amount === undefined || leg.amount === '') continue
      const n = toNumber(leg.amount)
      if (!Number.isFinite(n) || Math.abs(n) > NUMERIC_MAX) return 'payments.amount'
    }
  }
  return null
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

    // Never write a half-valid row. A corrupted local copy is acknowledged
    // (so the device stops retrying) and repaired by the next resync.
    // Checked against the raw payload: sanitizePayload drops these fields.
    if (op !== 'delete') {
      const bad = impossibleField(table, payload)
      if (bad) {
        console.warn(`[push] skipped ${table} ${clean.id}: ${bad} out of range`)
        return NextResponse.json({
          success: true,
          skipped: true,
          reason: `${bad} out of range`,
          table,
          id: clean.id,
        })
      }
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
