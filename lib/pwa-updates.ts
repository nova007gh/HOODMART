/** Check installed apps for fresh code without interrupting an in-progress sale. */
import { BASE_PATH } from './base-path'

/**
 * Must match CACHE_NAME in public/sw.js.
 * Older service workers cached /pos/api/* responses (because they only skipped
 * paths starting with /api/, not /pos/api/), which froze devices on an old
 * product snapshot. Bumping this name makes the new worker delete that cache.
 */
export const APP_CACHE_NAME = 'hoodmart-v2.5.0'
export const APP_VERSION = '2.5.0'
const VERSION_KEY = 'hoodmart_app_version'

/**
 * One-time self-heal for devices still controlled by the old worker.
 *
 * Deleting the caches is not enough on its own — the old worker would simply
 * re-cache the next response. So we also unregister the old worker and let the
 * page reload once; the reload is served from the network and the fixed worker
 * is registered again by watchAppUpdates().
 */
export async function repairStaleCaches(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  if (!('caches' in window) || !navigator.onLine) return false
  try {
    const keys = await caches.keys()
    const staleCaches = keys.filter((k) => k.startsWith('hoodmart-') && k !== APP_CACHE_NAME)
    const regs = 'serviceWorker' in navigator
      ? await navigator.serviceWorker.getRegistrations()
      : []
    const installedVersion = localStorage.getItem(VERSION_KEY)

    // Repair when an old cache exists, or when a worker is installed by an
    // older app build (covers devices whose cache was evicted).
    const needsRepair = staleCaches.length > 0 || (regs.length > 0 && installedVersion !== APP_VERSION)
    if (!needsRepair) {
      if (installedVersion !== APP_VERSION) localStorage.setItem(VERSION_KEY, APP_VERSION)
      return false
    }

    await Promise.all(staleCaches.map((k) => caches.delete(k)))
    await Promise.all(regs.map((r) => r.unregister()))
    try {
      localStorage.setItem(VERSION_KEY, APP_VERSION)
    } catch {
      // If we cannot record the repair, do not reload — otherwise the device
      // would repair on every page load.
      return false
    }
    return true
  } catch (error) {
    console.warn('Cache repair skipped:', error)
    return false
  }
}

/** Remove every cached response + worker, then reload. Used by Settings → Repair. */
export async function clearAppCacheAndReload(): Promise<void> {
  if (typeof window === 'undefined') return
  try {
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => k.startsWith('hoodmart-')).map((k) => caches.delete(k)))
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map((r) => r.unregister()))
    }
  } catch (error) {
    console.warn('Cache clear failed:', error)
  }
  window.location.reload()
}

export function watchAppUpdates(onUpdate: () => void): () => void {
  if (!('serviceWorker' in navigator)) return () => {}

  const workers = navigator.serviceWorker
  let controlled = Boolean(workers.controller)
  let registration: ServiceWorkerRegistration | undefined
  let stopped = false
  let pending = false
  let lastChecked = Date.now()
  let notified = false

  const controllerChanged = () => {
    if (!workers.controller) return
    if (controlled && !notified) {
      notified = true
      onUpdate()
    }
    controlled = true
  }
  const check = () => {
    if (!registration || stopped || pending || !navigator.onLine || document.visibilityState !== 'visible') return
    if (Date.now() - lastChecked < 60_000) return
    lastChecked = Date.now()
    pending = true
    registration.update().catch((error) => {
      console.warn('App update check failed:', error)
    }).finally(() => { pending = false })
  }

  workers.addEventListener('controllerchange', controllerChanged)
  workers.register(`${BASE_PATH}/sw.js`, { updateViaCache: 'none' }).then((next) => {
    if (!stopped) registration = next
  }).catch((error) => {
    console.warn('Service worker registration failed:', error)
  })
  const interval = window.setInterval(check, 5 * 60 * 1000)
  window.addEventListener('focus', check)
  window.addEventListener('online', check)
  document.addEventListener('visibilitychange', check)

  return () => {
    stopped = true
    window.clearInterval(interval)
    workers.removeEventListener('controllerchange', controllerChanged)
    window.removeEventListener('focus', check)
    window.removeEventListener('online', check)
    document.removeEventListener('visibilitychange', check)
  }
}
