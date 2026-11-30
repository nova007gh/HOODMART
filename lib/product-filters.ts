/**
 * Shared product search / filter / sort logic used by the Products,
 * Inventory and Point of Sale screens. Keeping it in one place means a
 * filter behaves identically everywhere and is easy to extend.
 */

export type StockFilter = 'all' | 'in' | 'low' | 'out' | 'expiring' | 'expired'

export type ProductSort =
  | 'name'
  | 'stock-asc'
  | 'stock-desc'
  | 'expiry'
  | 'price-asc'
  | 'price-desc'

export interface ProductFilters {
  search: string
  category: string
  supplier: string
  stock: StockFilter
  sort: ProductSort
}

export const EMPTY_PRODUCT_FILTERS: ProductFilters = {
  search: '',
  category: 'all',
  supplier: 'all',
  stock: 'all',
  sort: 'name',
}

export interface FilterableProduct {
  name?: string | null
  barcode?: string | null
  category?: string | null
  supplier?: string | null
  stock?: number | null
  minStock?: number | null
  expiryDate?: string | null
  price?: number | null
}

const text = (value: unknown) => String(value ?? '').toLowerCase()

/** Whole days until an expiry date. Infinity means "no expiry date set". */
export function daysUntilExpiry(date?: string | null): number {
  if (!date) return Infinity
  const time = new Date(date).getTime()
  if (!Number.isFinite(time)) return Infinity
  return Math.ceil((time - Date.now()) / 86_400_000)
}

export function stockState(product: FilterableProduct): 'out' | 'low' | 'in' {
  const stock = Number(product.stock ?? 0)
  if (stock <= 0) return 'out'
  if (stock < Number(product.minStock ?? 0)) return 'low'
  return 'in'
}

export function isExpiringSoon(product: FilterableProduct): boolean {
  const days = daysUntilExpiry(product.expiryDate)
  return days >= 0 && days <= 7
}

export function isExpired(product: FilterableProduct): boolean {
  return daysUntilExpiry(product.expiryDate) < 0
}

/** Unique, non-empty values for a field, sorted for stable dropdowns. */
export function uniqueValues(
  products: FilterableProduct[],
  key: 'category' | 'supplier'
): string[] {
  const seen = new Set<string>()
  for (const product of products) {
    const value = String(product[key] ?? '').trim()
    if (value) seen.add(value)
  }
  return Array.from(seen).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}

export function applyProductFilters<T extends FilterableProduct>(
  products: T[],
  filters: ProductFilters
): T[] {
  const term = filters.search.trim().toLowerCase()

  const rows = products.filter((product) => {
    if (term) {
      const haystack = [
        product.name,
        product.barcode,
        product.category,
        product.supplier,
      ]
      if (!haystack.some((value) => text(value).includes(term))) return false
    }

    if (filters.category !== 'all' && String(product.category ?? '') !== filters.category) {
      return false
    }
    if (filters.supplier !== 'all' && String(product.supplier ?? '') !== filters.supplier) {
      return false
    }

    if (filters.stock !== 'all') {
      if (filters.stock === 'expired' && !isExpired(product)) return false
      if (filters.stock === 'expiring' && !isExpiringSoon(product)) return false
      if (filters.stock === 'out' && stockState(product) !== 'out') return false
      if (filters.stock === 'low' && stockState(product) !== 'low') return false
      if (filters.stock === 'in' && stockState(product) !== 'in') return false
    }

    return true
  })

  const expiryRank = (product: T) => {
    const days = daysUntilExpiry(product.expiryDate)
    return days === Infinity ? Number.MAX_SAFE_INTEGER : days
  }
  const price = (product: T) => Number(product.price ?? 0)
  const stock = (product: T) => Number(product.stock ?? 0)

  rows.sort((a, b) => {
    switch (filters.sort) {
      case 'stock-asc':
        return stock(a) - stock(b)
      case 'stock-desc':
        return stock(b) - stock(a)
      case 'expiry':
        return expiryRank(a) - expiryRank(b)
      case 'price-asc':
        return price(a) - price(b)
      case 'price-desc':
        return price(b) - price(a)
      case 'name':
      default:
        return String(a.name ?? '').localeCompare(String(b.name ?? ''), undefined, {
          sensitivity: 'base',
        })
    }
  })

  return rows
}

export function countActiveFilters(filters: ProductFilters): number {
  let count = 0
  if (filters.category !== 'all') count++
  if (filters.supplier !== 'all') count++
  if (filters.stock !== 'all') count++
  if (filters.sort !== 'name') count++
  return count
}
