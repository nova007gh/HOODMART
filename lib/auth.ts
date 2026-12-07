import { supabase, isSupabaseConfigured } from '@/lib/supabase/client'
import { apiUrl } from '@/lib/base-path'

export interface User {
  email: string
  name: string
  role: string
  permissions?: string[]
  storeId?: string
  avatar?: string
  phone?: string
}

export interface Session {
  user: User
  loggedInAt: number
  storeId?: string
  /** The store/business name — distinct from the signed-in person's name. */
  storeName?: string
}

type StoredUser = { password: string; name: string; role: string; permissions?: string[], storeId?: string }

const SESSION_KEY = 'hoodmart_session'
const USERS_KEY = 'hoodmart_users'

/**
 * A login email must have a dot in the domain. This catches the common typo
 * "name@gmail" (missing .com), which created accounts nobody could sign in to.
 */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
}

/** Attach the signed-in user's token so employee routes can verify admin rights. */
async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  try {
    const { data } = (await supabase?.auth.getSession()) || { data: { session: null } }
    const token = data.session?.access_token
    if (token) headers.Authorization = `Bearer ${token}`
  } catch {}
  return headers
}

function getUsers(): Record<string, StoredUser> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(USERS_KEY)
    if (!raw) return {}
    const users = JSON.parse(raw) as Record<string, StoredUser>
    return users
  } catch {
    return {}
  }
}

function saveUsers(users: Record<string, StoredUser>): boolean {
  if (typeof window === 'undefined') return false
  try {
    const json = JSON.stringify(users)
    localStorage.setItem(USERS_KEY, json)
    // Verify the write actually persisted
    const verify = localStorage.getItem(USERS_KEY)
    if (verify !== json) {
      console.error('User save verification failed: data mismatch')
      return false
    }
    return true
  } catch (err) {
    console.error('Failed to save users to localStorage:', err)
    return false
  }
}

export async function register(email: string, password: string, name: string, role: string = 'admin', permissions: string[] = []): Promise<{ ok: boolean; error?: string }> {
  const normalized = email.trim().toLowerCase()
  if (!normalized || !password) return { ok: false, error: 'Email and password are required' }

  // If Supabase is configured, use Supabase Auth (creates store via DB trigger)
  if (isSupabaseConfigured() && supabase) {
    try {
      const { data, error } = await supabase.auth.signUp({
        email: normalized,
        password,
        options: { data: { store_name: name || normalized } }
      })
      if (error) return { ok: false, error: error.message || JSON.stringify(error) || 'Sign up failed' }
      if (!data.user) return { ok: false, error: 'Registration failed - no user returned' }

      // If email confirmation is required, data.session will be null
      // but data.user still exists. We proceed either way.
      // The store trigger should have already created the store.

      // Wait briefly for the trigger to complete
      await new Promise((r) => setTimeout(r, 500))

      // Fetch the store_id and store name from store_members + stores
      let storeId: string | undefined
      let storeName: string | undefined
      try {
        const { data: memberData, error: memberError } = await supabase
          .from('store_members')
          .select('store_id, stores(name)')
          .eq('user_id', data.user.id)
          .single()
        if (memberError) {
          console.warn('store_members query error:', memberError)
        }
        storeId = memberData?.store_id
        storeName = (memberData as any)?.stores?.name
      } catch (e) {
        console.warn('Could not fetch store_id:', e)
      }

      // Update the store name if the trigger used the email as fallback
      if (storeId && storeName && storeName !== name) {
        try {
          await supabase.from('stores').update({ name }).eq('id', storeId)
          storeName = name
        } catch (e) {
          console.warn('Could not update store name:', e)
        }
      }

      const displayName = storeName || name
      const session: Session = {
        user: { email: normalized, name: displayName, role, permissions, storeId },
        loggedInAt: Date.now(),
        storeId,
        storeName: displayName,
      }
      try {
        if (typeof window !== 'undefined') localStorage.setItem(SESSION_KEY, JSON.stringify(session))
      } catch {}
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err.message || 'Registration failed' }
    }
  }

  // Fallback: localStorage auth
  const users = getUsers()
  if (users[normalized]) return { ok: false, error: 'An account with this email already exists' }
  users[normalized] = { password, name, role, permissions }
  const saved = saveUsers(users)
  if (!saved) return { ok: false, error: 'Failed to save user data' }
  const session: Session = { user: { email: normalized, name, role, permissions }, loggedInAt: Date.now() }
  try {
    if (typeof window !== 'undefined') localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {}
  return { ok: true }
}

export async function createUser(email: string, password: string, name: string, role: string = 'cashier', permissions: string[] = []): Promise<{ ok: boolean; error?: string }> {
  const normalized = email.trim().toLowerCase()
  if (!normalized || !password) return { ok: false, error: 'Email and password are required' }
  if (!isValidEmail(normalized)) return { ok: false, error: 'Enter a full email address, e.g. name@gmail.com' }

  // If Supabase is configured, create auth user via API route
  if (isSupabaseConfigured()) {
    try {
      const session = getSession()
      const storeId = session?.storeId || session?.user?.storeId
      if (!storeId) {
        console.error('createUser: No storeId in session')
        return { ok: false, error: 'Your session has no store. Sign in again and retry.' }
      }
      const res = await fetch(apiUrl('/api/create-employee'), {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ email: normalized, password, name, role, permissions, storeId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) {
        console.error('createUser API error:', data.error)
        return { ok: false, error: data.error || 'Failed to create the employee account. Please try again.' }
      }
      return { ok: true }
    } catch (err: any) {
      console.error('createUser: fetch failed:', err)
      return { ok: false, error: err?.message || 'Could not reach the server. Check your connection and retry.' }
    }
  }

  // Fallback: localStorage auth
  const users = getUsers()
  if (users[normalized]) return { ok: false, error: 'An account with this email already exists' }
  users[normalized] = { password, name, role, permissions }
  const saved = saveUsers(users)
  if (!saved) {
    console.error('createUser: saveUsers failed for', normalized)
    return { ok: false, error: 'Could not save the account on this device' }
  }
  return { ok: true }
}

export async function updateUser(
  email: string,
  updates: Partial<StoredUser> & { newEmail?: string },
): Promise<{ ok: boolean; error?: string }> {
  const normalized = email.trim().toLowerCase()
  const newEmail = updates.newEmail?.trim().toLowerCase()
  if (newEmail && !isValidEmail(newEmail)) {
    return { ok: false, error: 'Enter a full email address, e.g. name@gmail.com' }
  }

  // Supabase Auth owns the login password/email. localStorage edits alone never
  // changed the real password, so admins thought a reset worked when it did not.
  if (isSupabaseConfigured()) {
    try {
      const session = getSession()
      const storeId = session?.storeId || session?.user?.storeId
      const res = await fetch(apiUrl('/api/update-employee'), {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ email: normalized, ...updates, newEmail, storeId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) {
        return { ok: false, error: data.error || 'Could not update the employee account.' }
      }
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Could not reach the server. Check your connection and retry.' }
    }
  }

  const users = getUsers()
  if (!users[normalized]) return { ok: false, error: 'Account not found on this device' }
  const next = { ...users[normalized], ...updates } as StoredUser
  if (updates.password) next.password = updates.password
  if (newEmail && newEmail !== normalized) {
    delete users[normalized]
    users[newEmail] = next
  } else {
    users[normalized] = next
  }
  if (!saveUsers(users)) return { ok: false, error: 'Could not save the account on this device' }
  return { ok: true }
}

export async function deleteUser(email: string): Promise<{ ok: boolean; error?: string }> {
  const normalized = email.trim().toLowerCase()

  if (isSupabaseConfigured()) {
    try {
      const session = getSession()
      const storeId = session?.storeId || session?.user?.storeId
      const res = await fetch(apiUrl('/api/delete-employee'), {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ email: normalized, storeId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) {
        return { ok: false, error: data.error || 'Could not remove the employee login.' }
      }
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Could not reach the server. Check your connection and retry.' }
    }
  }

  const users = getUsers()
  delete users[normalized]
  saveUsers(users)
  return { ok: true }
}

let lastLoginError: string | null = null

/** Human-readable reason for the most recent failed login attempt. */
export function getLastLoginError(): string | null {
  return lastLoginError
}

export async function login(email: string, password: string): Promise<Session | null> {
  const normalized = email.trim().toLowerCase()
  lastLoginError = null

  // Do not block unusual legacy addresses outright; the auth server decides.
  // But an address like "name@gmail" is a common typo, so explain it clearly
  // if the credentials are rejected instead of a bare "invalid password".
  const emailLooksIncomplete = !isValidEmail(normalized)

  // If Supabase is configured, use Supabase Auth
  if (isSupabaseConfigured() && supabase) {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalized,
        password,
      })
      if (error || !data.user) {
        lastLoginError = emailLooksIncomplete
          ? 'That email looks incomplete (missing .com?). Use the exact login email your admin gave you.'
          : error?.message || 'Invalid email or password.'
        return null
      }

      // A person can belong to more than one store. Never use .single() here:
      // it errors on multiple rows and used to fall back to full admin access.
      let storeId: string | undefined
      let storeName: string | undefined
      let role: string | undefined
      let permissions: string[] = []
      let previousStoreId: string | undefined
      try {
        const raw = typeof window !== 'undefined' ? localStorage.getItem(SESSION_KEY) : null
        if (raw) {
          const previous = JSON.parse(raw) as Session
          if (previous?.user?.email?.toLowerCase() === normalized) previousStoreId = previous.storeId
        }
      } catch {}
      try {
        const { data: memberRows } = await supabase
          .from('store_members')
          .select('store_id, role, permissions, stores(name)')
          .eq('user_id', data.user.id)
          .limit(20)
        const rows = memberRows || []
        const memberData =
          rows.find((row: any) => previousStoreId && row.store_id === previousStoreId) ||
          rows[0]
        if (memberData) {
          storeId = memberData.store_id
          storeName = (memberData as any)?.stores?.name
          role = memberData.role || undefined
          const perms = memberData.permissions
          if (Array.isArray(perms)) {
            permissions = perms
          } else if (typeof perms === 'string') {
            try { permissions = JSON.parse(perms) } catch {}
          }
        }
      } catch {}

      // Fetch this person's own profile (name / avatar / phone) from employees
      let personName: string | undefined
      let avatar: string | undefined
      let phone: string | undefined
      let employeeRole: string | undefined
      let deactivated = false
      try {
        let empQuery = supabase
          .from('employees')
          .select('name, avatar, phone, role, deleted')
          .eq('email', normalized)
          .limit(1)
        if (storeId) empQuery = empQuery.eq('store_id', storeId)
        const { data: empRows } = await empQuery
        const emp = empRows?.[0] as any
        if (emp) {
          personName = emp.name || undefined
          avatar = emp.avatar || undefined
          phone = emp.phone || undefined
          employeeRole = emp.role || undefined
          deactivated = emp.deleted === true
        }
      } catch {}

      // A deactivated employee must not be able to keep using the POS.
      if (deactivated) {
        try { await supabase.auth.signOut() } catch {}
        lastLoginError = 'This account has been deactivated. Ask your store admin to activate it.'
        return null
      }

      // Only the real store owner may sign in without a store membership.
      if (!storeId) {
        try {
          const { data: owned } = await supabase
            .from('stores')
            .select('id')
            .eq('owner_email', normalized)
            .limit(1)
          if (owned && owned.length) {
            role = 'admin'
            storeId = owned[0].id
          }
        } catch {}
      }
      if (!role && employeeRole) role = employeeRole
      if (!role && storeId) role = 'cashier'
      if (!role || !storeId) {
        try { await supabase.auth.signOut() } catch {}
        lastLoginError = 'This login is not linked to a store. Ask your store admin to add you.'
        return null
      }

      // Fall back to permissions implied by the role when none are stored
      if (!permissions.length) permissions = defaultPermissionsForRole(role)

      const name =
        personName ||
        data.user.user_metadata?.name ||
        storeName ||
        data.user.user_metadata?.store_name ||
        data.user.email?.split('@')[0] ||
        'Store Owner'

      const session: Session = {
        user: { email: normalized, name, role, permissions, storeId, avatar, phone },
        loggedInAt: Date.now(),
        storeId,
        storeName: storeName || data.user.user_metadata?.store_name || 'EMDPOS',
      }
      try {
        if (typeof window !== 'undefined') localStorage.setItem(SESSION_KEY, JSON.stringify(session))
      } catch {}
      return session
    } catch (e: any) {
      // A 400/500 from the server (e.g. a carrier proxy or a deploy) must not
      // be reported as "wrong password" — that made the app look broken.
      lastLoginError = e?.message || 'Could not reach the server. Check your connection and try again.'
      return null
    }
  }

  // Fallback: localStorage auth
  const users = getUsers()
  const account = users[normalized]
  if (account && account.password === password) {
    const session: Session = {
      user: { email: normalized, name: account.name, role: account.role, permissions: account.permissions || [], storeId: account.storeId },
      loggedInAt: Date.now(),
      storeId: account.storeId,
    }
    try {
      if (typeof window !== 'undefined') localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    } catch {}
    return session
  }
  lastLoginError = 'Invalid email or password.'
  return null
}

export async function logout(): Promise<void> {
  if (isSupabaseConfigured() && supabase) {
    try { await supabase.auth.signOut() } catch {}
  }
  try {
    if (typeof window !== 'undefined') localStorage.removeItem(SESSION_KEY)
  } catch {}
}

export function getSession(): Session | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    return JSON.parse(raw) as Session
  } catch {
    return null
  }
}

export function isAuthenticated(): boolean {
  return typeof window !== 'undefined' && !!getSession()
}

/** Merge fields into the current session's user and persist it. */
export function updateSessionUser(updates: Partial<User>): Session | null {
  const session = getSession()
  if (!session) return null
  session.user = { ...session.user, ...updates }
  try {
    if (typeof window !== 'undefined') localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {}
  return session
}

export function isAdmin(user: User | null): boolean {
  return user?.role === 'admin'
}

export function hasPermission(user: User | null, permission: string): boolean {
  if (!user) return false
  if (user.role === 'admin') return true
  if (user.permissions?.includes('*')) return true
  return user.permissions?.includes(permission) ?? false
}

// ---------------------------------------------------------------------------
// Permission catalogue
// ---------------------------------------------------------------------------

export const PERMISSIONS = {
  PROCESS_SALES: 'process_sales',
  MANAGE_CUSTOMERS: 'manage_customers',
  MANAGE_EXPENSES: 'manage_expenses',
  MANAGE_PRODUCTS: 'manage_products',
  MANAGE_INVENTORY: 'manage_inventory',
  MANAGE_EMPLOYEES: 'manage_employees',
  MANAGE_BRANCHES: 'manage_branches',
  MANAGE_DISCOUNTS: 'manage_discounts',
  MANAGE_SUPPLIERS: 'manage_suppliers',
  MANAGE_GIFT_CARDS: 'manage_gift_cards',
  MANAGE_QUOTATIONS: 'manage_quotations',
  PROCESS_RETURNS: 'process_returns',
  VIEW_SALES_HISTORY: 'view_sales_history',
  VIEW_REPORTS: 'view_reports',
  MANAGE_BILLING: 'manage_billing',
  MANAGE_STORE_SETTINGS: 'manage_store_settings',
} as const

export const ALL_PERMISSIONS: string[] = Object.values(PERMISSIONS)

/** Permissions a sales person (cashier / salesgirl) gets by default:
 *  sell products, add customers, record expenses. Nothing else. */
export const SALES_PERSON_PERMISSIONS: string[] = [
  PERMISSIONS.PROCESS_SALES,
  PERMISSIONS.MANAGE_CUSTOMERS,
  PERMISSIONS.MANAGE_EXPENSES,
]

export const ROLE_DEFAULT_PERMISSIONS: Record<string, string[]> = {
  admin: ['*'],
  manager: [
    PERMISSIONS.PROCESS_SALES,
    PERMISSIONS.MANAGE_CUSTOMERS,
    PERMISSIONS.MANAGE_EXPENSES,
    PERMISSIONS.MANAGE_PRODUCTS,
    PERMISSIONS.MANAGE_INVENTORY,
    PERMISSIONS.MANAGE_SUPPLIERS,
    PERMISSIONS.PROCESS_RETURNS,
    PERMISSIONS.VIEW_SALES_HISTORY,
    PERMISSIONS.VIEW_REPORTS,
  ],
  cashier: SALES_PERSON_PERMISSIONS,
  salesgirl: SALES_PERSON_PERMISSIONS,
  inventory: [PERMISSIONS.MANAGE_INVENTORY, PERMISSIONS.MANAGE_PRODUCTS],
}

export function defaultPermissionsForRole(role: string): string[] {
  return ROLE_DEFAULT_PERMISSIONS[role] ?? SALES_PERSON_PERMISSIONS
}

export const PERMISSION_LABELS: Record<string, string> = {
  [PERMISSIONS.PROCESS_SALES]: 'Sell products (POS)',
  [PERMISSIONS.MANAGE_CUSTOMERS]: 'Add customers',
  [PERMISSIONS.MANAGE_EXPENSES]: 'Record expenses',
  [PERMISSIONS.MANAGE_PRODUCTS]: 'Manage products',
  [PERMISSIONS.MANAGE_INVENTORY]: 'Manage inventory',
  [PERMISSIONS.MANAGE_EMPLOYEES]: 'Manage employees',
  [PERMISSIONS.MANAGE_BRANCHES]: 'Manage branches',
  [PERMISSIONS.MANAGE_DISCOUNTS]: 'Manage discounts',
  [PERMISSIONS.MANAGE_SUPPLIERS]: 'Manage suppliers',
  [PERMISSIONS.MANAGE_GIFT_CARDS]: 'Manage gift cards',
  [PERMISSIONS.MANAGE_QUOTATIONS]: 'Manage quotations',
  [PERMISSIONS.PROCESS_RETURNS]: 'Process returns',
  [PERMISSIONS.VIEW_SALES_HISTORY]: 'View sales history',
  [PERMISSIONS.VIEW_REPORTS]: 'View reports',
  [PERMISSIONS.MANAGE_BILLING]: 'Manage billing',
  [PERMISSIONS.MANAGE_STORE_SETTINGS]: 'Change store settings',
}

export function listUsers(): { email: string; name: string; role: string }[] {
  const users = getUsers()
  return Object.entries(users).map(([email, u]) => ({ email, name: u.name, role: u.role }))
}

export function getStoreId(): string | undefined {
  const session = getSession()
  return session?.storeId || session?.user?.storeId
}

export function setStoreId(storeId: string): void {
  const session = getSession()
  if (session) {
    session.storeId = storeId
    session.user.storeId = storeId
    try {
      if (typeof window !== 'undefined') localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    } catch {}
  }
}

/**
 * Repair a session that has a store name but a missing/stale store_id. Older
 * sessions can lack storeId, which makes sync fall back to a stale default
 * store and show 0 products. Resolve the correct store from the signed-in
 * email and persist it. Returns the store id (or undefined if unrecoverable).
 */
// Cache the resolved store id per email for the lifetime of the page so we
// only hit the resolve endpoint once even though sync runs every 15s.
const resolvedStoreCache: Record<string, { storeId: string; storeName?: string }> = {}

export async function recoverStoreId(): Promise<string | undefined> {
  const session = getSession()
  if (!session) return undefined

  const current = session.storeId || session.user?.storeId
  const email = session.user?.email
  if (!email || !isSupabaseConfigured()) return current

  let resolved = resolvedStoreCache[email]
  if (!resolved) {
    try {
      const res = await fetch(apiUrl(`/api/store/resolve?email=${encodeURIComponent(email)}`))
      if (res.ok) {
        const data = await res.json()
        if (data?.storeId) {
          resolved = { storeId: data.storeId, storeName: data.storeName }
          resolvedStoreCache[email] = resolved
        }
      }
    } catch {}
  }

  // Always correct a stale/wrong store id — not just when it is missing.
  // A device can hold an old store id with the right store name, which would
  // otherwise make every sync query the wrong store and show 0 products.
  if (resolved?.storeId && resolved.storeId !== current) {
    setStoreId(resolved.storeId)
    const s = getSession()
    if (s) {
      if (resolved.storeName) {
        s.storeName = resolved.storeName
        s.user.storeId = resolved.storeId
      }
      try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)) } catch {}
    }
    return resolved.storeId
  }

  return resolved?.storeId || current
}
