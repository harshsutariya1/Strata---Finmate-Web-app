import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const EXPENSE_CATEGORIES = [
  'Others',
  'Food and Dining',
  'Shopping',
  'Travelling',
  'Entertainment',
  'Medical',
  'Personal Care',
  'Education',
  'Bills and Utilities',
  'Investments',
  'Rent',
  'Taxes',
  'Insurance',
  'Gifts and Donation',
  'Salary',
  'Freelance',
  'Cashback',
  'Refund',
] as const;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

class ConcurrencySemaphore {
  private active = 0;
  private queue: Array<() => void> = [];
  constructor(private readonly maxConcurrent: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await task();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

const aiSemaphore = new ConcurrencySemaphore(12);

async function withExponentialRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: unknown) {
      attempt++;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes('429') || msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('timeout');
      if (!isRetryable || attempt > maxRetries) {
        throw err;
      }
      const delayMs = Math.min(3000, 400 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 150));
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

const rateBuckets = new Map<string, { tokens: number; lastRefill: number }>();
const MAX_TOKENS = 40;
const REFILL_PER_SEC = 1.5;

function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  const ip =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'local';
  const now = Date.now();
  const bucket = rateBuckets.get(ip) || { tokens: MAX_TOKENS, lastRefill: now };
  const elapsedSec = (now - bucket.lastRefill) / 1000;
  bucket.tokens = Math.min(MAX_TOKENS, bucket.tokens + elapsedSec * REFILL_PER_SEC);
  bucket.lastRefill = now;

  if (bucket.tokens < 1) {
    res.setHeader('Retry-After', '2');
    res.status(429).json({ error: 'Rate limit exceeded. Please retry shortly.' });
    return;
  }
  bucket.tokens -= 1;
  rateBuckets.set(ip, bucket);

  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) {
      if (now - v.lastRefill > 300_000) rateBuckets.delete(k);
    }
  }
  next();
}

const CategorizeRequestSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        merchant: z.string().min(1).max(120),
        amount: z.number().positive().max(100_000_000),
        type: z.enum(['expense', 'income']).optional(),
      })
    )
    .min(1)
    .max(50),
});

const ParseSentenceRequestSchema = z.object({
  sentence: z.string().trim().min(2).max(400),
  accountNames: z.array(z.string().max(80)).max(30).default([]),
  todayIso: z.string().max(16).optional(),
});

const ExistingAccountSchema = z.object({
  id: z.string().max(128),
  name: z.string().max(80),
  type: z.enum(['cash', 'bank', 'wallet', 'credit', 'credit_line']),
  institution: z.string().max(64).optional(),
  mask: z.string().max(8).optional(),
  linkedModes: z.array(z.string().max(40)).max(10).optional(),
});

const ParsePdfStatementRequestSchema = z.object({
  pdfBase64: z.string().min(100).max(14_500_000),
  fileName: z.string().trim().min(1).max(160).default('statement.pdf'),
  statementHint: z.enum(['auto', 'multi_account', 'single_account']).default('auto'),
  hintedAccountId: z.string().max(128).optional(),
  existingAccounts: z.array(ExistingAccountSchema).max(50).default([]),
  existingCategories: z.array(z.string().trim().min(1).max(64)).max(80).default([]),
});

const ParseCsvStatementRequestSchema = z.object({
  csvText: z.string().min(10).max(2_500_000),
  fileName: z.string().trim().min(1).max(160).default('statement.csv'),
  statementHint: z.enum(['auto', 'multi_account', 'single_account']).default('auto'),
  hintedAccountId: z.string().max(128).optional(),
  existingAccounts: z.array(ExistingAccountSchema).max(50).default([]),
  existingCategories: z.array(z.string().trim().min(1).max(64)).max(80).default([]),
});

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

type ExistingAccountInput = z.infer<typeof ExistingAccountSchema>;

const STATEMENT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    issuer: {
      type: Type.STRING,
      description: 'Statement provider e.g. Paytm UPI & Wallet, HDFC Bank, SBI Savings, ICICI Credit Card',
    },
    statementScope: {
      type: Type.STRING,
      description: '"multi_account" for Paytm/PhonePe/GPay statements covering multiple banks/wallets/cards, or "single_account" for a single bank/card statement',
    },
    periodLabel: {
      type: Type.STRING,
      description: 'Statement date range e.g. 01 Nov 2026 - 30 Nov 2026',
    },
    skippedFailedCount: { type: Type.INTEGER },
    transactions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          date: { type: Type.STRING, description: 'YYYY-MM-DD' },
          time: { type: Type.STRING, description: 'hh:mm AM/PM' },
          merchant: { type: Type.STRING },
          amount: { type: Type.NUMBER },
          type: { type: Type.STRING, description: 'expense, income, or transfer' },
          category: {
            type: Type.STRING,
            description: 'Best matching existing category from the provided list',
          },
          suggestedNewCategory: {
            type: Type.STRING,
            description:
              'Empty string "" if an existing category fits. Otherwise a clean concise Title Case category name (e.g. "Loan EMI", "Pet Care", "Vehicle Maintenance", "Subscriptions") ONLY when the transaction/statement category is genuinely distinct from all existing categories.',
          },
          categoryMatchStatus: {
            type: Type.STRING,
            description: '"matched" or "suggested_new"',
          },
          categoryMatchReason: {
            type: Type.STRING,
            description: 'Short note e.g. Matched "Restaurants" -> Food and Dining, or Distinct category not in list',
          },
          detectedAccountName: {
            type: Type.STRING,
            description:
              'Clean payment mode/bank/wallet/card name from statement (e.g. "HDFC Bank", "SBI Savings", "Paytm Wallet", "ICICI Credit Card"). MUST be empty string "" if NO payment method/bank is shown for that row.',
          },
          detectedAccountType: {
            type: Type.STRING,
            description: 'cash, bank, wallet, credit, or credit_line',
          },
          detectedAccountMask: {
            type: Type.STRING,
            description: 'Last 4 digits if shown on statement e.g. "4821", otherwise ""',
          },
          paymentModeMissing: {
            type: Type.BOOLEAN,
            description:
              'true ONLY when the row/statement genuinely has NO payment mode, bank, wallet, or card specified; false otherwise',
          },
          paymentChannel: { type: Type.STRING },
          toAccountName: { type: Type.STRING },
          matchedAccountId: {
            type: Type.STRING,
            description:
              'Exact id from existingAccounts if semantically matched (even with similar wording), otherwise ""',
          },
          accountMatchReason: {
            type: Type.STRING,
            description: 'Short explanation of semantic match e.g. Matched "HDFC BANK XX4821" -> HDFC Savings',
          },
          recurring: { type: Type.BOOLEAN },
          tags: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'date',
          'merchant',
          'amount',
          'type',
          'category',
          'categoryMatchStatus',
          'detectedAccountName',
          'detectedAccountType',
          'paymentModeMissing',
        ],
      },
    },
  },
  required: ['issuer', 'statementScope', 'transactions'],
};

function buildStatementSystemInstruction(statementHint: 'auto' | 'multi_account' | 'single_account'): string {
  const scopeNote =
    statementHint === 'multi_account'
      ? 'The user indicated this is a MULTI-ACCOUNT aggregator statement (e.g. Paytm, PhonePe, GPay) where each row can come from a different linked bank account, wallet, or credit card.'
      : statementHint === 'single_account'
        ? 'The user indicated this is a SINGLE BANK or SINGLE CREDIT CARD statement where all rows belong to one primary bank/card account.'
        : 'Automatically determine whether this is a multi-account aggregator statement (Paytm, PhonePe, GPay where individual rows specify different banks/wallets/cards) OR a single-bank / single-card statement (HDFC, SBI, ICICI, Axis, Kotak, Amex, etc. where all rows belong to the statement account).';

  return [
    'You are a precision Indian & global financial statement extraction engine for Paytm UPI/Wallet Passbooks (PDF & CSV), GPay/PhonePe statements, individual bank statements (HDFC, ICICI, SBI, Axis, Kotak, BoB, PNB, Chase, etc.), and credit card statements.',
    scopeNote,
    'Rules:',
    '1. Extract ONLY successful/completed transactions. Completely SKIP any Failed, Declined, Pending, or Cancelled rows, and count how many were skipped in skippedFailedCount.',
    '2. Extract exact date in YYYY-MM-DD format and 12-hour time like "08:32 PM" (or "12:00 PM" if absent). Amount must ALWAYS be a positive number.',
    '3. Clean merchant/payee names: strip prefixes like "Paid to ", "Money sent to ", "Received from ", "UPI/DR/...", "POS ", or long reference numbers so names are crisp (e.g. "Zomato", "Swiggy", "Blinkit", "Airtel Recharge", "Rahul Sharma").',
    '4. Determine type accurately: "expense" for debits/payments, "income" for credits/receipts/salary/cashback/refund, and "transfer" ONLY for self-transfers (e.g. "Added to Paytm Wallet from HDFC Bank", "Self Transfer", "Credit Card Bill Payment").',
    '5. PAYMENT MODE DETECTION & SEMANTIC MATCHING (CRITICAL):',
    '   - For multi-account statements (Paytm/PhonePe/GPay), inspect EVERY row\'s "Your Account" / "Paid via" / "Payment Mode" / "Source" / "Bank" column carefully — Paytm statements frequently mix multiple bank accounts (e.g. HDFC Bank, SBI, Axis Bank), Paytm Wallet, Paytm UPI Lite, and RuPay Credit Cards in one file.',
    '   - For single-bank / single-card statements, identify the bank or card name and last-4 digits from the statement header, title, metadata, or filename and apply it consistently to every row.',
    '   - If a transaction row (or generic statement) genuinely has NO payment method / bank / wallet / card info at all (blank, "-", "N/A", "Unknown", omitted): set paymentModeMissing = true, detectedAccountName = "", matchedAccountId = "". NEVER invent or guess a bank when it is absent.',
    '   - Otherwise set paymentModeMissing = false, detectedAccountName to a clean concise name (e.g. "HDFC Bank", "SBI Savings", "Paytm Wallet", "ICICI Credit Card"), detectedAccountMask to last-4 digits if present (e.g. "4821"), detectedAccountType to "wallet" | "credit" | "bank" | "cash", and paymentChannel to "UPI" | "Wallet" | "Debit Card" | "Credit Card" | "Net Banking" | "IMPS" | "NEFT" | "AutoPay" | "".',
    '   - SEMANTIC MATCHING TO EXISTING ACCOUNTS: Compare the statement payment mode against existingAccounts using meaning, bank abbreviations, partial wording, and last-4 mask!',
    '     * Similar wordings MUST match: e.g. "HDFC Bank - 4821" / "HDFC BANK LTD XX4821" -> existing "HDFC Savings" (bank, mask 4821); "State Bank of India" / "SBI UPI" -> existing "SBI Main" (bank); "Paytm Balance" -> existing "Paytm Wallet" (wallet); "ICICI Coral RuPay CC" -> existing "ICICI Coral" (credit).',
    '     * NEVER match across incompatible account types (e.g. do NOT match an "HDFC Credit Card" transaction to an "HDFC Savings" bank account, or a "Paytm Wallet" transaction to a "Paytm Payments Bank" bank account).',
    '     * NEVER force a match if last-4 digits clearly contradict an existing account\'s mask (e.g. statement shows HDFC XX9912 while existing HDFC account has mask 4821 — that is a DIFFERENT account!).',
    '     * If the statement payment mode is ENTIRELY DIFFERENT from every existing account (e.g. Kotak Bank, Bank of Baroda, Axis Card, Paytm UPI Lite when user has none), leave matchedAccountId = "" so the app asks the user to create a new payment mode.',
    '     * Whenever matchedAccountId is set, write a concise accountMatchReason (e.g. "Matched HDFC Bank XX4821 -> HDFC Savings").',
    '6. CATEGORY DETECTION, SEMANTIC MATCHING & NEW CATEGORY SUGGESTION (CRITICAL):',
    '   - First, check if the transaction (using merchant, remarks, AND any category/tag column in the statement) semantically matches ANY category in existingCategories (built-in + user custom categories), accounting for similar wordings:',
    '     * "Dining" / "Restaurants" / "Cafe" / "Food Delivery" -> "Food and Dining"',
    '     * "Groceries" / "Supermarket" / "E-Commerce" / "Apparel" -> "Shopping"',
    '     * "Fuel" / "Petrol" / "Cab" / "Metro" / "Flights" / "Train" -> "Travelling"',
    '     * "Recharge" / "Electricity" / "Broadband" / "Water" / "Mobile Bill" -> "Bills and Utilities"',
    '     * "Pharmacy" / "Doctor" / "Hospital" / "Health" -> "Medical"',
    '     * Always check user\'s existing custom categories too (e.g. if "Pet Care" or "Gym" is already in existingCategories, match directly to it!).',
    '   - If an existing category fits well (same concept or similar wording): set category = that exact existing category name, categoryMatchStatus = "matched", suggestedNewCategory = "".',
    '   - ONLY when a transaction clearly belongs to a distinct category that is ENTIRELY DIFFERENT from every category in existingCategories (where forcing it into generic "Others" would lose clarity — e.g. "Loan EMI", "Subscriptions", "Pet Care", "Vehicle Maintenance", "Home Maintenance", "Childcare", "Crypto", "Business Expense", "Rental Income", or an explicit distinct statement category not resembling any existing one):',
    '     * Set categoryMatchStatus = "suggested_new"',
    '     * Set suggestedNewCategory to a crisp Title Case label (2-32 chars, e.g. "Loan EMI", "Pet Care", "Subscriptions")',
    '     * Set category to the safest existing fallback (e.g. "Others") so the user can decline if they prefer.',
    '   - Never suggest trivial rewordings of existing categories (e.g. never suggest "Dining" when "Food and Dining" exists, or "Travel" when "Travelling" exists, or "Utilities" when "Bills and Utilities" exists).',
    '7. Extract up to 200 transactions sorted newest first.',
  ].join('\n');
}

const TRIVIAL_CATEGORY_SYNONYMS: Record<string, string> = {
  food: 'Food and Dining',
  dining: 'Food and Dining',
  restaurants: 'Food and Dining',
  restaurant: 'Food and Dining',
  groceries: 'Shopping',
  travel: 'Travelling',
  transport: 'Travelling',
  transportation: 'Travelling',
  commute: 'Travelling',
  utilities: 'Bills and Utilities',
  bills: 'Bills and Utilities',
  bill: 'Bills and Utilities',
  health: 'Medical',
  healthcare: 'Medical',
  pharmacy: 'Medical',
  other: 'Others',
  misc: 'Others',
  miscellaneous: 'Others',
  general: 'Others',
  gift: 'Gifts and Donation',
  gifts: 'Gifts and Donation',
  donation: 'Gifts and Donation',
  investment: 'Investments',
  tax: 'Taxes',
};

function normalizeParsedStatement(
  raw: {
    issuer?: string;
    statementScope?: string;
    periodLabel?: string;
    skippedFailedCount?: number;
    transactions?: Array<{
      date?: string;
      time?: string;
      merchant?: string;
      amount?: number;
      type?: string;
      category?: string;
      suggestedNewCategory?: string;
      categoryMatchStatus?: string;
      categoryMatchReason?: string;
      detectedAccountName?: string;
      detectedAccountType?: string;
      detectedAccountMask?: string;
      paymentModeMissing?: boolean;
      paymentChannel?: string;
      toAccountName?: string;
      matchedAccountId?: string;
      accountMatchReason?: string;
      recurring?: boolean;
      tags?: string[];
    }>;
  },
  options: {
    prefix: 'pdf' | 'csv';
    existingAccounts: ExistingAccountInput[];
    existingCategories: string[];
    statementHint: 'auto' | 'multi_account' | 'single_account';
    hintedAccountId?: string;
    defaultIssuer: string;
  }
) {
  const { prefix, existingAccounts, existingCategories, statementHint, hintedAccountId, defaultIssuer } = options;

  const knownCategories = Array.from(
    new Set<string>([...EXPENSE_CATEGORIES, ...existingCategories.map((c) => c.trim()).filter(Boolean)])
  );
  const canonicalCategoryByLower = new Map<string, string>();
  for (const cat of knownCategories) {
    canonicalCategoryByLower.set(cat.toLowerCase(), cat);
  }

  const existingById = new Map(existingAccounts.map((a) => [a.id, a]));
  const hintedAccount =
    statementHint === 'single_account' && hintedAccountId ? existingById.get(hintedAccountId) : undefined;
  const todayFallback = new Date().toISOString().slice(0, 10);

  const missingRegex = /^(|none|null|n\/?a|unknown|unspecified|missing|-+|—)$/i;

  const cleanTxs = (Array.isArray(raw.transactions) ? raw.transactions : [])
    .slice(0, 200)
    .map((tx, idx) => {
      const amt = Number(tx.amount);
      if (!Number.isFinite(amt) || amt <= 0) return null;

      const validType: 'expense' | 'income' | 'transfer' =
        tx.type === 'income' || tx.type === 'transfer' ? tx.type : 'expense';
      const validAccType: 'cash' | 'bank' | 'wallet' | 'credit' | 'credit_line' =
        tx.detectedAccountType === 'cash' ||
        tx.detectedAccountType === 'bank' ||
        tx.detectedAccountType === 'wallet' ||
        tx.detectedAccountType === 'credit' ||
        tx.detectedAccountType === 'credit_line'
          ? tx.detectedAccountType
          : 'bank';
      const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(tx.date || '') ? tx.date! : todayFallback;
      const cleanMerchant = String(tx.merchant || 'Statement Entry')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120);
      if (!cleanMerchant) return null;

      // Resolve category & optional suggestedNewCategory cleanly
      const rawCat = String(tx.category || '').trim();
      const canonicalCat =
        canonicalCategoryByLower.get(rawCat.toLowerCase()) ||
        TRIVIAL_CATEGORY_SYNONYMS[rawCat.toLowerCase()] ||
        (validType === 'income' ? 'Salary' : 'Others');

      let cleanCategory = validType === 'transfer' ? 'Transfer' : canonicalCat;
      let suggestedNewCategory: string | undefined;
      let categoryMatchStatus: 'matched' | 'suggested_new' = 'matched';

      if (validType !== 'transfer' && tx.suggestedNewCategory) {
        const cleanSuggested = String(tx.suggestedNewCategory).replace(/\s+/g, ' ').trim().slice(0, 40);
        const lowerSuggested = cleanSuggested.toLowerCase();
        if (cleanSuggested.length >= 2) {
          if (canonicalCategoryByLower.has(lowerSuggested)) {
            cleanCategory = canonicalCategoryByLower.get(lowerSuggested)!;
          } else if (TRIVIAL_CATEGORY_SYNONYMS[lowerSuggested]) {
            cleanCategory = TRIVIAL_CATEGORY_SYNONYMS[lowerSuggested];
          } else if (lowerSuggested !== 'transfer' && lowerSuggested !== 'balance adjustment') {
            suggestedNewCategory = cleanSuggested;
            categoryMatchStatus = 'suggested_new';
          }
        }
      }

      // Resolve payment account detection & missing-mode flag
      let rawAccName = String(tx.detectedAccountName || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      let paymentModeMissing = Boolean(tx.paymentModeMissing) || missingRegex.test(rawAccName);
      let matchedAccountId =
        tx.matchedAccountId && existingById.has(tx.matchedAccountId) ? tx.matchedAccountId : undefined;
      let accountMatchReason = tx.accountMatchReason
        ? String(tx.accountMatchReason).trim().slice(0, 120)
        : undefined;
      let finalAccType = validAccType;

      if (hintedAccount) {
        matchedAccountId = hintedAccount.id;
        rawAccName = rawAccName && !paymentModeMissing ? rawAccName : hintedAccount.name;
        finalAccType = hintedAccount.type;
        paymentModeMissing = false;
        accountMatchReason = `Selected for single-bank statement → ${hintedAccount.name}`;
      } else if (paymentModeMissing) {
        rawAccName = '';
        matchedAccountId = undefined;
        accountMatchReason = undefined;
      }

      const cleanMask = String(tx.detectedAccountMask || '')
        .replace(/[^0-9]/g, '')
        .slice(-4);

      return {
        tempId: `${prefix}_${idx + 1}`,
        date: cleanDate,
        time: String(tx.time || '12:00 PM').trim().slice(0, 16),
        merchant: cleanMerchant,
        amount: Number(Math.abs(amt).toFixed(2)),
        type: validType,
        category: cleanCategory,
        ...(suggestedNewCategory ? { suggestedNewCategory } : {}),
        categoryMatchStatus,
        ...(tx.categoryMatchReason
          ? { categoryMatchReason: String(tx.categoryMatchReason).trim().slice(0, 120) }
          : {}),
        detectedAccountName: rawAccName,
        detectedAccountType: finalAccType,
        ...(cleanMask.length === 4 ? { detectedAccountMask: cleanMask } : {}),
        paymentModeMissing,
        paymentChannel: String(tx.paymentChannel || '').trim().slice(0, 40),
        toAccountName: tx.toAccountName ? String(tx.toAccountName).trim().slice(0, 80) : undefined,
        matchedAccountId,
        ...(accountMatchReason ? { accountMatchReason } : {}),
        recurring: Boolean(tx.recurring),
        tags: Array.isArray(tx.tags)
          ? tx.tags
              .map((t) => String(t).trim().slice(0, 28))
              .filter(Boolean)
              .slice(0, 4)
          : [],
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const distinctDetectedAccounts = new Set(
    cleanTxs.filter((t) => !t.paymentModeMissing).map((t) => t.detectedAccountName.toLowerCase())
  );
  const resolvedScope: 'multi_account' | 'single_account' =
    statementHint === 'single_account'
      ? 'single_account'
      : statementHint === 'multi_account'
        ? 'multi_account'
        : raw.statementScope === 'multi_account' || distinctDetectedAccounts.size > 1
          ? 'multi_account'
          : 'single_account';

  return {
    issuer: String(raw.issuer || defaultIssuer).trim().slice(0, 80),
    statementScope: resolvedScope,
    periodLabel: String(raw.periodLabel || '').trim().slice(0, 80),
    skippedFailedCount: Math.max(0, Number(raw.skippedFailedCount) || 0),
    transactions: cleanTxs,
  };
}

function formatAccountsForPrompt(existingAccounts: ExistingAccountInput[]): string {
  if (existingAccounts.length === 0) return 'No existing accounts yet.';
  return existingAccounts
    .map(
      (a) =>
        `id="${a.id}" | name="${a.name}" | type="${a.type}" | institution="${a.institution || a.name}"${a.mask ? ` | mask="XX${a.mask}"` : ''}${a.linkedModes?.length ? ` | modes=[${a.linkedModes.join(', ')}]` : ''}`
    )
    .join('\n');
}

const ChatReportRequestSchema = z.object({
  question: z.string().trim().min(1).max(800),
  currency: z.string().min(3).max(4).default('INR'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(2000),
      })
    )
    .max(10)
    .default([]),
  financialContext: z.object({
    activeMonth: z.string().max(16),
    monthlyBudget: z.number().min(0),
    totalBalance: z.number(),
    monthlySeries: z
      .array(
        z.object({
          month: z.string().max(16),
          income: z.number(),
          expense: z.number(),
          net: z.number(),
        })
      )
      .max(12),
    categoryBreakdown: z
      .array(
        z.object({
          category: z.string().max(64),
          spent: z.number(),
          budget: z.number().optional(),
          count: z.number(),
        })
      )
      .max(25),
    topMerchants: z
      .array(
        z.object({
          merchant: z.string().max(120),
          total: z.number(),
          count: z.number(),
          category: z.string().max(64),
        })
      )
      .max(20),
    recentTransactions: z
      .array(
        z.object({
          date: z.string().max(16),
          merchant: z.string().max(120),
          amount: z.number(),
          type: z.enum(['expense', 'income', 'transfer', 'adjustment']),
          category: z.string().max(64),
          recurring: z.boolean(),
        })
      )
      .max(80),
  }),
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Dedicated larger body limit strictly for PDF statement uploads (max 10MB decoded PDF)
  app.post(
    '/api/ai/parse-pdf-statement',
    rateLimitMiddleware,
    express.json({ limit: '15mb' }),
    async (req: Request, res: Response) => {
      const parsed = ParsePdfStatementRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid PDF upload payload. Please upload a valid PDF under 10 MB.' });
        return;
      }

      const rawBase64 = parsed.data.pdfBase64
        .replace(/^data:application\/pdf;base64,/i, '')
        .replace(/\s+/g, '');

      let pdfBuffer: Buffer;
      try {
        pdfBuffer = Buffer.from(rawBase64, 'base64');
      } catch {
        res.status(400).json({ error: 'Could not decode the uploaded PDF file.' });
        return;
      }

      if (pdfBuffer.length < 100 || pdfBuffer.length > MAX_PDF_BYTES) {
        res.status(400).json({ error: 'PDF file must be between 100 bytes and 10 MB.' });
        return;
      }

      // Verify PDF magic header (%PDF-)
      const headAscii = pdfBuffer.subarray(0, Math.min(1024, pdfBuffer.length)).toString('latin1');
      if (!headAscii.includes('%PDF-')) {
        res.status(400).json({ error: 'The uploaded file is not a valid PDF document.' });
        return;
      }

      try {
        const ai = getGeminiClient();
        const { existingAccounts, existingCategories, fileName, statementHint, hintedAccountId } = parsed.data;
        const mergedCategories = Array.from(new Set<string>([...EXPENSE_CATEGORIES, ...existingCategories]));
        const accountsSummary = formatAccountsForPrompt(existingAccounts);

        const result = await aiSemaphore.run(() =>
          withExponentialRetry(async () => {
            const response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: {
                parts: [
                  {
                    inlineData: {
                      mimeType: 'application/pdf',
                      data: rawBase64,
                    },
                  },
                  {
                    text: [
                      `Analyze this financial statement PDF ("${fileName}") and extract every completed transaction.`,
                      `Existing user payment accounts:\n${accountsSummary}`,
                      `Existing categories (built-in + user custom): ${mergedCategories.join(', ')}`,
                      `Allowed account types: cash, bank, wallet, credit.`,
                      `Return strictly valid JSON matching the schema.`,
                    ].join('\n\n'),
                  },
                ],
              },
              config: {
                systemInstruction: buildStatementSystemInstruction(statementHint),
                responseMimeType: 'application/json',
                responseSchema: STATEMENT_RESPONSE_SCHEMA,
              },
            });

            const raw = JSON.parse((response.text ?? '{}').trim());
            return normalizeParsedStatement(raw, {
              prefix: 'pdf',
              existingAccounts,
              existingCategories,
              statementHint,
              hintedAccountId,
              defaultIssuer: 'Statement PDF',
            });
          })
        );

        res.json(result);
      } catch (error: unknown) {
        const raw = error instanceof Error ? error.message : '';
        const isPasswordError =
          /password|encrypt|protected|cannot be processed|invalid argument/i.test(raw) &&
          pdfBuffer.toString('latin1').includes('/Encrypt');
        if (isPasswordError) {
          res.status(422).json({
            error:
              'This PDF is password-protected. Please unlock or print-to-PDF without a password, then upload again.',
          });
          return;
        }
        const isRateLimited = raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED');
        const status = isRateLimited ? 429 : 502;
        res.status(status).json({
          error: isRateLimited
            ? 'AI statement parser is busy right now. Please retry in a few seconds.'
            : 'Could not extract transactions from this PDF. Make sure it is a readable, unlocked Paytm or bank statement.',
        });
      }
    }
  );

  // AI-powered CSV statement parser (handles Paytm multi-bank CSVs and single-bank CSVs)
  app.post(
    '/api/ai/parse-csv-statement',
    rateLimitMiddleware,
    express.json({ limit: '4mb' }),
    async (req: Request, res: Response) => {
      const parsed = ParseCsvStatementRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid CSV upload payload. Please upload a valid CSV statement.' });
        return;
      }

      const rawLines = parsed.data.csvText
        .replace(/^\uFEFF/, '')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .filter((l) => l.trim().length > 0);

      if (rawLines.length < 2) {
        res.status(400).json({ error: 'CSV file appears empty or has no transaction rows.' });
        return;
      }

      // Keep up to 220 lines (header/preamble + ~200 rows) to stay within structured output bounds
      const trimmedCsv = rawLines.slice(0, 220).join('\n').slice(0, 180_000);

      try {
        const ai = getGeminiClient();
        const { existingAccounts, existingCategories, fileName, statementHint, hintedAccountId } = parsed.data;
        const mergedCategories = Array.from(new Set<string>([...EXPENSE_CATEGORIES, ...existingCategories]));
        const accountsSummary = formatAccountsForPrompt(existingAccounts);

        const result = await aiSemaphore.run(() =>
          withExponentialRetry(async () => {
            const response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: [
                `Analyze this financial statement CSV ("${fileName}") and extract every completed transaction.`,
                `Existing user payment accounts:\n${accountsSummary}`,
                `Existing categories (built-in + user custom): ${mergedCategories.join(', ')}`,
                `Allowed account types: cash, bank, wallet, credit.`,
                `CSV content:\n\`\`\`csv\n${trimmedCsv}\n\`\`\``,
                `Return strictly valid JSON matching the schema.`,
              ].join('\n\n'),
              config: {
                systemInstruction: buildStatementSystemInstruction(statementHint),
                responseMimeType: 'application/json',
                responseSchema: STATEMENT_RESPONSE_SCHEMA,
              },
            });

            const raw = JSON.parse((response.text ?? '{}').trim());
            return normalizeParsedStatement(raw, {
              prefix: 'csv',
              existingAccounts,
              existingCategories,
              statementHint,
              hintedAccountId,
              defaultIssuer: 'CSV Statement',
            });
          })
        );

        res.json(result);
      } catch (error: unknown) {
        const raw = error instanceof Error ? error.message : '';
        const isRateLimited = raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED');
        const status = isRateLimited ? 429 : 502;
        res.status(status).json({
          error: isRateLimited
            ? 'AI statement parser is busy right now. Please retry in a few seconds.'
            : 'Could not extract transactions from this CSV. Make sure it contains readable statement rows.',
        });
      }
    }
  );

  app.use(express.json({ limit: '512kb' }));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'status' in err) {
      const status = (err as { status?: number }).status;
      if (status === 413) {
        res.status(413).json({ error: 'Uploaded file is too large. Maximum PDF size is 10 MB.' });
        return;
      }
      if (status === 400) {
        res.status(400).json({ error: 'Malformed JSON request payload.' });
        return;
      }
    }
    next(err);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // "Say it or type it" — natural language single-sentence transaction logger
  app.post('/api/ai/parse-transaction', rateLimitMiddleware, async (req: Request, res: Response) => {
    const parsed = ParseSentenceRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sentence payload.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const { sentence, accountNames, todayIso } = parsed.data;

      const result = await aiSemaphore.run(() =>
        withExponentialRetry(async () => {
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Parse this personal finance sentence into a structured transaction.\nToday: ${todayIso || new Date().toISOString().slice(0, 10)}\nUser's accounts: ${accountNames.join(', ') || 'Cash, Bank Account, Wallet, Credit Card'}\nAllowed categories: ${EXPENSE_CATEGORIES.join(', ')}\nSentence: "${sentence}"`,
            config: {
              systemInstruction:
                'You extract a single financial transaction from natural English. Pick type: "expense", "income", or "transfer". Match category strictly from the allowed categories list. Match paymentModeHint to the closest user account name if mentioned (e.g., Cash, HDFC Bank, Paytm Wallet, Credit Card, UPI). Return clean short merchant/note text (e.g., "Milk", "Coffee", "Salary"). Extract relevant tags (e.g., groceries, vacation, amazon, business).',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  type: { type: Type.STRING, description: 'expense, income, or transfer' },
                  amount: { type: Type.NUMBER },
                  category: { type: Type.STRING },
                  merchant: { type: Type.STRING },
                  paymentModeHint: { type: Type.STRING },
                  toAccountHint: { type: Type.STRING },
                  date: { type: Type.STRING, description: 'YYYY-MM-DD' },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['type', 'amount', 'category', 'merchant'],
              },
            },
          });

          const raw = JSON.parse((response.text ?? '{}').trim()) as {
            type?: string;
            amount?: number;
            category?: string;
            merchant?: string;
            paymentModeHint?: string;
            toAccountHint?: string;
            date?: string;
            tags?: string[];
          };

          const validType = raw.type === 'income' || raw.type === 'transfer' ? raw.type : 'expense';
          const allowedCats = new Set<string>(EXPENSE_CATEGORIES);
          const category = allowedCats.has(raw.category || '')
            ? raw.category!
            : validType === 'income'
              ? 'Salary'
              : 'Others';

          return {
            type: validType,
            amount: Number.isFinite(Number(raw.amount)) && Number(raw.amount) > 0 ? Number(Number(raw.amount).toFixed(2)) : 0,
            category,
            merchant: String(raw.merchant || sentence).slice(0, 100),
            paymentModeHint: raw.paymentModeHint ? String(raw.paymentModeHint).slice(0, 80) : '',
            toAccountHint: raw.toAccountHint ? String(raw.toAccountHint).slice(0, 80) : '',
            date: /^\d{4}-\d{2}-\d{2}$/.test(raw.date || '') ? raw.date : todayIso || new Date().toISOString().slice(0, 10),
            tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 5).map((t) => String(t).slice(0, 24)) : [],
          };
        })
      );

      res.json(result);
    } catch (error: unknown) {
      const raw = error instanceof Error ? error.message : '';
      const isRateLimited = raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED');
      const status = isRateLimited ? 429 : 502;
      const safeMessage = isRateLimited
        ? 'AI service is busy right now. Please retry in a few seconds.'
        : 'Unable to parse sentence right now. Please enter the fields manually.';
      res.status(status).json({ error: safeMessage });
    }
  });

  app.post('/api/ai/categorize', rateLimitMiddleware, async (req: Request, res: Response) => {
    const parsed = CategorizeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid categorization request payload.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const { items } = parsed.data;

      const results = await aiSemaphore.run(() =>
        withExponentialRetry(async () => {
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Categorize each transaction into exactly one allowed category: ${EXPENSE_CATEGORIES.join(', ')}. Indicate if recurring.\n\nTransactions:\n${JSON.stringify(items)}`,
            config: {
              systemInstruction:
                'You are a precise personal finance categorization engine. Return strictly valid JSON matching the schema. Pick the single most accurate category from the allowed list.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    category: { type: Type.STRING },
                    recurring: { type: Type.BOOLEAN },
                  },
                  required: ['id', 'category', 'recurring'],
                },
              },
            },
          });

          const parsedArray = JSON.parse((response.text ?? '[]').trim()) as Array<{
            id: string;
            category: string;
            recurring: boolean;
          }>;

          const allowedSet = new Set<string>(EXPENSE_CATEGORIES);
          return parsedArray.map((entry) => ({
            id: String(entry.id),
            category: allowedSet.has(entry.category) ? entry.category : 'Others',
            recurring: Boolean(entry.recurring),
          }));
        })
      );

      res.json({ results });
    } catch (error: unknown) {
      const raw = error instanceof Error ? error.message : '';
      const isRateLimited = raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED');
      const status = isRateLimited ? 429 : 502;
      res.status(status).json({
        error: isRateLimited
          ? 'AI categorization quota temporarily busy. Please retry shortly.'
          : 'AI categorization unavailable; local rules were applied.',
      });
    }
  });

  app.post('/api/ai/chat-report', rateLimitMiddleware, async (req: Request, res: Response) => {
    const parsed = ChatReportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid financial chat query payload.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const { question, currency, history, financialContext } = parsed.data;

      const historyText = history
        .slice(-6)
        .map((m) => `${m.role === 'user' ? 'User' : 'Analyst'}: ${m.text}`)
        .join('\n');

      const prompt = [
        `Currency: ${currency}`,
        `Financial Ledger Summary (privacy-stripped, real user figures):`,
        JSON.stringify(financialContext),
        historyText ? `\nRecent Conversation:\n${historyText}` : '',
        `\nUser Question: ${question}`,
      ].join('\n');

      const report = await aiSemaphore.run(() =>
        withExponentialRetry(async () => {
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              systemInstruction:
                'You are a sharp, trustworthy personal finance analyst. Answer the user query directly using ONLY the exact numbers provided in their Financial Ledger Summary. Never invent transactions. Be concise and actionable (2-4 clear sentences in "answer"). Whenever the user asks about trends, comparisons, categories, merchants, or savings, populate "chartSpec" with clean chart data derived accurately from the ledger summary so the app renders an interactive visual report inline. Set "includeChart" to true when chartSpec has >= 2 datapoints.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  answer: { type: Type.STRING },
                  highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
                  followUps: { type: Type.ARRAY, items: { type: Type.STRING } },
                  includeChart: { type: Type.BOOLEAN },
                  chartSpec: {
                    type: Type.OBJECT,
                    properties: {
                      type: { type: Type.STRING },
                      title: { type: Type.STRING },
                      subtitle: { type: Type.STRING },
                      unit: { type: Type.STRING },
                      data: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            label: { type: Type.STRING },
                            value: { type: Type.NUMBER },
                            secondaryValue: { type: Type.NUMBER },
                          },
                          required: ['label', 'value'],
                        },
                      },
                    },
                    required: ['type', 'title', 'data'],
                  },
                },
                required: ['answer', 'highlights', 'followUps', 'includeChart'],
              },
            },
          });

          const data = JSON.parse((response.text ?? '{}').trim()) as {
            answer: string;
            highlights?: string[];
            followUps?: string[];
            includeChart?: boolean;
            chartSpec?: {
              type?: string;
              title?: string;
              subtitle?: string;
              unit?: string;
              data?: Array<{ label: string; value: number; secondaryValue?: number }>;
            };
          };

          const validChartTypes = new Set(['bar', 'area', 'pie']);
          const normalizedChart =
            data.includeChart &&
            data.chartSpec &&
            Array.isArray(data.chartSpec.data) &&
            data.chartSpec.data.length >= 2
              ? {
                  type: (validChartTypes.has(data.chartSpec.type || '') ? data.chartSpec.type : 'bar') as
                    | 'bar'
                    | 'area'
                    | 'pie',
                  title: String(data.chartSpec.title || 'Spending Trend Report').slice(0, 120),
                  subtitle: data.chartSpec.subtitle ? String(data.chartSpec.subtitle).slice(0, 200) : undefined,
                  unit: data.chartSpec.unit ? String(data.chartSpec.unit).slice(0, 16) : currency,
                  data: data.chartSpec.data.slice(0, 12).map((d) => ({
                    label: String(d.label).slice(0, 24),
                    value: Number.isFinite(Number(d.value)) ? Number(Number(d.value).toFixed(2)) : 0,
                    ...(Number.isFinite(Number(d.secondaryValue))
                      ? { secondaryValue: Number(Number(d.secondaryValue).toFixed(2)) }
                      : {}),
                  })),
                }
              : null;

          return {
            answer: String(data.answer || 'I could not compute an insight from the current data.').slice(0, 3800),
            highlights: Array.isArray(data.highlights)
              ? data.highlights.slice(0, 3).map((h) => String(h).slice(0, 220))
              : [],
            followUps: Array.isArray(data.followUps)
              ? data.followUps.slice(0, 3).map((f) => String(f).slice(0, 120))
              : [],
            chartSpec: normalizedChart,
          };
        })
      );

      res.json(report);
    } catch (error: unknown) {
      const raw = error instanceof Error ? error.message : '';
      const isRateLimited = raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED');
      const status = isRateLimited ? 429 : 502;
      res.status(status).json({
        error: isRateLimited
          ? 'AI analyst is busy right now. Please wait a moment and try again.'
          : 'Could not generate financial insight right now. Please retry.',
      });
    }
  });

  if (IS_PROD) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    // Ensure vite.config.ts evaluates hmr: false and disable Vite WS
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Serve a WebSocket-free /@vite/client shim when HMR is disabled so CSS injection works with zero WebSocket errors
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
class ErrorOverlay {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`);
    });

    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Strata server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Strata server:', err);
  process.exit(1);
});
