import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  Transaction,
  TransactionType,
  formatCurrency,
  formatFullDate,
  formatMonthLabel,
  getCategoryColor,
} from '../types/finance';
import { useVault } from '../context/VaultContext';
import { CategoryIcon } from './CategoryIcon';

interface AllTransactionsViewProps {
  onBack: () => void;
  onAddTransaction: () => void;
  onSelectTransaction: (tx: Transaction) => void;
}

export const AllTransactionsView: React.FC<AllTransactionsViewProps> = ({
  onBack,
  onAddTransaction,
  onSelectTransaction,
}) => {
  const { accounts, transactions, profile } = useVault();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [showFilters, setShowFilters] = useState(false);

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const tx of transactions) {
      if (tx.month) set.add(tx.month);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions
      .filter((tx) => {
        if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
        if (
          accountFilter !== 'all' &&
          tx.accountId !== accountFilter &&
          tx.toAccountId !== accountFilter
        ) {
          return false;
        }
        if (monthFilter !== 'all' && tx.month !== monthFilter) return false;
        if (q) {
          const acc = accountMap.get(tx.accountId);
          const hay = [
            tx.merchant,
            tx.category,
            tx.paymentModeLabel || '',
            acc?.name || '',
            ...(tx.tags || []),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const byDate = b.date.localeCompare(a.date);
        if (byDate !== 0) return byDate;
        return (b.time || '').localeCompare(a.time || '');
      });
  }, [transactions, typeFilter, accountFilter, monthFilter, accountMap, search]);

  const totals = useMemo(() => {
    let spent = 0;
    let income = 0;
    for (const tx of filteredTransactions) {
      if (tx.type === 'expense') spent += Math.abs(tx.amount);
      else if (tx.type === 'income') income += Math.abs(tx.amount);
    }
    return { spent, income };
  }, [filteredTransactions]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const tx of filteredTransactions) {
      const list = map.get(tx.date) || [];
      list.push(tx);
      map.set(tx.date, list);
    }
    return Array.from(map.entries());
  }, [filteredTransactions]);

  const activeExtraFilters =
    (accountFilter !== 'all' ? 1 : 0) + (monthFilter !== 'all' ? 1 : 0);

  const hasAnyFilter =
    Boolean(search.trim()) ||
    typeFilter !== 'all' ||
    accountFilter !== 'all' ||
    monthFilter !== 'all';

  const clearAllFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setAccountFilter('all');
    setMonthFilter('all');
  };

  const typeTabs: Array<{ id: 'all' | TransactionType; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'expense', label: 'Expense' },
    { id: 'income', label: 'Income' },
    { id: 'transfer', label: 'Transfer' },
  ];

  return (
    <div className="space-y-4 pb-24">
      {/* Header */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to home"
            className="w-11 h-11 rounded-xl bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:opacity-85 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8] truncate">
              Transactions
            </h1>
            <p className="text-xs text-[#646B78] dark:text-[#8C93A4]">
              {filteredTransactions.length}{' '}
              {filteredTransactions.length === 1 ? 'entry' : 'entries'}
              {monthFilter !== 'all' ? ` · ${formatMonthLabel(monthFilter)}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onAddTransaction}
          aria-label="Add transaction"
          className="min-h-[44px] px-4 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add
        </button>
      </header>

      {/* Search + Optional Filter Toggle */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8C93A4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search merchant, category, or note..."
            aria-label="Search transactions"
            className="w-full min-h-[44px] rounded-xl bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] pl-10 pr-9 text-sm text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] focus:outline-none focus:border-[#38BDF8] transition-colors"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="w-8 h-8 flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 text-[#8C93A4] hover:text-[#111318] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowFilters((s) => !s)}
          aria-expanded={showFilters}
          aria-label="Toggle filters"
          className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer ${
            showFilters || activeExtraFilters > 0
              ? 'bg-[#111318] dark:bg-white border-transparent text-white dark:text-[#0E1014]'
              : 'bg-white dark:bg-[#171A21] border-[#E2E5EC] dark:border-[#262A35] text-[#646B78] dark:text-[#9CA3B5] hover:border-[#38BDF8]'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Filter{activeExtraFilters > 0 ? ` (${activeExtraFilters})` : ''}</span>
        </button>
      </div>

      {/* Collapsible Month & Account Filters */}
      {showFilters && (
        <section className="rounded-2xl bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="tx-filter-month"
                className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
              >
                Month
              </label>
              <select
                id="tx-filter-month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-sm text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
              >
                <option value="all">All Months</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthLabel(m)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tx-filter-account"
                className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
              >
                Payment Method
              </label>
              <select
                id="tx-filter-account"
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-sm text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
              >
                <option value="all">All Payment Methods</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {hasAnyFilter && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:underline cursor-pointer"
              >
                Reset all filters
              </button>
            </div>
          )}
        </section>
      )}

      {/* Clean 4-Segment Type Switcher */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#EEF0F5] dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35]">
        {typeTabs.map((tab) => {
          const active = typeFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-[#262B36] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
                  : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Compact Totals Strip */}
      {filteredTransactions.length > 0 && (
        <div className="flex items-center justify-between gap-4 px-1 text-xs text-[#646B78] dark:text-[#8C93A4]">
          <div className="flex items-center gap-4">
            <span>
              Spent{' '}
              <strong className="font-mono tabular-nums text-[#F06A6A]">
                {formatCurrency(totals.spent, profile.currency)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Income{' '}
              <strong className="font-mono tabular-nums text-[#4ADE80]">
                {formatCurrency(totals.income, profile.currency)}
              </strong>
            </span>
          </div>
          {hasAnyFilter && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:underline cursor-pointer shrink-0"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Date-Grouped Transactions List */}
      <div className="space-y-5">
        {groupedByDate.length === 0 ? (
          <div className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] py-14 px-4 text-center space-y-3">
            <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F5F8]">
              No transactions match
            </p>
            <p className="text-xs text-[#646B78] dark:text-[#8C93A4]">
              {hasAnyFilter
                ? 'Try adjusting your search or filter selections.'
                : 'Add your first transaction to see it here.'}
            </p>
            {hasAnyFilter ? (
              <button
                type="button"
                onClick={clearAllFilters}
                className="min-h-[40px] px-4 rounded-xl bg-[#EEF0F5] dark:bg-[#222630] text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] cursor-pointer"
              >
                Clear filters
              </button>
            ) : (
              <button
                type="button"
                onClick={onAddTransaction}
                className="min-h-[40px] px-5 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-semibold cursor-pointer"
              >
                + Add Transaction
              </button>
            )}
          </div>
        ) : (
          groupedByDate.map(([dateKey, items]) => {
            const dayExpense = items
              .filter((t) => t.type === 'expense')
              .reduce((s, t) => s + Math.abs(t.amount), 0);

            return (
              <section key={dateKey} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-semibold text-[#646B78] dark:text-[#8C93A4]">
                    {formatFullDate(dateKey)}
                  </h2>
                  {dayExpense > 0 && (
                    <span className="text-xs font-mono tabular-nums text-[#646B78] dark:text-[#8C93A4]">
                      -{formatCurrency(dayExpense, profile.currency)}
                    </span>
                  )}
                </div>

                <div className="rounded-[22px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] divide-y divide-[#E2E5EC]/70 dark:divide-[#242834] overflow-hidden">
                  {items.map((tx) => {
                    const catColor = getCategoryColor(tx.category);
                    const acc = accountMap.get(tx.accountId);
                    const toAcc = tx.toAccountId ? accountMap.get(tx.toAccountId) : null;
                    const modeText =
                      tx.type === 'transfer' && toAcc
                        ? `${acc?.name || 'Account'} → ${toAcc.name}`
                        : tx.paymentModeLabel || acc?.name || 'Cash';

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
                        onClick={() => onSelectTransaction(tx)}
                        className="w-full min-h-[64px] px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FA] dark:hover:bg-[#1E222B] transition-colors cursor-pointer group"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <span
                            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${catColor}20` }}
                          >
                            <CategoryIcon category={tx.category} size={19} />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[15px] font-medium text-[#111318] dark:text-[#F4F5F8] truncate">
                              {tx.merchant}
                            </p>
                            <p className="text-xs text-[#646B78] dark:text-[#8C93A4] truncate mt-0.5">
                              {tx.category} · {modeText}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right">
                            <p className={`text-[15px] font-bold font-mono tabular-nums ${amountColor}`}>
                              {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                              {formatCurrency(Math.abs(tx.amount), profile.currency)}
                            </p>
                            {tx.time && (
                              <p className="text-[11px] text-[#8C93A4] mt-0.5">{tx.time}</p>
                            )}
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#8C93A4] group-hover:translate-x-0.5 transition-transform" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
};
