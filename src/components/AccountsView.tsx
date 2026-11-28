import React, { useMemo, useState } from 'react';
import { CalendarClock, ChevronRight, Eye, EyeOff, Plus } from 'lucide-react';
import {
  ACCOUNT_TYPE_LABELS,
  AccountType,
  BankAccount,
  formatCurrency,
  isCreditAccount,
} from '../types/finance';
import {
  formatOrdinalDay,
  getActiveEmis,
  getAvailableCredit,
  getCreditBillingCycle,
  getCreditUsed,
  getCreditUtilizationPct,
  getMonthlyEmiTotal,
} from '../lib/creditUtils';
import { useVault } from '../context/VaultContext';
import { AccountTypeIcon } from './CategoryIcon';
import { AddAccountSheet } from './AddAccountSheet';

interface AccountsViewProps {
  onSelectAccount: (account: BankAccount) => void;
}

const GROUP_ORDER: AccountType[] = ['cash', 'bank', 'wallet', 'credit', 'credit_line'];

export const AccountsView: React.FC<AccountsViewProps> = ({ onSelectAccount }) => {
  const { accounts, profile, updatePreferences } = useVault();
  const showBalance = profile.showBalances !== false;

  const [showAddSheet, setShowAddSheet] = useState(false);
  const [defaultSheetType, setDefaultSheetType] = useState<Exclude<AccountType, 'cash'>>('bank');

  const summary = useMemo(() => {
    let liquidTotal = 0;
    let creditUsedTotal = 0;
    let creditLimitTotal = 0;
    let monthlyEmiTotal = 0;
    let creditCount = 0;

    for (const acc of accounts) {
      if (isCreditAccount(acc.type)) {
        creditCount += 1;
        creditUsedTotal += getCreditUsed(acc);
        if (acc.creditLimit && acc.creditLimit > 0) {
          creditLimitTotal += acc.creditLimit;
        }
        monthlyEmiTotal += getMonthlyEmiTotal(acc);
      } else {
        liquidTotal += acc.balance;
      }
    }

    const netTotal = accounts.reduce((sum, a) => sum + a.balance, 0);
    const utilizationPct =
      creditLimitTotal > 0 ? Math.min(100, Math.round((creditUsedTotal / creditLimitTotal) * 100)) : null;

    return {
      liquidTotal,
      creditUsedTotal,
      creditLimitTotal,
      monthlyEmiTotal,
      creditCount,
      netTotal,
      utilizationPct,
    };
  }, [accounts]);

  const upcomingCreditItems = useMemo(() => {
    return accounts
      .filter((a) => isCreditAccount(a.type))
      .map((acc) => {
        const cycle = getCreditBillingCycle(acc);
        const used = getCreditUsed(acc);
        const activeEmis = getActiveEmis(acc);
        const monthlyEmi = getMonthlyEmiTotal(acc);
        return { acc, cycle, used, activeEmis, monthlyEmi };
      })
      .filter((item) => item.cycle.daysUntilDue !== null || item.activeEmis.length > 0)
      .sort((a, b) => {
        const da = a.cycle.daysUntilDue ?? 999;
        const db = b.cycle.daysUntilDue ?? 999;
        return da - db;
      });
  }, [accounts]);

  const visibleGroups = useMemo(() => {
    return GROUP_ORDER.map((type) => ({
      type,
      items: accounts.filter((a) => a.type === type),
    })).filter((g) => g.items.length > 0);
  }, [accounts]);

  const openAddFor = (type: Exclude<AccountType, 'cash'> = 'bank') => {
    setDefaultSheetType(type);
    setShowAddSheet(true);
  };

  const getUtilBarColor = (pct: number) => {
    if (pct >= 75) return 'bg-[#F06A6A]';
    if (pct >= 35) return 'bg-amber-400';
    return 'bg-[#38BDF8]';
  };

  return (
    <div className="space-y-5 pb-24">
      {/* Header */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8]">
            Payment Methods
          </h1>
          <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5">
            {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'} · Tap any method for ledger & cycles
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void updatePreferences({ showBalances: !showBalance })}
            aria-label={showBalance ? 'Hide balances' : 'Show balances'}
            title={showBalance ? 'Hide balances' : 'Show balances'}
            className="w-11 h-11 rounded-xl bg-[#EEF0F5] dark:bg-[#1E222B] border border-[#E2E5EC] dark:border-[#262A35] flex items-center justify-center text-[#646B78] dark:text-[#9CA3B5] hover:text-[#111318] dark:hover:text-white transition-colors cursor-pointer"
          >
            {showBalance ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => openAddFor('bank')}
            className="min-h-[44px] px-4 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>
        </div>
      </header>

      {/* Balance Overview Card */}
      <section className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-5">
        <div
          className={`grid grid-cols-1 ${
            summary.creditCount > 0 ? 'sm:grid-cols-2 gap-5 sm:gap-6' : ''
          }`}
        >
          <div>
            <p className="text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
              Available Cash & Bank
            </p>
            <p className="mt-1 text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight text-[#111318] dark:text-[#F4F5F8]">
              {showBalance ? formatCurrency(summary.liquidTotal, profile.currency) : '••••••'}
            </p>
            {summary.creditCount > 0 && (
              <p className="mt-1.5 text-xs text-[#646B78] dark:text-[#8C93A4]">
                Net Balance:{' '}
                <span className="font-mono tabular-nums font-semibold text-[#111318] dark:text-[#E5E7EB]">
                  {showBalance ? formatCurrency(summary.netTotal, profile.currency) : '••••'}
                </span>
              </p>
            )}
          </div>

          {summary.creditCount > 0 && (
            <div className="pt-4 sm:pt-0 sm:pl-6 border-t sm:border-t-0 sm:border-l border-[#E2E5EC] dark:border-[#262A35]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
                  Credit Used
                </p>
                {summary.utilizationPct !== null && (
                  <span className="text-xs font-mono tabular-nums font-semibold text-[#646B78] dark:text-[#9CA3B5]">
                    {summary.utilizationPct}% of limit
                  </span>
                )}
              </div>
              <p
                className={`mt-1 text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight ${
                  summary.creditUsedTotal > 0
                    ? 'text-[#F06A6A]'
                    : 'text-[#111318] dark:text-[#F4F5F8]'
                }`}
              >
                {showBalance ? formatCurrency(summary.creditUsedTotal, profile.currency) : '••••••'}
              </p>

              {summary.utilizationPct !== null && (
                <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#EEF0F5] dark:bg-[#242934] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${getUtilBarColor(summary.utilizationPct)}`}
                    style={{
                      width: `${Math.max(summary.creditUsedTotal > 0 ? 3 : 0, summary.utilizationPct)}%`,
                    }}
                  />
                </div>
              )}

              <p className="mt-2 text-xs text-[#646B78] dark:text-[#8C93A4]">
                {summary.creditLimitTotal > 0
                  ? `Limit ${showBalance ? formatCurrency(summary.creditLimitTotal, profile.currency) : '••••'}`
                  : `${summary.creditCount} credit ${summary.creditCount === 1 ? 'method' : 'methods'}`}
                {summary.monthlyEmiTotal > 0
                  ? ` · EMIs ${showBalance ? formatCurrency(summary.monthlyEmiTotal, profile.currency) : '••••'}/mo`
                  : ''}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Upcoming Credit Bills & EMIs Strip */}
      {upcomingCreditItems.length > 0 && (
        <section className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] px-5 py-4">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#38BDF8]" />
              <h2 className="text-xs font-semibold text-[#646B78] dark:text-[#8C93A4]">
                Upcoming Bills & EMIs
              </h2>
            </div>
            {summary.monthlyEmiTotal > 0 && (
              <span className="text-xs font-mono tabular-nums text-[#646B78] dark:text-[#9CA3B5]">
                {showBalance ? `${formatCurrency(summary.monthlyEmiTotal, profile.currency)}/mo EMIs` : '••••'}
              </span>
            )}
          </div>

          <div className="divide-y divide-[#E2E5EC]/70 dark:divide-[#242834]">
            {upcomingCreditItems.map(({ acc, cycle, used, activeEmis, monthlyEmi }) => {
              const dueLabel =
                cycle.daysUntilDue === null
                  ? 'No due date'
                  : cycle.daysUntilDue === 0
                    ? `Due today (${formatOrdinalDay(cycle.dueDay!)})`
                    : `Due in ${cycle.daysUntilDue}d · ${formatOrdinalDay(cycle.dueDay!)}`;
              const isUrgent = cycle.daysUntilDue !== null && cycle.daysUntilDue <= 5 && used > 0;

              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onSelectAccount(acc)}
                  className="w-full py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3 text-left hover:opacity-85 transition-opacity cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F5F8] truncate">
                      {acc.name}
                    </p>
                    <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5 truncate">
                      <span className={isUrgent ? 'text-[#F06A6A] font-semibold' : ''}>
                        {dueLabel}
                      </span>
                      {activeEmis.length > 0 && (
                        <span>
                          {' '}
                          · {activeEmis.length} {activeEmis.length === 1 ? 'EMI' : 'EMIs'} (
                          {showBalance ? formatCurrency(monthlyEmi, profile.currency) : '••••'}/mo)
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-sm font-bold font-mono tabular-nums ${
                        used > 0 ? 'text-[#F06A6A]' : 'text-[#4ADE80]'
                      }`}
                    >
                      {showBalance
                        ? used > 0
                          ? formatCurrency(used, profile.currency)
                          : 'Settled'
                        : '••••'}
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#8C93A4]" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* All Payment Methods */}
      {visibleGroups.length === 0 ? (
        <section className="rounded-[24px] border border-dashed border-[#CBD5E1] dark:border-[#262A35] bg-white/60 dark:bg-[#171A21]/50 p-8 text-center">
          <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F5F8]">
            No payment methods yet
          </p>
          <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-1">
            Add a bank account, wallet, credit card, or credit line to start tracking.
          </p>
          <button
            type="button"
            onClick={() => openAddFor('bank')}
            className="mt-4 min-h-[44px] px-5 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-semibold cursor-pointer"
          >
            + Add Payment Method
          </button>
        </section>
      ) : (
        <div className="space-y-6">
          {visibleGroups.map(({ type, items }) => {
            const isCreditGroup = isCreditAccount(type);
            const groupMetric = isCreditGroup
              ? items.reduce((s, a) => s + getCreditUsed(a), 0)
              : items.reduce((s, a) => s + a.balance, 0);

            return (
              <section key={type} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="flex items-center gap-2">
                    <AccountTypeIcon type={type} size={17} />
                    <h2 className="text-sm font-semibold text-[#111318] dark:text-[#D1D5DB]">
                      {ACCOUNT_TYPE_LABELS[type]}
                    </h2>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-[#646B78] dark:text-[#8C93A4]">
                    {showBalance
                      ? isCreditGroup
                        ? `${formatCurrency(groupMetric, profile.currency)} used`
                        : formatCurrency(groupMetric, profile.currency)
                      : '••••'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {items.map((acc) => {
                    if (isCreditAccount(acc.type)) {
                      const used = getCreditUsed(acc);
                      const avail = getAvailableCredit(acc);
                      const utilPct = getCreditUtilizationPct(acc);
                      const cycle = getCreditBillingCycle(acc);
                      const activeEmis = getActiveEmis(acc);

                      const metaParts: string[] = [];
                      if (acc.mask) metaParts.push(`•••• ${acc.mask}`);
                      if (cycle.billingDay) metaParts.push(`Bill ${formatOrdinalDay(cycle.billingDay)}`);
                      if (cycle.dueDay) {
                        metaParts.push(
                          cycle.daysUntilDue === 0
                            ? 'Due today'
                            : `Due ${formatOrdinalDay(cycle.dueDay)} (${cycle.daysUntilDue}d)`
                        );
                      }
                      if (activeEmis.length > 0) {
                        metaParts.push(`${activeEmis.length} ${activeEmis.length === 1 ? 'EMI' : 'EMIs'}`);
                      }

                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => onSelectAccount(acc)}
                          className="w-full rounded-2xl bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] hover:border-[#38BDF8]/50 p-4 text-left transition-all cursor-pointer group"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-[15px] font-semibold text-[#111318] dark:text-[#F4F5F8] truncate">
                                {acc.name}
                              </p>
                              <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5 truncate">
                                {avail !== null
                                  ? `Available ${showBalance ? formatCurrency(avail, profile.currency) : '••••'}`
                                  : ACCOUNT_TYPE_LABELS[acc.type]}
                                {acc.creditLimit && acc.creditLimit > 0
                                  ? ` of ${showBalance ? formatCurrency(acc.creditLimit, profile.currency) : '••••'}`
                                  : ''}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <div className="text-right">
                                <span
                                  className={`block text-[15px] font-bold font-mono tabular-nums ${
                                    used > 0 ? 'text-[#F06A6A]' : 'text-[#4ADE80]'
                                  }`}
                                >
                                  {showBalance
                                    ? used > 0
                                      ? formatCurrency(used, profile.currency)
                                      : 'Settled'
                                    : '••••••'}
                                </span>
                                {used > 0 && (
                                  <span className="block text-[10px] font-medium text-[#646B78] dark:text-[#8C93A4]">
                                    used
                                  </span>
                                )}
                              </div>
                              <ChevronRight className="w-4 h-4 text-[#8C93A4] group-hover:translate-x-0.5 transition-transform" />
                            </div>
                          </div>

                          {utilPct !== null && (
                            <div className="mt-3 h-1 w-full rounded-full bg-[#EEF0F5] dark:bg-[#242934] overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${getUtilBarColor(utilPct)}`}
                                style={{ width: `${Math.max(used > 0 ? 3 : 0, utilPct)}%` }}
                              />
                            </div>
                          )}

                          {metaParts.length > 0 && (
                            <p className="mt-2.5 text-[11px] text-[#646B78] dark:text-[#8C93A4] truncate">
                              {metaParts.join(' · ')}
                            </p>
                          )}
                        </button>
                      );
                    }

                    const sublineParts: string[] = [];
                    if (acc.mask) sublineParts.push(`•••• ${acc.mask}`);
                    if (acc.linkedModes && acc.linkedModes.length > 0) {
                      sublineParts.push(acc.linkedModes.join(', '));
                    }
                    if (sublineParts.length === 0) {
                      sublineParts.push(ACCOUNT_TYPE_LABELS[acc.type]);
                    }

                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => onSelectAccount(acc)}
                        className="w-full rounded-2xl bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] hover:border-[#38BDF8]/50 p-4 text-left transition-all cursor-pointer group"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[15px] font-semibold text-[#111318] dark:text-[#F4F5F8] truncate">
                              {acc.name}
                            </p>
                            <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5 truncate">
                              {sublineParts.join(' · ')}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-[15px] font-bold font-mono tabular-nums ${
                                acc.balance < 0
                                  ? 'text-[#F06A6A]'
                                  : 'text-[#111318] dark:text-[#F4F5F8]'
                              }`}
                            >
                              {showBalance
                                ? formatCurrency(acc.balance, profile.currency)
                                : '••••••'}
                            </span>
                            <ChevronRight className="w-4 h-4 text-[#8C93A4] group-hover:translate-x-0.5 transition-transform" />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Add Account Sheet */}
      {showAddSheet && (
        <AddAccountSheet
          defaultType={defaultSheetType}
          onClose={() => setShowAddSheet(false)}
        />
      )}
    </div>
  );
};
