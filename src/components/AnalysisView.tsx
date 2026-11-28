import React, { useMemo, useState } from 'react';
import {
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
import { CURRENCY_SYMBOLS, formatCurrency } from '../types/finance';
import { CategoryIcon } from './CategoryIcon';

export const AnalysisView: React.FC = () => {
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

  const [categoryKind, setCategoryKind] = useState<'expense' | 'income'>('expense');
  const [trendKind, setTrendKind] = useState<'expense' | 'income'>('expense');
  const [showExportSheet, setShowExportSheet] = useState(false);

  const rangeResult = useMemo(
    () => filterTransactionsByRange(transactions, rangeMode, anchorDate, customStart, customEnd),
    [transactions, rangeMode, anchorDate, customStart, customEnd]
  );

  const summary = useMemo(() => {
    let spending = 0;
    let income = 0;
    let count = 0;
    for (const tx of rangeResult.items) {
      if (tx.type === 'expense') {
        spending += Math.abs(tx.amount);
        count++;
      } else if (tx.type === 'income') {
        income += Math.abs(tx.amount);
        count++;
      }
    }
    return {
      spending: Number(spending.toFixed(2)),
      income: Number(income.toFixed(2)),
      net: Number((income - spending).toFixed(2)),
      count,
    };
  }, [rangeResult.items]);

  const categorySlices = useMemo(
    () => computeCategorySlice(rangeResult.items, categoryKind),
    [rangeResult.items, categoryKind]
  );

  const dailyTrends = useMemo(
    () =>
      computeRangeTrendSeries(
        transactions,
        rangeMode,
        anchorDate,
        trendKind,
        customStart,
        customEnd
      ),
    [transactions, rangeMode, anchorDate, trendKind, customStart, customEnd]
  );

  const hasProjection = useMemo(
    () => dailyTrends.some((pt) => pt.projected !== null),
    [dailyTrends]
  );

  const trendTickInterval = rangeMode === 'week' || rangeMode === 'year' ? 0 : 'preserveStartEnd';

  const stepPeriod = (dir: -1 | 1) => {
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
      [JSON.stringify({ format: 'strata-aes-256-gcm', period: rangeResult.title, ciphertext }, null, 2)],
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
  const trendPrimaryColor = trendKind === 'expense' ? '#F06A6A' : '#4ADE80';

  const topSlice = categorySlices[0];

  return (
    <div className="space-y-5 pb-24">
      {/* Header matching Screenshots 5 & 8 */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <h1 className="text-2xl font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8]">
          Analysis
        </h1>
        <button
          type="button"
          onClick={() => setShowExportSheet(true)}
          aria-label="Export monthly report"
          className="w-10 h-10 rounded-full bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:border-[#38BDF8] transition-colors cursor-pointer no-print"
        >
          <Download className="w-4 h-4" />
        </button>
      </header>

      {/* Period Switcher: Week | Month | Year | Custom */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-[#EEF0F5] dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] no-print">
        {(['week', 'month', 'year', 'custom'] as AnalysisRangeMode[]).map((m) => {
          const active = rangeMode === m;
          return (
            <button
              key={m}
              type="button"
              onClick={() => setRangeMode(m)}
              className={`min-h-[38px] rounded-full text-xs sm:text-sm font-semibold capitalize transition-all cursor-pointer ${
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

      {/* Custom Date Inputs */}
      {rangeMode === 'custom' && (
        <div className="grid grid-cols-2 gap-3 rounded-2xl bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-3.5 no-print">
          <div>
            <label className="block text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4] mb-1">
              From
            </label>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="w-full min-h-[38px] rounded-xl bg-[#F6F7FA] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] px-3 text-xs text-[#111318] dark:text-[#F4F5F8]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4] mb-1">
              To
            </label>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="w-full min-h-[38px] rounded-xl bg-[#F6F7FA] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] px-3 text-xs text-[#111318] dark:text-[#F4F5F8]"
            />
          </div>
        </div>
      )}

      {/* Date Range Navigator Card matching Screenshot 8 */}
      <div className="rounded-full bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] px-3 py-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => stepPeriod(-1)}
          disabled={rangeMode === 'custom'}
          aria-label="Previous period"
          className="w-9 h-9 rounded-full flex items-center justify-center text-[#646B78] dark:text-[#A0A8B8] hover:bg-[#EEF0F5] dark:hover:bg-[#222630] disabled:opacity-30 cursor-pointer no-print"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="text-center">
          <p className="text-sm sm:text-base font-bold text-[#111318] dark:text-[#F4F5F8]">
            {rangeResult.title}
          </p>
          <p className="text-[10px] font-semibold tracking-widest uppercase text-[#646B78] dark:text-[#8C93A4] mt-0.5">
            {summary.count} {summary.count === 1 ? 'TRANSACTION' : 'TRANSACTIONS'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => stepPeriod(1)}
          disabled={rangeMode === 'custom'}
          aria-label="Next period"
          className="w-9 h-9 rounded-full flex items-center justify-center text-[#646B78] dark:text-[#A0A8B8] hover:bg-[#EEF0F5] dark:hover:bg-[#222630] disabled:opacity-30 cursor-pointer no-print"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Hero Summary Card (SPENDING / INCOME / Net Balance) matching Screenshot 8 */}
      <section className="analysis-hero-glow rounded-[26px] border border-[#E2E5EC] dark:border-[#262A35] p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-2 divide-x divide-[#E2E5EC] dark:divide-[#262A35]">
          <div className="pr-4 text-center">
            <p className="text-[11px] font-bold tracking-widest uppercase text-[#646B78] dark:text-[#8C93A4]">
              SPENDING
            </p>
            <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#F06A6A]">
              {formatCurrency(summary.spending, profile.currency)}
            </p>
          </div>
          <div className="pl-4 text-center">
            <p className="text-[11px] font-bold tracking-widest uppercase text-[#646B78] dark:text-[#8C93A4]">
              INCOME
            </p>
            <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#4ADE80]">
              {formatCurrency(summary.income, profile.currency)}
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-[#F1F3F8] dark:bg-[#0E1014]/85 border border-[#E2E5EC]/80 dark:border-[#262A35] px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-[#646B78] dark:text-[#9CA3B5]">
            Net Balance
          </span>
          <span
            className={`text-sm font-bold font-mono tabular-nums ${
              summary.net < 0
                ? 'text-[#F06A6A]'
                : summary.net > 0
                  ? 'text-[#4ADE80]'
                  : 'text-[#111318] dark:text-[#F4F5F8]'
            }`}
          >
            {summary.net > 0 ? '+' : ''}
            {formatCurrency(summary.net, profile.currency)}
          </span>
        </div>
      </section>

      {/* Main Charts Grid: Categories + Trends */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Categories Donut Card matching Screenshot 8 */}
        <section className="rounded-[26px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[#111318] dark:text-[#F4F5F8]">Categories</h2>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#EEF0F5] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35]">
              {(['expense', 'income'] as const).map((k) => {
                const active = categoryKind === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setCategoryKind(k)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#262B36] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
                        : 'text-[#646B78] dark:text-[#8C93A4]'
                    }`}
                  >
                    {k === 'expense' ? 'Spending' : 'Income'}
                  </button>
                );
              })}
            </div>
          </div>

          {categorySlices.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#646B78] dark:text-[#8C93A4]">
              No {categoryKind === 'expense' ? 'spending' : 'income'} entries recorded in this period.
            </div>
          ) : (
            <>
              <div className="relative h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categorySlices}
                      dataKey="amount"
                      nameKey="category"
                      cx="50%"
                      cy="50%"
                      innerRadius="58%"
                      outerRadius="86%"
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
                        categoryKind === 'expense' ? 'Spent' : 'Earned',
                      ]}
                      contentStyle={{
                        backgroundColor: isDark ? '#0E1014' : '#FFFFFF',
                        borderColor: isDark ? '#262A35' : '#E2E5EC',
                        borderRadius: '14px',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>

                {/* Center KPI inside Donut */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-8">
                  <span className="text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4] truncate max-w-[120px]">
                    {topSlice?.category}
                  </span>
                  <span className="text-lg font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8]">
                    {topSlice?.sharePct}%
                  </span>
                </div>
              </div>

              {/* Category Breakdown List matching Screenshot 8 */}
              <div className="divide-y divide-[#E2E5EC]/70 dark:divide-[#242834]">
                {categorySlices.map((slice) => (
                  <div
                    key={slice.category}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{ backgroundColor: `${slice.color}22` }}
                      >
                        <CategoryIcon category={slice.category} size={19} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#111318] dark:text-[#F4F5F8] truncate">
                          {slice.category}
                        </p>
                        <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                          {slice.sharePct}% · {slice.count}{' '}
                          {slice.count === 1 ? 'entry' : 'entries'}
                        </p>
                      </div>
                    </div>

                    <span className="text-sm font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] shrink-0">
                      {formatCurrency(slice.amount, profile.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Trends Card (Total Cumulative + Projected & Day-wise Bars) matching Screenshot 5 */}
        <section className="rounded-[26px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-5 sm:p-6 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[#111318] dark:text-[#F4F5F8]">Trends</h2>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#EEF0F5] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35]">
              {(['expense', 'income'] as const).map((k) => {
                const active = trendKind === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTrendKind(k)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#262B36] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
                        : 'text-[#646B78] dark:text-[#8C93A4]'
                    }`}
                  >
                    {k === 'expense' ? 'Spending' : 'Income'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Total Cumulative + Projected Line Chart */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#111318] dark:text-[#D1D5DB]">Total</h3>
              <div className="flex items-center gap-3 text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-0.5 rounded-full"
                    style={{ backgroundColor: trendPrimaryColor }}
                  />
                  Actual
                </span>
                {hasProjection && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 border-t-2 border-dashed border-[#F59E0B]" />
                    Projected
                  </span>
                )}
              </div>
            </div>

            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dailyTrends} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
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
                    tickFormatter={(v) => `${currencySymbol}${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                  />
                  <Tooltip
                    formatter={(val: unknown, name: unknown) => [
                      formatCurrency(Number(val) || 0, profile.currency),
                      name === 'projected' ? 'Projected' : 'Cumulative',
                    ]}
                    contentStyle={{
                      backgroundColor: isDark ? '#0E1014' : '#FFFFFF',
                      borderColor: isDark ? '#262A35' : '#E2E5EC',
                      borderRadius: '14px',
                      fontSize: '12px',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="cumulative"
                    stroke={trendPrimaryColor}
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: isDark ? '#171A21' : '#FFFFFF', stroke: trendPrimaryColor, strokeWidth: 2 }}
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
              </ResponsiveContainer>
            </div>
          </div>

          {/* Period Breakdown Bar Chart matching Screenshot 5 */}
          <div className="space-y-2 pt-2 border-t border-[#E2E5EC] dark:border-[#262A35]">
            <h3 className="text-sm font-semibold text-[#111318] dark:text-[#D1D5DB]">
              {rangeMode === 'year' ? 'Month-wise' : 'Day-wise'}
            </h3>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyTrends} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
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
                    tickFormatter={(v) => `${currencySymbol}${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                  />
                  <Tooltip
                    formatter={(val: unknown) => [
                      formatCurrency(Number(val) || 0, profile.currency),
                      rangeMode === 'year'
                        ? trendKind === 'expense'
                          ? 'Monthly Spend'
                          : 'Monthly Income'
                        : trendKind === 'expense'
                          ? 'Daily Spend'
                          : 'Daily Income',
                    ]}
                    contentStyle={{
                      backgroundColor: isDark ? '#0E1014' : '#FFFFFF',
                      borderColor: isDark ? '#262A35' : '#E2E5EC',
                      borderRadius: '14px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="daily"
                    fill={trendPrimaryColor}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={14}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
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
