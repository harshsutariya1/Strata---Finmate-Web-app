import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  CreditCard,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACCOUNT_TYPE_LABELS,
  BankAccount,
  CURRENCY_SYMBOLS,
  EmiPlan,
  Transaction,
  formatCurrency,
  formatShortDay,
  isCreditAccount,
} from '../types/finance';
import {
  classifyCreditTransactionCycle,
  computeEmiMonthlyPayment,
  formatOrdinalDay,
  getActiveEmis,
  getAvailableCredit,
  getCreditBillingCycle,
  getCreditSurplus,
  getCreditUsed,
  getCreditUtilizationPct,
  getMonthlyEmiTotal,
  getRemainingEmiBalance,
} from '../lib/creditUtils';
import { useVault } from '../context/VaultContext';
import { AccountTypeIcon } from './CategoryIcon';
import { AddAccountSheet } from './AddAccountSheet';

interface AccountDetailViewProps {
  account: BankAccount;
  onBack: () => void;
  onAddTransactionForAccount: (accountId: string) => void;
  onEditTransaction: (tx: Transaction) => void;
}

type StandardTab = 'all' | 'credit' | 'debit' | 'adjustment';
type CreditTab = 'unbilled' | 'billed' | 'payments' | 'emis' | 'all';

const TENURE_PRESETS = [3, 6, 9, 12, 18, 24];

export const AccountDetailView: React.FC<AccountDetailViewProps> = ({
  account,
  onBack,
  onAddTransactionForAccount,
  onEditTransaction,
}) => {
  const {
    accounts,
    transactions,
    profile,
    adjustAccountBalance,
    updateAccountDetails,
    removeBankAccount,
    payCreditBill,
    recordEmiPayment,
  } = useVault();

  const liveAccount = accounts.find((a) => a.id === account.id) || account;
  const isCredit = isCreditAccount(liveAccount.type);

  // Tabs
  const [standardTab, setStandardTab] = useState<StandardTab>('all');
  const [creditTab, setCreditTab] = useState<CreditTab>('unbilled');

  // Account edit / balance / delete modals
  const [showEditBalance, setShowEditBalance] = useState(false);
  const [newBalanceStr, setNewBalanceStr] = useState(
    isCredit ? String(getCreditUsed(liveAccount)) : String(liveAccount.balance)
  );
  const [savingBal, setSavingBal] = useState(false);
  const [showEditAccount, setShowEditAccount] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Pay Bill Modal
  const [showPayBill, setShowPayBill] = useState(false);
  const [payFromAccountId, setPayFromAccountId] = useState('');
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payingBill, setPayingBill] = useState(false);

  // Add EMI Modal
  const [showAddEmi, setShowAddEmi] = useState(false);
  const [emiTitle, setEmiTitle] = useState('');
  const [emiTotalStr, setEmiTotalStr] = useState('');
  const [emiMonthsStr, setEmiMonthsStr] = useState('6');
  const [emiPaidStr, setEmiPaidStr] = useState('0');
  const [emiRateStr, setEmiRateStr] = useState('0');
  const [emiMonthlyStr, setEmiMonthlyStr] = useState('');
  const [emiMonthlyEdited, setEmiMonthlyEdited] = useState(false);
  const [emiDueDayStr, setEmiDueDayStr] = useState(String(liveAccount.dueDay || 5));
  const [emiStartDate, setEmiStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [savingEmi, setSavingEmi] = useState(false);

  // Record EMI Payment Modal
  const [payingEmiPlan, setPayingEmiPlan] = useState<EmiPlan | null>(null);
  const [emiPaySourceId, setEmiPaySourceId] = useState('');
  const [recordingEmi, setRecordingEmi] = useState(false);

  const currencySymbol = CURRENCY_SYMBOLS[profile.currency] || '₹';

  // Auto-calculate monthly EMI inside Add EMI modal
  useEffect(() => {
    if (!showAddEmi || emiMonthlyEdited) return;
    const principal = Number(emiTotalStr);
    const months = Number(emiMonthsStr);
    const rate = Number(emiRateStr) || 0;
    if (principal > 0 && months > 0) {
      setEmiMonthlyStr(String(computeEmiMonthlyPayment(principal, months, rate)));
    } else {
      setEmiMonthlyStr('');
    }
  }, [showAddEmi, emiTotalStr, emiMonthsStr, emiRateStr, emiMonthlyEdited]);

  const payingSourceAccounts = useMemo(
    () => accounts.filter((a) => a.id !== liveAccount.id && !isCreditAccount(a.type)),
    [accounts, liveAccount.id]
  );

  const allOtherAccounts = useMemo(
    () => accounts.filter((a) => a.id !== liveAccount.id),
    [accounts, liveAccount.id]
  );

  // Credit metrics & billing cycle
  const creditUsed = useMemo(() => getCreditUsed(liveAccount), [liveAccount]);
  const creditSurplus = useMemo(() => getCreditSurplus(liveAccount), [liveAccount]);
  const availableCredit = useMemo(() => getAvailableCredit(liveAccount), [liveAccount]);
  const utilizationPct = useMemo(() => getCreditUtilizationPct(liveAccount), [liveAccount]);
  const cycle = useMemo(() => getCreditBillingCycle(liveAccount), [liveAccount]);
  const emiPlans = liveAccount.emiPlans || [];
  const activeEmis = useMemo(() => getActiveEmis(liveAccount), [liveAccount]);
  const monthlyEmiTotal = useMemo(() => getMonthlyEmiTotal(liveAccount), [liveAccount]);
  const remainingEmiTotal = useMemo(() => getRemainingEmiBalance(liveAccount), [liveAccount]);

  const accountTransactions = useMemo(() => {
    return transactions
      .filter((t) => t.accountId === liveAccount.id || t.toAccountId === liveAccount.id)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, liveAccount.id]);

  const classifyFlow = (tx: Transaction): 'credit' | 'debit' | 'adjustment' => {
    if (tx.type === 'adjustment') return 'adjustment';
    if (tx.type === 'income') return 'credit';
    if (tx.type === 'transfer') {
      return tx.toAccountId === liveAccount.id ? 'credit' : 'debit';
    }
    return 'debit';
  };

  // Credit cycle buckets
  const creditBuckets = useMemo(() => {
    const unbilled: Transaction[] = [];
    const billed: Transaction[] = [];
    const payments: Transaction[] = [];

    for (const tx of accountTransactions) {
      const flow = classifyFlow(tx);
      if (flow === 'credit') {
        payments.push(tx);
        continue;
      }
      if (flow === 'adjustment') continue;

      const bucket = classifyCreditTransactionCycle(tx.date, cycle);
      if (bucket === 'unbilled') unbilled.push(tx);
      else if (bucket === 'billed') billed.push(tx);
    }

    const unbilledTotal = unbilled.reduce((s, t) => s + Math.abs(t.amount), 0);
    const billedTotal = billed.reduce((s, t) => s + Math.abs(t.amount), 0);
    const paymentsTotal = payments.reduce((s, t) => s + Math.abs(t.amount), 0);

    return { unbilled, billed, payments, unbilledTotal, billedTotal, paymentsTotal };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountTransactions, cycle, liveAccount.id]);

  const filteredTransactions = useMemo(() => {
    if (isCredit) {
      if (creditTab === 'unbilled') return creditBuckets.unbilled;
      if (creditTab === 'billed') return creditBuckets.billed;
      if (creditTab === 'payments') return creditBuckets.payments;
      return accountTransactions;
    }
    if (standardTab === 'all') return accountTransactions;
    return accountTransactions.filter((t) => classifyFlow(t) === standardTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCredit, creditTab, standardTab, creditBuckets, accountTransactions, liveAccount.id]);

  const openPayBillModal = () => {
    const defaultFrom =
      payingSourceAccounts.find((a) => a.type === 'bank')?.id ||
      payingSourceAccounts[0]?.id ||
      allOtherAccounts[0]?.id ||
      '';
    setPayFromAccountId(defaultFrom);
    setPayAmountStr(creditUsed > 0 ? String(creditUsed) : '');
    setPayNote('');
    setShowPayBill(true);
  };

  const handlePayBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(payAmountStr);
    if (!payFromAccountId || !Number.isFinite(amt) || amt <= 0 || payingBill) return;
    setPayingBill(true);
    try {
      await payCreditBill(liveAccount.id, payFromAccountId, amt, payNote.trim() || undefined);
      setShowPayBill(false);
    } finally {
      setPayingBill(false);
    }
  };

  const openAddEmiModal = () => {
    setEmiTitle('');
    setEmiTotalStr('');
    setEmiMonthsStr('6');
    setEmiPaidStr('0');
    setEmiRateStr(liveAccount.interestRate ? String(liveAccount.interestRate) : '0');
    setEmiMonthlyStr('');
    setEmiMonthlyEdited(false);
    setEmiDueDayStr(String(liveAccount.dueDay || 5));
    setEmiStartDate(new Date().toISOString().slice(0, 10));
    setShowAddEmi(true);
  };

  const handleSaveEmi = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = emiTitle.trim();
    const totalAmount = Number(emiTotalStr);
    const totalMonths = Math.min(120, Math.max(1, Math.round(Number(emiMonthsStr) || 0)));
    const paidMonths = Math.min(totalMonths, Math.max(0, Math.round(Number(emiPaidStr) || 0)));
    const rate = Math.min(100, Math.max(0, Number(emiRateStr) || 0));
    const monthlyAmount =
      Number(emiMonthlyStr) > 0
        ? Number(Number(emiMonthlyStr).toFixed(2))
        : computeEmiMonthlyPayment(totalAmount, totalMonths, rate);
    const dueDay = Math.min(31, Math.max(1, Math.round(Number(emiDueDayStr) || liveAccount.dueDay || 5)));

    if (!cleanTitle || !Number.isFinite(totalAmount) || totalAmount <= 0 || monthlyAmount <= 0 || savingEmi) {
      return;
    }

    setSavingEmi(true);
    try {
      const nextPlan: EmiPlan = {
        id: `emi_${Date.now().toString(36)}`,
        title: cleanTitle.slice(0, 80),
        totalAmount: Number(totalAmount.toFixed(2)),
        monthlyAmount,
        totalMonths,
        paidMonths,
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(emiStartDate)
          ? emiStartDate
          : new Date().toISOString().slice(0, 10),
        dueDay,
        ...(rate > 0 ? { interestRate: Number(rate.toFixed(2)) } : {}),
      };
      await updateAccountDetails(liveAccount.id, {
        emiPlans: [...emiPlans, nextPlan],
      });
      setShowAddEmi(false);
      setCreditTab('emis');
    } finally {
      setSavingEmi(false);
    }
  };

  const handleDeleteEmi = async (emiId: string) => {
    const nextPlans = emiPlans.filter((e) => e.id !== emiId);
    await updateAccountDetails(liveAccount.id, { emiPlans: nextPlans });
  };

  const openRecordEmiModal = (plan: EmiPlan) => {
    const defaultSource = liveAccount.id;
    setEmiPaySourceId(defaultSource);
    setPayingEmiPlan(plan);
  };

  const handleConfirmRecordEmi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingEmiPlan || recordingEmi) return;
    setRecordingEmi(true);
    try {
      await recordEmiPayment(liveAccount.id, payingEmiPlan.id, emiPaySourceId || liveAccount.id);
      setPayingEmiPlan(null);
    } finally {
      setRecordingEmi(false);
    }
  };

  const handleSaveBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(newBalanceStr);
    if (!Number.isFinite(num) || savingBal) return;
    setSavingBal(true);
    try {
      // For credit accounts, user enters positive current due -> store negative balance
      const targetBalance = isCredit ? (num === 0 ? 0 : -num) : num;
      await adjustAccountBalance(liveAccount.id, targetBalance);
      setShowEditBalance(false);
    } finally {
      setSavingBal(false);
    }
  };

  const handleDeleteAccount = async () => {
    await removeBankAccount(liveAccount.id);
    onBack();
  };

  const getUtilBarColor = (pct: number) => {
    if (pct >= 75) return 'bg-[#F06A6A]';
    if (pct >= 35) return 'bg-amber-400';
    return 'bg-[#38BDF8]';
  };

  const standardTabs: Array<{ id: StandardTab; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'credit', label: 'Credit' },
    { id: 'debit', label: 'Debit' },
    { id: 'adjustment', label: 'Adjust' },
  ];

  const creditTabs: Array<{ id: CreditTab; label: string }> = [
    { id: 'unbilled', label: 'Unbilled' },
    { id: 'billed', label: 'Last Bill' },
    { id: 'payments', label: 'Payments' },
    { id: 'emis', label: activeEmis.length > 0 ? `EMIs (${activeEmis.length})` : 'EMIs' },
    { id: 'all', label: 'All' },
  ];

  return (
    <div className="space-y-5 pb-24">
      {/* Header */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to payment methods"
            className="w-10 h-10 rounded-xl bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:opacity-85 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8] truncate">
              {liveAccount.name}
            </h1>
            <p className="text-xs text-[#646B78] dark:text-[#8C93A4] flex items-center gap-1.5">
              <AccountTypeIcon type={liveAccount.type} size={13} />
              <span>{ACCOUNT_TYPE_LABELS[liveAccount.type]}</span>
              {liveAccount.mask && <span className="font-mono">· •••• {liveAccount.mask}</span>}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowEditAccount(true)}
            aria-label="Edit payment method details"
            className="w-10 h-10 rounded-xl bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:opacity-85 cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onAddTransactionForAccount(liveAccount.id)}
            aria-label={`Add transaction to ${liveAccount.name}`}
            className="w-10 h-10 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] flex items-center justify-center hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Hero Card: Credit Card / Credit Line vs Standard Account */}
      {isCredit ? (
        <section className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-5 sm:p-6 space-y-5">
          {/* Top Balance & Available Row */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
                {creditSurplus > 0 ? 'Credit Surplus' : 'Current Due / Used'}
              </p>
              <p
                className={`mt-1 text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight ${
                  creditUsed > 0
                    ? 'text-[#F06A6A]'
                    : creditSurplus > 0
                      ? 'text-[#4ADE80]'
                      : 'text-[#111318] dark:text-[#F4F5F8]'
                }`}
              >
                {creditSurplus > 0
                  ? `+${formatCurrency(creditSurplus, profile.currency)}`
                  : formatCurrency(creditUsed, profile.currency)}
              </p>
            </div>

            {liveAccount.creditLimit && liveAccount.creditLimit > 0 ? (
              <div className="sm:text-right">
                <p className="text-xs text-[#646B78] dark:text-[#8C93A4]">
                  Available Credit
                </p>
                <p className="text-lg font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8]">
                  {formatCurrency(availableCredit ?? 0, profile.currency)}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-[#646B78] dark:text-[#8C93A4]">
                  Limit {formatCurrency(liveAccount.creditLimit, profile.currency)} · {utilizationPct ?? 0}% used
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowEditAccount(true)}
                className="text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:underline self-start sm:self-end cursor-pointer"
              >
                + Set Credit Limit
              </button>
            )}
          </div>

          {/* Utilization Bar */}
          {utilizationPct !== null && (
            <div className="h-1.5 w-full rounded-full bg-[#EEF0F5] dark:bg-[#242934] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${getUtilBarColor(utilizationPct)}`}
                style={{ width: `${Math.max(creditUsed > 0 ? 3 : 0, utilizationPct)}%` }}
              />
            </div>
          )}

          {/* 3-Column Billing, Due & EMI Metrics */}
          <div className="grid grid-cols-3 gap-3 pt-4 border-t border-[#E2E5EC] dark:border-[#242834]">
            <div>
              <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">Bill Date</p>
              <p className="mt-0.5 text-sm font-bold text-[#111318] dark:text-[#F4F5F8]">
                {cycle.billingDay ? formatOrdinalDay(cycle.billingDay) : 'Not set'}
              </p>
              {cycle.daysUntilBill !== null && (
                <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                  {cycle.daysUntilBill === 0 ? 'Today' : `in ${cycle.daysUntilBill}d`}
                </p>
              )}
            </div>

            <div>
              <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">Due Date</p>
              <p
                className={`mt-0.5 text-sm font-bold ${
                  cycle.daysUntilDue !== null && cycle.daysUntilDue <= 5 && creditUsed > 0
                    ? 'text-[#F06A6A]'
                    : 'text-[#111318] dark:text-[#F4F5F8]'
                }`}
              >
                {cycle.dueDay ? formatOrdinalDay(cycle.dueDay) : 'Not set'}
              </p>
              {cycle.daysUntilDue !== null && (
                <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                  {cycle.daysUntilDue === 0 ? 'Due today' : `in ${cycle.daysUntilDue}d`}
                </p>
              )}
            </div>

            <div>
              <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                {activeEmis.length > 0 ? 'Monthly EMIs' : liveAccount.interestRate ? 'Interest Rate' : 'Active EMIs'}
              </p>
              <p className="mt-0.5 text-sm font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8]">
                {activeEmis.length > 0
                  ? formatCurrency(monthlyEmiTotal, profile.currency)
                  : liveAccount.interestRate
                    ? `${liveAccount.interestRate}% APR`
                    : 'None'}
              </p>
              {activeEmis.length > 0 && (
                <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                  {activeEmis.length} active {activeEmis.length === 1 ? 'plan' : 'plans'}
                </p>
              )}
            </div>
          </div>

          {!cycle.hasBillingCycle && (
            <button
              type="button"
              onClick={() => setShowEditAccount(true)}
              className="w-full text-left text-xs text-[#0284C7] dark:text-[#38BDF8] flex items-center gap-1.5 hover:underline cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              Set billing & due dates to group unbilled vs. statement transactions
            </button>
          )}

          {/* Primary Actions Row */}
          <div className="pt-3 border-t border-[#E2E5EC] dark:border-[#242834] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {allOtherAccounts.length > 0 && (
                <button
                  type="button"
                  onClick={openPayBillModal}
                  className="min-h-[40px] px-4 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  Pay Bill
                </button>
              )}
              <button
                type="button"
                onClick={openAddEmiModal}
                className="min-h-[40px] px-4 rounded-xl border border-[#E2E5EC] dark:border-[#2D3340] bg-[#F6F7FA] dark:bg-[#1E222B] text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] hover:border-[#38BDF8] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add EMI
              </button>
            </div>

            <div className="flex items-center gap-4 text-xs">
              <button
                type="button"
                onClick={() => {
                  setNewBalanceStr(String(creditUsed));
                  setShowEditBalance(true);
                }}
                className="font-semibold text-[#646B78] dark:text-[#9CA3B5] hover:text-[#111318] dark:hover:text-white transition-colors cursor-pointer"
              >
                Adjust Due
              </button>
              {accounts.length > 1 && (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1 font-medium text-[#8C93A4] hover:text-red-400 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-5 sm:p-6">
          <p className="text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
            Available Balance
          </p>
          <p className="mt-1.5 text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight text-[#111318] dark:text-[#F4F5F8]">
            {formatCurrency(liveAccount.balance, profile.currency)}
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#646B78] dark:text-[#8C93A4]">
              Incorrect balance?{' '}
              <button
                type="button"
                onClick={() => {
                  setNewBalanceStr(String(liveAccount.balance));
                  setShowEditBalance(true);
                }}
                className="font-bold text-[#111318] dark:text-white hover:text-[#38BDF8] transition-colors cursor-pointer"
              >
                Edit
              </button>
            </p>

            {accounts.length > 1 && liveAccount.type !== 'cash' && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#8C93A4] hover:text-red-400 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}
          </div>

          {liveAccount.linkedModes && liveAccount.linkedModes.length > 0 && (
            <p className="mt-4 pt-3.5 border-t border-[#E2E5EC] dark:border-[#262A35] text-xs text-[#646B78] dark:text-[#8C93A4]">
              Linked modes:{' '}
              <span className="font-medium text-[#111318] dark:text-[#E5E7EB]">
                {liveAccount.linkedModes.join(' · ')}
              </span>
            </p>
          )}
        </section>
      )}

      {/* Navigation Tabs */}
      {isCredit ? (
        <div className="border-b border-[#E2E5EC] dark:border-[#262A35] flex items-center gap-1 overflow-x-auto">
          {creditTabs.map((tab) => {
            const active = creditTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCreditTab(tab.id)}
                className={`relative pb-3 pt-1 px-3 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'text-[#111318] dark:text-white'
                    : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#111318] dark:bg-white" />
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="border-b border-[#E2E5EC] dark:border-[#262A35] grid grid-cols-4">
          {standardTabs.map((tab) => {
            const active = standardTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStandardTab(tab.id)}
                className={`relative pb-3 pt-1 text-sm font-semibold text-center transition-colors cursor-pointer ${
                  active
                    ? 'text-[#111318] dark:text-white'
                    : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#111318] dark:bg-white" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Credit Cycle Context Banner (for Unbilled / Last Bill / Payments) */}
      {isCredit && creditTab !== 'emis' && creditTab !== 'all' && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#646B78] dark:text-[#8C93A4]">
          {creditTab === 'unbilled' && (
            <>
              <span>
                {cycle.hasBillingCycle && cycle.currentCycleStart && cycle.currentCycleEnd
                  ? `Current cycle: ${formatShortDay(cycle.currentCycleStart)} – ${formatShortDay(cycle.currentCycleEnd)}`
                  : 'All current charges (set billing day for cycle cutoffs)'}
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#111318] dark:text-[#F4F5F8]">
                {formatCurrency(creditBuckets.unbilledTotal, profile.currency)} unbilled
              </span>
            </>
          )}
          {creditTab === 'billed' && (
            <>
              <span>
                {cycle.hasBillingCycle && cycle.lastCycleStart && cycle.lastCycleEnd
                  ? `Last statement: ${formatShortDay(cycle.lastCycleStart)} – ${formatShortDay(cycle.lastCycleEnd)}`
                  : 'Set a billing day to view last statement charges'}
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#111318] dark:text-[#F4F5F8]">
                {formatCurrency(creditBuckets.billedTotal, profile.currency)} billed
              </span>
            </>
          )}
          {creditTab === 'payments' && (
            <>
              <span>Bill payments, refunds & credits</span>
              <span className="font-mono tabular-nums font-semibold text-[#4ADE80]">
                +{formatCurrency(creditBuckets.paymentsTotal, profile.currency)}
              </span>
            </>
          )}
        </div>
      )}

      {/* EMIs Tab View */}
      {isCredit && creditTab === 'emis' ? (
        <div className="space-y-4">
          {emiPlans.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#646B78] dark:text-[#8C93A4]">
              <span>
                Monthly EMI Commitment:{' '}
                <strong className="font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8]">
                  {formatCurrency(monthlyEmiTotal, profile.currency)}/mo
                </strong>
              </span>
              <span>
                Remaining:{' '}
                <strong className="font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8]">
                  {formatCurrency(remainingEmiTotal, profile.currency)}
                </strong>
              </span>
            </div>
          )}

          {emiPlans.length === 0 ? (
            <div className="rounded-[24px] border border-dashed border-[#CBD5E1] dark:border-[#262A35] bg-white/60 dark:bg-[#171A21]/50 py-12 px-6 text-center">
              <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F5F8]">
                No EMI plans tracked on {liveAccount.name}
              </p>
              <p className="mt-1 text-xs text-[#646B78] dark:text-[#8C93A4] max-w-xs mx-auto">
                Add no-cost or interest EMIs to track remaining installments, monthly commitments, and log payments in one tap.
              </p>
              <button
                type="button"
                onClick={openAddEmiModal}
                className="mt-4 min-h-[40px] px-5 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-semibold cursor-pointer"
              >
                + Add EMI Plan
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {emiPlans.map((plan) => {
                const isCompleted = plan.paidMonths >= plan.totalMonths;
                const progressPct = Math.min(
                  100,
                  Math.round((plan.paidMonths / Math.max(1, plan.totalMonths)) * 100)
                );
                const remainingMonths = Math.max(0, plan.totalMonths - plan.paidMonths);
                const remainingAmt = Number((remainingMonths * plan.monthlyAmount).toFixed(2));

                return (
                  <div
                    key={plan.id}
                    className="rounded-2xl bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#111318] dark:text-[#F4F5F8] truncate">
                          {plan.title}
                        </p>
                        <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5">
                          {plan.paidMonths} of {plan.totalMonths} paid · Due {formatOrdinalDay(plan.dueDay)}
                          {plan.interestRate ? ` · ${plan.interestRate}% p.a.` : ' · No-cost'}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8]">
                          {formatCurrency(plan.monthlyAmount, profile.currency)}/mo
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-[#646B78] dark:text-[#8C93A4]">
                          {isCompleted
                            ? 'Completed'
                            : `${formatCurrency(remainingAmt, profile.currency)} left`}
                        </p>
                      </div>
                    </div>

                    <div className="h-1.5 w-full rounded-full bg-[#EEF0F5] dark:bg-[#242934] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isCompleted ? 'bg-[#4ADE80]' : 'bg-[#38BDF8]'
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-0.5">
                      <span className="text-[11px] text-[#646B78] dark:text-[#8C93A4] font-mono tabular-nums">
                        Total {formatCurrency(plan.totalAmount, profile.currency)}
                      </span>

                      <div className="flex items-center gap-2">
                        {isCompleted ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#4ADE80]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Paid Off
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openRecordEmiModal(plan)}
                            className="min-h-[34px] px-3 rounded-xl bg-[#EEF0F5] dark:bg-[#242934] text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] hover:text-[#38BDF8] transition-colors cursor-pointer"
                          >
                            Record Payment
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteEmi(plan.id)}
                          aria-label={`Delete ${plan.title}`}
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-[#8C93A4] hover:text-red-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Transaction Rows */
        <div className="divide-y divide-[#E2E5EC]/70 dark:divide-[#20242E]">
          {filteredTransactions.length === 0 ? (
            <div className="py-14 text-center">
              <p className="text-sm font-medium text-[#646B78] dark:text-[#8C93A4]">
                No entries in this view for {liveAccount.name}.
              </p>
              <button
                type="button"
                onClick={() => onAddTransactionForAccount(liveAccount.id)}
                className="mt-4 min-h-[40px] px-4 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-bold cursor-pointer"
              >
                + Add Transaction
              </button>
            </div>
          ) : (
            filteredTransactions.map((tx) => {
              const flow = classifyFlow(tx);
              const amountColor =
                flow === 'debit'
                  ? 'text-[#F06A6A]'
                  : flow === 'credit'
                    ? 'text-[#4ADE80]'
                    : 'text-[#111318] dark:text-[#F4F5F8]';

              const cycleTag =
                isCredit && creditTab === 'all' && flow === 'debit' && cycle.hasBillingCycle
                  ? classifyCreditTransactionCycle(tx.date, cycle)
                  : null;

              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onEditTransaction(tx)}
                  className="w-full py-4 px-2 -mx-2 rounded-xl flex items-center justify-between gap-4 text-left transition-colors hover:bg-[#EEF0F5]/50 dark:hover:bg-[#171A21]/70 cursor-pointer"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <span className="text-xs font-medium text-[#646B78] dark:text-[#8C93A4] w-14 shrink-0">
                      {formatShortDay(tx.date)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-[#111318] dark:text-[#F4F5F8] truncate">
                        {tx.merchant}
                      </p>
                      {tx.type !== 'adjustment' && (
                        <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4] truncate">
                          {tx.category}
                          {cycleTag === 'unbilled'
                            ? ' · Unbilled'
                            : cycleTag === 'billed'
                              ? ' · Last Bill'
                              : ''}
                          {tx.paymentModeLabel && tx.paymentModeLabel !== liveAccount.name
                            ? ` · ${tx.paymentModeLabel}`
                            : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  <span
                    className={`text-[15px] font-bold font-mono tabular-nums shrink-0 ${amountColor}`}
                  >
                    {flow === 'credit' ? '+' : ''}
                    {formatCurrency(Math.abs(tx.amount), profile.currency)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}

      {/* Pay Bill Modal */}
      {showPayBill && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px]"
          onClick={() => setShowPayBill(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-[#111318] dark:text-[#F4F5F8]">
                  Pay {liveAccount.name} Bill
                </h2>
                <p className="text-xs text-[#646B78] dark:text-[#8C93A4]">
                  Logs a transfer from your bank or wallet to settle dues
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPayBill(false)}
                className="w-9 h-9 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePayBill} className="space-y-4">
              <div>
                <label
                  htmlFor="pay-from"
                  className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                >
                  Pay From Account
                </label>
                <select
                  id="pay-from"
                  value={payFromAccountId}
                  onChange={(e) => setPayFromAccountId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3.5 text-sm text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                >
                  {allOtherAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatCurrency(acc.balance, profile.currency)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="pay-amount"
                    className="text-xs font-medium text-[#646B78] dark:text-[#8C93A4]"
                  >
                    Payment Amount
                  </label>
                  <div className="flex items-center gap-2">
                    {creditUsed > 0 && (
                      <button
                        type="button"
                        onClick={() => setPayAmountStr(String(creditUsed))}
                        className="text-[11px] font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:underline cursor-pointer"
                      >
                        Full Due
                      </button>
                    )}
                    {creditBuckets.billedTotal > 0 && creditBuckets.billedTotal !== creditUsed && (
                      <button
                        type="button"
                        onClick={() => setPayAmountStr(String(creditBuckets.billedTotal))}
                        className="text-[11px] font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:underline cursor-pointer"
                      >
                        Last Bill
                      </button>
                    )}
                  </div>
                </div>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-sm font-mono text-[#646B78] dark:text-[#8C93A4]">
                    {currencySymbol}
                  </span>
                  <input
                    id="pay-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={payAmountStr}
                    onChange={(e) => setPayAmountStr(e.target.value)}
                    placeholder="0.00"
                    className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] pl-8 pr-3.5 text-base font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="pay-note"
                  className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                >
                  Note (optional)
                </label>
                <input
                  id="pay-note"
                  type="text"
                  maxLength={120}
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g., Monthly statement payment"
                  className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3.5 text-sm text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPayBill(false)}
                  className="min-h-[42px] px-4 rounded-xl text-xs font-semibold text-[#646B78] dark:text-[#8C93A4] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={payingBill || !payFromAccountId || Number(payAmountStr) <= 0}
                  className="min-h-[42px] px-6 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-bold inline-flex items-center gap-2 disabled:opacity-40 cursor-pointer"
                >
                  {payingBill && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Confirm Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add EMI Plan Modal */}
      {showAddEmi && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px]"
          onClick={() => setShowAddEmi(false)}
        >
          <div
            className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-[#111318] dark:text-[#F4F5F8]">
                  Add EMI Plan
                </h2>
                <p className="text-xs text-[#646B78] dark:text-[#8C93A4]">
                  {liveAccount.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddEmi(false)}
                className="w-9 h-9 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEmi} className="space-y-4">
              <div>
                <label
                  htmlFor="emi-title"
                  className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                >
                  EMI Title
                </label>
                <input
                  id="emi-title"
                  type="text"
                  required
                  maxLength={80}
                  value={emiTitle}
                  onChange={(e) => setEmiTitle(e.target.value)}
                  placeholder="e.g., MacBook Air EMI"
                  className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3.5 text-sm text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="emi-total"
                    className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                  >
                    Total Principal ({currencySymbol})
                  </label>
                  <input
                    id="emi-total"
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={emiTotalStr}
                    onChange={(e) => {
                      setEmiMonthlyEdited(false);
                      setEmiTotalStr(e.target.value);
                    }}
                    placeholder="60000"
                    className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="emi-monthly"
                    className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                  >
                    Monthly EMI ({currencySymbol})
                  </label>
                  <input
                    id="emi-monthly"
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={emiMonthlyStr}
                    onChange={(e) => {
                      setEmiMonthlyEdited(true);
                      setEmiMonthlyStr(e.target.value);
                    }}
                    placeholder="Auto"
                    className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5">
                  Tenure (Months)
                </span>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {TENURE_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setEmiMonthlyEdited(false);
                        setEmiMonthsStr(String(m));
                      }}
                      className={`min-h-[34px] px-3 rounded-xl text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                        Number(emiMonthsStr) === m
                          ? 'bg-[#111318] dark:bg-white border-transparent text-white dark:text-[#0E1014]'
                          : 'bg-[#F6F7FA] dark:bg-[#11141A] border-[#E2E5EC] dark:border-[#262A35] text-[#646B78] dark:text-[#9CA3B5]'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label
                      htmlFor="emi-months"
                      className="block text-[11px] text-[#646B78] dark:text-[#8C93A4] mb-1"
                    >
                      Months
                    </label>
                    <input
                      id="emi-months"
                      type="number"
                      min="1"
                      max="120"
                      required
                      value={emiMonthsStr}
                      onChange={(e) => {
                        setEmiMonthlyEdited(false);
                        setEmiMonthsStr(e.target.value);
                      }}
                      className="w-full min-h-[40px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-xs font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="emi-paid"
                      className="block text-[11px] text-[#646B78] dark:text-[#8C93A4] mb-1"
                    >
                      Paid So Far
                    </label>
                    <input
                      id="emi-paid"
                      type="number"
                      min="0"
                      max="120"
                      value={emiPaidStr}
                      onChange={(e) => setEmiPaidStr(e.target.value)}
                      className="w-full min-h-[40px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-xs font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="emi-rate"
                      className="block text-[11px] text-[#646B78] dark:text-[#8C93A4] mb-1"
                    >
                      APR %
                    </label>
                    <input
                      id="emi-rate"
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={emiRateStr}
                      onChange={(e) => {
                        setEmiMonthlyEdited(false);
                        setEmiRateStr(e.target.value);
                      }}
                      className="w-full min-h-[40px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-xs font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="emi-due-day"
                    className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                  >
                    EMI Due Day (1–31)
                  </label>
                  <input
                    id="emi-due-day"
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={emiDueDayStr}
                    onChange={(e) => setEmiDueDayStr(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="emi-start"
                    className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                  >
                    Start Date
                  </label>
                  <input
                    id="emi-start"
                    type="date"
                    value={emiStartDate}
                    onChange={(e) => setEmiStartDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-xs font-mono text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddEmi(false)}
                  className="min-h-[42px] px-4 rounded-xl text-xs font-semibold text-[#646B78] dark:text-[#8C93A4] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEmi || !emiTitle.trim() || Number(emiTotalStr) <= 0}
                  className="min-h-[42px] px-6 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-bold inline-flex items-center gap-2 disabled:opacity-40 cursor-pointer"
                >
                  {savingEmi && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save EMI Plan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record EMI Installment Modal */}
      {payingEmiPlan && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px]"
          onClick={() => setPayingEmiPlan(null)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-bold text-[#111318] dark:text-[#F4F5F8]">
                Record EMI Payment
              </h2>
              <button
                type="button"
                onClick={() => setPayingEmiPlan(null)}
                className="w-9 h-9 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mb-4 leading-relaxed">
              Log installment{' '}
              <strong className="text-[#111318] dark:text-white">
                {payingEmiPlan.paidMonths + 1}/{payingEmiPlan.totalMonths}
              </strong>{' '}
              for <strong className="text-[#111318] dark:text-white">{payingEmiPlan.title}</strong> (
              {formatCurrency(payingEmiPlan.monthlyAmount, profile.currency)}).
            </p>
            <form onSubmit={handleConfirmRecordEmi} className="space-y-4">
              <div>
                <label
                  htmlFor="emi-source"
                  className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                >
                  Charge / Deduct From
                </label>
                <select
                  id="emi-source"
                  value={emiPaySourceId}
                  onChange={(e) => setEmiPaySourceId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3.5 text-sm text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                >
                  <option value={liveAccount.id}>
                    {liveAccount.name} (Add to bill)
                  </option>
                  {payingSourceAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatCurrency(acc.balance, profile.currency)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPayingEmiPlan(null)}
                  className="min-h-[42px] px-4 rounded-xl text-xs font-semibold text-[#646B78] dark:text-[#8C93A4] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={recordingEmi}
                  className="min-h-[42px] px-5 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  {recordingEmi && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Record Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Balance / Due Modal */}
      {showEditBalance && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px]"
          onClick={() => setShowEditBalance(false)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-[#111318] dark:text-[#F4F5F8]">
                {isCredit ? 'Adjust Current Due' : 'Adjust Balance'}
              </h2>
              <button
                type="button"
                onClick={() => setShowEditBalance(false)}
                className="w-9 h-9 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mb-4">
              {isCredit ? (
                <>
                  Enter the total current due / used amount for{' '}
                  <strong className="text-[#111318] dark:text-white">{liveAccount.name}</strong> (enter 0 if fully paid off).
                </>
              ) : (
                <>
                  Enter the actual balance for{' '}
                  <strong className="text-[#111318] dark:text-white">{liveAccount.name}</strong>. A Balance Adjustment entry will be logged automatically.
                </>
              )}
            </p>
            <form onSubmit={handleSaveBalance} className="space-y-4">
              <div className="flex items-center gap-3 py-2 border-b border-[#E2E5EC] dark:border-[#262A35] focus-within:border-[#38BDF8]">
                <span className="text-lg font-bold text-[#38BDF8]">{currencySymbol}</span>
                <input
                  type="number"
                  step="0.01"
                  required
                  autoFocus
                  value={newBalanceStr}
                  onChange={(e) => setNewBalanceStr(e.target.value)}
                  className="flex-1 bg-transparent text-xl font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditBalance(false)}
                  className="min-h-[42px] px-4 rounded-xl text-xs font-semibold text-[#646B78] dark:text-[#8C93A4] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBal}
                  className="min-h-[42px] px-6 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  {savingBal && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {isCredit ? 'Update Due' : 'Update Balance'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Account Dialog */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setConfirmDelete(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-[#111318] dark:text-[#F4F5F8]">
              Delete {liveAccount.name}?
            </h3>
            <p className="mt-2 text-xs text-[#646B78] dark:text-[#8C93A4] leading-relaxed">
              This removes the account from your payment modes. Past transactions remain in your analysis history.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-[40px] px-4 rounded-xl text-xs font-semibold text-[#646B78] dark:text-[#8C93A4] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteAccount()}
                className="min-h-[40px] px-5 rounded-xl bg-red-500 text-white text-xs font-bold cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Account Details Sheet */}
      {showEditAccount && (
        <AddAccountSheet
          editAccount={liveAccount}
          onClose={() => setShowEditAccount(false)}
        />
      )}
    </div>
  );
};
