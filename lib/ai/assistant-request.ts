import { processQuestion, resolveWithContext } from './engine'
import { conversationStore } from './conversation'
import { canAccessAI, type AIPermission } from './permissions'
import { checkRateLimit, recordRequest } from './rate-limit'
import { logAudit } from './audit'
import { findHelp } from './help'
import { pullTable } from '@/lib/fresh-data'
import { reportRequest } from '@/lib/reporting/client'
import type { User } from '@/lib/auth'

/** Questions that belong to the verified, server-side sales report. */
const SERVER_SALES = /sale|sold|revenue|staff|cashier|salesperson|sales person|employee|activit|summary|performance|analy[sz]|transaction|receipt|invoice|items? sold|how many items|order value|average order|payment|discount|hourly|peak/i

/** Data a cashier/salesgirl must never receive from the assistant. */
const RESTRICTED_INTENT = /product|inventory|stock|restock|expir|supplier|profit|margin|cost price|customer|gift card|staff|cashier|salesperson|employee|expense|audit|other staff|all staff|everyone|admin/i

/** The person is asking about themselves. */
const OWN_SCOPE = /\b(i|me|my|mine|myself)\b/i

/** The question points at other people or the whole store, not the asker. */
const OTHER_SCOPE = /\b(all|every|everyone|other|others|each|staff|cashier|salesperson|sales person|salesgirl|employee|team|store|shop|branch|who|they|them|their|anyone|someone)\b/i

/**
 * Refresh only the local tables an answer needs. `pullTable` is incremental
 * and throttled, so this is cheap after the first pull on a device.
 */
async function refreshLocalData(question: string) {
  const q = question.toLowerCase()
  const tables = new Set<string>()
  if (/product|stock|inventory|restock|expir|discount|price|supplier|profit|margin|cost|action|attention|priority|overview|health|summary/.test(q)) tables.add('products')
  if (/sale|sold|revenue|profit|staff|cashier|salesperson|employee|performance|action|attention|summary|transaction|payment|hourly|peak|overview|health|customer|gift|store|branch|performing/.test(q)) tables.add('sales')
  if (/customer|gift|buy|spend/.test(q)) tables.add('customers')
  if (/branch|store|location/.test(q)) tables.add('branches')
  if (/staff|cashier|salesperson|employee/.test(q)) tables.add('employees')
  if (tables.size === 0) tables.add('products')
  await Promise.all(Array.from(tables).map((table) => pullTable(table).catch(() => null)))
}

export async function askAssistant(question: string, user: User, permissions: AIPermission[], conversationId?: string) {
  if (!canAccessAI(user.role)) throw new Error('You do not have permission to use Kofi AI.')

  const rate = checkRateLimit()
  if (!rate.allowed) throw new Error(rate.reason || 'Please wait before asking another question.')

  // Feature/help questions read no business data, so every allowed role can
  // ask them without any risk of seeing another person's records.
  const help = findHelp(question)
  if (help) {
    const started = Date.now()
    recordRequest()
    const durationMs = Date.now() - started
    logAudit({
      timestamp: new Date().toISOString(),
      user: user.email,
      role: user.role,
      question,
      toolsUsed: ['pos_help'],
      dateRange: '',
      status: 'success',
      durationMs,
      model: 'help',
    })
    if (conversationId) {
      conversationStore.addMessage({ conversationId, role: 'user', content: question })
      conversationStore.addMessage({ conversationId, role: 'assistant', content: help.answer, model: 'help' })
    }
    return { answer: help.answer, toolResults: [], dateRangeLabel: '', durationMs, model: 'help' }
  }

  const restricted = user.role === 'cashier' || user.role === 'salesgirl'

  // Hard stop: a sales person asking for store-wide data gets a clear refusal
  // instead of a sales summary that could look like an answer. A sales noun
  // alone is not enough: "all staff sales" is still someone else's data.
  const otherPeopleOrStore = OTHER_SCOPE.test(question) && !OWN_SCOPE.test(question)
  if (restricted && (otherPeopleOrStore || RESTRICTED_INTENT.test(question))) {
    const message = `Your role (${user.role}) can only ask about your own sales and transactions. Store-wide products, inventory, profit, customers, staff performance and admin actions are restricted to admins and managers.`
    logAudit({
      timestamp: new Date().toISOString(),
      user: user.email,
      role: user.role,
      question,
      toolsUsed: [],
      dateRange: '',
      status: 'denied',
      durationMs: 0,
      model: 'restricted',
      error: 'Restricted role requested store-wide data',
    })
    return { answer: message, toolResults: [], dateRangeLabel: '', durationMs: 0, model: 'restricted' }
  }

  const previous = conversationId ? conversationStore.getMessages(conversationId).slice(-1)[0] : null
  // Only inherit the previous sales period when the question is clearly about
  // the same subject. "Which products were updated recently?" starts with
  // "which" but is a new product question, not a sales follow-up.
  const SUBJECT_CHANGE = /product|stock|inventory|restock|expir|customer|gift card|supplier|expense|profit|margin|action|attention|health|overview/i
  const followUp =
    previous?.model === 'verified sales analytics' &&
    /^(who|which|what about|how about|and|by |compare|breakdown)/i.test(question) &&
    !SUBJECT_CHANGE.test(question)
  // Cashiers and salesgirls always go through the server, which scopes every
  // query to their own recorded sales. Local data is never used for them.
  const needsServer = restricted || followUp || SERVER_SALES.test(question)
  if (!needsServer) {
    // Product, inventory, customer and staff questions are answered from the
    // synced local copy. Refresh only the tables this question needs, so the
    // first answer is not delayed by pulling every table.
    await refreshLocalData(question)
    return { ...processQuestion(question, user, permissions, conversationId), model: 'local' }
  }

  const started = Date.now()
  const resolved = resolveWithContext(question, conversationId)
  const result = await reportRequest('/api/reports/insights', { method: 'POST', body: JSON.stringify({ question: resolved }) })
  recordRequest()
  logAudit({ timestamp: new Date().toISOString(), user: user.email, role: user.role, question, toolsUsed: ['verified_sales_report'], dateRange: result.range, status: 'success', durationMs: Date.now() - started, model: 'verified sales analytics' })
  if (conversationId) {
    conversationStore.addMessage({ conversationId, role: 'user', content: question })
    conversationStore.addMessage({ conversationId, role: 'assistant', content: result.answer, dateRangeLabel: result.range, model: 'verified sales analytics' })
  }
  return { answer: result.answer as string, toolResults: [], dateRangeLabel: result.range as string, durationMs: Date.now() - started, model: 'verified sales analytics' }
}
