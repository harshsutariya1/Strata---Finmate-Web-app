import {
  BankAccount,
  CategoryBudget,
  Transaction,
  formatMonthLabel,
  getCategoryColor,
} from '../types/finance';

export interface MonthlyFlowPoint {
  month: string;
  label: string;
  income: number;
  expense: number;
  net: number;
}

export interface CategoryBreakdownItem {
  category: string;
  amount: number;
  sharePct: number;
  count: number;
  color: string;
}

export interface DailyTrendPoint {
  dateLabel: string; // e.g., "05/11"
  day: number;
  cumulative: number | null;
  projected: number | null;
  daily: number;
}

export type AnalysisRangeMode = 'week' | 'month' | 'year' | 'custom';

export function filterTransactionsByRange(
  transactions: Transaction[],
  mode: AnalysisRangeMode,
  anchorDate: Date,
  customStart?: string,
  customEnd?: string
): { items: Transaction[]; title: string; startIso: string; endIso: string } {
  const toIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  if (mode === 'week') {
    const start = new Date(anchorDate);
    const day = start.getDay();
    const diffToMon = (day + 6) % 7;
    start.setDate(start.getDate() - diffToMon);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    const sIso = toIso(start);
    const eIso = toIso(end);
    const title = `${start.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} – ${end.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`;
    return {
      items: transactions.filter((t) => t.date >= sIso && t.date <= eIso),
      title,
      startIso: sIso,
      endIso: eIso,
    };
  }

  if (mode === 'year') {
    const y = anchorDate.getFullYear();
    const sIso = `${y}-01-01`;
    const eIso = `${y}-12-31`;
    return {
      items: transactions.filter((t) => t.date.startsWith(`${y}-`)),
      title: String(y),
      startIso: sIso,
      endIso: eIso,
    };
  }

  if (mode === 'custom' && customStart && customEnd) {
    const sIso = customStart <= customEnd ? customStart : customEnd;
    const eIso = customStart <= customEnd ? customEnd : customStart;
    return {
      items: transactions.filter((t) => t.date >= sIso && t.date <= eIso),
      title: `${sIso} to ${eIso}`,
      startIso: sIso,
      endIso: eIso,
    };
  }

  // Default: Month
  const y = anchorDate.getFullYear();
  const m = anchorDate.getMonth();
  const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
  const lastDay = new Date(y, m + 1, 0).getDate();
  const title = anchorDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return {
    items: transactions.filter((t) => t.month === monthKey),
    title,
    startIso: `${monthKey}-01`,
    endIso: `${monthKey}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function computeCategorySlice(
  transactions: Transaction[],
  kind: 'expense' | 'income'
): CategoryBreakdownItem[] {
  const filtered = transactions.filter((t) => t.type === kind);
  const total = filtered.reduce((s, t) => s + Math.abs(t.amount), 0);
  const map = new Map<string, { amount: number; count: number }>();

  for (const tx of filtered) {
    const prev = map.get(tx.category) || { amount: 0, count: 0 };
    prev.amount += Math.abs(tx.amount);
    prev.count += 1;
    map.set(tx.category, prev);
  }

  return Array.from(map.entries())
    .map(([category, v]) => ({
      category,
      amount: Number(v.amount.toFixed(2)),
      count: v.count,
      sharePct: total > 0 ? Number(((v.amount / total) * 100).toFixed(1)) : 0,
      color: getCategoryColor(category),
    }))
    .sort((a, b) => b.amount - a.amount);
}

// Cumulative + projected dashed line + day-wise bars matching Screenshot 5!
export function computeDailyTrendSeries(
  transactions: Transaction[],
  anchorDate: Date,
  kind: 'expense' | 'income'
): DailyTrendPoint[] {
  const y = anchorDate.getFullYear();
  const m = anchorDate.getMonth();
  const mm = String(m + 1).padStart(2, '0');
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  const dailyBuckets = new Array<number>(daysInMonth + 1).fill(0);
  const monthKey = `${y}-${mm}`;

  let lastActiveDay = 0;
  for (const tx of transactions) {
    if (tx.month === monthKey && tx.type === kind) {
      const d = Number(tx.date.split('-')[2]);
      if (d >= 1 && d <= daysInMonth) {
        dailyBuckets[d] += Math.abs(tx.amount);
        if (d > lastActiveDay) lastActiveDay = d;
      }
    }
  }

  const now = new Date();
  const isCurrentMonth = now.getFullYear() === y && now.getMonth() === m;
  const cutoffDay = isCurrentMonth ? Math.max(now.getDate(), lastActiveDay) : daysInMonth;

  const points: DailyTrendPoint[] = [];
  let running = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    running += dailyBuckets[d];
    const dateLabel = `${String(d).padStart(2, '0')}/${mm}`;
    if (d <= cutoffDay) {
      points.push({
        dateLabel,
        day: d,
        cumulative: Number(running.toFixed(2)),
        projected: d === cutoffDay && cutoffDay < daysInMonth ? Number(running.toFixed(2)) : null,
        daily: Number(dailyBuckets[d].toFixed(2)),
      });
    } else {
      const avgPerDay = cutoffDay > 0 ? running / cutoffDay : 0;
      const projVal = running + avgPerDay * (d - cutoffDay);
      points.push({
        dateLabel,
        day: d,
        cumulative: null,
        projected: Number(projVal.toFixed(2)),
        daily: 0,
      });
    }
  }

  return points;
}

export function computeRangeTrendSeries(
  transactions: Transaction[],
  mode: AnalysisRangeMode,
  anchorDate: Date,
  kind: 'expense' | 'income',
  customStart?: string,
  customEnd?: string
): DailyTrendPoint[] {
  if (mode === 'month') {
    return computeDailyTrendSeries(transactions, anchorDate, kind);
  }

  const toIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  if (mode === 'year') {
    const y = anchorDate.getFullYear();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const buckets = new Array<number>(12).fill(0);
    let lastActiveMonth = -1;

    for (const tx of transactions) {
      if (tx.type === kind && tx.date.startsWith(`${y}-`)) {
        const mIdx = Number(tx.date.slice(5, 7)) - 1;
        if (mIdx >= 0 && mIdx < 12) {
          buckets[mIdx] += Math.abs(tx.amount);
          if (mIdx > lastActiveMonth) lastActiveMonth = mIdx;
        }
      }
    }

    const now = new Date();
    const isCurrentYear = now.getFullYear() === y;
    const cutoffMonth = isCurrentYear ? Math.max(now.getMonth(), lastActiveMonth) : 11;

    let running = 0;
    return monthNames.map((label, idx) => {
      running += buckets[idx];
      if (idx <= cutoffMonth) {
        return {
          dateLabel: label,
          day: idx + 1,
          cumulative: Number(running.toFixed(2)),
          projected: idx === cutoffMonth && cutoffMonth < 11 ? Number(running.toFixed(2)) : null,
          daily: Number(buckets[idx].toFixed(2)),
        };
      }
      const avgPerMonth = cutoffMonth >= 0 ? running / (cutoffMonth + 1) : 0;
      const proj = running + avgPerMonth * (idx - cutoffMonth);
      return {
        dateLabel: label,
        day: idx + 1,
        cumulative: null,
        projected: Number(proj.toFixed(2)),
        daily: 0,
      };
    });
  }

  // Week or Custom range — bucket day by day (capped at 90 days for chart clarity)
  let start: Date;
  let end: Date;
  if (mode === 'week') {
    start = new Date(anchorDate);
    const diffToMon = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - diffToMon);
    end = new Date(start);
    end.setDate(start.getDate() + 6);
  } else {
    const sStr = customStart && customEnd ? (customStart <= customEnd ? customStart : customEnd) : toIso(anchorDate);
    const eStr = customStart && customEnd ? (customStart <= customEnd ? customEnd : customStart) : toIso(anchorDate);
    const [sy, sm, sd] = sStr.split('-').map(Number);
    const [ey, em, ed] = eStr.split('-').map(Number);
    start = new Date(sy || anchorDate.getFullYear(), (sm || 1) - 1, sd || 1);
    end = new Date(ey || anchorDate.getFullYear(), (em || 1) - 1, ed || 1);
  }

  const dailyMap = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.type === kind) {
      dailyMap.set(tx.date, (dailyMap.get(tx.date) || 0) + Math.abs(tx.amount));
    }
  }

  const points: DailyTrendPoint[] = [];
  const cursor = new Date(start);
  let running = 0;
  let idx = 0;
  while (cursor <= end && idx < 90) {
    const iso = toIso(cursor);
    const val = dailyMap.get(iso) || 0;
    running += val;
    const label = `${String(cursor.getDate()).padStart(2, '0')}/${String(cursor.getMonth() + 1).padStart(2, '0')}`;
    points.push({
      dateLabel: label,
      day: idx + 1,
      cumulative: Number(running.toFixed(2)),
      projected: null,
      daily: Number(val.toFixed(2)),
    });
    cursor.setDate(cursor.getDate() + 1);
    idx++;
  }

  return points;
}

export function computeMonthlySeries(transactions: Transaction[], maxMonths = 6): MonthlyFlowPoint[] {
  const map = new Map<string, { income: number; expense: number }>();
  const now = new Date();
  for (let i = maxMonths - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    map.set(key, { income: 0, expense: 0 });
  }

  for (const tx of transactions) {
    if (tx.type !== 'expense' && tx.type !== 'income') continue;
    if (!map.has(tx.month)) map.set(tx.month, { income: 0, expense: 0 });
    const bucket = map.get(tx.month)!;
    if (tx.type === 'income') bucket.income += Math.abs(tx.amount);
    else bucket.expense += Math.abs(tx.amount);
  }

  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-maxMonths)
    .map(([month, vals]) => ({
      month,
      label: formatMonthLabel(month).split(' ')[0],
      income: Number(vals.income.toFixed(2)),
      expense: Number(vals.expense.toFixed(2)),
      net: Number((vals.income - vals.expense).toFixed(2)),
    }));
}

export function buildPrivacyStrippedAIContext(
  transactions: Transaction[],
  accounts: BankAccount[],
  budgets: CategoryBudget[],
  activeMonth: string,
  monthlyBudget: number
) {
  const totalBalance = Number(accounts.reduce((s, a) => s + a.balance, 0).toFixed(2));
  const monthlySeries = computeMonthlySeries(transactions, 6).map((m) => ({
    month: m.month,
    income: m.income,
    expense: m.expense,
    net: m.net,
  }));

  const monthExpenses = transactions.filter((t) => t.month === activeMonth && t.type === 'expense');
  const catMap = new Map<string, { spent: number; count: number }>();
  for (const t of monthExpenses) {
    const cur = catMap.get(t.category) || { spent: 0, count: 0 };
    cur.spent += Math.abs(t.amount);
    cur.count += 1;
    catMap.set(t.category, cur);
  }
  const budgetLookup = new Map(budgets.map((b) => [b.category, b.limit]));

  const categoryBreakdown = Array.from(catMap.entries()).map(([category, v]) => ({
    category,
    spent: Number(v.spent.toFixed(2)),
    budget: budgetLookup.get(category) ?? 0,
    count: v.count,
  }));

  const merchMap = new Map<string, { total: number; count: number; category: string }>();
  for (const t of monthExpenses) {
    const cur = merchMap.get(t.merchant) || { total: 0, count: 0, category: t.category };
    cur.total += Math.abs(t.amount);
    cur.count += 1;
    merchMap.set(t.merchant, cur);
  }
  const topMerchants = Array.from(merchMap.entries())
    .map(([merchant, v]) => ({
      merchant,
      total: Number(v.total.toFixed(2)),
      count: v.count,
      category: v.category,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 12);

  const recentTransactions = [...transactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 60)
    .map((t) => ({
      date: t.date,
      merchant: t.merchant,
      amount: Math.abs(t.amount),
      type: t.type,
      category: t.category,
      recurring: t.recurring,
    }));

  return {
    activeMonth,
    monthlyBudget,
    totalBalance,
    monthlySeries,
    categoryBreakdown,
    topMerchants,
    recentTransactions,
  };
}
