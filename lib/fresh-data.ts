/**
 * Shared data sync utility.
 * Pulls store data from the server-side /api/sync endpoint (bypasses RLS)
 * and writes it to localStorage so store.getX() calls return fresh data.
 *
 * This is the single source of truth for data freshness across the app.
 * Any page that needs fresh data calls ensureFreshData() on mount.
 */

import { getStoreId } from '@/lib/auth'
import { apiUrl } from '@/lib/base-path'

const SYNC_KEY = 'hoodmart_last_full_sync'
const REFRESH_AFTER_MS = 10_000 // 10 seconds — refresh if older than this

let inFlight: Promise<void> | null = null
let lastSyncedAt = 0

const TABLE_KEYS: Record<string, string> = {
  sales: 'hoodmart_v2_sales',
  products: 'hoodmart_v2_products',
  customers: 'hoodmart_v2_customers',
  discounts: 'hoodmart_v2_discounts',
  branches: 'hoodmart_v2_branches',
  suspended: 'hoodmart_v2_suspended',
  employees: 'hoodmart_v2_employees',
  suppliers: 'hoodmart_v2_suppliers',
  activities: 'hoodmart_v2_activities',
  gift_cards: 'hoodmart_v2_gift_cards',
  expenses: 'hoodmart_v2_expenses',
  quotations: 'hoodmart_v2_quotations',
}

export interface PullOptions {
  all?: boolean
  limit?: number
  from?: string
  to?: string
}

/**
 * Merge local-only fields (like avatar) that may not exist in Supabase yet.
 * When the server returns employees without an avatar column, we preserve
 * the avatar from localStorage so profile pictures don't disappear.
 *
 * For products: if a local product has a newer updated_at than the server
 * version, we keep the local copy (the user just edited it and the push may
 * not have completed yet, or the server data is stale).
 */
function mergeLocalFields(table: string, serverData: any[]): any[] {
  if (typeof window === 'undefined') return serverData
  const key = TABLE_KEYS[table]
  if (!key) return serverData

  try {
    const raw = localStorage.getItem(key)
    if (!raw) return serverData
    const localData: any[] = JSON.parse(raw)

    if (table === 'employees') {
      const avatarMap = new Map<string, string>()
      for (const e of localData) {
        if (e.id && e.avatar) avatarMap.set(e.id, e.avatar)
      }
      if (avatarMap.size === 0) return serverData
      return serverData.map((e) => {
        if (!e.avatar && avatarMap.has(e.id)) {
          return { ...e, avatar: avatarMap.get(e.id) }
        }
        return e
      })
    }

    if (table === 'products') {
      // Build a map of local products by ID with their updated_at
      const localMap = new Map<string, any>()
      for (const p of localData) {
        if (p.id) localMap.set(p.id, p)
      }
      // For each server product, check if local version is newer
      return serverData.map((s) => {
        const local = localMap.get(s.id)
        if (!local) return s
        const localUpdated = local.updated_at ? new Date(local.updated_at).getTime() : 0
        const serverUpdated = s.updated_at ? new Date(s.updated_at).getTime() : 0
        // If local was updated more recently (within last 60s), keep local
        if (localUpdated > serverUpdated && (Date.now() - localUpdated) < 60000) {
          return local
        }
        return s
      })
    }

    return serverData
  } catch {
    return serverData
  }
}

function buildUrl(table?: string, opts?: PullOptions): string {
  const storeId = getStoreId()
  const params = new URLSearchParams()
  if (table) params.set('table', table)
  if (storeId) params.set('store_id', storeId)
  if (opts) {
    if (opts.all) params.set('all', '1')
    if (opts.limit) params.set('limit', String(opts.limit))
    if (opts.from) params.set('from', opts.from)
    if (opts.to) params.set('to', opts.to)
  }
  const qs = params.toString()
  return apiUrl(qs ? `/api/sync?${qs}` : '/api/sync')
}

/**
 * Pull all data from the server-side sync API and write to localStorage.
 * Deduplicates concurrent calls and rate-limits to one call per 10s.
 */
export async function ensureFreshData(): Promise<void> {
  if (inFlight) return inFlight
  if (Date.now() - lastSyncedAt < REFRESH_AFTER_MS) return Promise.resolve()

  inFlight = (async () => {
    try {
      const res = await fetch(buildUrl())
      if (res.ok) {
        const json = await res.json()
        if (json.data) {
          for (const [table, key] of Object.entries(TABLE_KEYS)) {
            if (json.data[table] && Array.isArray(json.data[table])) {
              try {
                const merged = mergeLocalFields(table, json.data[table])
                localStorage.setItem(key, JSON.stringify(merged))
              } catch {
                /* quota — ignore */
              }
            }
          }
          try {
            localStorage.setItem(SYNC_KEY, new Date().toISOString())
          } catch { /* ignore */ }
        }
      }
    } catch {
      /* network error — ignore, use cached data */
    }
  })()
    .catch(() => {})
    .finally(() => {
      lastSyncedAt = Date.now()
      inFlight = null
    })

  return inFlight
}

// ---------------------------------------------------------------------------
// Cross-device live sync.
//
// Polls the server-side /api/sync endpoint (which bypasses RLS) and writes
// fresh rows to localStorage so that changes made on any device (phone,
// tablet, another computer) show up on every other device — even when the
// user is sitting idle on a page. Returns the list of tables whose data
// actually changed so callers can broadcast a refresh event to the UI.
// ---------------------------------------------------------------------------

const lastPollSig: Record<string, string> = {}

function tableSignature(rows: any[]): string {
  let maxUpdated = ''
  for (const r of rows) {
    const u = typeof r?.updated_at === 'string' ? r.updated_at : ''
    if (u > maxUpdated) maxUpdated = u
  }
  return `${rows.length}:${maxUpdated}`
}

/**
 * Fetch all tables from the server and persist any that changed.
 * Uses the same default row caps as /api/sync (no `all` flag) so we never
 * pull unbounded sales/activities data. Returns changed table names.
 */
export async function pollAllTables(): Promise<string[]> {
  if (typeof window === 'undefined') return []
  try {
    const res = await fetch(buildUrl())
    if (!res.ok) return []
    const json = await res.json()
    if (!json?.data) return []

    const changed: string[] = []
    for (const [table, key] of Object.entries(TABLE_KEYS)) {
      const rows = json.data[table]
      if (!Array.isArray(rows)) continue
      const sig = tableSignature(rows)
      if (lastPollSig[table] === sig) continue
      lastPollSig[table] = sig
      const merged = mergeLocalFields(table, rows)
      try {
        localStorage.setItem(key, JSON.stringify(merged))
      } catch {
        /* quota — ignore */
      }
      changed.push(table)
    }
    return changed
  } catch {
    return []
  }
}

// ---------------------------------------------------------------------------
// Authoritative resync.
//
// Incremental pulls merge server rows into whatever is already in localStorage
// and can leave each device with a different subset (e.g. 80 vs 130 products).
// This does the opposite: after pending local changes have been pushed, it
// REPLACES each table's localStorage with the complete server snapshot so every
// device converges to exactly the same data. Only rows that are still pending
// (not yet on the server) are preserved locally.
// ---------------------------------------------------------------------------

const PENDING_KEY = 'hoodmart_pending_sync'

function pendingIdsByTable(): Record<string, Set<string>> {
  const result: Record<string, Set<string>> = {}
  try {
    const pending = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]') as Array<{ table: string; payload: any }>
    for (const p of pending) {
      if (!p || !p.payload) continue
      const id = String(p.payload.id ?? '')
      if (!id) continue
      result[p.table] = result[p.table] || new Set()
      result[p.table].add(id)
    }
  } catch { /* ignore */ }
  return result
}

/**
 * Fetch the FULL snapshot of every table and replace localStorage so all
 * devices show identical data. Preserves rows that are still pending sync.
 * Returns the list of tables whose contents changed.
 */
async function doResyncAuthoritative(): Promise<{ ok: boolean; changed: string[]; counts: Record<string, number> }> {
  if (typeof window === 'undefined') return { ok: false, changed: [], counts: {} }
  const storeId = getStoreId()
  // Never replace local data without a valid store context — doing so would
  // pull the stale default store (0 products) and wipe real data to zero.
  if (!storeId) return { ok: false, changed: [], counts: {} }
  try {
    const params = new URLSearchParams({ all: '1' })
    if (storeId) params.set('store_id', storeId)
    const res = await fetch(apiUrl(`/api/sync?${params.toString()}`))
    if (!res.ok) return { ok: false, changed: [], counts: {} }
    const json = await res.json()
    if (!json?.data) return { ok: false, changed: [], counts: {} }

    // Safety net: an empty product list from the server must never wipe a
    // device that has real products. This happens when a stale/wrong store id
    // or a broken deployment returns 0 rows.
    const serverProducts = json.data.products
    if (Array.isArray(serverProducts) && serverProducts.length === 0) {
      const localProducts = readLS<any[]>('hoodmart_v2_products', [])
      if (localProducts.length > 0) return { ok: false, changed: [], counts: {} }
    }

    const pending = pendingIdsByTable()
    const changed: string[] = []
    const counts: Record<string, number> = {}

    for (const [table, key] of Object.entries(TABLE_KEYS)) {
      const rows = json.data[table]
      if (!Array.isArray(rows)) continue

      // Keep local rows still pending sync (not yet on server).
      const keep = pending[table] || new Set<string>()
      const preserved = keep.size
        ? (readLS<any[]>(key, []).filter((l) => l?.id && keep.has(String(l.id))))
        : []
      const serverIds = new Set(rows.map((r: any) => String(r?.id)))
      const finalRows = [
        ...rows,
        ...preserved.filter((p) => !serverIds.has(String(p.id))),
      ]

      const before = readLS<any[]>(key, [])
      const sig = tableSignature(finalRows)
      counts[table] = finalRows.length
      // Record the snapshot time so follow-up page pulls are incremental and
      // do not re-download the whole table.
      const now = Date.now()
      writeLS(LAST_PULL_PREFIX + table, now)
      writeLS(LAST_FULL_PREFIX + table, now)
      if (json.syncedAt) writeLS(LAST_SYNC_PREFIX + table, json.syncedAt)
      if (lastPollSig[table] === sig && before.length === finalRows.length) continue
      lastPollSig[table] = sig
      if (!writeLS(key, finalRows)) {
        // Storage is full or blocked: do not claim success, otherwise the
        // device stays stale until the next 6-hour snapshot.
        return { ok: false, changed: [], counts: {} }
      }
      changed.push(table)
    }
    return { ok: true, changed, counts }
  } catch {
    return { ok: false, changed: [], counts: {} }
  }
}

/**
 * Shared full-snapshot download.
 *
 * On a cold device the background sync and the first page both ask for the
 * catalogue. Without this guard that means two multi-megabyte downloads over
 * a slow uplink. Whichever call starts first owns the request; the others
 * await it and then read the freshly written local data.
 */
let fullSyncInFlight: Promise<{ ok: boolean; changed: string[]; counts: Record<string, number> }> | null = null

export async function resyncAuthoritative(): Promise<{ ok: boolean; changed: string[]; counts: Record<string, number> }> {
  if (fullSyncInFlight) return fullSyncInFlight
  fullSyncInFlight = doResyncAuthoritative()
  try {
    return await fullSyncInFlight
  } finally {
    fullSyncInFlight = null
  }
}

export function isFullSyncInFlight(): boolean {
  return fullSyncInFlight !== null
}

/**
 * Ask the server how many rows each table holds (no payload). Used to detect
 * a device that is missing rows even though incremental sync "succeeded".
 */
export async function fetchServerCounts(): Promise<Record<string, number>> {
  if (typeof window === 'undefined') return {}
  const storeId = getStoreId()
  if (!storeId) return {}
  try {
    const params = new URLSearchParams({ counts: '1', store_id: storeId })
    const res = await fetch(apiUrl(`/api/sync?${params.toString()}`))
    if (!res.ok) return {}
    const json = await res.json()
    return json?.counts && typeof json.counts === 'object' ? json.counts : {}
  } catch {
    return {}
  }
}

// ---------------------------------------------------------------------------
// Incremental sync — keeps egress low on Supabase's free tier.
//
//   pullTable('products')        → first call fetches everything once, then
//                                  only rows updated since the last pull.
//                                  A full re-pull happens every 6h to catch
//                                  hard-deleted rows.
//   pullTable('sales', {from})   → explicit window query (dashboard, reports).
//
// Plus a 15s per-table throttle so rapid page navigation doesn't refetch.
// ---------------------------------------------------------------------------

const LAST_PULL_PREFIX = 'hoodmart_last_pull_'
const LAST_SYNC_PREFIX = 'hoodmart_last_synced_'
const LAST_FULL_PREFIX = 'hoodmart_last_full_pull_'
const MIN_PULL_INTERVAL_MS = 15_000
const FULL_PULL_AFTER_MS = 6 * 60 * 60 * 1000

// Keep the newest N rows per table in localStorage so merged data doesn't
// grow unbounded over weeks of incremental syncs.
const MERGE_CAPS: Record<string, number> = {
  sales: 3000,
  activities: 500,
}

function readLS<T>(key: string, def: T): T {
  if (typeof window === 'undefined') return def
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : def
  } catch {
    return def
  }
}

function writeLS(key: string, value: any): boolean {
  if (typeof window === 'undefined') return false
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch (e) {
    // A quota failure used to be silent, which made devices look "stuck" on
    // old data. Log it so the cause is visible in the console.
    console.warn(`[sync] Could not save "${key}" to localStorage (quota?):`, e)
    return false
  }
}

/**
 * Merge incoming server rows into the local array by id. Rows the server
 * didn't send (older data, hard-deleted elsewhere) are kept until the next
 * periodic full pull cleans them up.
 */
function mergeRows(table: string, local: any[], incoming: any[]): any[] {
  const incomingById = new Map<string, any>()
  for (const r of incoming) if (r?.id) incomingById.set(r.id, r)

  const merged = local.map((l) => {
    const s = l?.id ? incomingById.get(l.id) : undefined
    if (!s) return l
    incomingById.delete(l.id)
    if (table === 'products') {
      const lt = l.updated_at ? new Date(l.updated_at).getTime() : 0
      const st = s.updated_at ? new Date(s.updated_at).getTime() : 0
      if (lt > st && Date.now() - lt < 60_000) return l
    }
    if (table === 'employees' && !s.avatar && l.avatar) return { ...s, avatar: l.avatar }
    return s
  })

  incomingById.forEach((s) => merged.push(s))

  const cap = MERGE_CAPS[table]
  if (cap && merged.length > cap) {
    merged.sort((a, b) => {
      const at = new Date(a?.updated_at || a?.timestamp || a?.date || 0).getTime() || 0
      const bt = new Date(b?.updated_at || b?.timestamp || b?.date || 0).getTime() || 0
      return bt - at
    })
    return merged.slice(0, cap)
  }
  return merged
}

/**
 * Pull a single table from the server-side sync API.
 * Use this when a page only needs one table (e.g. just sales).
 */
export async function pullTable(table: string, opts?: PullOptions): Promise<any[] | null> {
  const key = TABLE_KEYS[table]
  // Without a store id the server falls back to a stale default store and
  // returns 0 rows — which would wipe real data. Skip instead.
  if (!getStoreId()) return null
  // Join an in-flight full snapshot instead of downloading the catalogue a
  // second time on a cold device.
  if (fullSyncInFlight) {
    try { await fullSyncInFlight } catch { /* fall through to a normal pull */ }
  }
  try {
    const incremental = !opts
    let fetchOpts = opts
    let fullPull = false
    // Default true (no local table metadata = cold device) and relaxed only
    // when we know this table already had a recent full pull.
    let snapshotDue = true

    if (incremental && typeof window !== 'undefined' && key) {
      const localRows = readLS<any[]>(key, [])
      const lastFull = readLS<number>(LAST_FULL_PREFIX + table, 0)
      const lastPull = readLS<number>(LAST_PULL_PREFIX + table, 0)
      const lastSynced = readLS<string>(LAST_SYNC_PREFIX + table, '')
      const needsFull = !localRows.length || !lastFull || Date.now() - lastFull > FULL_PULL_AFTER_MS
      // A device that has never completed a full pull (or whose last one is
      // over 6h old) should join the shared snapshot. An EMPTY table (e.g. no
      // discounts or branches) must NOT: otherwise every 30s poll treated the
      // empty table as "needs a full pull" and re-downloaded the entire 1.4 MB
      // catalogue through resyncAuthoritative. Empty tables get a tiny
      // single-table request instead.
      snapshotDue = !lastFull || Date.now() - lastFull > FULL_PULL_AFTER_MS

      if (!needsFull && Date.now() - lastPull < MIN_PULL_INTERVAL_MS) {
        return localRows
      }
      if (!needsFull && lastSynced) {
        fetchOpts = { from: lastSynced }
      } else {
        fullPull = true
      }
    }

    // A full pull is exactly what resyncAuthoritative does for every table,
    // and it is deduped. Using it here means a cold device (or several pages
    // mounting at once) downloads the catalogue once, not once per caller.
    if (fullPull && key && snapshotDue) {
      const snapshot = await resyncAuthoritative()
      if (snapshot.ok) return readLS<any[]>(key, [])
      // Fall through to a direct table pull if the shared snapshot failed.
    }

    const res = await fetch(buildUrl(table, fetchOpts))
    if (!res.ok) return null
    const json = await res.json()
    if (!json.data?.[table] || !Array.isArray(json.data[table])) return null

    const merged = fullPull
      ? mergeLocalFields(table, json.data[table])
      : mergeRows(table, key ? readLS<any[]>(key, []) : [], json.data[table])

    if (key) writeLS(key, merged)
    if (typeof window !== 'undefined') {
      writeLS(LAST_PULL_PREFIX + table, Date.now())
      if (json.syncedAt) writeLS(LAST_SYNC_PREFIX + table, json.syncedAt)
      if (fullPull) writeLS(LAST_FULL_PREFIX + table, Date.now())
    }
    return merged
  } catch {
    return null
  }
}

/**
 * Lightweight background sync: pulls only rows changed since the last pull
 * (per table) instead of downloading the entire catalogue every 15 seconds.
 * `pullTable` already falls back to a full pull when a device has no local
 * copy, so this is safe as the steady-state loop.
 */
export async function syncIncremental(): Promise<{ changed: string[]; counts: Record<string, number> }> {
  if (typeof window === 'undefined') return { changed: [], counts: {} }
  if (!getStoreId()) return { changed: [], counts: {} }

  const changed: string[] = []
  const counts: Record<string, number> = {}

  for (const [table, key] of Object.entries(TABLE_KEYS)) {
    const before = readLS<any[]>(key, [])
    const after = await pullTable(table)
    if (!after) continue
    counts[table] = after.length
    if (after.length !== before.length || tableSignature(after) !== tableSignature(before)) {
      changed.push(table)
    }
  }

  return { changed, counts }
}
