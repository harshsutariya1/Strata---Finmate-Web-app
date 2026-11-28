export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'CHF' | 'CAD' | 'AUD' | 'JPY';

export type AccountType = 'cash' | 'bank' | 'wallet' | 'credit' | 'credit_line';

export function isCreditAccount(type: AccountType): boolean {
  return type === 'credit' || type === 'credit_line';
}

export type TransactionType = 'expense' | 'income' | 'transfer' | 'adjustment';

export type MainTab = 'home' | 'analysis' | 'accounts' | 'more';

export interface CategoryMeta {
  name: string;
  color: string;
  iconKey:
    | 'others'
    | 'food'
    | 'shopping'
    | 'travel'
    | 'entertainment'
    | 'medical'
    | 'personal'
    | 'education'
    | 'bills'
    | 'investments'
    | 'rent'
    | 'taxes'
    | 'insurance'
    | 'gifts'
    | 'salary'
    | 'freelance'
    | 'cashback'
    | 'refund';
  kind: 'expense' | 'income';
}

export const EXPENSE_CATEGORY_LIST: CategoryMeta[] = [
  { name: 'Others', color: '#94A3B8', iconKey: 'others', kind: 'expense' },
  { name: 'Food and Dining', color: '#F59E0B', iconKey: 'food', kind: 'expense' },
  { name: 'Shopping', color: '#38BDF8', iconKey: 'shopping', kind: 'expense' },
  { name: 'Travelling', color: '#A78BFA', iconKey: 'travel', kind: 'expense' },
  { name: 'Entertainment', color: '#84CC16', iconKey: 'entertainment', kind: 'expense' },
  { name: 'Medical', color: '#F87171', iconKey: 'medical', kind: 'expense' },
  { name: 'Personal Care', color: '#FB923C', iconKey: 'personal', kind: 'expense' },
  { name: 'Education', color: '#C084FC', iconKey: 'education', kind: 'expense' },
  { name: 'Bills and Utilities', color: '#FB7185', iconKey: 'bills', kind: 'expense' },
  { name: 'Investments', color: '#4ADE80', iconKey: 'investments', kind: 'expense' },
  { name: 'Rent', color: '#5EEAD4', iconKey: 'rent', kind: 'expense' },
  { name: 'Taxes', color: '#CBD5E1', iconKey: 'taxes', kind: 'expense' },
  { name: 'Insurance', color: '#60A5FA', iconKey: 'insurance', kind: 'expense' },
  { name: 'Gifts and Donation', color: '#2DD4BF', iconKey: 'gifts', kind: 'expense' },
];

export const INCOME_CATEGORY_LIST: CategoryMeta[] = [
  { name: 'Salary', color: '#4ADE80', iconKey: 'salary', kind: 'income' },
  { name: 'Freelance', color: '#38BDF8', iconKey: 'freelance', kind: 'income' },
  { name: 'Investments', color: '#A78BFA', iconKey: 'investments', kind: 'income' },
  { name: 'Cashback', color: '#F59E0B', iconKey: 'cashback', kind: 'income' },
  { name: 'Refund', color: '#2DD4BF', iconKey: 'refund', kind: 'income' },
  { name: 'Gifts and Donation', color: '#FB7185', iconKey: 'gifts', kind: 'income' },
  { name: 'Others', color: '#94A3B8', iconKey: 'others', kind: 'income' },
];

export const ALL_CATEGORIES: CategoryMeta[] = [
  ...EXPENSE_CATEGORY_LIST,
  ...INCOME_CATEGORY_LIST.filter((i) => !EXPENSE_CATEGORY_LIST.some((e) => e.name === i.name)),
];

export const CATEGORY_COLOR_MAP: Record<string, string> = Object.fromEntries(
  ALL_CATEGORIES.map((c) => [c.name, c.color])
);

const CUSTOM_CATEGORY_PALETTE = [
  '#38BDF8',
  '#A78BFA',
  '#F59E0B',
  '#4ADE80',
  '#FB7185',
  '#2DD4BF',
  '#F472B6',
  '#818CF8',
  '#34D399',
  '#FB923C',
];

export function getCategoryColor(name: string): string {
  if (CATEGORY_COLOR_MAP[name]) return CATEGORY_COLOR_MAP[name];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return CUSTOM_CATEGORY_PALETTE[hash % CUSTOM_CATEGORY_PALETTE.length];
}

export const DEFAULT_TAGS = ['groceries', 'vacation 🌴', 'amazon 📦', 'business'];

export const CURRENCIES: CurrencyCode[] = ['INR', 'USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY'];

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  CHF: 'CHF ',
  CAD: 'C$',
  AUD: 'A$',
  JPY: '¥',
};

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Cash',
  bank: 'Bank Account',
  wallet: 'Wallets',
  credit: 'Credit Card',
  credit_line: 'Credit Line',
};

export interface EmiPlan {
  id: string;
  title: string;
  totalAmount: number;
  monthlyAmount: number;
  totalMonths: number;
  paidMonths: number;
  startDate: string; // YYYY-MM-DD
  dueDay: number; // 1-31
  interestRate?: number;
}

export interface UserProfile {
  userId: string;
  displayName: string;
  email: string;
  currency: CurrencyCode;
  monthlyBudget: number;
  theme: 'dark' | 'light';
  showBalances?: boolean;
  alertThreshold: number;
  budgetWarningPct: number;
  pushEnabled: boolean;
  biometricEnabled: boolean;
  webauthnCredentialId?: string;
  pinHash?: string;
  pinSalt?: string;
  customCategories?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BankAccount {
  id: string;
  userId: string;
  institution: string;
  name: string;
  type: AccountType;
  mask?: string;
  balance: number;
  currency: CurrencyCode;
  linkedModes?: string[];
  creditLimit?: number;
  billingDay?: number;
  dueDay?: number;
  interestRate?: number;
  emiPlans?: EmiPlan[];
  encryptedMeta?: string;
  status: 'connected' | 'syncing' | 'paused';
  lastSyncedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Transaction {
  id: string;
  userId: string;
  accountId: string;
  toAccountId?: string | null;
  paymentModeLabel?: string;
  merchant: string;
  amount: number;
  type: TransactionType;
  category: string;
  date: string; // YYYY-MM-DD
  time?: string; // e.g., "09:09 PM"
  month: string; // YYYY-MM
  tags?: string[];
  attachmentName?: string;
  recurring: boolean;
  source: 'bank_sync' | 'csv_import' | 'pdf_import' | 'manual' | 'ai_voice';
  categorizedBy: 'ai' | 'manual' | 'rule';
  encryptedNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type StatementScope = 'auto' | 'multi_account' | 'single_account';

export interface ParsedStatementTransaction {
  tempId: string;
  date: string;
  time: string;
  merchant: string;
  amount: number;
  type: 'expense' | 'income' | 'transfer';
  category: string;
  suggestedNewCategory?: string;
  categoryMatchStatus: 'matched' | 'suggested_new';
  categoryMatchReason?: string;
  detectedAccountName: string;
  detectedAccountType: AccountType;
  detectedAccountMask?: string;
  paymentModeMissing: boolean;
  paymentChannel: string;
  toAccountName?: string;
  matchedAccountId?: string;
  accountMatchReason?: string;
  recurring: boolean;
  tags: string[];
}

export interface ParsedStatementResult {
  issuer: string;
  statementScope: 'multi_account' | 'single_account';
  periodLabel: string;
  skippedFailedCount: number;
  transactions: ParsedStatementTransaction[];
}

export type ParsedPdfTransaction = ParsedStatementTransaction;
export type ParsedPdfStatementResult = ParsedStatementResult;

export interface CategoryBudget {
  id: string;
  userId: string;
  category: string;
  limit: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChartDatum {
  label: string;
  value: number;
  secondaryValue?: number;
}

export interface ChartSpec {
  type: 'bar' | 'area' | 'pie';
  title: string;
  subtitle?: string;
  unit?: string;
  data: ChartDatum[];
}

export interface ChatMessage {
  id: string;
  userId: string;
  role: 'user' | 'assistant';
  text: string;
  chartSpec?: ChartSpec | null;
  highlights?: string[];
  followUps?: string[];
  createdAt?: unknown;
}

export interface TransactionAlert {
  id: string;
  userId: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'alert';
  transactionId?: string;
  read: boolean;
  createdAt?: unknown;
}

export interface SyncStatusMeta {
  fromCache: boolean;
  hasPendingWrites: boolean;
  lastSyncedAt: string | null;
}

export function formatCurrency(amount: number, currency: CurrencyCode = 'INR', compact = false): string {
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: currency === 'JPY' || compact ? 0 : 2,
      maximumFractionDigits: currency === 'JPY' || compact ? 0 : 2,
      notation: compact && Math.abs(amount) >= 100000 ? 'compact' : 'standard',
    }).format(amount);
  } catch {
    const sym = CURRENCY_SYMBOLS[currency] || '₹';
    return `${sym}${amount.toFixed(2)}`;
  }
}

export function formatMonthLong(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx) || monthIdx < 0 || monthIdx > 11) {
    return monthKey;
  }
  return new Date(year, monthIdx, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

export function formatMonthLabel(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx) || monthIdx < 0 || monthIdx > 11) {
    return monthKey;
  }
  return new Date(year, monthIdx, 1).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
  });
}

export function formatShortDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
  });
}

export function formatFullDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatCurrentTime12h(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned || `id_${Date.now()}`;
}

export function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
