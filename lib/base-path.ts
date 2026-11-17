/**
 * App is deployed under a URL subfolder (e.g. www.emdulab.com/pos) via
 * next.config.js `basePath`. Next prefixes <Link>/router automatically,
 * but raw fetch()/service-worker paths must be prefixed manually.
 */
export const BASE_PATH: string = process.env.NEXT_PUBLIC_BASE_PATH || ''

export function apiUrl(path: string): string {
  return `${BASE_PATH}${path}`
}
