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

import { flushPending } from '@/lib/sync'
import { resyncAuthoritative, syncIncremental } from '@/lib/fresh-data'
import { getStoreId, recoverStoreId } from '@/lib/auth'

const DATA_EVENT = 'hoodmart:data-changed'
// Steady-state polling is incremental (only changed rows). A full snapshot
// is pulled on first run, on manual sync, and every 6 hours.
const POLL_MS = 60_000
const FULL_SYNC_MS = 6 * 60 * 60 * 1000
let lastFullSync = 0

let started = false
let timer: ReturnType<typeof setInterval> | null = null
let syncing = false
let lastResult = 'never'
let lastCounts: Record<string, number> = {}
let hasConverged = false

export interface SyncResult {
  status: 'ok' | 'offline' | 'error'
  at: string
  tables: string[]
  counts: Record<string, number>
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

/** Run a two-way sync right now (incremental unless forced or overdue). */
export async function syncAllNow(force = false): Promise<SyncResult> {
  if (syncing && !force) {
    return { status: 'ok', at: lastResult, tables: [], counts: lastCounts }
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
      lastResult = new Date().toISOString()
      return { status: 'error', at: lastResult, tables: [], counts: lastCounts }
    }

    // Push local offline changes first so devices don't overwrite each other.
    try {
      await flushPending()
    } catch {
      /* keep going with the authoritative pull even if push had a transient error */
    }

    // First run, manual sync, or every 6h: replace local tables with the
    // complete server snapshot so all devices converge. Otherwise only pull
    // rows changed since the last pull — a full catalogue every minute is
    // what made phones time out and never see new products.
    const needsFull = force || !hasConverged || Date.now() - lastFullSync > FULL_SYNC_MS
    const { changed, counts } = needsFull
      ? await resyncAuthoritative()
      : await syncIncremental()
    if (needsFull) lastFullSync = Date.now()
    lastCounts = counts
    lastResult = new Date().toISOString()
    hasConverged = true
    if (changed.length) broadcast(changed, counts)
    return { status: 'ok', at: lastResult, tables: changed, counts }
  } catch {
    lastResult = new Date().toISOString()
    return { status: 'error', at: lastResult, tables: [], counts: lastCounts }
  } finally {
    syncing = false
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
