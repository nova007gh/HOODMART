'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { getSubscriptionInfo } from '@/lib/subscription'
import { getSubscriptionNotice, SubscriptionNotice } from '@/lib/subscription-status'
import { AlertTriangle, Clock, Info, ArrowUpRight } from 'lucide-react'

const TONES = {
  info: {
    wrap: 'border-sky-500/30 bg-sky-950/30 text-sky-200',
    icon: <Info className="h-4 w-4 shrink-0" />,
  },
  warning: {
    wrap: 'border-yellow-500/30 bg-yellow-950/30 text-yellow-200',
    icon: <Clock className="h-4 w-4 shrink-0" />,
  },
  danger: {
    wrap: 'border-red-500/30 bg-red-950/30 text-red-200',
    icon: <AlertTriangle className="h-4 w-4 shrink-0" />,
  },
} as const

/**
 * The subscription notice used to sit as a banner across the top of every
 * screen. It now lives inside Settings → Billing (and the Billing page keeps
 * the same message in its status card), so the workspace stays clean.
 */
export function BillingNotice({ showAction = true }: { showAction?: boolean }) {
  const [notice, setNotice] = useState<SubscriptionNotice | null>(null)

  useEffect(() => {
    let active = true
    getSubscriptionInfo()
      .then((info) => {
        if (active) setNotice(getSubscriptionNotice(info))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  if (!notice) return null
  const tone = TONES[notice.tone] || TONES.info

  return (
    <div className={`flex flex-col gap-2 rounded-lg border px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between ${tone.wrap}`}>
      <p className="flex items-start gap-2">
        {tone.icon}
        <span>{notice.message}</span>
      </p>
      {showAction && (
        <Link
          href="/billing"
          className="inline-flex shrink-0 items-center gap-1 font-semibold text-white underline-offset-2 hover:underline"
        >
          {notice.action} <ArrowUpRight className="h-3 w-3" />
        </Link>
      )}
    </div>
  )
}
