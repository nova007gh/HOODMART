'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Database, RefreshCw, ShieldCheck, AlertTriangle, Smartphone } from 'lucide-react'
import toast from 'react-hot-toast'
import { forceFullSync, getSyncState, onDataChanged } from '@/lib/live-sync'
import { fetchServerCounts } from '@/lib/fresh-data'
import { clearAppCacheAndReload } from '@/lib/pwa-updates'
import { getDeviceId } from '@/lib/sync'

function localCounts(): Record<string, number> {
  const tables: Record<string, string> = {
    products: 'hoodmart_v2_products',
    sales: 'hoodmart_v2_sales',
    customers: 'hoodmart_v2_customers',
    suppliers: 'hoodmart_v2_suppliers',
    expenses: 'hoodmart_v2_expenses',
  }
  const out: Record<string, number> = {}
  for (const [table, key] of Object.entries(tables)) {
    try {
      const raw = localStorage.getItem(key)
      out[table] = raw ? JSON.parse(raw).length : 0
    } catch {
      out[table] = 0
    }
  }
  return out
}

/**
 * Settings → Data & Sync.
 * Shows what this device holds vs what the server holds, and gives the owner a
 * one-tap way to repair a device that is behind or has a stale offline cache.
 */
export function SyncStatusCard() {
  const [local, setLocal] = useState<Record<string, number>>({})
  const [server, setServer] = useState<Record<string, number>>({})
  const [state, setState] = useState(getSyncState())
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [deviceId, setDeviceId] = useState('')

  const refresh = async () => {
    setLocal(localCounts())
    setState(getSyncState())
    setChecking(true)
    try {
      const counts = await fetchServerCounts()
      if (Object.keys(counts).length) setServer(counts)
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    setDeviceId(getDeviceId())
    void refresh()
    return onDataChanged(() => { void refresh() })
  }, [])

  const behind = typeof local.products === 'number'
    && typeof server.products === 'number'
    && local.products < server.products

  const runSync = async () => {
    if (busy) return
    setBusy(true)
    const id = toast.loading('Pulling the full store snapshot…')
    try {
      const result = await forceFullSync()
      await refresh()
      if (result.status === 'ok') {
        toast.success(`This device now has ${result.counts.products ?? 'all'} products`, { id })
      } else {
        toast.error(result.error || 'Sync failed — check your connection', { id })
      }
    } finally {
      setBusy(false)
    }
  }

  const lastSync = state.lastSync && state.lastSync !== 'never'
    ? new Date(state.lastSync).toLocaleString()
    : 'Not yet synced'

  return (
    <Card className="glass-card">
      <CardHeader>
        <CardTitle className="text-white flex items-center gap-2">
          <Database className="h-5 w-5 text-yellow-500" /> Data &amp; Sync
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-zinc-400">
          Products added on any phone or computer sync to every device automatically. This panel shows
          what this device currently holds compared with the server.
        </p>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
            <p className="text-xs text-zinc-500">This device</p>
            <p className="text-2xl font-bold text-white">{local.products ?? '—'}</p>
            <p className="text-[11px] text-zinc-500">products</p>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
            <p className="text-xs text-zinc-500">Server</p>
            <p className="text-2xl font-bold text-white">{checking && server.products === undefined ? '…' : server.products ?? '—'}</p>
            <p className="text-[11px] text-zinc-500">products</p>
          </div>
        </div>

        <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
          behind
            ? 'border-yellow-500/30 bg-yellow-950/30 text-yellow-200'
            : 'border-green-500/25 bg-green-950/20 text-green-300'
        }`}>
          {behind ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <ShieldCheck className="h-4 w-4 shrink-0" />}
          <span>
            {behind
              ? `This device is missing ${server.products - local.products} product(s). Tap “Sync now” to catch up.`
              : 'This device is in sync with the server.'}
          </span>
        </div>

        <div className="text-xs text-zinc-500 space-y-1">
          <p>Last sync: <span className="text-zinc-300">{lastSync}</span></p>
          <p className="flex items-center gap-1.5">
            <Smartphone className="h-3.5 w-3.5" /> Device ID: <span className="text-zinc-400 font-mono">{deviceId || '—'}</span>
          </p>
          {state.error && <p className="text-red-400">Last error: {state.error}</p>}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={runSync} disabled={busy} className="gold-gradient text-black font-semibold">
            <RefreshCw className={`h-4 w-4 mr-2 ${busy ? 'animate-spin' : ''}`} />
            Sync now
          </Button>
          <Button
            type="button"
            variant="outline"
            className="border-zinc-700 text-zinc-300 hover:bg-zinc-800"
            onClick={() => { void clearAppCacheAndReload() }}
          >
            Repair this device
          </Button>
        </div>
        <p className="text-[11px] text-zinc-600">
          “Repair this device” clears the offline app cache and reloads. Your data stays on the server.
        </p>
      </CardContent>
    </Card>
  )
}
