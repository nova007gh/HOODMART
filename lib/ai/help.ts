/**
 * Deterministic "how do I use HOODMART" knowledge base.
 *
 * This answers product/feature questions without reading any business data, so
 * it is safe for every role (admin, manager, cashier, salesgirl, inventory).
 * Answers describe what the POS does; Kofi never performs the action.
 */

export interface HelpTopic {
  id: string
  keywords: string[]
  answer: string
}

const HOW_TO = /(^|\b)(how (do|can|should|would) i|how to|where (do|can|should) i|what is|what are|explain|help|guide|tutorial|walk me|show me how|can i|is there a way|tell me about)\b/i

/** Phrasings that are unambiguously asking for instructions, not a data value. */
const STRONG_HOW_TO = /(^|\b)(how (do|can|should|would) i|how to|where (do|can|should) i|explain|walk me|show me how|tutorial|guide|help me)\b/i

/** Phrasings that ask for a recorded number, so a how-to answer would be wrong. */
const DATA_INTENT = /(how much|how many|total|value|today|yesterday|this week|this month|last week|last month|this year|last year|\bmy\b|\bour\b|revenue|profit|sales|transactions|sold|low stock|out of stock|expiring|top customer|best selling)/i

const TOPICS: HelpTopic[] = [
  {
    id: 'capabilities',
    keywords: [
      'what can you do', 'what can kofi', 'who are you', 'what do you do',
      'your features', 'capabilities', 'what can i ask', 'sample questions',
      'example questions', 'what should i ask',
    ],
    answer: `**What Kofi AI can do**

Kofi AI is the read-only business assistant inside HOODMART. It can:
- Answer questions about recorded sales, transactions, revenue, discounts and payment methods.
- Show staff/salesperson performance and recorded inventory activity (admin/manager only).
- Report on products, stock levels, expiry, restock needs and recent product changes.
- Show customer rankings and gift-card candidates (admin/manager only).
- Suggest discounts, restock quantities and business actions.
- Explain how any HOODMART screen or feature works.

It **cannot** create sales, change prices or stock, delete records, issue refunds or send money. It never asks for your password.

**Try asking:** "How many transactions today?", "Analyze all sales and salesperson activities", "Which products should I restock?", "What actions should I take today?", "How do I process a return?"

**Privacy:** cashiers/salesgirls only get their own sales; admin and manager see store-wide data. Customer phone numbers and emails are never included.`,
  },
  {
    id: 'process_sale',
    keywords: [
      'process a sale', 'make a sale', 'new sale', 'record a sale', 'checkout',
      'complete sale', 'sell an item', 'sell something', 'pos screen', 'point of sale',
    ],
    answer: `**How to process a sale**

1. Open **Point of Sale** from the sidebar (or tap **New Sale** on the dashboard).
2. Scan a barcode or search for the product, then tap it to add it to the cart.
3. Adjust quantity with +/− if the customer buys more than one.
4. Optional: choose a customer, apply a discount, or add a note.
5. Choose the payment method (cash, card or mobile money).
6. Tap **Complete Sale** / **Charge**. The receipt opens and stock is reduced.

**Tips**
- Sales work offline; they sync automatically when the connection returns.
- To put a sale aside, use **Suspend** and resume it later from the POS screen.
- Every sale records who processed it, which is what staff reports use.

**Related:** returns/refunds, discounts, offline & sync.`,
  },
  {
    id: 'payments',
    keywords: [
      'payment method', 'mobile money', 'cash payment', 'card payment',
      'how do i take payment', 'accept payment', 'momo', 'split payment',
    ],
    answer: `**How payments are recorded**

When completing a sale, choose the payment method:
- **Cash** — enter the amount received; the app shows change due.
- **Card** — record the card payment; the terminal handles the actual charge.
- **Mobile money** — record the MoMo payment reference if you collect one.

The method is saved on the sale and appears in payment-method reports. Kofi can break down sales by payment method for any period (e.g. "payment methods this week").

**Note:** Kofi AI never moves money and never sees card numbers.`,
  },
  {
    id: 'discounts',
    keywords: [
      'apply discount', 'add discount', 'give discount', 'discount a sale',
      'discount code', 'promo code', 'reduce the price',
    ],
    answer: `**How to apply a discount**

1. Add the items to the cart in **Point of Sale**.
2. Open the discount field on the sale (percentage or fixed amount).
3. Enter the value and confirm. The new total updates immediately.
4. Complete the sale as normal.

You can also manage reusable discounts under **Discounts** in the sidebar. Discounts are recorded on the sale and included in reports. Kofi can suggest which products to discount, but it never changes prices itself.`,
  },
  {
    id: 'suspend',
    keywords: ['suspend sale', 'hold sale', 'park sale', 'resume sale', 'saved sale'],
    answer: `**How to suspend and resume a sale**

- In **Point of Sale**, tap **Suspend** to park the current cart (for example when a customer goes to fetch more money).
- The cart is saved on the device. Tap **Resume** / the suspended-sales list to bring it back.
- Complete or cancel it when the customer returns.

Suspended sales are not counted as completed transactions until you finish them.`,
  },
  {
    id: 'barcode',
    keywords: ['barcode', 'scan', 'scanner', 'scanning', 'barcode not working'],
    answer: `**Barcodes and scanning**

- In **Point of Sale**, focus the search box and scan with a USB/Bluetooth scanner — it types the barcode and adds the matching product.
- No scanner? Type the barcode or product name and pick the item.
- If a barcode is missing, open **Products → Edit** and add it.
- Duplicate barcodes cause the wrong item to be added; keep each barcode unique.`,
  },
  {
    id: 'offline',
    keywords: [
      'offline', 'no internet', 'without internet', 'sync', 'not syncing',
      'sync issue', 'pending sync', 'connection', 'data not showing',
    ],
    answer: `**Offline mode and syncing**

HOODMART keeps working without internet:
- Sales and edits are saved on the device and queued.
- When the connection returns, queued changes push automatically.
- The dashboard shows **Online/Offline** and the last sync time.

**If data looks missing**
1. Check the Online/Offline badge.
2. Tap **Refresh** on the dashboard to pull the latest records.
3. Wait a minute — other devices sync on a timer.
4. Still stuck? Sign out and back in, then refresh.

Kofi's sales answers read synced server records; unsynced device sales are excluded until they push.`,
  },
  {
    id: 'returns',
    keywords: [
      'return', 'refund', 'exchange', 'void sale', 'cancel sale',
      'customer wants to return', 'money back',
    ],
    answer: `**How to process a return or refund**

1. Open **Returns** from the sidebar.
2. Find the original sale (search by receipt/invoice number or customer).
3. Select the item(s) and quantity being returned.
4. Choose **Refund** (money back) or **Exchange** (swap for another item).
5. Confirm. Stock is added back and the return is recorded.

**Notes**
- Returns appear in reports separately from new sales.
- Only return what was actually sold on that receipt.
- Kofi can show return/unusual-activity trends, but it cannot approve a refund.`,
  },
  {
    id: 'products_add',
    keywords: [
      'add product', 'new product', 'create product', 'upload product',
      'add item', 'product image', 'import products',
    ],
    answer: `**How to add a product**

1. Open **Products → Add Product**.
2. Enter the name, price, barcode (optional), category, stock and minimum stock.
3. Add cost price if you want accurate profit reports.
4. Add an expiry date for perishables.
5. Save. The product is immediately available in Point of Sale.

Products sync to every device automatically. Bulk upload is available from **Products → Import** (CSV) if you have many items.

**Tip:** fill in cost price — without it, profit and margin are understated.`,
  },
  {
    id: 'products_edit',
    keywords: [
      'edit product', 'update price', 'change price', 'delete product',
      'update product', 'product details',
    ],
    answer: `**How to edit or delete a product**

1. Open **Products** and search for the item.
2. Tap **Edit** to change name, price, cost, stock, category, barcode or expiry.
3. Save. The change syncs to all devices.
4. **Delete** removes it from the catalogue; past sales keep their history.

To change stock only, use **Inventory → Restock** (increase) or a stock adjustment (decrease).`,
  },
  {
    id: 'inventory',
    keywords: [
      'inventory', 'stock adjustment', 'adjust stock', 'stock count',
      'low stock', 'out of stock', 'expiry', 'expired', 'expiring',
    ],
    answer: `**Inventory, stock and expiry**

- **Inventory** shows total items, stock value, low stock and expiring products.
- **Restock** adds received quantity to a product.
- Use a **stock adjustment** to correct counts (damage, theft, counting errors).
- Set a **minimum stock** per product; the dashboard flags anything below it.
- Add **expiry dates**; products expiring within 7 days are flagged.

Ask Kofi: "Which products should I restock?", "What is expiring soon?", "What is my inventory value?"`,
  },
  {
    id: 'restock',
    keywords: ['restock', 'reorder', 'purchase order', 'replenish', 'order stock'],
    answer: `**How to restock**

1. Ask Kofi "Which products should I restock?" for a calculated list (based on 30-day sales velocity and minimum stock).
2. Open **Inventory → Restock** for each item.
3. Enter the quantity received and save — stock increases immediately.
4. Record the supplier/purchase if you track supplier balances.

Kofi suggests quantities but never places orders or changes stock itself.`,
  },
  {
    id: 'customers',
    keywords: [
      'add customer', 'customer profile', 'customer history', 'find customer',
      'customer details', 'customer list',
    ],
    answer: `**Customers**

- Add a customer from **Customers → Add** (name, phone, email optional).
- Attach a customer to a sale in Point of Sale to build purchase history.
- **Customers** shows spend, visits and last purchase.
- Kofi can rank top customers and identify gift-card candidates (admin/manager only).

**Privacy:** customer phone numbers and emails are not included in Kofi answers, even for admins. Customer records are never shown to cashiers through the assistant.`,
  },
  {
    id: 'gift_cards',
    keywords: ['gift card', 'issue gift card', 'redeem gift card', 'voucher'],
    answer: `**Gift cards**

1. Open **Gift Cards → New**.
2. Choose the value, customer (optional) and expiry.
3. Save — the card code can be redeemed at Point of Sale.
4. To redeem, select **Gift Card** as the payment method and enter the code.

Kofi can suggest customers who qualify for a gift card, but it never creates or redeems one automatically.`,
  },
  {
    id: 'suppliers',
    keywords: ['supplier', 'add supplier', 'supplier balance', 'purchase from supplier'],
    answer: `**Suppliers**

- Open **Suppliers → Add** to store name, contact and notes.
- Link a supplier to products to track where stock comes from.
- Record purchases/restocks against the supplier to see what you owe.

Kofi can show supplier-related product data for admins/managers, but it never pays or orders.`,
  },
  {
    id: 'employees',
    keywords: [
      'employee', 'add staff', 'add employee', 'staff account', 'cashier account',
      'create user', 'team member', 'staff login',
    ],
    answer: `**Employees and staff accounts**

1. Open **Employees → Add Employee**.
2. Enter name, email and a temporary password.
3. Choose the role: **admin**, **manager**, **cashier**, **salesgirl** or **inventory**.
4. Tick the permissions the person needs, then save.
5. The employee signs in with that email and password.

**What each role sees in Kofi AI**
- **Admin/Manager:** store-wide sales, products, stock, customers, staff performance and action suggestions.
- **Cashier/Salesgirl:** only their own sales and transactions.
- **Inventory:** no Kofi AI access.
- **Customers:** never sign in to Kofi AI.

You can change a role or reset access from **Employees** at any time.`,
  },
  {
    id: 'branches',
    keywords: ['branch', 'store location', 'add branch', 'multiple stores'],
    answer: `**Branches**

- Open **Branches → Add** to create a location.
- Assign sales to a branch at Point of Sale (or by device default).
- Reports can compare branches.

Kofi's store performance answers use recorded branch data.`,
  },
  {
    id: 'quotations',
    keywords: ['quotation', 'quote', 'estimate', 'proforma'],
    answer: `**Quotations**

1. Open **Quotations → New**.
2. Add products, quantities and prices.
3. Save and share/print the quote.
4. Convert an accepted quote into a sale when the customer agrees.

Quotations do not reduce stock until they become a sale.`,
  },
  {
    id: 'expenses',
    keywords: ['expense', 'record expense', 'spending', 'costs'],
    answer: `**Expenses**

1. Open **Expenses → Add**.
2. Enter the date, amount, category and note.
3. Save. Expenses appear in reports and reduce net profit.

Kofi can include expense context for admins; it never edits or deletes an expense.`,
  },
  {
    id: 'reports',
    keywords: [
      'report', 'daily report', 'monthly report', 'close day', 'end of day',
      'sales report', 'export', 'print report', 'z report',
    ],
    answer: `**Reports**

- **Reports** shows sales, profit, products, staff, payments and trends.
- Use the date picker for today, a week, a month or a custom range.
- **Close Day** finalizes the day's totals (useful for cash reconciliation).
- **Monthly** gives a month summary; export/print is available from the report view.

Ask Kofi for a quick answer ("How many transactions today?", "Compare this week to last week"), then open Reports for the full breakdown.`,
  },
  {
    id: 'billing',
    keywords: ['billing', 'subscription', 'renew', 'plan', 'trial', 'pay for app', 'invoice'],
    answer: `**Billing and subscription**

- Open **Billing** (or Settings → Billing) to see your plan, status and renewal date.
- Trial and renewal reminders appear there; the dashboard banner shows days remaining.
- Upgrade or renew from the Billing page.
- Only an admin can manage billing.

Kofi can tell you when the current period ends (from recorded subscription data), but it never charges or renews anything.`,
  },
  {
    id: 'settings',
    keywords: ['settings', 'store info', 'theme', 'dark mode', 'backup', 'restore', 'store name'],
    answer: `**Settings**

- **Store Info:** change the store name and details.
- **Appearance:** switch light/dark theme.
- **Backup/Restore:** download a backup or restore one (admin).
- **Users & Permissions:** manage who can do what.
- **Billing:** plan and renewal.

Changes sync to all devices. Only permitted roles see each settings section.`,
  },
  {
    id: 'roles_privacy',
    keywords: [
      'who can see', 'what can cashier see', 'what can a cashier see',
      'data privacy', 'sensitive', 'permission', 'admin only', 'salesperson see',
      'staff see', 'privacy', 'who sees my sales',
    ],
    answer: `**Who can see what (Kofi AI privacy)**

- **Admin / Manager:** store-wide sales, profit, products, stock, customers (names and spend only), staff performance and admin action suggestions.
- **Cashier / Salesgirl:** only their own recorded sales and transactions. They cannot see other staff's sales, store profit, customer lists or admin suggestions.
- **Inventory role:** no Kofi AI access.
- **Customers:** do not sign in to Kofi AI at all.

**Never shared in any answer:** customer phone numbers/emails, passwords, API keys, card numbers, other stores' data.

Server-verified answers check your real role from the database, so changing a role on a device cannot unlock store-wide data.`,
  },
  {
    id: 'kofi_data',
    keywords: [
      'where does your data come from', 'what data do you use', 'are you accurate',
      'do you change', 'can you edit', 'can you delete', 'read only',
    ],
    answer: `**How Kofi AI gets its answers**

- Sales, staff and transaction answers come from **synced server records**, paginated in full (not capped at 1,000).
- Product, stock, customer and suggestion answers use the records synced to this device.
- Every answer states the period and scope, and separates verified data from recommendations.
- Unsynced device sales are excluded until they push.

Kofi is **read-only**: it cannot create, edit, delete, refund, pay or send messages. It will say when data is missing or incomplete instead of guessing.`,
  },
]

function normalise(question: string): string {
  return question.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim()
}

/** Returns a help answer when the question is asking how a feature works. */
export function findHelp(question: string): { id: string; answer: string } | null {
  const q = normalise(question)
  if (!q) return null

  // Explicit capability questions should always reach the capabilities topic.
  if (/(what can you do|what can kofi|who are you|what do you do|what can i ask|sample questions|example questions)/.test(q)) {
    return { id: 'capabilities', answer: TOPICS[0].answer }
  }

  // A question that asks for a recorded number is a data question even when it
  // starts with "what is" or "can I". Only explicit how-to phrasing wins.
  if (DATA_INTENT.test(q) && !STRONG_HOW_TO.test(q)) return null

  const isHowTo = HOW_TO.test(q)
  let best: { topic: HelpTopic; score: number } | null = null
  for (const topic of TOPICS) {
    let score = 0
    for (const keyword of topic.keywords) {
      if (q.includes(keyword)) score += keyword.split(' ').length
    }
    if (score > 0 && (!best || score > best.score)) best = { topic, score }
  }

  if (!best) return null
  // A bare mention ("discount" in a data question) is not a help request;
  // require how-to phrasing unless the question is clearly feature-focused.
  if (!isHowTo && best.score < 3) return null
  return { id: best.topic.id, answer: best.topic.answer }
}
