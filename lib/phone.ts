/** Shared Ghana phone helpers — safe to import from client components. */

export const DEFAULT_BILLING_PHONE = '233244647510'

/** The number shown in the UI, e.g. 0244 647 510. */
export function displayPhone(phone?: string | null): string {
  if (!phone) return '—'
  const digits = String(phone).replace(/\D/g, '')
  if (/^233\d{9}$/.test(digits)) {
    const local = '0' + digits.slice(3)
    return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`
  }
  return String(phone)
}

/** Accepts 0244..., 244..., +233244..., 233244... and returns 233244647510. */
export function normalizeGhanaPhone(raw?: string | null): string | null {
  const digits = String(raw || '').replace(/\D/g, '')
  if (/^0\d{9}$/.test(digits)) return '233' + digits.slice(1)
  if (/^\d{9}$/.test(digits)) return '233' + digits
  if (/^233\d{9}$/.test(digits)) return digits
  return null
}
