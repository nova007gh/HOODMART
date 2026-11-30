'use client'

import { useEffect, useState } from 'react'
import { Store, Package } from 'lucide-react'
import { getSession } from '@/lib/auth'
import { onDataChanged } from '@/lib/live-sync'

const PRODUCTS_KEY = 'hoodmart_v2_products'

function readProductCount(): number {
  try {
    const raw = localStorage.getItem(PRODUCTS_KEY)
    if (!raw) return 0
    const rows = JSON.parse(raw)
    return Array.isArray(rows) ? rows.length : 0
  } catch {
    return 0
  }
}

/**
 * Header badge showing which store the device is on and how many products it
 * currently sees. Updates live when sync changes data so you can instantly
 * confirm every device shows the same store and count (e.g. N&G MINI MART · 193).
 */
export function StoreStatusBadge() {
  const [storeName, setStoreName] = useState<string>('')
  const [count, setCount] = useState<number>(0)

  const refresh = () => {
    const s = getSession()
    setStoreName(s?.storeName || s?.user?.name || 'Store')
    setCount(readProductCount())
  }

  useEffect(() => {
    refresh()
    const off = onDataChanged(() => refresh())
    const onStorage = (e: StorageEvent) => {
      if (e.key === PRODUCTS_KEY) refresh()
    }
    window.addEventListener('storage', onStorage)
    return () => {
      off()
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  return (
    <div
      className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1.5 rounded-lg bg-zinc-800/70 border border-zinc-700 text-xs"
      title={`Logged into ${storeName} — ${count} products on this device`}
    >
      <Store className="h-3.5 w-3.5 text-yellow-400 shrink-0" />
      <span className="font-medium text-zinc-100 max-w-[92px] sm:max-w-[160px] truncate">{storeName}</span>
      <span className="w-px h-3.5 bg-zinc-600" />
      <Package className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
      <span className="font-semibold text-green-400">{count}</span>
    </div>
  )
}
