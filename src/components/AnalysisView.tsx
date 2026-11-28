import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileJson,
  FileSpreadsheet,
  Printer,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useVault } from '../context/VaultContext';
import {
  AnalysisRangeMode,
  computeCategorySlice,
  computeRangeTrendSeries,
  filterTransactionsByRange,
} from '../lib/analytics';
import { exportMonthlyCsv } from '../lib/bankSync';
import { encryptField } from '../lib/crypto';
import {
  CURRENCY_SYMBOLS,
  Transaction,
  formatCurrency,
  formatShortDay,
} from '../types/finance';
import { CategoryIcon } from './CategoryIcon';

interface AnalysisViewProps {
  onSelectTransaction?: (tx: Transaction) => void;
}

export const AnalysisView: React.FC<AnalysisViewProps> = ({ onSelectTransaction }) => {
  const { transactions, accounts, profile, showToast } = useVault();

  const [rangeMode, setRangeMode] = useState<AnalysisRangeMode>('month');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [customEnd, setCustomEnd] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  // Single unified lens across summary, categories, and trends
  const [focusKind, setFocusKind] = useState<'expense' | 'income'>('expense');
  const [trendChartType, setTrendChartType] = useState<'bars' | 'cumulative'>('bars');
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [showExportSheet, setShowExportSheet] = useState(false);

  const rangeResult = useMemo(
    () => filterTransactionsByRange(transactions, rangeMode, anchorDate, customStart, customEnd),
    [transactions, rangeMode, anchorDate, customStart, customEnd]
  );

  const summary = useMemo(() => {
    let spending = 0;
    let income = 0;
    let expenseCount = 0;
    let incomeCount = 0;
    for (const tx of rangeResult.items) {
      if (tx.type === 'expense') {
        spending += Math.abs(tx.amount);
        expenseCount += 1;
      } else if (tx.type === 'income') {
        income += Math.abs(tx.amount);
        incomeCount += 1;
      }
    }
    return {
      spending: Number(spending.toFixed(2)),
      income: Number(income.toFixed(2)),
      net: Number((income - spending).toFixed(2)),
      count: expenseCount + incomeCount,
      expenseCount,
      incomeCount,
    };
  }, [rangeResult.items]);

  const categorySlices = useMemo(
    () => computeCategorySlice(rangeResult.items, focusKind),
    [rangeResult.items, focusKind]
  );

  const expandedCategoryTxs = useMemo(() => {
    if (!expandedCategory) return [];
    return rangeResult.items
      .filter((t) => t.type === focusKind && t.category === expandedCategory)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [rangeResult.items, focusKind, expandedCategory]);

  const dailyTrends = useMemo(
    () =>
      computeRangeTrendSeries(
        transactions,
        rangeMode,
        anchorDate,
        focusKind,
        customStart,
        customEnd
      ),
    [transactions, rangeMode, anchorDate, focusKind, customStart, customEnd]
  );

  const hasProjection = useMemo(
    () => dailyTrends.some((pt) => pt.projected !== null),
    [dailyTrends]
  );

  const averagePerBucket = useMemo(() => {
    const activePoints = dailyTrends.filter((pt) => pt.cumulative !== null);
    if (activePoints.length === 0) return 0;
    const total = activePoints.reduce((s, p) => s + p.daily, 0);
    return Number((total / activePoints.length).toFixed(2));
  }, [dailyTrends]);

  const trendTickInterval = rangeMode === 'week' || rangeMode === 'year' ? 0 : 'preserveStartEnd';

  const stepPeriod = (dir: -1 | 1) => {
    setExpandedCategory(null);
    setAnchorDate((prev) => {
      const next = new Date(prev);
      if (rangeMode === 'week') next.setDate(next.getDate() + dir * 7);
      else if (rangeMode === 'year') next.setFullYear(next.getFullYear() + dir);
      else next.setMonth(next.getMonth() + dir);
      return next;
    });
  };

  const handleExportCsv = () => {
    exportMonthlyCsv(rangeResult.items, accounts, 'all', profile.currency);
    setShowExportSheet(false);
    showToast('CSV report downloaded', `${rangeResult.items.length} entries exported.`, 'success');
  };

  const handleExportEncryptedJson = async () => {
    const payload = JSON.stringify({
      period: rangeResult.title,
      currency: profile.currency,
      summary,
      transactions: rangeResult.items,
    });
    const ciphertext = await encryptField(payload, profile.userId);
    const blob = new Blob(
      [
        JSON.stringify(
          { format: 'strata-aes-256-gcm', period: rangeResult.title, ciphertext },
          null,
          2
        ),
      ],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `strata-encrypted-backup-${rangeResult.startIso}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setShowExportSheet(false);
    showToast('Encrypted backup saved', 'AES-256-GCM JSON report downloaded.', 'success');
  };

  const handlePrintPdf = () => {
    setShowExportSheet(false);
    window.setTimeout(() => window.print(), 120);
  };

  const currencySymbol = CURRENCY_SYMBOLS[profile.currency] || '₹';
  const isDark = profile.theme === 'dark';
  const gridStroke = isDark ? '#262A35' : '#E2E5EC';
  const tickColor = isDark ? '#8C93A4' : '#646B78';
  const focusColor = focusKind === 'expense' ? '#F06A6A' : '#4ADE80';
  const focusTotal = focusKind === 'expense' ? summary.spending : summary.income;
  const topSlice = categorySlices[0];

  return (
    <div className="space-y-5 pb-24">
      {/* Header */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8]">
            Analysis
          </h1>
          <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5">
            {summary.count} {summary.count === 1 ? 'transaction' : 'transactions'} in period
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowExportSheet(true)}
          aria-label="Export report"
          className="min-h-[44px] px-3.5 rounded-xl bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] hover:border-[#38BDF8] inline-flex items-center gap-1.5 transition-colors cursor-pointer no-print shrink-0"
        >
          <Download className="w-4 h-4" />
          <span>Export</span>
        </button>
      </header>

      {/* Unified Period & Range Card */}
      <section className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-4 sm:p-5 space-y-4">
        {/* Range Mode Segmented Control */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#EEF0F5] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] no-print">
          {(['week', 'month', 'year', 'custom'] as AnalysisRangeMode[]).map((m) => {
            const active = rangeMode === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setRangeMode(m);
                  setExpandedCategory(null);
                }}
                className={`min-h-[38px] rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#262B36] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
                    : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
                }`}
              >
                {m}
              </button>
            );
          })}
        </div>

        {/* Period Navigator OR Custom Dates */}
        {rangeMode === 'custom' ? (
          <div className="grid grid-cols-2 gap-3 no-print">
            <div>
              <label
                htmlFor="analysis-from"
                className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1"
              >
                From
              </label>
              <input
                id="analysis-from"
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-[#F6F7FA] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] px-3 text-xs font-mono text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>
            <div>
              <label
                htmlFor="analysis-to"
                className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1"
              >
                To
              </label>
              <input
                id="analysis-to"
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-[#F6F7FA] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] px-3 text-xs font-mono text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              aria-label="Previous period"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#646B78] dark:text-[#A0A8B8] hover:bg-[#EEF0F5] dark:hover:bg-[#222630] transition-colors cursor-pointer no-print"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <p className="text-base font-bold text-[#111318] dark:text-[#F4F5F8] text-center">
              {rangeResult.title}
            </p>

            <button
              type="button"
              onClick={() => stepPeriod(1)}
              aria-label="Next period"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#646B78] dark:text-[#A0A8B8] hover:bg-[#EEF0F5] dark:hover:bg-[#222630] transition-colors cursor-pointer no-print"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        )}

        {/* Interactive Summary Row (Tap Spent or Income to switch analysis lens) */}
        <div className="pt-4 border-t border-[#E2E5EC] dark:border-[#242834] grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              setFocusKind('expense');
              setExpandedCategory(null);
            }}
            className={`rounded-xl px-2.5 py-2.5 text-left transition-colors cursor-pointer ${
              focusKind === 'expense'
                ? 'bg-[#F06A6A]/10 ring-1 ring-[#F06A6A]/35'
                : 'hover:bg-[#F6F7FA] dark:hover:bg-[#1E222B]'
            }`}
          >
            <p className="text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">Spent</p>
            <p className="mt-1 text-base sm:text-xl font-bold font-mono tabular-nums text-[#F06A6A] truncate">
              {formatCurrency(summary.spending, profile.currency)}
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setFocusKind('income');
              setExpandedCategory(null);
            }}
            className={`rounded-xl px-2.5 py-2.5 text-left transition-colors cursor-pointer ${
              focusKind === 'income'
                ? 'bg-[#4ADE80]/10 ring-1 ring-[#4ADE80]/35'
                : 'hover:bg-[#F6F7FA] dark:hover:bg-[#1E222B]'
            }`}
          >
            <p className="text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">Income</p>
            <p className="mt-1 text-base sm:text-xl font-bold font-mono tabular-nums text-[#4ADE80] truncate">
              {formatCurrency(summary.income, profile.currency)}
            </p>
          </button>

          <div className="rounded-xl px-2.5 py-2.5 text-left">
            <p className="text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">Net</p>
            <p
              className={`mt-1 text-base sm:text-xl font-bold font-mono tabular-nums truncate ${
                summary.net < 0
                  ? 'text-[#F06A6A]'
                  : summary.net > 0
                    ? 'text-[#4ADE80]'
                    : 'text-[#111318] dark:text-[#F4F5F8]'
              }`}
            >
              {summary.net > 0 ? '+' : ''}
              {formatCurrency(summary.net, profile.currency)}
            </p>
          </div>
        </div>
      </section>

      {/* Main 2-Column Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Category Breakdown Card */}
        <section className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#111318] dark:text-[#F4F5F8]">
                {focusKind === 'expense' ? 'Spending by Category' : 'Income by Category'}
              </h2>
              <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5">
                {categorySlices.length > 0
                  ? `${categorySlices.length} ${categorySlices.length === 1 ? 'category' : 'categories'} · Tap to inspect`
                  : 'No entries in this period'}
              </p>
            </div>
            <span className="text-sm font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8]">
              {formatCurrency(focusTotal, profile.currency)}
            </span>
          </div>

          {categorySlices.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#646B78] dark:text-[#8C93A4]">
              No {focusKind === 'expense' ? 'spending' : 'income'} entries recorded for {rangeResult.title}.
            </div>
          ) : (
            <>
              <div className="relative h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categorySlices}
                      dataKey="amount"
                      nameKey="category"
                      cx="50%"
                      cy="50%"
                      innerRadius="62%"
                      outerRadius="88%"
                      paddingAngle={categorySlices.length > 1 ? 2 : 0}
                      stroke="none"
                    >
                      {categorySlices.map((slice) => (
                        <Cell key={slice.category} fill={slice.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: unknown) => [
                        formatCurrency(Number(val) || 0, profile.currency),
                        focusKind === 'expense' ? 'Spent' : 'Earned',
                      ]}
                      contentStyle={{
                        backgroundColor: isDark ? '#0E1014' : '#FFFFFF',
                        borderColor: isDark ? '#262A35' : '#E2E5EC',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>

                {/* Donut Center KPI */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-10">
                  <span className="text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4] truncate max-w-[130px]">
                    {topSlice?.category}
                  </span>
                  <span className="text-xl font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8]">
                    {topSlice?.sharePct}%
                  </span>
                </div>
              </div>

              {/* Interactive Category List */}
              <div className="divide-y divide-[#E2E5EC]/70 dark:divide-[#242834]">
                {categorySlices.map((slice) => {
                  const isExpanded = expandedCategory === slice.category;
                  return (
                    <div key={slice.category} className="py-1">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCategory((prev) =>
                            prev === slice.category ? null : slice.category
                          )
                        }
                        aria-expanded={isExpanded}
                        className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:opacity-90 transition-opacity cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span
                            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${slice.color}20` }}
                          >
                            <CategoryIcon category={slice.category} size={18} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-medium text-[#111318] dark:text-[#F4F5F8] truncate">
                                {slice.category}
                              </p>
                              <span className="text-sm font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] shrink-0">
                                {formatCurrency(slice.amount, profile.currency)}
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2.5">
                              <div className="flex-1 h-1 rounded-full bg-[#EEF0F5] dark:bg-[#242934] overflow-hidden">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${Math.max(4, slice.sharePct)}%`,
                                    backgroundColor: slice.color,
                                  }}
                                />
                              </div>
                              <span className="text-[11px] font-mono tabular-nums text-[#646B78] dark:text-[#8C93A4] shrink-0">
                                {slice.sharePct}% · {slice.count}
                              </span>
                            </div>
                          </div>
                        </div>

                        <ChevronDown
                          className={`w-4 h-4 text-[#8C93A4] shrink-0 transition-transform ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>

                      {/* Inline Category Transactions Drill-Down */}
                      {isExpanded && expandedCategoryTxs.length > 0 && (
                        <div className="pb-2 pl-12 pr-1 space-y-1">
                          {expandedCategoryTxs.map((tx) => (
                            <button
                              key={tx.id}
                              type="button"
                              onClick={() => onSelectTransaction?.(tx)}
                              className="w-full py-2 px-2.5 rounded-xl flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FA] dark:hover:bg-[#1E222B] transition-colors cursor-pointer"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-[#111318] dark:text-[#F4F5F8] truncate">
                                  {tx.merchant}
                                </p>
                                <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                                  {formatShortDay(tx.date)}
                                  {tx.paymentModeLabel ? ` · ${tx.paymentModeLabel}` : ''}
                                </p>
                              </div>
                              <span className="text-xs font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] shrink-0">
                                {formatCurrency(Math.abs(tx.amount), profile.currency)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* Simplified Single-Canvas Trend Card */}
        <section className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#111318] dark:text-[#F4F5F8]">
                {focusKind === 'expense' ? 'Spending Trend' : 'Income Trend'}
              </h2>
              <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5 font-mono tabular-nums">
                Avg {formatCurrency(averagePerBucket, profile.currency)}/
                {rangeMode === 'year' ? 'mo' : 'day'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF0F5] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] shrink-0 no-print">
              <button
                type="button"
                onClick={() => setTrendChartType('bars')}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  trendChartType === 'bars'
                    ? 'bg-white dark:bg-[#262B36] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
                    : 'text-[#646B78] dark:text-[#8C93A4]'
                }`}
              >
                {rangeMode === 'year' ? 'Monthly' : 'Daily'}
              </button>
              <button
                type="button"
                onClick={() => setTrendChartType('cumulative')}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  trendChartType === 'cumulative'
                    ? 'bg-white dark:bg-[#262B36] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
                    : 'text-[#646B78] dark:text-[#8C93A4]'
                }`}
              >
                Total
              </button>
            </div>
          </div>

          {trendChartType === 'cumulative' && hasProjection && (
            <div className="flex items-center gap-4 text-[11px] text-[#646B78] dark:text-[#8C93A4]">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-0.5 rounded-full"
                  style={{ backgroundColor: focusColor }}
                />
                Actual
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 border-t-2 border-dashed border-[#F59E0B]" />
                Projected pace
              </span>
            </div>
          )}

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {trendChartType === 'bars' ? (
                <BarChart data={dailyTrends} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="dateLabel"
                    tick={{ fill: tickColor, fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    interval={trendTickInterval}
                  />
                  <YAxis
                    tick={{ fill: tickColor, fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) =>
                      `${currencySymbol}${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`
                    }
                  />
                  <Tooltip
                    formatter={(val: unknown) => [
                      formatCurrency(Number(val) || 0, profile.currency),
                      rangeMode === 'year'
                        ? focusKind === 'expense'
                          ? 'Monthly Spend'
                          : 'Monthly Income'
                        : focusKind === 'expense'
                          ? 'Daily Spend'
                          : 'Daily Income',
                    ]}
                    contentStyle={{
                      backgroundColor: isDark ? '#0E1014' : '#FFFFFF',
                      borderColor: isDark ? '#262A35' : '#E2E5EC',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="daily"
                    fill={focusColor}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={16}
                  />
                </BarChart>
              ) : (
                <LineChart data={dailyTrends} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="dateLabel"
                    tick={{ fill: tickColor, fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    interval={trendTickInterval}
                  />
                  <YAxis
                    tick={{ fill: tickColor, fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) =>
                      `${currencySymbol}${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`
                    }
                  />
                  <Tooltip
                    formatter={(val: unknown, name: unknown) => [
                      formatCurrency(Number(val) || 0, profile.currency),
                      name === 'projected' ? 'Projected' : 'Cumulative',
                    ]}
                    contentStyle={{
                      backgroundColor: isDark ? '#0E1014' : '#FFFFFF',
                      borderColor: isDark ? '#262A35' : '#E2E5EC',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="cumulative"
                    stroke={focusColor}
                    strokeWidth={2.5}
                    dot={{
                      r: 3,
                      fill: isDark ? '#171A21' : '#FFFFFF',
                      stroke: focusColor,
                      strokeWidth: 2,
                    }}
                    activeDot={{ r: 5 }}
                    connectNulls={false}
                  />
                  {hasProjection && (
                    <Line
                      type="monotone"
                      dataKey="projected"
                      stroke="#F59E0B"
                      strokeWidth={2}
                      strokeDasharray="5 5"
                      dot={false}
                      connectNulls
                    />
                  )}
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Export Report Bottom Sheet */}
      {showExportSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] no-print"
          onClick={() => setShowExportSheet(false)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#111318] dark:text-[#F4F5F8]">
                  Export Report
                </h2>
                <p className="text-xs text-[#646B78] dark:text-[#8C93A4]">{rangeResult.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowExportSheet(false)}
                aria-label="Close export menu"
                className="w-9 h-9 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={handleExportCsv}
                className="w-full min-h-[54px] px-4 rounded-2xl bg-[#F6F7FA] dark:bg-[#222630] hover:border-[#38BDF8] border border-transparent flex items-center gap-3 text-left transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-5 h-5 text-[#4ADE80] shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F5F8]">
                    Download CSV Spreadsheet
                  </p>
                  <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                    Compatible with Excel, Numbers & Google Sheets
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={handlePrintPdf}
                className="w-full min-h-[54px] px-4 rounded-2xl bg-[#F6F7FA] dark:bg-[#222630] hover:border-[#38BDF8] border border-transparent flex items-center gap-3 text-left transition-colors cursor-pointer"
              >
                <Printer className="w-5 h-5 text-[#38BDF8] shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F5F8]">
                    Print / Save as PDF
                  </p>
                  <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                    Clean visual summary with charts and totals
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleExportEncryptedJson()}
                className="w-full min-h-[54px] px-4 rounded-2xl bg-[#F6F7FA] dark:bg-[#222630] hover:border-[#38BDF8] border border-transparent flex items-center gap-3 text-left transition-colors cursor-pointer"
              >
                <FileJson className="w-5 h-5 text-[#A78BFA] shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F5F8]">
                    Encrypted JSON Vault Backup
                  </p>
                  <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                    AES-256-GCM encrypted snapshot of this period
                  </p>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
