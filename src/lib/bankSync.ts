import {
  ALL_CATEGORIES,
  AccountType,
  BankAccount,
  CurrencyCode,
  Transaction,
  formatMonthLabel,
} from '../types/finance';

export interface InstitutionOption {
  id: string;
  name: string;
  shortCode: string;
  defaultAccountName: string;
  defaultType: AccountType;
  typicalBalance: number;
  region: string;
  defaultLinkedModes?: string[];
}

export const INSTITUTIONS: InstitutionOption[] = [
  {
    id: 'hdfc',
    name: 'HDFC Bank',
    shortCode: 'HD',
    defaultAccountName: 'HDFC Savings',
    defaultType: 'bank',
    typicalBalance: 48500,
    region: 'IN',
    defaultLinkedModes: ['UPI', 'Debit Card'],
  },
  {
    id: 'icici',
    name: 'ICICI Bank',
    shortCode: 'IC',
    defaultAccountName: 'ICICI Coral',
    defaultType: 'bank',
    typicalBalance: 24200,
    region: 'IN',
    defaultLinkedModes: ['UPI', 'Net Banking'],
  },
  {
    id: 'paytm',
    name: 'Paytm Wallet',
    shortCode: 'PT',
    defaultAccountName: 'Paytm Wallet',
    defaultType: 'wallet',
    typicalBalance: 1850,
    region: 'IN',
  },
  {
    id: 'amazonpay',
    name: 'Amazon Pay',
    shortCode: 'AP',
    defaultAccountName: 'Amazon Pay Wallet',
    defaultType: 'wallet',
    typicalBalance: 940,
    region: 'IN / Global',
  },
  {
    id: 'amex',
    name: 'American Express',
    shortCode: 'AX',
    defaultAccountName: 'Amex Platinum',
    defaultType: 'credit',
    typicalBalance: -4250,
    region: 'Global',
  },
  {
    id: 'chase',
    name: 'Chase Private Client',
    shortCode: 'CH',
    defaultAccountName: 'Chase Sapphire',
    defaultType: 'credit',
    typicalBalance: -3100,
    region: 'US',
  },
];

const CATEGORY_RULES: Array<{ category: string; recurring: boolean; pattern: RegExp }> = [
  { category: 'Salary', recurring: true, pattern: /payroll|salary|direct deposit|stipend/i },
  { category: 'Freelance', recurring: false, pattern: /freelance|consulting|stripe payout|invoice|retainer/i },
  { category: 'Cashback', recurring: false, pattern: /cashback|reward|bonus/i },
  { category: 'Refund', recurring: false, pattern: /refund|reversal|reimbursement/i },
  { category: 'Rent', recurring: true, pattern: /rent|lease|landlord|avalon|housing/i },
  { category: 'Food and Dining', recurring: false, pattern: /zomato|swiggy|starbucks|blue bottle|cafe|coffee|dinner|lunch|restaurant|bakery|pizza|sushi|dining/i },
  { category: 'Shopping', recurring: false, pattern: /milk|grocer|whole foods|bigbasket|blinkit|zepto|amazon|flipkart|uniqlo|zara|apple store|shopping|target|mall/i },
  { category: 'Travelling', recurring: false, pattern: /uber|ola|rapido|metro|flight|indigo|air india|delta|irctc|hotel|airbnb|fuel|petrol|shell|toll|parking/i },
  { category: 'Entertainment', recurring: true, pattern: /netflix|spotify|bookmyshow|cinema|movie|steam|playstation|youtube|hotstar|prime video|game/i },
  { category: 'Medical', recurring: false, pattern: /pharmacy|apollo|1mg|cvs|hospital|clinic|doctor|dental|medicine|lab/i },
  { category: 'Personal Care', recurring: false, pattern: /salon|haircut|spa|gym|cult\.fit|equinox|skincare|nykaa|cosmetic/i },
  { category: 'Education', recurring: false, pattern: /udemy|coursera|tuition|books|kindle|school|college|course/i },
  { category: 'Bills and Utilities', recurring: true, pattern: /electricity|water|broadband|jio|airtel|verizon|wifi|gas bill|coned|mobile recharge|utility|icloud|openai|notion/i },
  { category: 'Investments', recurring: true, pattern: /zerodha|groww|sip|mutual fund|nifty|etf|stocks|vanguard|ppf/i },
  { category: 'Taxes', recurring: false, pattern: /income tax|gst|tax|irs|property tax/i },
  { category: 'Insurance', recurring: true, pattern: /insurance|lic|policybazaar|health cover|term plan/i },
  { category: 'Gifts and Donation', recurring: false, pattern: /gift|donation|charity|birthday|wedding/i },
];

export function categorizeByRule(
  merchant: string,
  type: 'expense' | 'income'
): { category: string; recurring: boolean } {
  if (type === 'income') {
    for (const rule of CATEGORY_RULES.slice(0, 4)) {
      if (rule.pattern.test(merchant)) return { category: rule.category, recurring: rule.recurring };
    }
    return { category: 'Salary', recurring: false };
  }
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(merchant)) {
      return { category: rule.category, recurring: rule.recurring };
    }
  }
  return { category: 'Others', recurring: false };
}

export interface RawMerchantBatchItem {
  id: string;
  merchant: string;
  amount: number;
  type: 'expense' | 'income';
  date: string;
}

export async function categorizeBatchWithAI(
  items: RawMerchantBatchItem[]
): Promise<Map<string, { category: string; recurring: boolean; categorizedBy: 'ai' | 'rule' }>> {
  const resultMap = new Map<string, { category: string; recurring: boolean; categorizedBy: 'ai' | 'rule' }>();
  if (items.length === 0) return resultMap;

  const chunks: RawMerchantBatchItem[][] = [];
  for (let i = 0; i < items.length; i += 40) {
    chunks.push(items.slice(i, i + 40));
  }

  const validCategories = new Set<string>(ALL_CATEGORIES.map((c) => c.name));

  for (const chunk of chunks) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      for (const item of chunk) {
        const rule = categorizeByRule(item.merchant, item.type);
        resultMap.set(item.id, { ...rule, categorizedBy: 'rule' });
      }
      continue;
    }

    try {
      const response = await fetch('/api/ai/categorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: chunk.map((c) => ({
            id: c.id,
            merchant: c.merchant,
            amount: c.amount,
            type: c.type,
          })),
        }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = (await response.json()) as {
        results: Array<{ id: string; category: string; recurring: boolean }>;
      };

      for (const resItem of data.results || []) {
        resultMap.set(resItem.id, {
          category: validCategories.has(resItem.category) ? resItem.category : 'Others',
          recurring: Boolean(resItem.recurring),
          categorizedBy: 'ai',
        });
      }
      for (const item of chunk) {
        if (!resultMap.has(item.id)) {
          const rule = categorizeByRule(item.merchant, item.type);
          resultMap.set(item.id, { ...rule, categorizedBy: 'rule' });
        }
      }
    } catch {
      for (const item of chunk) {
        const rule = categorizeByRule(item.merchant, item.type);
        resultMap.set(item.id, { ...rule, categorizedBy: 'rule' });
      }
    }
  }

  return resultMap;
}

const LIVE_SYNC_POOL: Array<{ merchant: string; amount: number; type: 'expense' | 'income' }> = [
  { merchant: 'Blinkit Groceries', amount: 420, type: 'expense' },
  { merchant: 'Blue Tokai Coffee', amount: 280, type: 'expense' },
  { merchant: 'Uber Airport Drop', amount: 640, type: 'expense' },
  { merchant: 'Zomato Dinner Order', amount: 520, type: 'expense' },
  { merchant: 'Amazon Prime Order', amount: 1299, type: 'expense' },
  { merchant: 'Airtel Fiber Broadband', amount: 999, type: 'expense' },
  { merchant: 'Apollo Pharmacy', amount: 345, type: 'expense' },
  { merchant: 'Client Consulting Payout', amount: 12500, type: 'income' },
];

export function generateSyncedTransactionsBatch(count = 3): Array<{
  merchant: string;
  amount: number;
  type: 'expense' | 'income';
  date: string;
}> {
  const today = new Date();
  const shuffled = [...LIVE_SYNC_POOL].sort(() => Math.random() - 0.5).slice(0, count);
  return shuffled.map((entry, idx) => {
    const d = new Date(today);
    d.setDate(Math.max(1, today.getDate() - idx));
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return {
      merchant: entry.merchant,
      amount: entry.amount,
      type: entry.type,
      date: `${yyyy}-${mm}-${dd}`,
    };
  });
}

export function buildInitialSeedData(ids: {
  cashId: string;
  bankId: string;
  walletId: string;
  creditId: string;
}) {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = (day: number) => `${yyyy}-${mm}-${String(Math.min(day, Math.max(1, now.getDate()))).padStart(2, '0')}`;

  const prev = new Date(yyyy, now.getMonth() - 1, 1);
  const pYyyy = prev.getFullYear();
  const pMm = String(prev.getMonth() + 1).padStart(2, '0');
  const pDd = (day: number) => `${pYyyy}-${pMm}-${String(day).padStart(2, '0')}`;

  return [
    {
      accountId: ids.cashId,
      paymentModeLabel: 'Cash',
      merchant: 'Milk',
      amount: 100,
      type: 'expense' as const,
      category: 'Shopping',
      date: dd(now.getDate()),
      time: '09:09 PM',
      tags: ['groceries'],
      recurring: false,
      source: 'manual' as const,
      categorizedBy: 'manual' as const,
    },
    {
      accountId: ids.cashId,
      paymentModeLabel: 'Cash',
      merchant: 'Balance Adjustment',
      amount: 2100,
      type: 'adjustment' as const,
      category: 'Balance Adjustment',
      date: dd(now.getDate()),
      time: '08:45 PM',
      tags: [],
      recurring: false,
      source: 'manual' as const,
      categorizedBy: 'manual' as const,
    },
    {
      accountId: ids.bankId,
      paymentModeLabel: 'HDFC Savings · UPI',
      merchant: 'Monthly Salary Credit',
      amount: 85000,
      type: 'income' as const,
      category: 'Salary',
      date: dd(1),
      time: '10:00 AM',
      tags: ['business'],
      recurring: true,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
    {
      accountId: ids.bankId,
      paymentModeLabel: 'HDFC Savings · UPI',
      merchant: 'Apartment Rent',
      amount: 18000,
      type: 'expense' as const,
      category: 'Rent',
      date: dd(3),
      time: '11:15 AM',
      tags: [],
      recurring: true,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
    {
      accountId: ids.walletId,
      paymentModeLabel: 'Paytm Wallet',
      merchant: 'Zomato Lunch',
      amount: 480,
      type: 'expense' as const,
      category: 'Food and Dining',
      date: dd(Math.max(1, now.getDate() - 2)),
      time: '01:22 PM',
      tags: [],
      recurring: false,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
    {
      accountId: ids.creditId,
      paymentModeLabel: 'HDFC Regalia Credit',
      merchant: 'Amazon Home Essentials',
      amount: 2450,
      type: 'expense' as const,
      category: 'Shopping',
      date: dd(Math.max(1, now.getDate() - 4)),
      time: '06:40 PM',
      tags: ['amazon 📦'],
      recurring: false,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
    {
      accountId: ids.bankId,
      paymentModeLabel: 'HDFC Savings · Debit Card',
      merchant: 'Electricity & Fiber Bill',
      amount: 2150,
      type: 'expense' as const,
      category: 'Bills and Utilities',
      date: dd(Math.max(1, now.getDate() - 6)),
      time: '09:30 AM',
      tags: [],
      recurring: true,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
    {
      accountId: ids.creditId,
      paymentModeLabel: 'HDFC Regalia Credit',
      merchant: 'IndiGo Weekend Flight',
      amount: 6400,
      type: 'expense' as const,
      category: 'Travelling',
      date: dd(Math.max(1, now.getDate() - 8)),
      time: '04:10 PM',
      tags: ['vacation 🌴'],
      recurring: false,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
    {
      accountId: ids.bankId,
      paymentModeLabel: 'HDFC Savings · UPI',
      merchant: 'Nifty 50 Index SIP',
      amount: 10000,
      type: 'expense' as const,
      category: 'Investments',
      date: dd(5),
      time: '09:00 AM',
      tags: [],
      recurring: true,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
    // Previous month comparison entries
    {
      accountId: ids.bankId,
      paymentModeLabel: 'HDFC Savings · UPI',
      merchant: 'Monthly Salary Credit',
      amount: 85000,
      type: 'income' as const,
      category: 'Salary',
      date: pDd(1),
      time: '10:00 AM',
      tags: [],
      recurring: true,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
    {
      accountId: ids.bankId,
      paymentModeLabel: 'HDFC Savings · UPI',
      merchant: 'Apartment Rent',
      amount: 18000,
      type: 'expense' as const,
      category: 'Rent',
      date: pDd(3),
      time: '11:00 AM',
      tags: [],
      recurring: true,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
    {
      accountId: ids.creditId,
      paymentModeLabel: 'HDFC Regalia Credit',
      merchant: 'Dining & Coffee',
      amount: 4120,
      type: 'expense' as const,
      category: 'Food and Dining',
      date: pDd(14),
      time: '08:15 PM',
      tags: [],
      recurring: false,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
    {
      accountId: ids.walletId,
      paymentModeLabel: 'Paytm Wallet',
      merchant: 'Supermarket Groceries',
      amount: 3850,
      type: 'expense' as const,
      category: 'Shopping',
      date: pDd(18),
      time: '05:45 PM',
      tags: ['groceries'],
      recurring: false,
      source: 'bank_sync' as const,
      categorizedBy: 'ai' as const,
    },
  ];
}

export interface ParsedCsvRow {
  tempId: string;
  date: string;
  merchant: string;
  amount: number;
  type: 'expense' | 'income';
  rawCategory?: string;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeDateString(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slashMatch) {
    const mm = slashMatch[1].padStart(2, '0');
    const dd = slashMatch[2].padStart(2, '0');
    const yyyy = slashMatch[3].length === 2 ? `20${slashMatch[3]}` : slashMatch[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

export function parseBankStatementCsv(csvText: string): ParsedCsvRow[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex((h) => /date|posted|time/.test(h));
  const descIdx = headers.findIndex((h) => /merchant|description|payee|name|memo|narrative/.test(h));
  const amountIdx = headers.findIndex((h) => /amount|value|total|debit|sum/.test(h));
  const typeIdx = headers.findIndex((h) => /type|direction|kind/.test(h));
  const catIdx = headers.findIndex((h) => /category|tag/.test(h));

  const effectiveDateIdx = dateIdx >= 0 ? dateIdx : 0;
  const effectiveDescIdx = descIdx >= 0 ? descIdx : 1;
  const effectiveAmountIdx = amountIdx >= 0 ? amountIdx : 2;

  const parsed: ParsedCsvRow[] = [];
  for (let i = 1; i < Math.min(lines.length, 201); i++) {
    const cols = splitCsvLine(lines[i]);
    const merchant = (cols[effectiveDescIdx] || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const rawAmt = (cols[effectiveAmountIdx] || '').replace(/[$,€£₹\s]/g, '');
    const numericAmt = Number(rawAmt);
    if (!merchant || !Number.isFinite(numericAmt) || numericAmt === 0) continue;

    let type: 'expense' | 'income' = 'expense';
    if (typeIdx >= 0 && cols[typeIdx]) {
      type = /credit|income|deposit|inflow/i.test(cols[typeIdx]) ? 'income' : 'expense';
    } else if (/payroll|salary|deposit|refund|payout|dividend/i.test(merchant)) {
      type = 'income';
    } else if (rawAmt.startsWith('+')) {
      type = 'income';
    }

    parsed.push({
      tempId: `csv_${i}`,
      date: normalizeDateString(cols[effectiveDateIdx] || ''),
      merchant,
      amount: Number(Math.abs(numericAmt).toFixed(2)),
      type,
      rawCategory: catIdx >= 0 ? cols[catIdx] : undefined,
    });
  }

  return parsed;
}

function csvEscape(val: string | number | boolean): string {
  const str = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportMonthlyCsv(
  transactions: Transaction[],
  accounts: BankAccount[],
  monthKey: string,
  currency: CurrencyCode
) {
  const accountMap = new Map(accounts.map((a) => [a.id, a.name]));
  const header = ['Date', 'Time', 'Note / Merchant', 'Category', 'Type', `Amount (${currency})`, 'Payment Mode', 'Tags'];
  const rows = transactions
    .filter((t) => (monthKey === 'all' ? true : t.month === monthKey))
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((t) => [
      csvEscape(t.date),
      csvEscape(t.time || ''),
      csvEscape(t.merchant),
      csvEscape(t.category),
      csvEscape(t.type),
      csvEscape(t.type === 'expense' ? -t.amount : t.amount),
      csvEscape(t.paymentModeLabel || accountMap.get(t.accountId) || 'Cash'),
      csvEscape((t.tags || []).join(' ')),
    ]);

  const csvContent = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `strata-report-${monthKey === 'all' ? 'all-time' : monthKey}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportEncryptedJsonBackup(encryptedBlob: string, monthKey: string, count: number) {
  const payload = {
    application: 'Strata Personal Expense Tracker',
    schemaVersion: 2,
    encryption: 'AES-256-GCM (PBKDF2-SHA256)',
    exportedAt: new Date().toISOString(),
    period: monthKey === 'all' ? 'All Months' : formatMonthLabel(monthKey),
    recordCount: count,
    ciphertext: encryptedBlob,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `strata-encrypted-vault-${monthKey}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
