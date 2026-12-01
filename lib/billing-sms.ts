import { smsConfigured, sendProviderSMS } from '@/lib/reporting/sms'
import { DEFAULT_BILLING_PHONE, normalizeGhanaPhone } from '@/lib/phone'

export { DEFAULT_BILLING_PHONE, displayPhone, normalizeGhanaPhone } from '@/lib/phone'

/** Basic-GSM safe text: the provider rejects anything outside this set. */
export function smsSafe(text: string): string {
  return text
    .replace(/&/g, ' and ')
    .replace(/[^a-zA-Z0-9 .,:;/()'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function smsFitsOneSegment(message: string): boolean {
  return message.length <= 160 && /^[a-zA-Z0-9 .,:;/()'-]+$/.test(message)
}

function accraDate(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Accra',
  }).format(date)
}

export interface BillingMessageInput {
  storeName: string
  daysLeft?: number
  endDate?: Date | null
  sample?: boolean
}

/**
 * Renewal reminder copy. Always one GSM segment (<= 160 chars) and free of
 * characters the provider rejects (no &, no currency glyph).
 */
export function buildBillingMessage({ storeName, daysLeft = 7, endDate = null, sample = false }: BillingMessageInput): string {
  const name = smsSafe(storeName || 'Your store').slice(0, 28).trim()
  const date = endDate ? accraDate(endDate) : ''
  const renew = 'Renew GHS 300 via MoMo 0244647510.'

  if (sample) {
    return clamp(`${name}: EMDPOS sample. Renewal SMS arrives here 7 days and 1 day before the plan ends. ${renew}`)
  }
  if (daysLeft <= 0) {
    return clamp(`${name}: EMDPOS plan ends today. ${renew} Keep selling.`)
  }
  if (daysLeft === 1) {
    return clamp(`${name}: EMDPOS plan ends tomorrow ${date}. ${renew} Keep selling.`)
  }
  return clamp(`${name}: EMDPOS plan ends in ${daysLeft} days on ${date}. ${renew}`)
}

function clamp(message: string): string {
  const clean = smsSafe(message)
  if (clean.length <= 160) return clean
  const cut = clean.slice(0, 157)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > 120 ? cut.slice(0, lastSpace) : cut).trim()
}

/** Queue once per (store, dedupe_key); returns the inserted job or null. */
export async function queueBillingSMS(
  admin: any,
  job: { storeId: string; phone: string; key: string; message: string }
): Promise<any | null> {
  const { data, error } = await admin
    .from('sms_report_outbox')
    .upsert(
      {
        store_id: job.storeId,
        dedupe_key: job.key,
        kind: 'renewal',
        recipient: job.phone,
        message: job.message,
        status: 'queued',
      },
      { onConflict: 'store_id,dedupe_key', ignoreDuplicates: true }
    )
    .select('id')
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!data?.id) return null // already queued/sent for this key

  const { data: row, error: readError } = await admin
    .from('sms_report_outbox')
    .select('*')
    .eq('id', data.id)
    .single()
  if (readError) throw new Error(readError.message)
  return row
}

/** Send a queued billing job through the shared provider. */
export async function deliverBillingSMS(admin: any, job: any): Promise<string> {
  if (!job || job.status !== 'queued' || !smsConfigured()) return job?.status ?? 'queued'

  const { data: claim, error } = await admin
    .from('sms_report_outbox')
    .update({ status: 'sending', updated_at: new Date().toISOString() })
    .eq('id', job.id)
    .eq('status', 'queued')
    .select('id')
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!claim) return 'sending'

  const { status, providerId } = await sendProviderSMS(job.recipient, job.message)
  await admin
    .from('sms_report_outbox')
    .update({ status, provider_id: providerId, updated_at: new Date().toISOString() })
    .eq('id', job.id)
    .eq('status', 'sending')
  return status
}
