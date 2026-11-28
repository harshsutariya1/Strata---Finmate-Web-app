import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  Cloud,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  Transaction,
  formatCurrency,
  formatFullDate,
  getCategoryColor,
} from '../types/finance';
import { useVault } from '../context/VaultContext';
import { CategoryIcon } from './CategoryIcon';

interface HomeViewProps {
  onQuickAiPrompt: (sentence: string) => void;
  onEditTransaction: (tx: Transaction) => void;
  onOpenAiAnalyst: () => void;
  onOpenAccounts: () => void;
  onViewAllTransactions: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onQuickAiPrompt,
  onEditTransaction,
  onOpenAiAnalyst,
  onOpenAccounts,
  onViewAllTransactions,
}) => {
  const {
    accounts,
    transactions,
    profile,
    isCloudMode,
    syncBankAccounts,
    updatePreferences,
  } = useVault();

  const [quickSentence, setQuickSentence] = useState('');
  const [syncing, setSyncing] = useState(false);

  const showBalance = profile.showBalances !== false;

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const todayIso = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const currentMonthKey = todayIso.slice(0, 7);

  const stats = useMemo(() => {
    const cashAndBankAccounts = accounts.filter((a) => a.type === 'cash' || a.type === 'bank');
    const totalBalance = cashAndBankAccounts.reduce((s, a) => s + a.balance, 0);
    let monthSpend = 0;
    let monthIncome = 0;
    for (const tx of transactions) {
      if (tx.month !== currentMonthKey) continue;
      if (tx.type === 'expense') monthSpend += Math.abs(tx.amount);
      else if (tx.type === 'income') monthIncome += Math.abs(tx.amount);
    }
    return {
      totalBalance: Number(totalBalance.toFixed(2)),
      cashBankCount: cashAndBankAccounts.length,
      monthSpend: Number(monthSpend.toFixed(2)),
      monthIncome: Number(monthIncome.toFixed(2)),
    };
  }, [accounts, transactions, currentMonthKey]);

  const todayTransactions = useMemo(
    () => transactions.filter((tx) => tx.date === todayIso),
    [transactions, todayIso]
  );

  const todayExpense = useMemo(
    () =>
      todayTransactions
        .filter((t) => t.type === 'expense')
        .reduce((s, t) => s + Math.abs(t.amount), 0),
    [todayTransactions]
  );

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await syncBankAccounts();
    } finally {
      setSyncing(false);
    }
  };

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (quickSentence.trim().length < 2) return;
    const text = quickSentence.trim();
    setQuickSentence('');
    onQuickAiPrompt(text);
  };

  return (
    <div className="space-y-5 pb-24">
      {/* Top Header */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8]">
            Home
          </h1>
          <p className="text-xs text-[#646B78] dark:text-[#8C93A4] flex items-center gap-1.5 mt-0.5">
            {isCloudMode && <Cloud className="w-3.5 h-3.5 text-[#38BDF8]" />}
            <span>{isCloudMode ? 'Cloud synced vault' : 'Local encrypted vault'}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenAiAnalyst}
            aria-label="Open AI Financial Analyst"
            className="min-h-[38px] px-3.5 rounded-full bg-[#7C3AED]/15 border border-[#7C3AED]/40 text-xs font-semibold text-[#7C3AED] dark:text-[#C4B5FD] inline-flex items-center gap-1.5 hover:bg-[#7C3AED]/20 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Ask AI
          </button>
          <button
            type="button"
            onClick={() => void handleSync()}
            disabled={syncing}
            aria-label="Sync bank feed"
            className="w-10 h-10 rounded-full bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:border-[#38BDF8] transition-colors cursor-pointer"
          >
            {syncing ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#38BDF8]" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      {/* Balance & Monthly Cashflow Hero Card */}
      <section className="analysis-hero-glow rounded-[26px] border border-[#E2E5EC] dark:border-[#262A35] p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
              Total Balance · Cash & Bank ({stats.cashBankCount}{' '}
              {stats.cashBankCount === 1 ? 'account' : 'accounts'})
            </p>
            <p className="mt-1 text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight text-[#111318] dark:text-[#F4F5F8]">
              {showBalance ? formatCurrency(stats.totalBalance, profile.currency) : '••••••'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void updatePreferences({ showBalances: !showBalance })}
            aria-label={showBalance ? 'Hide balances' : 'Show balances'}
            className="w-9 h-9 rounded-full bg-[#EEF0F5] dark:bg-[#222630] flex items-center justify-center text-[#646B78] dark:text-[#9CA3B5] hover:text-[#111318] dark:hover:text-white cursor-pointer"
          >
            {showBalance ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-[#F6F7FA] dark:bg-[#0E1014]/80 border border-[#E2E5EC]/80 dark:border-[#262A35] px-4 py-3">
            <p className="text-[10px] font-bold tracking-widest uppercase text-[#646B78] dark:text-[#8C93A4]">
              THIS MONTH SPENT
            </p>
            <p className="mt-1 text-lg font-bold font-mono tabular-nums text-[#F06A6A]">
              {formatCurrency(stats.monthSpend, profile.currency)}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAccounts}
            className="rounded-2xl bg-[#F6F7FA] dark:bg-[#0E1014]/80 border border-[#E2E5EC]/80 dark:border-[#262A35] px-4 py-3 text-left hover:border-[#38BDF8]/50 transition-colors cursor-pointer"
          >
            <p className="text-[10px] font-bold tracking-widest uppercase text-[#646B78] dark:text-[#8C93A4]">
              THIS MONTH INCOME
            </p>
            <p className="mt-1 text-lg font-bold font-mono tabular-nums text-[#4ADE80]">
              {formatCurrency(stats.monthIncome, profile.currency)}
            </p>
          </button>
        </div>
      </section>

      {/* Quick "Say it or type it" AI Bar */}
      <form
        onSubmit={handleQuickSubmit}
        className="rounded-2xl border border-[#7C3AED]/55 bg-[#F5F0FF] dark:bg-[#171422] px-3.5 py-2.5 flex items-center gap-2.5"
      >
        <Zap className="w-4 h-4 text-[#A78BFA] fill-[#A78BFA] shrink-0" />
        <input
          type="text"
          value={quickSentence}
          onChange={(e) => setQuickSentence(e.target.value)}
          placeholder='Say or type it: "Paid 150 for coffee via UPI"'
          aria-label="Quick AI transaction input"
          className="flex-1 bg-transparent text-xs sm:text-sm text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#7B8294] focus:outline-none min-h-[34px]"
        />
        <button
          type="submit"
          disabled={quickSentence.trim().length < 2}
          aria-label="Log sentence with AI"
          className="w-9 h-9 rounded-xl bg-[#8B5CF6] text-white flex items-center justify-center shrink-0 disabled:opacity-35 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>

      {/* Today's Transactions Section Header + View All Button */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div>
          <h2 className="text-base font-bold text-[#111318] dark:text-[#F4F5F8]">
            Today&apos;s Transactions
          </h2>
          <p className="text-xs text-[#646B78] dark:text-[#8C93A4]">
            {formatFullDate(todayIso)}
            {todayExpense > 0 ? ` · -${formatCurrency(todayExpense, profile.currency)}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={onViewAllTransactions}
          className="min-h-[36px] px-3.5 rounded-full bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] hover:border-[#38BDF8] inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
        >
          View all
          <ChevronRight className="w-3.5 h-3.5 text-[#38BDF8]" />
        </button>
      </div>

      {/* Today's Transactions Feed */}
      {todayTransactions.length === 0 ? (
        <div className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] py-12 px-4 text-center space-y-3">
          <p className="text-sm font-medium text-[#646B78] dark:text-[#8C93A4]">
            No transactions recorded today ({formatFullDate(todayIso)}).
          </p>
          {transactions.length > 0 && (
            <button
              type="button"
              onClick={onViewAllTransactions}
              className="min-h-[38px] px-4 rounded-full bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer"
            >
              View all transactions
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-[22px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] divide-y divide-[#E2E5EC]/70 dark:divide-[#242834] overflow-hidden">
          {todayTransactions.map((tx) => {
            const catColor = getCategoryColor(tx.category);
            const acc = accountMap.get(tx.accountId);
            const modeText = tx.paymentModeLabel || acc?.name || 'Cash';
            const amountColor =
              tx.type === 'expense'
                ? 'text-[#F06A6A]'
                : tx.type === 'income'
                  ? 'text-[#4ADE80]'
                  : tx.type === 'transfer'
                    ? 'text-[#38BDF8]'
                    : 'text-[#111318] dark:text-[#F4F5F8]';

            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => onEditTransaction(tx)}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[#F6F7FA] dark:hover:bg-[#1E222B] cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${catColor}22` }}
                  >
                    <CategoryIcon category={tx.category} size={19} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-[#111318] dark:text-[#F4F5F8] truncate">
                      {tx.merchant}
                    </p>
                    <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4] truncate mt-0.5">
                      {tx.category} · {modeText}
                      {tx.tags && tx.tags.length > 0 ? ` · #${tx.tags[0]}` : ''}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className={`text-[15px] font-bold font-mono tabular-nums ${amountColor}`}>
                    {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                    {formatCurrency(Math.abs(tx.amount), profile.currency)}
                  </p>
                  {tx.time && (
                    <p className="text-[10px] text-[#8C93A4] mt-0.5">{tx.time}</p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
