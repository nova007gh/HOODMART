'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { store, Sale, money } from '@/lib/store'
import { getSession } from '@/lib/auth'
import { pullTable } from '@/lib/fresh-data'
import { formatDateTime } from '@/lib/utils'
import { receiptDocument, printHtmlDocument } from '@/lib/receipt-print'

export default function ReceiptPage() {
  const { id } = useParams<{ id: string }>()
  const [sale, setSale] = useState<Sale | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const printedFor = useRef<string | null>(null)

  const storeName = getSession()?.storeName || 'HOODMART'

  const print = (target: Sale) => {
    printHtmlDocument(receiptDocument(target, getSession()?.storeName || 'HOODMART'))
  }

  useEffect(() => {
    let cancelled = false

    const findSale = () => {
      if (cancelled) return
      const found = store.getSales().find((s) => s.id === id)
      setSale(found)
      setLoading(false)
      if (found && printedFor.current !== found.id) {
        printedFor.current = found.id
        // Wait for the session/store name to be available before printing.
        setTimeout(() => {
          if (!cancelled) print(found)
        }, 600)
      }
    }

    findSale()
    // If not found locally, pull from server and try again
    if (!store.getSales().find((s) => s.id === id)) {
      pullTable('sales')
        .then(() => findSale())
        .catch(() => findSale())
    }

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (loading) {
    return (
      <div className="min-h-screen bg-white text-black flex items-center justify-center">
        <p className="text-zinc-600">Loading receipt…</p>
      </div>
    )
  }

  if (!sale) {
    return (
      <div className="min-h-screen bg-white text-black flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-zinc-700 font-medium">Receipt not found on this device.</p>
        <p className="text-sm text-zinc-500">Open this link again from the sale notification, or refresh the page.</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-zinc-100 text-black p-4">
      <div className="receipt-page max-w-[80mm] mx-auto bg-white p-4 rounded shadow-lg">
        <h1 className="text-center font-bold text-xl tracking-wider">{storeName}</h1>
        <p className="text-center text-xs text-zinc-600">{formatDateTime(sale.timestamp)}</p>
        <p className="text-center text-xs text-zinc-600 uppercase">{sale.paymentMethod}</p>
        {sale.branchId && <p className="text-center text-xs text-zinc-600">Branch: {sale.branchId}</p>}
        <p className="text-center text-xs text-zinc-600">Served by: {sale.userName || sale.userEmail || 'Unknown'}</p>

        <div className="border-t border-black my-3" />

        <div className="space-y-1 text-sm">
          {sale.items.map((item) => (
            <div key={item.id} className="flex justify-between">
              <span className="truncate flex-1">{item.name} x{item.qty}</span>
              <span>{money(item.price * item.qty)}</span>
            </div>
          ))}
        </div>

        <div className="border-t border-black my-3" />

        <div className="space-y-1 text-sm">
          <div className="flex justify-between"><span>Subtotal</span><span>{money(sale.subtotal)}</span></div>
          {sale.discount > 0 && <div className="flex justify-between"><span>Discount</span><span>-{money(sale.discount)}</span></div>}
          <div className="flex justify-between font-bold text-base"><span>Total</span><span>{money(sale.total)}</span></div>
        </div>

        <p className="text-center text-xs mt-6 text-zinc-600">Thank you for shopping with us!</p>
      </div>

      <div className="max-w-[80mm] mx-auto mt-4">
        <button
          type="button"
          onClick={() => print(sale)}
          className="w-full rounded-lg bg-zinc-900 text-white font-semibold py-3 hover:bg-zinc-800"
        >
          Print receipt
        </button>
      </div>
    </div>
  )
}
