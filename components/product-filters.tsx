'use client'

import { useMemo, useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import {
  countActiveFilters,
  EMPTY_PRODUCT_FILTERS,
  FilterableProduct,
  ProductFilters,
  ProductSort,
  StockFilter,
} from '@/lib/product-filters'

interface ProductFilterBarProps {
  value: ProductFilters
  onChange: (next: ProductFilters) => void
  categories: string[]
  suppliers: string[]
  resultCount: number
  totalCount: number
  searchPlaceholder?: string
  products?: FilterableProduct[]
}

const selectClass =
  'bg-zinc-950 border border-zinc-800 text-white rounded-lg px-3 py-2 text-sm ' +
  'focus:outline-none focus:ring-2 focus:ring-yellow-500/40 max-w-full'

const STOCK_OPTIONS: { value: StockFilter; label: string }[] = [
  { value: 'all', label: 'All stock' },
  { value: 'in', label: 'In stock' },
  { value: 'low', label: 'Low stock' },
  { value: 'out', label: 'Out of stock' },
  { value: 'expiring', label: 'Expiring ≤ 7 days' },
  { value: 'expired', label: 'Expired' },
]

const SORT_OPTIONS: { value: ProductSort; label: string }[] = [
  { value: 'name', label: 'Sort: Name A–Z' },
  { value: 'stock-asc', label: 'Sort: Stock low → high' },
  { value: 'stock-desc', label: 'Sort: Stock high → low' },
  { value: 'expiry', label: 'Sort: Expiry soonest' },
  { value: 'price-asc', label: 'Sort: Price low → high' },
  { value: 'price-desc', label: 'Sort: Price high → low' },
]

export function ProductFilterBar({
  value,
  onChange,
  categories,
  suppliers,
  resultCount,
  totalCount,
  searchPlaceholder = 'Search by name, barcode, category or supplier...',
  products = [],
}: ProductFilterBarProps) {
  const active = countActiveFilters(value)
  const [focused, setFocused] = useState(false)
  const [highlighted, setHighlighted] = useState(0)

  const update = <K extends keyof ProductFilters>(key: K, next: ProductFilters[K]) =>
    onChange({ ...value, [key]: next })

  const suggestions = useMemo(() => {
    const term = value.search.trim().toLowerCase()
    if (!term) return []
    const rank = (product: FilterableProduct) => {
      const name = String(product.name ?? '').toLowerCase()
      const barcode = String(product.barcode ?? '').toLowerCase()
      if (barcode === term) return 0
      if (barcode.startsWith(term)) return 1
      if (name.startsWith(term)) return 2
      return 3
    }
    return products
      .filter((product) => !(product as any).deleted)
      .filter(
        (product) =>
          String(product.name ?? '').toLowerCase().includes(term) ||
          String(product.barcode ?? '').toLowerCase().includes(term)
      )
      .sort((a, b) => rank(a) - rank(b) || String(a.name ?? '').localeCompare(String(b.name ?? '')))
      .slice(0, 8)
  }, [products, value.search])

  const choose = (product: FilterableProduct) => {
    update('search', String(product.name ?? product.barcode ?? ''))
    setFocused(false)
    setHighlighted(0)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setFocused(false)
      return
    }
    if (!suggestions.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setFocused(true)
      setHighlighted((index) => (index + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setFocused(true)
      setHighlighted((index) => (index - 1 + suggestions.length) % suggestions.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const picked = suggestions[Math.min(highlighted, suggestions.length - 1)]
      if (picked) choose(picked)
    }
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
        <input
          value={value.search}
          onChange={(event) => { update('search', event.target.value); setHighlighted(0); setFocused(true) }}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 120)}
          onKeyDown={onKeyDown}
          placeholder={searchPlaceholder}
          aria-label="Search products"
          autoComplete="off"
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-10 pr-10 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-yellow-500/40"
        />
        {focused && value.search.trim() !== '' && (
          <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
            {suggestions.length === 0 ? (
              <p className="px-3 py-3 text-sm text-zinc-500">No matching product.</p>
            ) : (
              suggestions.map((product, index) => (
                <button
                  key={`${product.barcode ?? ''}-${product.name}-${index}`}
                  type="button"
                  onMouseDown={(event) => { event.preventDefault(); choose(product) }}
                  onMouseEnter={() => setHighlighted(index)}
                  className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors ${index === highlighted ? 'bg-yellow-500/15' : 'hover:bg-zinc-800'}`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{product.name}</p>
                    <p className="truncate text-xs text-zinc-400">
                      {product.barcode ? `${product.barcode}` : 'No barcode'}
                      {product.category ? ` · ${product.category}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-zinc-400">{Number(product.stock ?? 0)} in stock</span>
                </button>
              ))
            )}
          </div>
        )}
        {value.search && (
          <button
            type="button"
            onClick={() => update('search', '')}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="hidden items-center gap-1 text-xs text-zinc-500 sm:flex">
          <SlidersHorizontal className="h-3.5 w-3.5" /> Filters
        </span>

        <select
          value={value.category}
          onChange={(event) => update('category', event.target.value)}
          aria-label="Filter by category"
          className={selectClass}
        >
          <option value="all">All categories</option>
          {categories.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>

        <select
          value={value.supplier}
          onChange={(event) => update('supplier', event.target.value)}
          aria-label="Filter by supplier"
          className={selectClass}
        >
          <option value="all">All suppliers</option>
          {suppliers.map((supplier) => (
            <option key={supplier} value={supplier}>
              {supplier}
            </option>
          ))}
        </select>

        <select
          value={value.stock}
          onChange={(event) => update('stock', event.target.value as StockFilter)}
          aria-label="Filter by stock status"
          className={selectClass}
        >
          {STOCK_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        <select
          value={value.sort}
          onChange={(event) => update('sort', event.target.value as ProductSort)}
          aria-label="Sort products"
          className={selectClass}
        >
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        {active > 0 && (
          <button
            type="button"
            onClick={() => onChange({ ...EMPTY_PRODUCT_FILTERS, search: value.search })}
            className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            Reset {active} filter{active === 1 ? '' : 's'}
          </button>
        )}

        <span className="w-full text-xs text-zinc-500 sm:ml-auto sm:w-auto">
          Showing <span className="text-zinc-300">{resultCount}</span> of {totalCount}
        </span>
      </div>
    </div>
  )
}
