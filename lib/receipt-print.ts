import type { Sale } from '@/lib/store'
import { money } from '@/lib/store'
import { formatDateTime } from '@/lib/utils'

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&': return '&amp;'
      case '<': return '&lt;'
      case '>': return '&gt;'
      case '"': return '&quot;'
      default: return '&#39;'
    }
  })

type SaleWithPayment = Sale & {
  amountPaid?: number | null
  changeDue?: number | null
  mobileNetwork?: string | null
  mobileNumber?: string | null
  cardLast4?: string | null
  paymentReference?: string | null
}

/**
 * A completely self-contained receipt document for printing.
 *
 * It shares nothing with the app shell: no Tailwind, no dark theme, no
 * `no-print` rules, no fixed-position overlay. That means the print result
 * cannot be blanked out by app CSS or by layout containers.
 */
export function receiptDocument(sale: Sale, storeName: string): string {
  const s = sale as SaleWithPayment
  const rows = sale.items
    .map((item) => {
      const lineTotal = money(item.price * item.qty)
      return `<div class="row item"><span class="name">${escapeHtml(item.name)} &times;${item.qty}</span><span>${lineTotal}</span></div>`
    })
    .join('')

  const paymentRows: string[] = []
  const splitLegs = Array.isArray(s.payments) ? s.payments.filter((leg) => leg && Number(leg.amount) > 0) : []
  if (splitLegs.length > 0) {
    for (const leg of splitLegs) {
      const label = leg.label || (leg.method === 'mobile' ? 'Mobile Money' : leg.method === 'card' ? 'Card' : 'Cash')
      paymentRows.push(`<div class="row"><span>${escapeHtml(label)}</span><span>${money(Number(leg.amount))}</span></div>`)
      const detail = [
        leg.method === 'mobile' ? leg.number : undefined,
        leg.method === 'card' && leg.last4 ? `•••• ${leg.last4}` : undefined,
        leg.reference ? `Ref ${leg.reference}` : undefined,
      ].filter(Boolean).join(' · ')
      if (detail) paymentRows.push(`<div class="row"><span></span><span class="detail">${escapeHtml(detail)}</span></div>`)
    }
    if (s.changeDue != null && Number(s.changeDue) > 0) {
      paymentRows.push(`<div class="row"><span>Change</span><span>${money(Number(s.changeDue))}</span></div>`)
    }
  } else {
    if (s.amountPaid != null && Number(s.amountPaid) > 0) {
      paymentRows.push(`<div class="row"><span>Cash received</span><span>${money(Number(s.amountPaid))}</span></div>`)
    }
    if (s.changeDue != null && Number(s.changeDue) > 0) {
      paymentRows.push(`<div class="row"><span>Change</span><span>${money(Number(s.changeDue))}</span></div>`)
    }
    if (s.mobileNetwork || s.mobileNumber) {
      const label = [s.mobileNetwork, s.mobileNumber].filter(Boolean).join(' · ')
      paymentRows.push(`<div class="row"><span>Mobile money</span><span>${escapeHtml(label)}</span></div>`)
    }
    if (s.cardLast4) {
      paymentRows.push(`<div class="row"><span>Card</span><span>•••• ${escapeHtml(s.cardLast4)}</span></div>`)
    }
    if (s.paymentReference) {
      paymentRows.push(`<div class="row"><span>Reference</span><span>${escapeHtml(s.paymentReference)}</span></div>`)
    }
  }

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Receipt</title>
<style>
  @page { margin: 0; }
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; }
  body {
    width: 80mm;
    padding: 3mm 4mm 6mm;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
    font-size: 12px;
    line-height: 1.45;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  h1 { font-size: 15px; line-height: 1.2; text-align: center; margin: 0 0 3px; letter-spacing: .4px; text-transform: uppercase; }
  .muted { font-size: 11px; text-align: center; margin: 0; }
  .rule { border: 0; border-top: 1px dashed #000; margin: 7px 0; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
  .detail { color: #333; font-size: 11px; }
  .item { margin: 1px 0; }
  .name { flex: 1 1 auto; word-break: break-word; }
  .name + span { flex: 0 0 auto; white-space: nowrap; }
  .totals { margin-top: 4px; }
  .total { display: flex; justify-content: space-between; font-size: 14px; font-weight: 700; border-top: 1px solid #000; margin-top: 5px; padding-top: 4px; }
  .thanks { text-align: center; font-size: 11px; margin: 12px 0 0; }
  .order { text-align: center; font-size: 10px; margin: 6px 0 0; word-break: break-all; }
</style>
</head>
<body>
  <h1>${escapeHtml(storeName || 'HOODMART')}</h1>
  <p class="muted">${escapeHtml(formatDateTime(sale.timestamp))}</p>
  <p class="muted">${escapeHtml(sale.paymentMethod === 'split' ? 'SPLIT PAYMENT' : (sale.paymentMethod || 'cash').toUpperCase())}</p>
  ${sale.branchId ? `<p class="muted">Branch: ${escapeHtml(sale.branchId)}</p>` : ''}
  <p class="muted">Served by: ${escapeHtml(sale.userName || sale.userEmail || 'Unknown')}</p>

  <hr class="rule" />

  ${rows}

  <hr class="rule" />

  <div class="totals">
    <div class="row"><span>Subtotal</span><span>${money(sale.subtotal)}</span></div>
    ${sale.discount > 0 ? `<div class="row"><span>Discount</span><span>-${money(sale.discount)}</span></div>` : ''}
    ${paymentRows.join('')}
    <div class="total"><span>Total</span><span>${money(sale.total)}</span></div>
  </div>

  <p class="thanks">Thank you for shopping with us!</p>
  <p class="order">Receipt ${escapeHtml(sale.id)}</p>
</body>
</html>`
}

/**
 * Prints an HTML document through a hidden iframe.
 *
 * Printing an isolated document avoids every failure mode of printing the
 * live app page: hidden overlays, `display:none` parents, transformed
 * ancestors, scroll clipping, and stale app CSS.
 */
export function printHtmlDocument(html: string): void {
  const existing = document.getElementById('hm-print-frame')
  if (existing) existing.remove()

  const frame = document.createElement('iframe')
  frame.id = 'hm-print-frame'
  frame.setAttribute('aria-hidden', 'true')
  // Keep the frame laid out (zero-size frames can print blank pages) but
  // move it off-screen instead of using visibility/display:none.
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:420px;height:800px;border:0;'
  document.body.appendChild(frame)

  const frameWindow = frame.contentWindow
  const frameDocument = frameWindow?.document
  if (!frameWindow || !frameDocument) {
    window.print()
    return
  }

  const fire = () => {
    try {
      frameWindow.focus()
      frameWindow.print()
    } catch {
      window.print()
    }
    setTimeout(() => frame.remove(), 60000)
  }

  frame.addEventListener('load', () => setTimeout(fire, 250), { once: true })
  frameDocument.open()
  frameDocument.write(html)
  frameDocument.close()
}
