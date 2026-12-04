'use client'

/**
 * Cross-device live sync manager.
 *
 * Products (and other store data) are editable from many phones/devices. This
 * module keeps every device in agreement by:
 *
 *   1. Pushing any queued offline changes BEFORE pulling (two-way sync).
 *   2. Replacing local data with the full server snapshot (authoritative) so
 *      devices never diverge into different subsets (e.g. 80 vs 130 products).
 *   3. Re-syncing on page load, focus, and network return.
 *   4. Broadcasting `hoodmart:data-changed` so open pages refresh instantly.
 *
 * Server endpoints use the service-role key, so sync works regardless of RLS
 * and on the /pos basePath deployment.
 */

import { flushPending, getPendingCount } from '@/lib/sync'
import { resyncAuthoritative, syncIncremental, fetchServerCounts } from '@/lib/fresh-data'
import { getStoreId, recoverStoreId } from '@/lib/auth'

const DATA_EVENT = 'hoodmart:data-changed'
// Steady-state polling is incremental (only changed rows). A full snapshot
// is pulled on first run, on manual sync, and every 6 hours.
const POLL_MS = 60_000
const FULL_SYNC_MS = 6 * 60 * 60 * 1000
const FULL_SYNC_AT_KEY = 'hoodmart_last_full_sync_at'
const FULL_SYNC_FAIL_KEY = 'hoodmart_last_full_sync_fail_at'
// A failed snapshot must not be retried on every 60s poll: phones on a slow
// link would spend the whole day downloading the catalogue.Retry after 5 minutes.
const FULL_RETRY_MS = 5 * 60 * 1000

/** Persisted so a reload, a new tab or a second module instance does not
 *  trigger another multi-megabyte snapshot. Without this, every page load
 *  reset the in-memory flag and re-downloaded the whole catalogue. */
function readStoredNumber(key: string): number {
  if (typeof window === 'undefined') return 0
  try {
    const n = Number(localStorage.getItem(key) || 0)
    // Ignore future timestamps from a device with a skewed clock.
    return Number.isFinite(n) && n > 0 && n < Date.now() + 60_000 ? n : 0
  } catch {
    return 0
  }
}

function readStoredFullSync(): number {
  return readStoredNumber(FULL_SYNC_AT_KEY)
}

function readStoredFullSyncFailure(): number {
  return readStoredNumber(FULL_SYNC_FAIL_KEY)
}

function storeFullSync(ts: number): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(FULL_SYNC_AT_KEY, String(ts))
    localStorage.removeItem(FULL_SYNC_FAIL_KEY)
  } catch {
    /* ignore */
  }
}

function storeFullSyncFailure(ts: number): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(FULL_SYNC_FAIL_KEY, String(ts))
  } catch {
    /* ignore */
  }
}

let lastFullSync = readStoredFullSync()
// Treat a snapshot taken less than 6h ago as still valid. Incremental sync
// keeps products current in between; the 6h snapshot still cleans up extras.
let hasConverged = lastFullSync > 0 && Date.now() - lastFullSync < FULL_SYNC_MS

let started = false
let timer: ReturnType<typeof setInterval> | null = null
let syncing = false
// Set when a sync is requested while another one is already running (e.g. the
// user signs in just as the pre-login poll is finishing). The running pass
// drains it in `finally` so the post-login sync is never skipped.
let kickPending = false
let lastResult = 'never'
let lastCounts: Record<string, number> = {}
let lastServerCounts: Record<string, number> = {}
let lastError: string | null = null

export interface SyncResult {
  status: 'ok' | 'offline' | 'error'
  at: string
  tables: string[]
  counts: Record<string, number>
  serverCounts?: Record<string, number>
  error?: string
}

export interface SyncState {
  lastSync: string
  counts: Record<string, number>
  serverCounts: Record<string, number>
  converged: boolean
  syncing: boolean
  error: string | null
}

/** Subscribe to data-change notifications. Returns an unsubscribe fn. */
export function onDataChanged(cb: (tables: string[], counts: Record<string, number>) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<{ tables: string[]; counts: Record<string, number> }>).detail
    cb(detail?.tables || [], detail?.counts || {})
  }
  window.addEventListener(DATA_EVENT, handler)
  return () => window.removeEventListener(DATA_EVENT, handler)
}

function broadcast(tables: string[], counts: Record<string, number>): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent(DATA_EVENT, { detail: { tables, counts } })
  )
}

export function getLastSync(): string {
  return lastResult
}

export function getLastCounts(): Record<string, number> {
  return lastCounts
}

export function getSyncState(): SyncState {
  return {
    lastSync: lastResult,
    counts: lastCounts,
    serverCounts: lastServerCounts,
    converged: hasConverged,
    syncing,
    error: lastError,
  }
}

/** Force a complete server snapshot onto this device (used by Repair). */
export function forceFullSync(): Promise<SyncResult> {
  return syncAllNow(true)
}

/**
 * Called right after sign-in (or when the app regains a session).
 * Clears any stale error from the signed-out state, refreshes the UI badge,
 * and runs a sync immediately — waiting for an in-flight pass if needed.
 */
export function kickSync(): void {
  lastError = null
  broadcast([], lastCounts)
  if (syncing) {
    kickPending = true
    return
  }
  void syncAllNow()
}

/** Run a two-way sync right now (incremental unless forced or overdue). */
export async function syncAllNow(force = false): Promise<SyncResult> {
  if (syncing && !force) {
    return { status: 'ok', at: lastResult, tables: [], counts: lastCounts, serverCounts: lastServerCounts }
  }
  syncing = true
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      lastResult = new Date().toISOString()
      return { status: 'offline', at: lastResult, tables: [], counts: lastCounts }
    }

    // A session can hold a stale/wrong store id (often with the right store
    // name), which makes sync query the wrong store and return 0 products.
    // Always verify/correct it from the signed-in email before syncing.
    await recoverStoreId()
    // Refuse to run an authoritative wipe with no valid store context.
    if (!getStoreId()) {
      // Normal on the login page / while the session is still being written.
      // Do not paint a red "sync issue" badge for it; the next sync after
      // sign-in resolves the store and clears this state.
      lastError = null
      lastResult = new Date().toISOString()
      return { status: 'ok', at: lastResult, tables: [], counts: lastCounts }
    }
    // A real sync is starting: drop any error left over from before login.
    lastError = null

    // Push local offline changes first so devices don't overwrite each other.
    try {
      await flushPending()
    } catch {
      /* keep going with the authoritative pull even if push had a transient error */
    }

    // Re-read shared state on every pass: another tab (or the same device in
    // another window) may already have completed the snapshot.
    const sharedFullSync = readStoredFullSync()
    if (sharedFullSync > lastFullSync) {
      lastFullSync = sharedFullSync
      if (Date.now() - sharedFullSync < FULL_SYNC_MS) hasConverged = true
    }
    const overdue = Date.now() - lastFullSync > FULL_SYNC_MS
    const lastFailure = readStoredFullSyncFailure()
    const retryAllowed = Date.now() - Math.max(lastFailure, lastFullSync) > FULL_RETRY_MS
    const needsFull =
      force || overdue || (!hasConverged && retryAllowed)
    let changed: string[] = []
    let counts: Record<string, number> = {}
    let ok = false

    if (needsFull) {
      const result = await resyncAuthoritative()
      changed = result.changed
      counts = result.counts
      ok = result.ok
      // Only remember success. A failed snapshot must be retried later instead
      // of being skipped for six hours — but not on every single poll.
      if (ok) {
        lastFullSync = Date.now()
        hasConverged = true
        lastError = null
        storeFullSync(lastFullSync)
      } else {
        lastError = 'Could not load the full store snapshot'
        storeFullSyncFailure(Date.now())
        // Do not leave the device stale just because the big snapshot failed:
        // fall back to the cheap incremental pull and only retry the full
        // snapshot after the backoff window.
        try {
          const inc = await syncIncremental()
          if (inc.changed.length || Object.keys(inc.counts).length) {
            changed = Array.from(new Set([...changed, ...inc.changed]))
            counts = Object.keys(inc.counts).length ? inc.counts : counts
            lastServerCounts = await fetchServerCounts()
            ok = true
            lastError = null
          }
        } catch {
          /* keep the reported error */
        }
      }
    } else {
      const result = await syncIncremental()
      changed = result.changed
      counts = result.counts
      ok = true

      // Gap check: incremental sync only adds rows changed since the last
      // pull. If this device holds fewer products than the server, pull the
      // complete snapshot so it catches up immediately. If it holds MORE, a
      // product was deleted elsewhere — pull the snapshot too, but only when
      // nothing is still waiting to upload (otherwise we would wipe an
      // unsynced local product).
      lastServerCounts = await fetchServerCounts()
      const behind =
        typeof counts.products === 'number' &&
        typeof lastServerCounts.products === 'number' &&
        counts.products < lastServerCounts.products
      const ahead =
        typeof counts.products === 'number' &&
        typeof lastServerCounts.products === 'number' &&
        counts.products > lastServerCounts.products
      const hasUnsynced = getPendingCount() > 0
      if ((behind || ahead) && !hasUnsynced && (force || retryAllowed)) {
        const repair = await resyncAuthoritative()
        if (repair.ok) {
          changed = Array.from(new Set([...changed, ...repair.changed]))
          counts = repair.counts
          lastFullSync = Date.now()
          hasConverged = true
          lastError = null
          storeFullSync(lastFullSync)
        } else {
          storeFullSyncFailure(Date.now())
        }
      } else if (
        typeof counts.products === 'number' &&
        typeof lastServerCounts.products === 'number' &&
        counts.products === lastServerCounts.products
      ) {
        // Device already matches the server: mark it converged so the next
        // poll/opened tab does not pull the full snapshot again.
        hasConverged = true
        lastError = null
        if (!lastFullSync) {
          lastFullSync = Date.now()
          storeFullSync(lastFullSync)
        }
      }
    }

    lastCounts = counts
    lastResult = new Date().toISOString()
    if (changed.length) broadcast(changed, counts)
    return {
      status: ok ? 'ok' : 'error',
      at: lastResult,
      tables: changed,
      counts,
      serverCounts: lastServerCounts,
      error: ok ? undefined : lastError || undefined,
    }
  } catch (e: any) {
    lastError = e?.message || 'Sync failed'
    lastResult = new Date().toISOString()
    return { status: 'error', at: lastResult, tables: [], counts: lastCounts, error: lastError || 'Sync failed' }
  } finally {
    syncing = false
    if (kickPending) {
      kickPending = false
      void syncAllNow()
    }
  }
}

export function hasDeviceConverged(): boolean {
  return hasConverged
}

/**
 * Start the global background sync loop. Safe to call multiple times.
 * Only polls while the tab is visible and online to save battery/egress.
 */
export function startBackgroundSync(): () => void {
  if (started || typeof window === 'undefined') return () => {}
  started = true

  const run = () => {
    if (document.visibilityState === 'visible') syncAllNow()
  }

  // Converge immediately on load.
  run()

  timer = setInterval(run, POLL_MS)

  const onVisible = () => {
    if (!document.hidden) run()
  }
  const onOnline = () => syncAllNow()

  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onOnline)

  return () => {
    if (timer) clearInterval(timer)
    timer = null
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('online', onOnline)
    started = false
  }
}
