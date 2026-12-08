/**
 * Barcode helpers shared by the Products and Point of Sale screens.
 *
 * Barcodes are treated as case-insensitive and whitespace-trimmed so two
 * products can never claim the same code. Empty barcodes are allowed (a shop
 * may sell loose items) and are never considered a conflict.
 */

export function normalizeBarcode(value: unknown): string {
  return String(value ?? '').trim()
}

export function barcodeKey(value: unknown): string {
  return normalizeBarcode(value).toLowerCase()
}

type BarcodeProduct = {
  id?: string
  name?: string | null
  barcode?: string | null
  deleted?: boolean
}

/** Returns the other live product already using this barcode, if any. */
export function findBarcodeConflict<T extends BarcodeProduct>(
  products: T[],
  barcode: string,
  excludeId?: string
): T | undefined {
  const key = barcodeKey(barcode)
  if (!key) return undefined
  return products.find(
    (product) =>
      !product.deleted &&
      product.id !== excludeId &&
      barcodeKey(product.barcode) === key
  )
}

export function barcodeConflictMessage(conflict: BarcodeProduct, barcode: string): string {
  const code = normalizeBarcode(barcode)
  return conflict?.name
    ? `Barcode ${code} is already used by "${conflict.name}". Use a different code.`
    : `Barcode ${code} is already used by another product.`
}
