'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AuthGuard, PermissionGuard } from '@/components/auth-guard'
import { DashboardLayout } from '@/components/layout'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { store, Product, money } from '@/lib/store'
import { onDataChanged, syncAllNow } from '@/lib/live-sync'
import { recoverStoreId } from '@/lib/auth'
import * as sync from '@/lib/sync'
import { optimizeImage, formatBytes } from '@/lib/image'
import { barcodeConflictMessage, barcodeKey, findBarcodeConflict, normalizeBarcode } from '@/lib/barcode'
import { findRemoteBarcodeConflict } from '@/lib/barcode-remote'
import { Package, Plus, X, Camera, Calendar, AlertTriangle, Edit2, Trash2, Save, Image as ImageIcon, Loader2 } from 'lucide-react'
import { Pagination } from '@/components/pagination'
import { ProductFilterBar } from '@/components/product-filters'
import {
  applyProductFilters,
  EMPTY_PRODUCT_FILTERS,
  ProductFilters,
  uniqueValues,
} from '@/lib/product-filters'
import toast from 'react-hot-toast'

type ProductForm = {
  name: string
  price: string
  cost: string
  barcode: string
  stock: string
  minStock: string
  unit: string
  category: string
  supplier: string
  expiryDate: string
  description: string
  image: string
}

const emptyForm: ProductForm = {
  name: '',
  price: '',
  cost: '',
  barcode: '',
  stock: '',
  minStock: '',
  unit: '',
  category: '',
  supplier: '',
  expiryDate: '',
  description: '',
  image: '',
}

function toNum(v: string) {
  const n = parseFloat(v)
  return isNaN(n) ? undefined : n
}

function daysUntil(date?: string) {
  if (!date) return Infinity
  const parsed = new Date(date)
  if (isNaN(parsed.getTime())) return Infinity
  const year = parsed.getFullYear()
  if (year < 2000 || year > 2100) return Infinity
  const diff = parsed.getTime() - new Date().setHours(0, 0, 0, 0)
  return Math.ceil(diff / (1000 * 60 * 60 * 24))
}

function expiryStatus(p: Product) {
  const d = daysUntil(p.expiryDate)
  if (d === Infinity) return null
  if (d < 0) return { text: 'Expired', class: 'bg-red-500/20 text-red-400 border-red-500/30' }
  if (d <= 7) return { text: `Expires in ${d} day${d === 1 ? '' : 's'}`, class: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30' }
  return { text: `Expires in ${d} days`, class: 'bg-zinc-800 text-zinc-400 border-zinc-700' }
}

export default function ProductsPage() {
  useEffect(() => {}, [])
  const [products, setProducts] = useState<Product[]>([])
  const [filters, setFilters] = useState<ProductFilters>(EMPTY_PRODUCT_FILTERS)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [form, setForm] = useState<ProductForm>(emptyForm)
  const [uploadingImg, setUploadingImg] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(12)

  const reload = () => {
    const all = store.getProducts()
    // Guard: never set products to empty if we just had products
    // (protects against race conditions with background sync)
    if (all.length === 0 && products.length > 0) return
    setProducts([...all])
  }
  useEffect(() => {
    reload()
    recoverStoreId().then(() => {
      // Use the shared sync engine: on a cold start this joins the background
      // snapshot instead of downloading the whole catalogue a second time.
      syncAllNow().then(reload)
    }).catch(() => reload())
  }, [])
  // Cross-device: refresh when another device adds/edits products.
  useEffect(() => onDataChanged((tables) => {
    if (!tables.length || tables.includes('products')) reload()
  }), [])

  useEffect(() => {
    const expiring = products.filter((p) => { const d = daysUntil(p.expiryDate); return d >= 0 && d <= 3 })
    if (expiring.length) {
      toast(`${expiring.length} product${expiring.length === 1 ? '' : 's'} expiring within 3 days`, { icon: '⚠️' })
    }
  }, [products])

  const filtered = useMemo(() => applyProductFilters(products, filters), [products, filters])
  const categories = useMemo(() => uniqueValues(products, 'category'), [products])
  const suppliers = useMemo(() => uniqueValues(products, 'supplier'), [products])
  const barcodeConflict = useMemo(() => {
    const conflict = findBarcodeConflict(products, form.barcode, editing?.id)
    // Legacy products may already share a barcode. Editing their other
    // details is fine while the barcode itself stays unchanged.
    if (conflict && editing && barcodeKey(editing.barcode) === barcodeKey(form.barcode)) {
      return undefined
    }
    return conflict
  }, [products, form.barcode, editing])

  const sharedBarcodeKeys = useMemo(() => {
    const counts = new Map<string, number>()
    for (const product of products) {
      if (product.deleted) continue
      const key = barcodeKey(product.barcode)
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return new Set(
      Array.from(counts.keys()).filter((key) => (counts.get(key) ?? 0) > 1)
    )
  }, [products])
  const sharedBarcodeCount = sharedBarcodeKeys.size

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, currentPage, pageSize])

  useEffect(() => { setPage(1) }, [filters])

  const lowStock = (p: Product) => (p.stock ?? 0) < (p.minStock ?? 0)

  const startAdd = () => { setEditing(null); setForm(emptyForm); setOpen(true) }
  const startEdit = (p: Product) => {
    setEditing(p)
    setForm({
      name: p.name,
      price: p.price.toString(),
      cost: p.cost?.toString() ?? '',
      barcode: p.barcode ?? '',
      stock: p.stock?.toString() ?? '',
      minStock: p.minStock?.toString() ?? '',
      unit: p.unit ?? '',
      category: p.category ?? '',
      supplier: p.supplier ?? '',
      expiryDate: p.expiryDate ?? '',
      description: p.description ?? '',
      image: p.image ?? '',
    })
    setOpen(true)
  }

  const onImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image file (PNG, JPG, or WebP)')
      return
    }
    if (file.size > 12 * 1024 * 1024) {
      toast.error(`Image is ${formatBytes(file.size)} — please pick one under 12MB`)
      return
    }
    setUploadingImg(true)
    try {
      const result = await optimizeImage(file, {
        // Product thumbnails are shown small (40-64px), so 192px is plenty.
        // Keeping each image under 12KB is what lets the full product list
        // fit in localStorage (~5MB) and sync to other devices quickly.
        maxSize: 192,
        square: true,
        maxBytes: 12 * 1024,
        quality: 0.7,
        format: 'auto',
      })
      setForm((f) => ({ ...f, image: result.dataUrl }))
      const pct = Math.round(((file.size - result.bytes) / file.size) * 100)
      toast.success(`Image optimised — ${formatBytes(result.bytes)} (${pct}% smaller)`)
    } catch (err: any) {
      toast.error(err?.message || 'Could not process that image')
    } finally {
      setUploadingImg(false)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name || !form.price) return toast.error('Name and price are required')
    const barcode = normalizeBarcode(form.barcode)
    const conflict = findBarcodeConflict(products, barcode, editing?.id)
    const unchangedBarcode = !!editing && barcodeKey(editing.barcode) === barcodeKey(barcode)
    if (conflict && !unchangedBarcode) return toast.error(barcodeConflictMessage(conflict, barcode))
    if (barcode && !unchangedBarcode) {
      const remoteConflict = await findRemoteBarcodeConflict(barcode, editing?.id)
      if (remoteConflict) return toast.error(barcodeConflictMessage(remoteConflict, barcode))
    }
    const payload: Omit<Product, 'id'> = {
      name: form.name,
      price: toNum(form.price)!,
      cost: toNum(form.cost),
      barcode,
      stock: toNum(form.stock),
      minStock: toNum(form.minStock),
      unit: form.unit,
      category: form.category,
      supplier: form.supplier,
      expiryDate: form.expiryDate,
      description: form.description,
      image: form.image,
    }
    if (editing) {
      // Update localStorage first — this is the source of truth for the UI
      store.updateProduct(editing.id, payload)
      toast.success('Product updated')
      // Push to server in the background (don't block the UI)
      const updated = store.getProducts().find((p) => p.id === editing.id)
      if (updated) sync.pushLocalChange('products', updated).catch(() => {})
    } else {
      store.addProduct(payload)
      toast.success('Product added')
    }
    // Reload immediately from localStorage (which was just updated synchronously)
    reload()
    setOpen(false)
    setEditing(null)
    setForm(emptyForm)
  }

  const remove = (id: string) => {
    if (!confirm('Delete this product?')) return
    store.deleteProduct(id)
    reload()
    toast.success('Product deleted')
  }

  return (
    <AuthGuard>
      <PermissionGuard permission="manage_products">
      <DashboardLayout>
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-3xl font-bold text-white">Products</h1>
            <p className="text-zinc-400">Manage inventory, images, pricing and expiry dates.</p>
            {sharedBarcodeCount > 0 && (
              <p className="mt-2 max-w-2xl text-xs text-amber-400">
                ⚠ {sharedBarcodeCount} barcode{sharedBarcodeCount === 1 ? '' : 's'} are shared by more than one product.
                New duplicates are blocked — edit those products and give each a unique code.
              </p>
            )}
          </div>
          <Button onClick={startAdd} className="gold-gradient text-black font-bold">
            <Plus className="h-4 w-4 mr-2" /> Add Product
          </Button>
        </div>

        <Card className="glass-card mb-6">
          <CardContent className="p-4">
            <ProductFilterBar
              value={filters}
              onChange={setFilters}
              categories={categories}
              suppliers={suppliers}
              resultCount={filtered.length}
              totalCount={products.length}
              products={products}
            />
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {paginated.map((p) => {
            const exp = expiryStatus(p)
            return (
              <Card key={p.id} className="glass-card overflow-hidden flex flex-col">
                <div className="h-36 bg-zinc-900 flex items-center justify-center overflow-hidden border-b border-zinc-800">
                  {p.image ? (
                    <img src={p.image} alt={p.name} className="h-full w-full object-cover" />
                  ) : (
                    <ImageIcon className="h-12 w-12 text-zinc-600" />
                  )}
                </div>
                <CardContent className="p-4 flex-1 flex flex-col">
                  <div className="flex-1">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <h3 className="font-semibold text-white truncate">{p.name}</h3>
                      {lowStock(p) && <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" aria-label="Low stock" />}
                    </div>
                    <p className="text-xs text-zinc-400 mb-2">{p.category || 'No category'}</p>
                    <div className="flex flex-wrap gap-2 text-xs mb-3">
                      <span className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">{money(p.price)}</span>
                      <span className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">Stock: {p.stock ?? 0} {p.unit}</span>
                      {p.barcode && sharedBarcodeKeys.has(barcodeKey(p.barcode)) && (
                        <span className="px-2 py-1 rounded bg-amber-500/20 border border-amber-500/30 text-amber-400">⚠ Shared barcode</span>
                      )}
                    </div>
                    {exp && <span className={`text-xs px-2 py-1 rounded border ${exp.class}`}>{exp.text}</span>}
                  </div>
                  <div className="flex gap-2 mt-4">
                    <Button size="sm" variant="outline" onClick={() => startEdit(p)} className="flex-1 border-zinc-700 text-zinc-300 hover:bg-zinc-800">
                      <Edit2 className="h-3 w-3 mr-1" /> Edit
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => remove(p.id)} className="border-red-500/40 text-red-400 hover:bg-red-900/20">
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
          {paginated.length === 0 && <p className="col-span-full text-zinc-500">No products found.</p>}
        </div>

        <div className="mt-6">
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(s) => { setPageSize(s); setPage(1) }}
          />
        </div>

        {open && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto glass-card">
              <CardHeader className="flex flex-row items-center justify-between sticky top-0 bg-zinc-900/95 backdrop-blur border-b border-zinc-800 z-10">
                <CardTitle className="text-white text-xl">{editing ? 'Edit Product' : 'Add Product'}</CardTitle>
                <button onClick={() => setOpen(false)} className="text-zinc-400 hover:text-white"><X className="h-5 w-5" /></button>
              </CardHeader>
              <CardContent className="p-4 space-y-4">
                <form onSubmit={submit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1"><label className="text-xs text-zinc-400">Product Name *</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" /></div>
                    <div className="space-y-1"><label className="text-xs text-zinc-400">Barcode</label><input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} placeholder="Unique barcode / SKU" className={`w-full bg-zinc-950 border text-white rounded p-2 text-sm ${barcodeConflict ? 'border-red-500' : 'border-zinc-800'}`} />{barcodeConflict ? <p className="text-[11px] text-red-400">Already used by “{barcodeConflict.name}”</p> : <p className="text-[11px] text-zinc-500">Leave empty if the product has no barcode.</p>}</div>
                    <div className="space-y-1"><label className="text-xs text-zinc-400">Selling Price *</label><input required type="number" step="0.01" min="0" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="0.00" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" /></div>
                    <div className="space-y-1"><label className="text-xs text-zinc-400">Cost Price</label><input type="number" step="0.01" min="0" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} placeholder="0.00" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" /></div>
                    <div className="space-y-1"><label className="text-xs text-zinc-400">Stock</label><input type="number" min="0" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} placeholder="0" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" /></div>
                    <div className="space-y-1"><label className="text-xs text-zinc-400">Min Stock</label><input type="number" min="0" value={form.minStock} onChange={(e) => setForm({ ...form, minStock: e.target.value })} placeholder="0" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" /></div>
                    <div className="space-y-1"><label className="text-xs text-zinc-400">Unit</label><input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="pcs / kg / L" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" /></div>
                    <div className="space-y-1"><label className="text-xs text-zinc-400">Category</label><input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Category" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" /></div>
                    <div className="space-y-1"><label className="text-xs text-zinc-400">Supplier</label><input value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} placeholder="Supplier" className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" /></div>
                    <div className="space-y-1"><label className="text-xs text-zinc-400">Expiry Date</label><input type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" /></div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs text-zinc-400">Description / Inspiration</label>
                    <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Notes, inspiration, or product story..." rows={3} className="w-full bg-zinc-950 border border-zinc-800 text-white rounded p-2 text-sm" />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs text-zinc-400">Product Image</label>
                    <div className="flex items-center gap-4">
                      <div className="h-20 w-20 rounded-lg bg-zinc-900 border border-zinc-700 flex items-center justify-center overflow-hidden">
                        {uploadingImg ? (
                          <Loader2 className="h-6 w-6 animate-spin text-yellow-500" />
                        ) : form.image ? (
                          <img src={form.image} alt="preview" className="h-full w-full object-cover" />
                        ) : (
                          <Camera className="h-8 w-8 text-zinc-600" />
                        )}
                      </div>
                      <div className="flex-1">
                        <input ref={fileRef} type="file" accept="image/*" onChange={onImage} className="hidden" />
                        <Button
                          type="button"
                          onClick={() => fileRef.current?.click()}
                          disabled={uploadingImg}
                          variant="outline"
                          className="border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                        >
                          {uploadingImg ? (
                            <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Optimising…</>
                          ) : (
                            <><Camera className="h-4 w-4 mr-2" /> Upload Image</>
                          )}
                        </Button>
                        <p className="text-xs text-zinc-500 mt-1">Auto-resized to 600px · max 12MB · optimised to ~150KB</p>
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-3 pt-2">
                    <Button type="submit" className="flex-1 gold-gradient text-black font-bold"><Save className="h-4 w-4 mr-2" /> {editing ? 'Update Product' : 'Save Product'}</Button>
                    <Button type="button" onClick={() => setOpen(false)} variant="outline" className="border-zinc-700 text-zinc-300 hover:bg-zinc-800">Cancel</Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>
        )}
      </DashboardLayout>
      </PermissionGuard>
    </AuthGuard>
  )
}
