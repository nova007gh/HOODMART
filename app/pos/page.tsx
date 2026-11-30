'use client'

import { useEffect, useMemo, useState } from 'react'
import { apiUrl } from '@/lib/base-path'
import { AuthGuard } from '@/components/auth-guard'
import { DashboardLayout } from '@/components/layout'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { store, Product, Discount, CartItem, computeTotals, money, Sale, Branch, Customer, formatDateTime } from '@/lib/store'
import { getSession, hasPermission, PERMISSIONS, recoverStoreId } from '@/lib/auth'
import { pullTable } from '@/lib/fresh-data'
import { onDataChanged } from '@/lib/live-sync'
import { uniqueValues } from '@/lib/product-filters'
import { notifications, emailAdmin } from '@/lib/notifications'
import { Search, ShoppingCart, Plus, Minus, Trash2, CreditCard, Printer, X, Banknote, AlertTriangle, Image as ImageIcon, Calendar, Archive, FolderOpen, Building2, Mail, CheckCircle, Package, User, UserPlus, Users } from 'lucide-react'
import { POSAIAssistant } from '@/components/pos-ai-assistant'
import { CashierCard } from '@/components/cashier-card'
import { CloseDaySales } from '@/components/close-day-sales'
import { Pagination } from '@/components/pagination'
import toast from 'react-hot-toast'

export default function POSPage() {
  useEffect(() => {}, [])
  const [products, setProducts] = useState<Product[]>([])
  const [discounts, setDiscounts] = useState<Discount[]>([])
  const [cart, setCart] = useState<CartItem[]>([])
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [inStockOnly, setInStockOnly] = useState(false)
  const [discountId, setDiscountId] = useState('')
  const [showCart, setShowCart] = useState(false)
  const [showAdd, setShowAdd] = useState(false)
  const [newProduct, setNewProduct] = useState({ name: '', price: '', barcode: '' })
  const [receipt, setReceipt] = useState<Sale | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'mobile'>('cash')
  const [suspended, setSuspended] = useState(store.getSuspended())
  const [showSuspended, setShowSuspended] = useState(false)
  const [suspendName, setSuspendName] = useState('')
  const [branches, setBranches] = useState<Branch[]>([])
  const [branchId, setBranchId] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null)
  const [showCustomerPicker, setShowCustomerPicker] = useState(false)
  const [customerSearch, setCustomerSearch] = useState('')
  const [showQuickAdd, setShowQuickAdd] = useState(false)
  const [quickAddForm, setQuickAddForm] = useState({ name: '', phone: '', email: '' })
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(60)
  const [canManageProducts, setCanManageProducts] = useState(false)
  const [salesTick, setSalesTick] = useState(0)

  const reload = () => { setProducts([...store.getProducts()]); setDiscounts([...store.getDiscounts()]); setBranches([...store.getBranches()]) }

  const selectCustomer = (c: Customer | null) => {
    setSelectedCustomer(c)
    setCustomerEmail(c?.email || '')
    setShowCustomerPicker(false)
    setCustomerSearch('')
  }

  const quickAddCustomer = () => {
    if (!quickAddForm.name.trim()) return toast.error('Customer name is required')
    store.addCustomer({ name: quickAddForm.name.trim(), phone: quickAddForm.phone.trim(), email: quickAddForm.email.trim(), address: '', companyName: '', purchases: 0, total: 0 })
    const added = store.getCustomers().find((c) => c.name === quickAddForm.name.trim() && c.email === quickAddForm.email.trim())
    if (added) {
      selectCustomer(added)
      toast.success('Customer added and selected')
    } else {
      toast.success('Customer added')
    }
    setQuickAddForm({ name: '', phone: '', email: '' })
    setShowQuickAdd(false)
  }

  const filteredCustomers = useMemo(() => {
    const all = store.getCustomers()
    const term = customerSearch.toLowerCase()
    if (!term) return all.slice(0, 20)
    return all.filter((c) =>
      String(c.name || '').toLowerCase().includes(term) ||
      String(c.phone || '').toLowerCase().includes(term) ||
      String(c.email || '').toLowerCase().includes(term)
    ).slice(0, 20)
  }, [customerSearch, showCustomerPicker])
  useEffect(() => {
    reload()
    recoverStoreId().then(() => {
      Promise.all([pullTable('products'), pullTable('discounts'), pullTable('branches')]).then(reload)
    }).catch(() => reload())
    // Refresh products every 30s so new items added by admin appear
    const interval = setInterval(() => {
      pullTable('products').then(reload)
    }, 30000)
    return () => clearInterval(interval)
  }, [])
  // Cross-device: refresh instantly when products/discounts/branches change on another device.
  useEffect(() => onDataChanged((tables) => {
    if (!tables.length || tables.some((t) => ['products', 'discounts', 'branches'].includes(t))) reload()
  }), [])
  useEffect(() => {
    setCanManageProducts(hasPermission(getSession()?.user ?? null, PERMISSIONS.MANAGE_PRODUCTS))
  }, [])
  useEffect(() => {
    const active = branches.find((b) => b.status === 'active')
    if (active && !branchId) setBranchId(active.id)
  }, [branches])

  const categories = useMemo(() => uniqueValues(products, 'category'), [products])

  const filtered = useMemo(() => {
    const term = search.toLowerCase()
    return products.filter((p) => {
      if (categoryFilter !== 'all' && String(p.category ?? '') !== categoryFilter) return false
      if (inStockOnly && Number(p.stock ?? 0) <= 0) return false
      return (
        String(p.name || '').toLowerCase().includes(term) ||
        String(p.barcode || '').toLowerCase().includes(term)
      )
    })
  }, [products, search, categoryFilter, inStockOnly])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, currentPage, pageSize])

  useEffect(() => { setPage(1) }, [search, categoryFilter, inStockOnly])

  const addToCart = (product: Product) => {
    // Get current stock from the live products list
    const liveProduct = products.find((p) => p.id === product.id)
    const currentStock = liveProduct?.stock ?? 0
    // Check how many are already in cart
    const inCart = cart.find((i) => i.id === product.id)?.qty ?? 0
    if (currentStock > 0 && inCart >= currentStock) {
      toast.error(`Only ${currentStock} ${product.unit || 'unit'}(s) of ${product.name} in stock`)
      return
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.id === product.id)
      if (existing) return prev.map((i) => (i.id === product.id ? { ...i, qty: i.qty + 1 } : i))
      return [...prev, { ...product, qty: 1 }]
    })
  }

  const updateQty = (id: string, delta: number) => {
    setCart((prev) => prev.map((i) => (i.id === id ? { ...i, qty: i.qty + delta } : i)).filter((i) => i.qty > 0))
  }
  const removeItem = (id: string) => setCart((prev) => prev.filter((i) => i.id !== id))
  const totals = useMemo(() => computeTotals(cart, discountId), [cart, discountId])

  const daysUntil = (date?: string) => {
    if (!date) return Infinity
    const parsed = new Date(date)
    if (isNaN(parsed.getTime())) return Infinity
    // Sanity check: dates before year 2000 or after 2100 are almost certainly
    // data-entry errors (e.g. "0027-08-10" instead of "2027-08-10"). Treat
    // them as "no expiry" rather than marking the product as expired.
    const year = parsed.getFullYear()
    if (year < 2000 || year > 2100) return Infinity
    return Math.ceil((parsed.getTime() - new Date().setHours(0, 0, 0, 0)) / (1000 * 60 * 60 * 24))
  }

  const checkout = (withPrint: boolean = false) => {
    if (cart.length === 0) return toast.error('Cart is empty')
    const expired = cart.filter((i) => daysUntil(i.expiryDate) < 0)
    const expiring = cart.filter((i) => { const d = daysUntil(i.expiryDate); return d >= 0 && d <= 3 })
    // Warn about expired/expiring items but DO NOT block the sale — the
    // sales girl needs to process transactions smoothly.
    if (expired.length) toast(`${expired.length} item(s) in cart are past their expiry date.`, { icon: '⚠️' })
    if (expiring.length) toast(`${expiring.length} item(s) expire within 3 days.`, { icon: '⚠️' })
    const session = getSession()
    // Use the employee record name (preferred) so sales are attributed
    // consistently even if the session name is a short version.
    const emp = session?.user.email
      ? store.getEmployees().find((e) => e.email?.toLowerCase() === session!.user.email.toLowerCase())
      : undefined
    // Find matching customer by email
    const matchedCustomer = customerEmail
      ? store.getCustomers().find((c) => c.email?.toLowerCase() === customerEmail.toLowerCase())
      : undefined

    const sale: Sale = {
      id: Math.random().toString(36).slice(2) + Date.now().toString(36),
      items: cart.map((i) => ({ ...i })),
      discount: totals.discount,
      subtotal: totals.subtotal,
      total: totals.total,
      timestamp: new Date().toISOString(),
      paymentMethod,
      branchId: branchId || undefined,
      userEmail: session?.user.email,
      userName: emp?.name || session?.user.name,
      customer: customerEmail || undefined,
      customerId: matchedCustomer?.id,
    }
    store.addSale(sale)
    setCart([])
    setDiscountId('')
    setCustomerEmail('')
    setSelectedCustomer(null)
    reload()
    setSalesTick((t) => t + 1)

    // Log the activity so the admin sees it in their notification bell
    const itemCount = sale.items.reduce((a, i) => a + i.qty, 0)
    notifications.push(
      'sale',
      'Sale completed',
      `${itemCount} item${itemCount === 1 ? '' : 's'} sold via ${sale.paymentMethod} by ${session?.user.name || 'staff'}`,
      { amount: sale.total, href: `/receipt/${sale.id}` }
    )

    handleEmails(sale)

    // Always show the receipt modal with items sold summary
    setReceipt(sale)

    if (withPrint) {
      // Auto-trigger print dialog after the receipt modal renders
      setTimeout(() => printReceipt(), 300)
    }
  }

  const receiptHtml = (s: Sale) => `
    <div style="font-family:monospace;max-width:300px; border: 2px solid #e8d1f5; padding: 15px; background: linear-gradient(135deg, #fdfdff 0%, #f0e6ff 100%);">
      {/* Store Header with Logo */}
      <div style="text-align:center; margin-bottom: 12px;">
        <div style="width: 60px; height: 60px; margin: 0 auto 12px; border: 3px solid #e8d1f5; border-radius: 15px; background: linear-gradient(135deg, #ffd1e8 0%, #ffc1f3 100%); display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 12px rgba(255,185,220,0.4);">
          <img
            src="${apiUrl('/logo-emdpos.png')}"
            alt="N&G MINI MART"
            style="width: 48px; height: 48px; object-contain; filter: drop-shadow(0 4px 8px rgba(255,185,220,0.6));"
          />
        </div>
        <div style="font-size:20px; color:#ff6b9d; margin-bottom: 3px; font-weight: bold;">N&G MINI MART</div>
        <div style="font-size:11px; color:#ffb3d0;">Retail OS 2.0</div>
        <p style="font-size:9px; color:#ff6b9d;">GH₵24 464 7510</p>
        <p style="font-size:9px; color:#ff6b9d;">Adenta, Accra - Ghana</p>
      </div>
      
      <h2 style="text-align:center;margin:0; color:#ff6b9d;">✨</h2>
      <p style="text-align:center;font-size:11px; color:#ff6b9d; margin:5px 0;">
        ${formatDateTime(s.timestamp)}<br>
        ${s.paymentMethod}<br>
        Served by: ${s.userName || s.userEmail || 'N/A'}
      </p>
      <hr style="border:0;border-top:1px solid #ffb3d0; margin: 8px 0; border-radius: 2px;"/>
      
      ${s.items.map((i) => `
        <div style="display:flex; justify-content:space-between; font-size:11px; margin: 2px 0; background:#fff0f5; padding: 2px; border-radius: 4px;">
          <span style="flex:1;">${i.name} x${i.qty}</span>
          <span style="color:#ff6b9d;">${money(i.price * i.qty)}</span>
        </div>
      `).join('')}
      
      <hr style="border:0;border-top:1px solid #ffb3d0; margin: 8px 0; border-radius: 2px;"/>
      
      <div style="font-size:11px; margin: 4px 0; color:#ff6b9d;">
        <strong>Subtotal:</strong> ${money(s.subtotal)}
        ${s.discount ? `<br><strong>Discount:</strong> -${money(s.discount)}` : ''}
      </div>
      <div style="font-size:12px; font-weight:bold; color:#ff6b9d;">
        <strong>Total:</strong> ${money(s.total)}
      </div>
      
      <div style="margin-top: 8px; text-align:center; font-size:9px; color:#ff6b9d;">
        <strong>Thank you for shopping with us!</strong><br>
        Visit us again at www.emdulab.com/pos
      </div>
    </div>
  `

  const dailyReportHtml = () => {
    const today = new Date().toISOString().slice(0, 10)
    const allSales = store.getSales().filter((s) => s.timestamp.startsWith(today))
    const revenue = allSales.reduce((sum, s) => sum + s.total, 0)
    const items = allSales.reduce((sum, s) => sum + s.items.reduce((a, i) => a + i.qty, 0), 0)
    return `
      <div style="font-family:monospace;max-width:400px; background:#fff0f5; padding: 20px; border-radius: 10; border: 2px solid #ffb3d0;">
        <h2 style="text-align:center; color:#ff6b9d; margin-bottom: 15px;">📊 Daily Sales Report</h2>
        <p style="font-size:13px; color:#ff6b9d;">Date: ${today}</p>
        <p style="font-size:13px; color:#ff6b9d;">Transactions: ${allSales.length}</p>
        <p style="font-size:13px; color:#ff6b9d;">Items Sold: ${items}</p>
        <p style="font-size:14px; color:#ff6b9d; font-weight: bold;">Total Revenue: ${money(revenue)}</p>
      </div>
    `
  }

  const handleEmails = async (s: Sale) => {
    const send = (body: any) =>
      fetch(apiUrl('/api/email'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
        .then((r) => r.json())
        .catch(() => ({ ok: false, skipped: true }))

    if (customerEmail) {
      send({ to: customerEmail, subject: 'Your EMDPOS Receipt', html: receiptHtml(s) }).then((data) => {
        if (data.ok) toast.success('Receipt emailed to customer')
        else if (data.error && data.error !== 'Email not configured') toast.error(data.error)
      })
    }

    // Admin activity email — only when the owner has enabled it in Settings
    let alertsOn = true
    try { alertsOn = localStorage.getItem('hoodmart_email_alerts') !== 'false' } catch {}
    if (!alertsOn) return

    const itemCount = s.items.reduce((a, i) => a + i.qty, 0)
    send({
      type: 'admin',
      subject: `New sale by ${s.userName || 'staff'} — ${money(s.total)}`,
      html: `
        <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;color:#18181b;">
          <div style="background:#18181b;padding:16px 20px;border-radius:8px 8px 0 0;">
            <h2 style="margin:0;color:#facc15;font-size:18px;">EMDPOS · Sale Alert</h2>
          </div>
          <div style="border:1px solid #e4e4e7;border-top:0;padding:20px;border-radius:0 0 8px 8px;">
            <p style="margin:0 0 12px;font-size:14px;">
              <strong>${s.userName || s.userEmail || 'A staff member'}</strong> just completed a sale.
            </p>
            <table style="width:100%;font-size:13px;border-collapse:collapse;">
              <tr><td style="padding:4px 0;color:#71717a;">Total</td><td style="text-align:right;font-weight:bold;">${money(s.total)}</td></tr>
              <tr><td style="padding:4px 0;color:#71717a;">Items</td><td style="text-align:right;">${itemCount}</td></tr>
              <tr><td style="padding:4px 0;color:#71717a;">Payment</td><td style="text-align:right;text-transform:capitalize;">${s.paymentMethod}</td></tr>
              <tr><td style="padding:4px 0;color:#71717a;">Time</td><td style="text-align:right;">${formatDateTime(s.timestamp)}</td></tr>
            </table>
            <hr style="border:0;border-top:1px solid #e4e4e7;margin:16px 0;"/>
            ${s.items.map((i) => `<div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0;"><span>${i.name} &times;${i.qty}</span><span>${money(i.price * i.qty)}</span></div>`).join('')}
            <hr style="border:0;border-top:1px solid #e4e4e7;margin:16px 0;"/>
            ${dailyReportHtml()}
          </div>
        </div>
      `,
    })
  }

  const doSuspend = (nameOverride = suspendName) => {
    if (cart.length === 0) return toast.error('Cart is empty')
    const name = nameOverride.trim() || `Sale ${new Date().toLocaleTimeString()}`
    store.addSuspended({
      name,
      items: cart.map((i) => ({ ...i })),
      discountId,
      totals,
      timestamp: new Date().toISOString(),
    })
    setCart([])
    setDiscountId('')
    setSuspendName('')
    setSuspended(store.getSuspended())
    toast.success(`Suspended ${name}`)
  }

  const suspendSale = (e: React.FormEvent) => {
    e.preventDefault()
    doSuspend()
  }

  const resumeSale = (id: string) => {
    const s = suspended.find((x) => x.id === id)
    if (!s) return
    setCart(s.items)
    setDiscountId(s.discountId)
    store.deleteSuspended(id)
    setSuspended(store.getSuspended())
    setShowSuspended(false)
    toast.success(`Resumed ${s.name}`)
  }

  const deleteSuspended = (id: string) => {
    store.deleteSuspended(id)
    setSuspended(store.getSuspended())
    toast.success('Suspended sale removed')
  }

  const saveNewProduct = (e: React.FormEvent) => {
    e.preventDefault()
    const price = parseFloat(newProduct.price)
    if (!newProduct.name || isNaN(price) || price < 0) return
    store.addProduct({ name: newProduct.name, price, barcode: newProduct.barcode })
    setNewProduct({ name: '', price: '', barcode: '' })
    setShowAdd(false)
    reload()
    toast.success('Product added')
  }

  const printReceipt = () => {
    if (!receipt) return
    document.body.classList.add('printing')
    // Small delay to ensure the 'printing' class is applied before print dialog opens
    setTimeout(() => {
      window.print()
      // Clean up after the print dialog closes
      const cleanup = () => {
        document.body.classList.remove('printing')
        window.removeEventListener('afterprint', cleanup)
      }
      window.addEventListener('afterprint', cleanup)
      // Fallback cleanup in case afterprint doesn't fire (some browsers)
      setTimeout(() => {
        document.body.classList.remove('printing')
        window.removeEventListener('afterprint', cleanup)
      }, 5000)
    }, 100)
  }

  return (
    <AuthGuard>
      <DashboardLayout>
        <div className="space-y-4">
          {/* Who is selling right now */}
          <CashierCard refreshKey={salesTick} />
          <CloseDaySales cartHasItems={cart.length > 0} />

          <div className="flex flex-col lg:flex-row gap-4">
          <div className="flex-1 min-w-0 space-y-4">
            <Card className="glass-card">
              <CardHeader className="pb-3">
                <CardTitle className="text-white flex items-center justify-between gap-2">
                  <span>Products</span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => setShowCart(true)} className="lg:hidden border-zinc-700 text-zinc-300 relative">
                      <ShoppingCart className="h-4 w-4" />
                      {cart.length > 0 && <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-yellow-500 text-black text-[10px] flex items-center justify-center font-bold">{cart.length}</span>}
                    </Button>
                    {canManageProducts && (
                      <Button size="sm" onClick={() => setShowAdd(!showAdd)} className="gold-gradient text-black">
                        {showAdd ? 'Cancel' : '+ Add'}
                      </Button>
                    )}
                  </div>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pb-28 lg:pb-4">
                {showAdd && canManageProducts && (
                  <form onSubmit={saveNewProduct} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input value={newProduct.name} onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })} placeholder="Name" required className="bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" />
                    <input value={newProduct.price} onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })} placeholder="Price" type="number" step="0.01" min="0" required className="bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" />
                    <input value={newProduct.barcode} onChange={(e) => setNewProduct({ ...newProduct, barcode: e.target.value })} placeholder="Barcode" className="bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" />
                    <Button type="submit" className="gold-gradient text-black">Save</Button>
                  </form>
                )}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto]">
                  <div className="relative col-span-2 sm:col-span-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search or scan barcode..." className="w-full pl-10 bg-zinc-950 border border-zinc-800 text-white rounded-lg p-2 text-sm" autoFocus />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    aria-label="Filter by category"
                    className="w-full min-w-0 bg-zinc-950 border border-zinc-800 text-white rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="all">All categories</option>
                    {categories.map((category) => (
                      <option key={category} value={category}>{category}</option>
                    ))}
                  </select>
                  <label className="flex items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-300">
                    <input
                      type="checkbox"
                      checked={inStockOnly}
                      onChange={(e) => setInStockOnly(e.target.checked)}
                      className="h-4 w-4 accent-yellow-500"
                    />
                    In stock
                  </label>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 sm:gap-3">
                  {paginated.map((p) => {
                    const expiryDays = daysUntil(p.expiryDate)
                    const expired = expiryDays !== Infinity && expiryDays < 0
                    const expiringSoon = expiryDays >= 0 && expiryDays <= 3
                    const stock = p.stock ?? 0
                    const outOfStock = stock <= 0
                    const lowStock = stock > 0 && stock <= (p.minStock ?? 1)
                    return (
                      <button
                        key={p.id}
                        onClick={() => !outOfStock && addToCart(p)}
                        disabled={outOfStock}
                        className={`text-left rounded-lg bg-zinc-900 border overflow-hidden transition-all relative ${
                          outOfStock ? 'border-zinc-800 opacity-50 cursor-not-allowed' :
                          expired ? 'border-red-500/60 hover:shadow-lg' :
                          expiringSoon ? 'border-yellow-500/60 hover:shadow-lg' :
                          'border-zinc-700 hover:border-yellow-500/60 hover:shadow-lg hover:shadow-yellow-500/10'
                        }`}
                      >
                        <div className="h-16 sm:h-20 bg-zinc-950 flex items-center justify-center border-b border-zinc-800 relative">
                          {p.image ? <img src={p.image} alt={p.name} className="h-full w-full object-cover" /> : <ImageIcon className="h-6 w-6 sm:h-8 sm:w-8 text-zinc-600" />}
                          {/* Stock badge */}
                          <span className={`absolute top-1 right-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                            outOfStock ? 'bg-red-500/90 text-white' :
                            lowStock ? 'bg-yellow-500/90 text-black' :
                            'bg-green-500/90 text-white'
                          }`}>
                            {outOfStock ? 'OUT' : stock}
                          </span>
                        </div>
                        <div className="p-2 sm:p-3">
                          <p className="font-semibold text-zinc-100 text-xs sm:text-sm truncate">{p.name}</p>
                          <p className="text-xs sm:text-sm text-zinc-400">{money(p.price)}</p>
                          {outOfStock && <p className="text-xs text-red-400 mt-1">Out of stock</p>}
                          {expired && !outOfStock && <p className="text-xs text-red-400 mt-1 flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> Expired</p>}
                          {expiringSoon && !expired && !outOfStock && <p className="text-xs text-yellow-400 mt-1 flex items-center gap-1"><Calendar className="h-3 w-3" /> {expiryDays}d left</p>}
                        </div>
                      </button>
                    )
                  })}
                  {paginated.length === 0 && <p className="col-span-full text-zinc-500 text-sm">No products found.</p>}
                </div>
                {filtered.length > 0 && (
                  <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={filtered.length}
                    pageSize={pageSize}
                    onPageChange={setPage}
                    onPageSizeChange={(s) => { setPageSize(s); setPage(1) }}
                    pageSizeOptions={[30, 60, 120]}
                  />
                )}
              </CardContent>
            </Card>
          </div>

          <div className="w-full lg:w-96 hidden lg:block">
            <Card className="glass-card lg:sticky lg:top-4">
              <CardHeader className="pb-3 flex flex-row items-center justify-between">
                <CardTitle className="text-white flex items-center gap-2"><ShoppingCart className="h-5 w-5 text-yellow-500" /> Cart</CardTitle>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => doSuspend()} disabled={cart.length === 0} className="border-zinc-700 text-zinc-300 hover:bg-zinc-800">
                    <Archive className="h-4 w-4 mr-1" /> Suspend
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setShowSuspended(true)} className="border-zinc-700 text-zinc-300 hover:bg-zinc-800">
                    <FolderOpen className="h-4 w-4 mr-1" /> Resume {suspended.length > 0 && <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-yellow-500/20 text-yellow-400 text-xs">{suspended.length}</span>}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {cart.length === 0 ? <p className="text-zinc-500 text-sm">Cart is empty</p> : (
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {cart.map((item) => {
                      const liveProduct = products.find((p) => p.id === item.id)
                      const stock = liveProduct?.stock ?? 0
                      const itemTotal = item.price * item.qty
                      return (
                      <div key={item.id} className="flex items-center justify-between p-2 rounded bg-zinc-900/60 border border-zinc-800">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm truncate">{item.name}</p>
                          <p className="text-xs text-zinc-400">{money(item.price)} each · <span className={stock <= 0 ? 'text-red-400' : stock <= (item.minStock ?? 1) ? 'text-yellow-400' : 'text-green-400'}>{stock} in stock</span></p>
                          {item.qty > 1 && <p className="text-xs text-zinc-500 mt-0.5">{item.qty} × {money(item.price)} = <span className="font-bold gold-text">{money(itemTotal)}</span></p>}
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="text-right mr-1">
                            <span className="text-sm font-bold gold-text block">{money(itemTotal)}</span>
                          </div>
                          <button onClick={() => updateQty(item.id, -1)} className="p-1 rounded bg-zinc-800 hover:bg-zinc-700"><Minus className="h-3 w-3" /></button>
                          <span className="w-6 text-center text-sm font-bold">{item.qty}</span>
                          <button onClick={() => updateQty(item.id, 1)} className="p-1 rounded bg-zinc-800 hover:bg-zinc-700"><Plus className="h-3 w-3" /></button>
                          <button onClick={() => removeItem(item.id)} className="p-1 rounded bg-red-900/30 text-red-400 hover:bg-red-900/50"><Trash2 className="h-3 w-3" /></button>
                        </div>
                      </div>
                      )
                    })}
                  </div>
                )}

                <div className="space-y-2">
                  <label className="text-xs text-zinc-400">Discount</label>
                  <select value={discountId} onChange={(e) => setDiscountId(e.target.value)} className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm">
                    <option value="">No discount</option>
                    {discounts.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.type === 'percent' ? `${d.value}%` : money(d.value)})</option>)}
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-xs text-zinc-400">Payment</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as 'cash' | 'card' | 'mobile')} className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm">
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="mobile">Mobile Money</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-xs text-zinc-400 flex items-center gap-1"><Building2 className="h-3 w-3" /> Branch</label>
                  <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm">
                    <option value="">No branch</option>
                    {branches.filter((b) => b.status === 'active').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-xs text-zinc-400 flex items-center gap-1"><User className="h-3 w-3" /> Customer</label>
                  {selectedCustomer ? (
                    <div className="flex items-center justify-between p-2 rounded bg-yellow-500/10 border border-yellow-500/30">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">{selectedCustomer.name}</p>
                        <p className="text-xs text-zinc-400 truncate">{selectedCustomer.phone || selectedCustomer.email || 'No contact'}</p>
                      </div>
                      <button onClick={() => selectCustomer(null)} className="p-1 rounded text-zinc-400 hover:text-red-400 shrink-0"><X className="h-4 w-4" /></button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" onClick={() => setShowCustomerPicker(true)} className="flex-1 border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs">
                        <Users className="h-3.5 w-3.5 mr-1" /> Select
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setShowQuickAdd(true)} className="flex-1 border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs">
                        <UserPlus className="h-3.5 w-3.5 mr-1" /> Quick Add
                      </Button>
                    </div>
                  )}
                  <input type="email" value={customerEmail} onChange={(e) => { setCustomerEmail(e.target.value); setSelectedCustomer(null) }} placeholder="or type email manually" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-xs" />
                </div>

                <div className="space-y-1 text-sm text-zinc-400 border-t border-zinc-800 pt-3">
                  <div className="flex justify-between"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
                  <div className="flex justify-between"><span>Discount</span><span className="text-yellow-500">-{money(totals.discount)}</span></div>
                </div>
                <div className="flex justify-between items-center text-lg font-bold text-white border-t border-zinc-800 pt-3">
                  <span>Total</span>
                  <span className="gold-text">{money(totals.total)}</span>
                </div>

                <div className="flex gap-2">
                  <Button onClick={() => checkout(false)} className="flex-1 gold-gradient text-black font-bold" disabled={cart.length === 0}>
                    <CreditCard className="h-4 w-4 mr-2" /> Checkout
                  </Button>
                  <Button onClick={() => checkout(true)} variant="outline" className="flex-1 border-yellow-500/40 text-yellow-500 hover:bg-yellow-500/10 font-bold" disabled={cart.length === 0}>
                    <Printer className="h-4 w-4 mr-2" /> Checkout & Print
                  </Button>
                </div>

                {cart.length > 0 && (
                  <form onSubmit={suspendSale} className="space-y-2 border-t border-zinc-800 pt-3">
                    <label className="text-xs text-zinc-400">Sale narrative (optional)</label>
                    <input value={suspendName} onChange={(e) => setSuspendName(e.target.value)} placeholder="e.g. Customer will be back" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" />
                    <Button type="submit" variant="outline" className="w-full border-zinc-700 text-zinc-300 hover:bg-zinc-800">
                      <Archive className="h-4 w-4 mr-2" /> Suspend Sale
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          </div>
          </div>
        </div>

        {/* Mobile cart bottom sheet */}
        {showCart && (
          <div className="fixed inset-0 z-50 lg:hidden no-print">
            <div className="absolute inset-0 bg-black/70" onClick={() => setShowCart(false)} />
            <div className="absolute bottom-0 left-0 right-0 max-h-[85vh] bg-zinc-900 border-t border-zinc-800 rounded-t-2xl flex flex-col">
              <div className="flex items-center justify-between p-4 border-b border-zinc-800 shrink-0">
                <CardTitle className="text-white flex items-center gap-2 text-base"><ShoppingCart className="h-5 w-5 text-yellow-500" /> Cart ({cart.length})</CardTitle>
                <button onClick={() => setShowCart(false)} className="text-zinc-400 hover:text-white"><X className="h-5 w-5" /></button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {cart.length === 0 ? <p className="text-zinc-500 text-sm">Cart is empty</p> : (
                  <div className="space-y-2">
                    {cart.map((item) => {
                      const liveProduct = products.find((p) => p.id === item.id)
                      const stock = liveProduct?.stock ?? 0
                      const itemTotal = item.price * item.qty
                      return (
                      <div key={item.id} className="flex items-center justify-between p-2 rounded bg-zinc-950/60 border border-zinc-800">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm truncate text-white">{item.name}</p>
                          <p className="text-xs text-zinc-400">{money(item.price)} each · <span className={stock <= 0 ? 'text-red-400' : stock <= (item.minStock ?? 1) ? 'text-yellow-400' : 'text-green-400'}>{stock} in stock</span></p>
                          {item.qty > 1 && <p className="text-xs text-zinc-500 mt-0.5">{item.qty} × {money(item.price)} = <span className="font-bold gold-text">{money(itemTotal)}</span></p>}
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="text-right mr-1">
                            <span className="text-sm font-bold gold-text block">{money(itemTotal)}</span>
                          </div>
                          <button onClick={() => updateQty(item.id, -1)} className="p-1 rounded bg-zinc-800 hover:bg-zinc-700"><Minus className="h-3 w-3" /></button>
                          <span className="w-6 text-center text-sm font-bold text-white">{item.qty}</span>
                          <button onClick={() => updateQty(item.id, 1)} className="p-1 rounded bg-zinc-800 hover:bg-zinc-700"><Plus className="h-3 w-3" /></button>
                          <button onClick={() => removeItem(item.id)} className="p-1 rounded bg-red-900/30 text-red-400 hover:bg-red-900/50"><Trash2 className="h-3 w-3" /></button>
                        </div>
                      </div>
                      )
                    })}
                  </div>
                )}
                <div className="space-y-2">
                  <label className="text-xs text-zinc-400">Discount</label>
                  <select value={discountId} onChange={(e) => setDiscountId(e.target.value)} className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm">
                    <option value="">No discount</option>
                    {discounts.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.type === 'percent' ? `${d.value}%` : money(d.value)})</option>)}
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-xs text-zinc-400">Payment</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as 'cash' | 'card' | 'mobile')} className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm">
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="mobile">Mobile Money</option>
                  </select>
                </div>
                <div className="space-y-1 text-sm text-zinc-400 border-t border-zinc-800 pt-3">
                  <div className="flex justify-between"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
                  <div className="flex justify-between"><span>Discount</span><span className="text-yellow-500">-{money(totals.discount)}</span></div>
                </div>
                <div className="flex justify-between items-center text-lg font-bold text-white border-t border-zinc-800 pt-3">
                  <span>Total</span>
                  <span className="gold-text">{money(totals.total)}</span>
                </div>
                <div className="flex gap-2 pb-2">
                  <Button variant="outline" onClick={() => doSuspend()} disabled={cart.length === 0} className="flex-1 border-zinc-700 text-zinc-300 hover:bg-zinc-800">
                    <Archive className="h-4 w-4 mr-1" /> Suspend
                  </Button>
                  <Button variant="outline" onClick={() => { setShowCart(false); setShowSuspended(true) }} className="flex-1 border-zinc-700 text-zinc-300 hover:bg-zinc-800">
                    <FolderOpen className="h-4 w-4 mr-1" /> Resume
                  </Button>
                </div>
                <div className="flex gap-2 pb-2">
                  <Button onClick={() => { checkout(false); setShowCart(false) }} className="flex-1 gold-gradient text-black font-bold" disabled={cart.length === 0}>
                    <CreditCard className="h-4 w-4 mr-2" /> Checkout
                  </Button>
                  <Button onClick={() => { checkout(true); setShowCart(false) }} variant="outline" className="flex-1 border-yellow-500/40 text-yellow-500 hover:bg-yellow-500/10 font-bold" disabled={cart.length === 0}>
                    <Printer className="h-4 w-4 mr-2" /> & Print
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {showSuspended && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 no-print">
            <Card className="w-full max-w-md glass-card">
              <CardHeader className="flex flex-row items-center justify-between border-b border-zinc-800">
                <CardTitle className="text-white flex items-center gap-2"><FolderOpen className="h-5 w-5 text-yellow-500" /> Suspended Sales</CardTitle>
                <button onClick={() => setShowSuspended(false)} className="text-zinc-400 hover:text-white"><X className="h-5 w-5" /></button>
              </CardHeader>
              <CardContent className="p-4 space-y-3 max-h-[60vh] overflow-y-auto">
                {suspended.length === 0 && <p className="text-zinc-500 text-sm">No suspended sales.</p>}
                {suspended.map((s) => (
                  <div key={s.id} className="p-3 rounded bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate text-white">{s.name}</p>
                      <p className="text-xs text-zinc-500">{s.items.length} item(s) · {money(s.totals.total)}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => resumeSale(s.id)} className="gold-gradient text-black text-xs">Resume</Button>
                      <Button size="sm" variant="outline" onClick={() => deleteSuspended(s.id)} className="border-red-500/40 text-red-400 hover:bg-red-900/20 p-1.5"><Trash2 className="h-3.5 w-3.5" /></Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        )}

        {/* Customer Picker Modal */}
        {showCustomerPicker && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <Card className="w-full max-w-md bg-zinc-900 border-zinc-700 max-h-[80vh] flex flex-col">
              <CardHeader className="flex flex-row items-center justify-between border-b border-zinc-800">
                <CardTitle className="text-white flex items-center gap-2"><Users className="h-5 w-5 text-yellow-500" /> Select Customer</CardTitle>
                <button onClick={() => setShowCustomerPicker(false)} className="text-zinc-400 hover:text-white"><X className="h-5 w-5" /></button>
              </CardHeader>
              <CardContent className="p-4 space-y-3 flex-1 overflow-y-auto">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-zinc-500" />
                  <Input value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} placeholder="Search by name, phone, email..." className="pl-9 bg-zinc-950 border-zinc-800 text-white" autoFocus />
                </div>
                <div className="space-y-1">
                  {filteredCustomers.length === 0 && <p className="text-zinc-500 text-sm text-center py-4">No customers found</p>}
                  {filteredCustomers.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => selectCustomer(c)}
                      className="w-full text-left p-3 rounded-lg bg-zinc-800/60 border border-zinc-700 hover:border-yellow-500/40 hover:bg-yellow-500/5 transition-colors"
                    >
                      <p className="text-sm font-medium text-white">{c.name}</p>
                      <div className="flex items-center gap-3 text-xs text-zinc-400 mt-0.5">
                        {c.phone && <span>{c.phone}</span>}
                        {c.email && <span>{c.email}</span>}
                      </div>
                    </button>
                  ))}
                </div>
                <Button type="button" onClick={() => { setShowCustomerPicker(false); setShowQuickAdd(true) }} className="w-full gold-gradient text-black font-bold">
                  <UserPlus className="h-4 w-4 mr-2" /> Add New Customer
                </Button>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Quick Add Customer Modal */}
        {showQuickAdd && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <Card className="w-full max-w-md bg-zinc-900 border-zinc-700">
              <CardHeader className="flex flex-row items-center justify-between border-b border-zinc-800">
                <CardTitle className="text-white flex items-center gap-2"><UserPlus className="h-5 w-5 text-yellow-500" /> Quick Add Customer</CardTitle>
                <button onClick={() => setShowQuickAdd(false)} className="text-zinc-400 hover:text-white"><X className="h-5 w-5" /></button>
              </CardHeader>
              <CardContent className="p-4 space-y-3">
                <div className="space-y-1">
                  <label className="text-xs text-zinc-400">Name *</label>
                  <input value={quickAddForm.name} onChange={(e) => setQuickAddForm({ ...quickAddForm, name: e.target.value })} placeholder="Customer name" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" autoFocus />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-zinc-400">Phone</label>
                  <input value={quickAddForm.phone} onChange={(e) => setQuickAddForm({ ...quickAddForm, phone: e.target.value })} placeholder="Phone number" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-zinc-400">Email</label>
                  <input type="email" value={quickAddForm.email} onChange={(e) => setQuickAddForm({ ...quickAddForm, email: e.target.value })} placeholder="Email (for receipts)" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" />
                </div>
                <div className="flex gap-2 pt-2">
                  <Button type="button" onClick={() => setShowQuickAdd(false)} variant="outline" className="flex-1 border-zinc-700 text-zinc-300">Cancel</Button>
                  <Button type="button" onClick={quickAddCustomer} className="flex-1 gold-gradient text-black font-bold">Add & Select</Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {receipt && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 no-print print-receipt-overlay">
            <Card className="w-full max-w-md bg-white text-black max-h-[90vh] overflow-y-auto">
              <CardHeader className="flex flex-row items-center justify-between border-b border-zinc-300 no-print">
                <CardTitle className="text-black text-lg font-bold flex items-center gap-2"><CheckCircle className="h-6 w-6 text-green-600" /> Sale Completed</CardTitle>
                <button onClick={() => setReceipt(null)} className="text-zinc-500 hover:text-black"><X className="h-5 w-5" /></button>
              </CardHeader>
              <CardContent className="space-y-4 print-receipt-content">
                {/* Success banner */}
                <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-center no-print">
                  <CheckCircle className="h-8 w-8 text-green-600 mx-auto mb-1" />
                  <p className="text-sm font-bold text-green-700">Sale completed successfully!</p>
                  <p className="text-xs text-green-600 mt-0.5">{receipt.items.reduce((a, i) => a + i.qty, 0)} item(s) sold · {money(receipt.total)}</p>
                </div>

                {/* Store info */}
                <div className="text-center border-b border-zinc-300 pb-3">
                  <p className="font-bold text-lg">EMDPOS</p>
                  <p className="text-xs text-zinc-500">{new Date(receipt.timestamp).toLocaleString()}</p>
                  <p className="text-xs text-zinc-500 uppercase">{receipt.paymentMethod}</p>
                  <p className="text-xs text-zinc-500">Served by: {receipt.userName || receipt.userEmail || 'Unknown'}</p>
                </div>

                {/* Items sold summary */}
                <div>
                  <h3 className="text-sm font-bold text-zinc-700 mb-2 flex items-center gap-1.5">
                    <Package className="h-4 w-4" /> Items Sold ({receipt.items.length})
                  </h3>
                  <div className="space-y-2">
                    {receipt.items.map((item) => (
                      <div key={item.id} className="flex items-center justify-between p-2 rounded bg-zinc-50 border border-zinc-200">
                        <div className="flex items-center gap-2 min-w-0">
                          {item.image ? (
                            <img src={item.image} alt={item.name} className="h-8 w-8 rounded object-cover shrink-0" />
                          ) : (
                            <div className="h-8 w-8 rounded bg-zinc-200 flex items-center justify-center shrink-0">
                              <Package className="h-4 w-4 text-zinc-400" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-black truncate">{item.name}</p>
                            <p className="text-xs text-zinc-500">{money(item.price)} each x {item.qty}</p>
                          </div>
                        </div>
                        <span className="text-sm font-bold text-black shrink-0">{money(item.price * item.qty)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Totals */}
                <div className="border-t border-zinc-300 pt-3 space-y-1 text-sm">
                  <div className="flex justify-between"><span>Subtotal</span><span>{money(receipt.subtotal)}</span></div>
                  {receipt.discount > 0 && <div className="flex justify-between"><span>Discount</span><span>-{money(receipt.discount)}</span></div>}
                  <div className="flex justify-between text-lg font-bold border-t border-zinc-300 pt-1"><span>Total</span><span>{money(receipt.total)}</span></div>
                </div>

                <p className="text-center text-xs mt-2 text-zinc-500">Thank you for shopping with us!</p>

                {/* Action buttons */}
                <div className="flex gap-2 no-print pt-3 border-t border-zinc-300">
                  <Button onClick={printReceipt} className="flex-1 bg-zinc-900 text-white hover:bg-zinc-800"><Printer className="h-4 w-4 mr-2" /> Print</Button>
                  <Button onClick={() => setReceipt(null)} className="flex-1 gold-gradient text-black font-bold"><ShoppingCart className="h-4 w-4 mr-2" /> New Sale</Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        <POSAIAssistant />
      </DashboardLayout>
    </AuthGuard>
  )
}
