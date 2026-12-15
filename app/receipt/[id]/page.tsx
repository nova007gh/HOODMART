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

  const storeName = getSession()?.storeName || 'N&G MINI MART'

  const print = (target: Sale) => {
    printHtmlDocument(receiptDocument(target, getSession()?.storeName || 'N&G MINI MART'))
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
        <p className="text-center text-xs text-zinc-600">{sale.paymentType || sale.paymentMethod || 'Payment'}</p>
        {sale.payments && sale.payments.length > 0 ? (
          <div className="text-center text-xs text-zinc-600 space-y-0.5">
            {sale.payments.map((leg, index) => (
              <p key={`${leg.method}-${index}`}>
                {leg.label || leg.method} — {money(Number(leg.amount))}
                {leg.method === 'mobile' && leg.number ? ` · ${leg.number}` : ''}
                {leg.method === 'card' && leg.last4 ? ` · •••• ${leg.last4}` : ''}
                {leg.reference ? ` · Ref ${leg.reference}` : ''}
              </p>
            ))}
            {(sale.changeDue ?? 0) > 0 && <p>Change {money(sale.changeDue ?? 0)}</p>}
          </div>
        ) : (
          <>
            {sale.paymentMethod === 'cash' && sale.amountPaid != null && (
              <p className="text-center text-xs text-zinc-600">
                Received {money(sale.amountPaid)}{(sale.changeDue ?? 0) > 0 ? ` · Change ${money(sale.changeDue ?? 0)}` : ''}
              </p>
            )}
            {sale.paymentMethod === 'mobile' && sale.mobileNumber && (
              <p className="text-center text-xs text-zinc-600">{sale.mobileNetwork ? `${sale.mobileNetwork} ` : ''}{sale.mobileNumber}</p>
            )}
            {sale.paymentMethod === 'card' && sale.cardLast4 && (
              <p className="text-center text-xs text-zinc-600">Card •••• {sale.cardLast4}</p>
            )}
            {sale.paymentReference && <p className="text-center text-xs text-zinc-600">Ref: {sale.paymentReference}</p>}
          </>
        )}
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
