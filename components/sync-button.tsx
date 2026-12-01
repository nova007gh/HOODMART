'use client'

import { useEffect, useState } from 'react'
import { RefreshCw, Check, AlertTriangle } from 'lucide-react'
import toast from 'react-hot-toast'
import { forceFullSync, getSyncState, onDataChanged, SyncState } from '@/lib/live-sync'

/**
 * Live sync indicator + manual repair.
 *
 * Shows how many products this device currently holds and lets any user force
 * a full authoritative pull. If a device is ever behind the server, one tap
 * (or the automatic gap check) fixes it.
 */
export function SyncButton() {
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<SyncState | null>(null)
  const [online, setOnline] = useState(true)

  useEffect(() => {
    const refresh = () => setState(getSyncState())
    refresh()
    setOnline(navigator.onLine)
    const off = onDataChanged(refresh)
    const t = setInterval(refresh, 10_000)
    const on = () => { setOnline(true); refresh() }
    const offFn = () => { setOnline(false); refresh() }
    window.addEventListener('online', on)
    window.addEventListener('offline', offFn)
    return () => {
      off()
      clearInterval(t)
      window.removeEventListener('online', on)
      window.removeEventListener('offline', offFn)
    }
  }, [])

  const run = async () => {
    if (busy) return
    setBusy(true)
    const id = toast.loading('Syncing all data…')
    try {
      const result = await forceFullSync()
      setState(getSyncState())
      if (result.status === 'offline') {
        toast.error('You are offline — changes will sync when reconnected', { id })
      } else if (result.status === 'error') {
        toast.error(result.error || 'Sync failed — check connection and try again', { id })
      } else {
        const products = result.counts?.products
        toast.success(
          `Synced ✓ ${products !== undefined ? `${products} products · ` : ''}${result.tables.length} tables up to date`,
          { id }
        )
      }
    } catch {
      toast.error('Sync failed', { id })
    } finally {
      setBusy(false)
    }
  }

  const count = state?.counts?.products
  const error = state?.error
  const tone = !online
    ? 'bg-zinc-800 text-zinc-400 border-zinc-700'
    : error
      ? 'bg-red-500/10 text-red-400 border-red-500/30'
      : 'bg-green-500/10 text-green-400 border-green-500/20'
  const title = !online
    ? 'Offline — data will sync when you reconnect'
    : error
      ? `${error}. Tap to retry.`
      : `Device has ${count ?? '…'} products${state?.serverCounts?.products !== undefined ? ` · server has ${state.serverCounts.products}` : ''}. Tap to force a full sync.`

  return (
    <button
      onClick={run}
      disabled={busy}
      title={title}
      aria-label="Sync now"
      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-60 ${tone}`}
    >
      {busy || state?.syncing ? (
        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
      ) : !online ? (
        <RefreshCw className="h-3.5 w-3.5" />
      ) : error ? (
        <AlertTriangle className="h-3.5 w-3.5" />
      ) : (
        <Check className="h-3.5 w-3.5" />
      )}
      <span className="hidden md:inline">
        {busy || state?.syncing ? 'Syncing' : !online ? 'Offline' : error ? 'Sync issue' : count !== undefined ? `${count} synced` : 'Sync'}
      </span>
    </button>
  )
}
