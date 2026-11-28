import React, { useEffect, useState } from 'react';
import { Calendar, ChevronDown, ChevronUp, Link2, Loader2, Plus, X } from 'lucide-react';
import {
  AccountType,
  BankAccount,
  CURRENCY_SYMBOLS,
  EmiPlan,
  isCreditAccount,
} from '../types/finance';
import { computeEmiMonthlyPayment, formatOrdinalDay } from '../lib/creditUtils';
import { useVault } from '../context/VaultContext';

const SUGGESTED_MODES = ['UPI', 'Debit Card', 'Net Banking', 'AutoPay', 'IMPS'];

interface AddAccountSheetProps {
  editAccount?: BankAccount | null;
  defaultType?: Exclude<AccountType, 'cash'>;
  onClose: () => void;
  onCreated?: (account: BankAccount) => void;
}

export const AddAccountSheet: React.FC<AddAccountSheetProps> = ({
  editAccount,
  defaultType = 'bank',
  onClose,
  onCreated,
}) => {
  const { profile, addAccount, updateAccountDetails } = useVault();
  const isEditing = Boolean(editAccount);

  const [type, setType] = useState<AccountType>(editAccount?.type || defaultType);
  const [name, setName] = useState(editAccount?.name || '');
  const [mask, setMask] = useState(editAccount?.mask || '');
  const [balanceStr, setBalanceStr] = useState(
    editAccount
      ? isCreditAccount(editAccount.type)
        ? String(editAccount.balance < 0 ? Math.abs(editAccount.balance) : 0)
        : String(editAccount.balance)
      : ''
  );

  // Bank linked modes
  const [linkedModes, setLinkedModes] = useState<string[]>(editAccount?.linkedModes || []);
  const [showModePicker, setShowModePicker] = useState(false);
  const [customMode, setCustomMode] = useState('');

  // Credit Card & Credit Line fields
  const [creditLimitStr, setCreditLimitStr] = useState(
    editAccount?.creditLimit ? String(editAccount.creditLimit) : ''
  );
  const [billingDayStr, setBillingDayStr] = useState(
    editAccount?.billingDay ? String(editAccount.billingDay) : ''
  );
  const [dueDayStr, setDueDayStr] = useState(
    editAccount?.dueDay ? String(editAccount.dueDay) : ''
  );
  const [interestRateStr, setInterestRateStr] = useState(
    editAccount?.interestRate !== undefined ? String(editAccount.interestRate) : ''
  );

  // Optional initial EMI when creating a credit card or credit line
  const [includeInitialEmi, setIncludeInitialEmi] = useState(false);
  const [emiTitle, setEmiTitle] = useState('');
  const [emiTotalStr, setEmiTotalStr] = useState('');
  const [emiMonthsStr, setEmiMonthsStr] = useState('6');
  const [emiPaidStr, setEmiPaidStr] = useState('0');
  const [emiRateStr, setEmiRateStr] = useState('0');
  const [emiMonthlyStr, setEmiMonthlyStr] = useState('');
  const [emiMonthlyEdited, setEmiMonthlyEdited] = useState(false);

  const [saving, setSaving] = useState(false);

  const currencySymbol = CURRENCY_SYMBOLS[profile.currency] || '₹';
  const isCredit = isCreditAccount(type);

  // Auto-calculate initial EMI monthly installment unless manually overridden
  useEffect(() => {
    if (!includeInitialEmi || emiMonthlyEdited) return;
    const principal = Number(emiTotalStr);
    const months = Number(emiMonthsStr);
    const rate = Number(emiRateStr) || 0;
    if (principal > 0 && months > 0) {
      setEmiMonthlyStr(String(computeEmiMonthlyPayment(principal, months, rate)));
    } else {
      setEmiMonthlyStr('');
    }
  }, [includeInitialEmi, emiTotalStr, emiMonthsStr, emiRateStr, emiMonthlyEdited]);

  const toggleSuggestedMode = (mode: string) => {
    setLinkedModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode]
    );
  };

  const handleAddCustomMode = () => {
    const clean = customMode.trim().slice(0, 40);
    if (!clean) return;
    if (!linkedModes.includes(clean)) {
      setLinkedModes((prev) => [...prev, clean]);
    }
    setCustomMode('');
  };

  const parseDay = (raw: string): number | undefined => {
    if (!raw.trim()) return undefined;
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n) || n < 1 || n > 31) return undefined;
    return n;
  };

  const parsePositiveNumber = (raw: string, max?: number): number | undefined => {
    if (!raw.trim()) return undefined;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return undefined;
    const clamped = max !== undefined ? Math.min(max, n) : n;
    return Number(clamped.toFixed(2));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || saving) return;

    const cleanMask = mask.replace(/[^0-9A-Za-z]/g, '').slice(-4);
    const creditLimit = isCredit ? parsePositiveNumber(creditLimitStr) : undefined;
    const billingDay = isCredit ? parseDay(billingDayStr) : undefined;
    const dueDay = isCredit ? parseDay(dueDayStr) : undefined;
    const interestRate = isCredit ? parsePositiveNumber(interestRateStr, 100) : undefined;

    setSaving(true);
    try {
      if (isEditing && editAccount) {
        await updateAccountDetails(editAccount.id, {
          name: cleanName,
          mask: cleanMask,
          linkedModes: editAccount.type === 'bank' ? linkedModes : editAccount.linkedModes || [],
          ...(isCredit
            ? {
                creditLimit,
                billingDay,
                dueDay,
                interestRate,
              }
            : {}),
        });
        onClose();
      } else {
        const parsedBal = Number(balanceStr);
        // For credit cards & credit lines, user enters positive "Current Due / Used"
        // which is stored as a negative balance for unified net-worth ledger math.
        const initialBalance = Number.isFinite(parsedBal)
          ? isCredit
            ? parsedBal > 0
              ? -Math.abs(parsedBal)
              : 0
            : parsedBal
          : 0;

        const initialEmis: EmiPlan[] = [];
        if (isCredit && includeInitialEmi && emiTitle.trim()) {
          const totalAmount = Math.max(1, Number(emiTotalStr) || 0);
          const totalMonths = Math.min(120, Math.max(1, Math.round(Number(emiMonthsStr) || 6)));
          const paidMonths = Math.min(
            totalMonths,
            Math.max(0, Math.round(Number(emiPaidStr) || 0))
          );
          const rate = parsePositiveNumber(emiRateStr, 100) ?? 0;
          const monthlyAmount =
            Number(emiMonthlyStr) > 0
              ? Number(Number(emiMonthlyStr).toFixed(2))
              : computeEmiMonthlyPayment(totalAmount, totalMonths, rate);

          if (monthlyAmount > 0) {
            const today = new Date().toISOString().slice(0, 10);
            initialEmis.push({
              id: `emi_${Date.now().toString(36)}`,
              title: emiTitle.trim().slice(0, 80),
              totalAmount: Number(totalAmount.toFixed(2)),
              monthlyAmount,
              totalMonths,
              paidMonths,
              startDate: today,
              dueDay: dueDay || 5,
              ...(rate > 0 ? { interestRate: rate } : {}),
            });
          }
        }

        const created = await addAccount({
          type,
          name: cleanName,
          institution: cleanName,
          mask: cleanMask,
          balance: initialBalance,
          linkedModes: type === 'bank' ? linkedModes : [],
          ...(isCredit
            ? {
                creditLimit,
                billingDay,
                dueDay,
                interestRate,
                emiPlans: initialEmis,
              }
            : {}),
        });
        onCreated?.(created);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ id: Exclude<AccountType, 'cash'>; label: string }> = [
    { id: 'bank', label: 'Bank' },
    { id: 'wallet', label: 'Wallet' },
    { id: 'credit', label: 'Credit Card' },
    { id: 'credit_line', label: 'Credit Line' },
  ];

  const parsedBillingPreview = parseDay(billingDayStr);
  const parsedDuePreview = parseDay(dueDayStr);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Edit payment method' : 'Add payment method'}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8]">
              {isEditing ? 'Edit Payment Method' : 'Add Payment Method'}
            </h2>
            <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5">
              {isCredit
                ? 'Track credit limit, billing dates, due date, and EMIs'
                : 'Track balances and linked payment channels'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment method sheet"
            className="w-10 h-10 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:opacity-85 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* 4-Option Type Selector */}
          {!isEditing && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-2xl bg-[#EEF0F5] dark:bg-[#11141A] border border-[#E2E5EC] dark:border-[#262A35]">
              {tabs.map((tab) => {
                const active = type === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setType(tab.id)}
                    className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#272D38] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
                        : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Name & Optional Last 4 Digits */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-8">
              <label
                htmlFor="acc-name"
                className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
              >
                Account Name
              </label>
              <input
                id="acc-name"
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  type === 'bank'
                    ? 'e.g., HDFC Savings'
                    : type === 'wallet'
                      ? 'e.g., Paytm Wallet'
                      : type === 'credit'
                        ? 'e.g., HDFC Regalia Credit'
                        : type === 'credit_line'
                          ? 'e.g., ICICI Credit Line / Simpl'
                          : 'Cash'
                }
                className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3.5 text-sm text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] focus:outline-none focus:border-[#38BDF8] transition-colors"
              />
            </div>

            {type !== 'cash' && (
              <div className="sm:col-span-4">
                <label
                  htmlFor="acc-mask"
                  className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                >
                  Last 4 Digits
                </label>
                <input
                  id="acc-mask"
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={mask}
                  onChange={(e) => setMask(e.target.value.replace(/[^0-9A-Za-z]/g, '').slice(0, 4))}
                  placeholder="Optional"
                  className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3.5 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] placeholder:font-sans focus:outline-none focus:border-[#38BDF8] transition-colors"
                />
              </div>
            )}
          </div>

          {/* Non-Credit Opening Balance */}
          {!isEditing && !isCredit && (
            <div>
              <label
                htmlFor="acc-balance"
                className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
              >
                Current Balance
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3.5 text-sm font-mono text-[#646B78] dark:text-[#8C93A4] pointer-events-none">
                  {currencySymbol}
                </span>
                <input
                  id="acc-balance"
                  type="number"
                  step="0.01"
                  value={balanceStr}
                  onChange={(e) => setBalanceStr(e.target.value)}
                  placeholder="0.00"
                  className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] pl-8 pr-3.5 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] focus:outline-none focus:border-[#38BDF8] transition-colors"
                />
              </div>
            </div>
          )}

          {/* Credit Card & Credit Line Settings */}
          {isCredit && (
            <div className="space-y-4 pt-1 border-t border-[#E2E5EC]/80 dark:border-[#242834]">
              <div className={`grid grid-cols-1 ${!isEditing ? 'sm:grid-cols-2' : ''} gap-3.5 pt-2`}>
                <div>
                  <label
                    htmlFor="acc-limit"
                    className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                  >
                    Credit Limit
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3.5 text-sm font-mono text-[#646B78] dark:text-[#8C93A4] pointer-events-none">
                      {currencySymbol}
                    </span>
                    <input
                      id="acc-limit"
                      type="number"
                      min="0"
                      step="100"
                      value={creditLimitStr}
                      onChange={(e) => setCreditLimitStr(e.target.value)}
                      placeholder="e.g., 200000"
                      className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] pl-8 pr-3.5 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] placeholder:font-sans focus:outline-none focus:border-[#38BDF8] transition-colors"
                    />
                  </div>
                </div>

                {!isEditing && (
                  <div>
                    <label
                      htmlFor="acc-due"
                      className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                    >
                      Current Due / Used
                    </label>
                    <div className="relative flex items-center">
                      <span className="absolute left-3.5 text-sm font-mono text-[#646B78] dark:text-[#8C93A4] pointer-events-none">
                        {currencySymbol}
                      </span>
                      <input
                        id="acc-due"
                        type="number"
                        min="0"
                        step="0.01"
                        value={balanceStr}
                        onChange={(e) => setBalanceStr(e.target.value)}
                        placeholder="0 (paid off)"
                        className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] pl-8 pr-3.5 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] placeholder:font-sans focus:outline-none focus:border-[#38BDF8] transition-colors"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Billing Day, Due Day, and Optional APR */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="acc-billing-day"
                    className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                  >
                    Bill Day
                  </label>
                  <input
                    id="acc-billing-day"
                    type="number"
                    min="1"
                    max="31"
                    value={billingDayStr}
                    onChange={(e) => setBillingDayStr(e.target.value)}
                    placeholder="1–31"
                    className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] placeholder:font-sans focus:outline-none focus:border-[#38BDF8] transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="acc-due-day"
                    className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                  >
                    Due Day
                  </label>
                  <input
                    id="acc-due-day"
                    type="number"
                    min="1"
                    max="31"
                    value={dueDayStr}
                    onChange={(e) => setDueDayStr(e.target.value)}
                    placeholder="1–31"
                    className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] placeholder:font-sans focus:outline-none focus:border-[#38BDF8] transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="acc-apr"
                    className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                  >
                    APR %
                  </label>
                  <input
                    id="acc-apr"
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={interestRateStr}
                    onChange={(e) => setInterestRateStr(e.target.value)}
                    placeholder="Optional"
                    className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] placeholder:font-sans focus:outline-none focus:border-[#38BDF8] transition-colors"
                  />
                </div>
              </div>

              {(parsedBillingPreview || parsedDuePreview) && (
                <p className="text-xs text-[#646B78] dark:text-[#8C93A4] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                  <span>
                    {parsedBillingPreview
                      ? `Statement generates on the ${formatOrdinalDay(parsedBillingPreview)}`
                      : 'No billing date set'}
                    {parsedDuePreview
                      ? ` · Payment due on the ${formatOrdinalDay(parsedDuePreview)}`
                      : ''}
                  </span>
                </p>
              )}

              {/* Optional Initial EMI Plan (when creating a new credit card / credit line) */}
              {!isEditing && (
                <div className="pt-2 border-t border-[#E2E5EC]/70 dark:border-[#242834]">
                  <button
                    type="button"
                    onClick={() => setIncludeInitialEmi((prev) => !prev)}
                    className="w-full min-h-[40px] flex items-center justify-between text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] cursor-pointer"
                  >
                    <span>Track an active EMI on this {type === 'credit_line' ? 'credit line' : 'card'}</span>
                    <span className="inline-flex items-center gap-1 text-[#0284C7] dark:text-[#38BDF8]">
                      {includeInitialEmi ? 'Hide' : 'Optional'}
                      {includeInitialEmi ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </span>
                  </button>

                  {includeInitialEmi && (
                    <div className="mt-3 space-y-3 rounded-2xl bg-[#F6F7FA] dark:bg-[#11141A] border border-[#E2E5EC] dark:border-[#262A35] p-4">
                      <div>
                        <label
                          htmlFor="init-emi-title"
                          className="block text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4] mb-1"
                        >
                          EMI Title
                        </label>
                        <input
                          id="init-emi-title"
                          type="text"
                          maxLength={80}
                          value={emiTitle}
                          onChange={(e) => setEmiTitle(e.target.value)}
                          placeholder="e.g., iPhone 16 No-Cost EMI"
                          className="w-full min-h-[40px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] px-3 text-xs text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label
                            htmlFor="init-emi-total"
                            className="block text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4] mb-1"
                          >
                            Total Amount ({currencySymbol})
                          </label>
                          <input
                            id="init-emi-total"
                            type="number"
                            min="0"
                            step="0.01"
                            value={emiTotalStr}
                            onChange={(e) => {
                              setEmiMonthlyEdited(false);
                              setEmiTotalStr(e.target.value);
                            }}
                            placeholder="48000"
                            className="w-full min-h-[40px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] px-3 text-xs font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="init-emi-monthly"
                            className="block text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4] mb-1"
                          >
                            Monthly EMI ({currencySymbol})
                          </label>
                          <input
                            id="init-emi-monthly"
                            type="number"
                            min="0"
                            step="0.01"
                            value={emiMonthlyStr}
                            onChange={(e) => {
                              setEmiMonthlyEdited(true);
                              setEmiMonthlyStr(e.target.value);
                            }}
                            placeholder="Auto"
                            className="w-full min-h-[40px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] px-3 text-xs font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2.5">
                        <div>
                          <label
                            htmlFor="init-emi-months"
                            className="block text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4] mb-1"
                          >
                            Tenure (mo)
                          </label>
                          <input
                            id="init-emi-months"
                            type="number"
                            min="1"
                            max="120"
                            value={emiMonthsStr}
                            onChange={(e) => {
                              setEmiMonthlyEdited(false);
                              setEmiMonthsStr(e.target.value);
                            }}
                            className="w-full min-h-[40px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] px-3 text-xs font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="init-emi-paid"
                            className="block text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4] mb-1"
                          >
                            Paid (mo)
                          </label>
                          <input
                            id="init-emi-paid"
                            type="number"
                            min="0"
                            max="120"
                            value={emiPaidStr}
                            onChange={(e) => setEmiPaidStr(e.target.value)}
                            className="w-full min-h-[40px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] px-3 text-xs font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="init-emi-rate"
                            className="block text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4] mb-1"
                          >
                            Rate %
                          </label>
                          <input
                            id="init-emi-rate"
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            value={emiRateStr}
                            onChange={(e) => {
                              setEmiMonthlyEdited(false);
                              setEmiRateStr(e.target.value);
                            }}
                            className="w-full min-h-[40px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] px-3 text-xs font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Linked Payment Modes (Bank Account) */}
          {type === 'bank' && (
            <div className="space-y-3 pt-1 border-t border-[#E2E5EC]/80 dark:border-[#242834]">
              <div className="flex items-center justify-between gap-2 pt-2">
                <h3 className="text-xs font-semibold text-[#111318] dark:text-[#F4F5F8]">
                  Linked payment modes
                </h3>
                <button
                  type="button"
                  onClick={() => setShowModePicker((s) => !s)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showModePicker ? 'Done' : 'Manage'}
                </button>
              </div>

              {(showModePicker || linkedModes.length === 0) && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-2">
                    {SUGGESTED_MODES.map((m) => {
                      const active = linkedModes.includes(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => toggleSuggestedMode(m)}
                          className={`min-h-[36px] px-3 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#38BDF8] border-[#38BDF8] text-[#0E1014] font-semibold'
                              : 'bg-[#F6F7FA] dark:bg-[#11141A] border-[#E2E5EC] dark:border-[#2D3340] text-[#4B5563] dark:text-[#CBD5E1]'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}
                          {m}
                        </button>
                      );
                    })}
                  </div>
                  {showModePicker && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customMode}
                        onChange={(e) => setCustomMode(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomMode();
                          }
                        }}
                        placeholder="Custom mode (e.g., GPay UPI)"
                        maxLength={40}
                        className="flex-1 min-h-[40px] rounded-xl bg-[#F6F7FA] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] px-3 text-xs text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomMode}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#EEF0F5] dark:bg-[#242934] text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>
              )}

              {!showModePicker && linkedModes.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {linkedModes.map((mode) => (
                    <span
                      key={mode}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#F6F7FA] dark:bg-[#1E222B] border border-[#E2E5EC] dark:border-[#262A35] px-3 py-1.5 text-xs font-medium text-[#111318] dark:text-[#F4F5F8]"
                    >
                      <Link2 className="w-3 h-3 text-[#38BDF8]" />
                      {mode}
                      <button
                        type="button"
                        onClick={() => setLinkedModes((prev) => prev.filter((m) => m !== mode))}
                        aria-label={`Remove ${mode}`}
                        className="ml-0.5 text-[#8C93A4] hover:text-red-400 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Save Button */}
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl text-xs font-semibold text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="min-h-[44px] px-7 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer shadow-sm"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {isEditing ? 'Save Changes' : 'Add Method'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
