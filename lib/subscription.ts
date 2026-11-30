import { isSupabaseConfigured } from '@/lib/supabase/client'
import { getStoreId, recoverStoreId } from '@/lib/auth'
import { apiUrl } from '@/lib/base-path'

import type { SubscriptionInfo, SubscriptionStatus } from '@/lib/subscription-status'
export type { SubscriptionInfo, SubscriptionStatus } from '@/lib/subscription-status'

export { PLAN_PRICE_GHS } from '@/lib/plans'
export type { PlanKey } from '@/lib/plans'

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null
  const diffMs = new Date(dateStr).getTime() - Date.now()
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24))
}

function unverified(): SubscriptionInfo {
  return {
    status: 'trialing',
    plan: 'free',
    trialEndsAt: null,
    currentPeriodEnd: null,
    isAllowed: true,
    daysRemaining: null,
    loadError: true,
  }
}

/**
 * Resolves the current subscription state for the logged-in store.
 *
 * Reads through the server-side /api/subscription endpoint (service role)
 * instead of the browser Supabase client, so it does not depend on RLS or on
 * the auth session being restored before the banner mounts.
 *
 * In localStorage-only mode (Supabase not configured), there is no backend
 * to enforce billing against, so access is always allowed.
 */
export async function getSubscriptionInfo(): Promise<SubscriptionInfo> {
  if (!isSupabaseConfigured()) {
    return {
      status: 'active',
      plan: 'free',
      trialEndsAt: null,
      currentPeriodEnd: null,
      isAllowed: true,
      daysRemaining: null,
    }
  }

  // A device can briefly have a session without a store id (older sessions, or
  // a recovery still in flight). Resolve it once instead of failing the banner,
  // and let the server fall back to DEFAULT_STORE_ID if it is still missing.
  const storeId = getStoreId() || (await recoverStoreId())

  try {
    const query = storeId ? `?store_id=${encodeURIComponent(storeId)}` : ''
    const res = await fetch(apiUrl(`/api/subscription${query}`), { cache: 'no-store' })
    if (!res.ok) return unverified()

    const data = await res.json()
    if (!data || typeof data !== 'object') return unverified()

    const status = (data.subscription_status || 'trialing') as SubscriptionStatus
    const trialEndsAt = (data.trial_ends_at as string | null) ?? null
    const currentPeriodEnd = (data.current_period_end as string | null) ?? null

    let isAllowed = false
    let daysRemaining: number | null = null

    if (status === 'trialing') {
      daysRemaining = daysUntil(trialEndsAt)
      isAllowed = daysRemaining === null ? true : daysRemaining >= 0
    } else if (status === 'active') {
      daysRemaining = daysUntil(currentPeriodEnd)
      isAllowed = daysRemaining === null ? true : daysRemaining >= 0
    } else {
      isAllowed = false
    }

    return {
      status,
      plan: data.plan || 'free',
      trialEndsAt,
      currentPeriodEnd,
      isAllowed,
      daysRemaining,
    }
  } catch {
    return unverified()
  }
}
