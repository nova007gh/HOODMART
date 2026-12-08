import { isSupabaseConfigured, supabase } from '@/lib/supabase/client'
import { getStoreId } from '@/lib/auth'
import { barcodeKey } from '@/lib/barcode'

type BarcodeRow = {
  id?: string
  name?: string | null
  barcode?: string | null
  deleted?: boolean
}

/**
 * Ask the shared store for a barcode before saving locally. The product list
 * is also cached on the device, but another till may have added the same code
 * since the last sync — this closes that gap.
 *
 * Returns undefined when the check cannot run (offline/not configured), in
 * which case the local check and the server-side guard still apply.
 */
export async function findRemoteBarcodeConflict(
  barcode: string,
  excludeId?: string
): Promise<BarcodeRow | undefined> {
  const key = barcodeKey(barcode)
  if (!key || !isSupabaseConfigured() || !supabase) return undefined
  const storeId = getStoreId()
  if (!storeId) return undefined

  try {
    const { data, error } = await supabase
      .from('products')
      .select('id,name,barcode,deleted')
      .eq('store_id', storeId)
    if (error || !Array.isArray(data)) return undefined
    return (data as BarcodeRow[]).find(
      (row) =>
        String(row.id ?? '') !== String(excludeId ?? '') &&
        !row.deleted &&
        barcodeKey(row.barcode) === key
    )
  } catch {
    return undefined
  }
}
