'use client'

import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import toast from 'react-hot-toast'
import { syncAllNow } from '@/lib/live-sync'

/**
 * Manual "Sync Now" button. Forces a two-way authoritative sync so a device
 * showing stale/partial data can be corrected instantly by one tap.
 */
export function SyncButton() {
  const [busy, setBusy] = useState(false)

  const run = async () => {
    if (busy) return
    setBusy(true)
    const id = toast.loading('Syncing all data…')
    try {
      const result = await syncAllNow(true)
      if (result.status === 'offline') {
        toast.error('You are offline — changes will sync when reconnected', { id })
      } else if (result.status === 'error') {
        toast.error('Sync failed — check connection and try again', { id })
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

  return (
    <button
      onClick={run}
      disabled={busy}
      title="Force sync — corrects data on this device from the server"
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors bg-zinc-800 text-zinc-200 border border-zinc-700 hover:border-yellow-500/40 hover:text-yellow-300 disabled:opacity-50"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
      <span className="hidden sm:inline">Sync Now</span>
    </button>
  )
}
