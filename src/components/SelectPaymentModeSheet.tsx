import React from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import {
  ACCOUNT_TYPE_LABELS,
  AccountType,
  BankAccount,
  formatCurrency,
  isCreditAccount,
} from '../types/finance';
import { getAvailableCredit, getCreditUsed } from '../lib/creditUtils';
import { useVault } from '../context/VaultContext';
import { AccountTypeIcon } from './CategoryIcon';

export interface PaymentModeSelection {
  accountId: string;
  paymentModeLabel: string;
}

interface SelectPaymentModeSheetProps {
  title?: string;
  selectedAccountId: string;
  selectedModeLabel?: string;
  excludeAccountId?: string;
  onSelect: (selection: PaymentModeSelection) => void;
  onAddAccount: () => void;
  onClose: () => void;
}

const GROUP_ORDER: AccountType[] = ['cash', 'bank', 'wallet', 'credit', 'credit_line'];

export const SelectPaymentModeSheet: React.FC<SelectPaymentModeSheetProps> = ({
  title = 'Select Payment Mode',
  selectedAccountId,
  selectedModeLabel,
  excludeAccountId,
  onSelect,
  onAddAccount,
  onClose,
}) => {
  const { accounts, profile, updatePreferences } = useVault();
  const showBalance = profile.showBalances !== false;

  const grouped = GROUP_ORDER.map((type) => ({
    type,
    label: ACCOUNT_TYPE_LABELS[type],
    items: accounts.filter((a) => a.type === type && a.id !== excludeAccountId),
  })).filter((g) => g.items.length > 0);

  const toggleShowBalance = () => {
    void updatePreferences({ showBalances: !showBalance });
  };

  const isSelected = (acc: BankAccount, modeLabel: string) => {
    if (acc.id !== selectedAccountId) return false;
    if (!selectedModeLabel) return modeLabel === acc.name;
    return selectedModeLabel === modeLabel;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[86vh] flex flex-col rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-3 flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8]">
            {title}
          </h2>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onAddAccount}
              aria-label="Add payment method"
              title="Add payment method"
              className="w-10 h-10 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:opacity-85 transition-opacity cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close payment mode sheet"
              className="w-10 h-10 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:opacity-85 transition-opacity cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 pb-6 space-y-5">
          {grouped.map((group, groupIndex) => (
            <div key={group.type} className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AccountTypeIcon type={group.type} size={17} />
                  <span className="text-sm font-medium text-[#646B78] dark:text-[#A4ACB9]">
                    {group.label}
                  </span>
                </div>

                {groupIndex === 0 && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showBalance}
                    onClick={toggleShowBalance}
                    className="inline-flex items-center gap-2.5 text-xs font-medium text-[#646B78] dark:text-[#8C93A4] cursor-pointer"
                  >
                    <span>Show balance</span>
                    <span
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        showBalance
                          ? 'bg-[#111318] dark:bg-[#3A4150]'
                          : 'bg-[#D1D5DB] dark:bg-[#262A35]'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                          showBalance ? 'translate-x-5.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {group.items.map((acc) => {
                  const primarySelected = isSelected(acc, acc.name);
                  const linkedModes = acc.linkedModes || [];
                  const creditAcc = isCreditAccount(acc.type);
                  const creditUsed = creditAcc ? getCreditUsed(acc) : 0;
                  const creditAvail = creditAcc ? getAvailableCredit(acc) : null;

                  return (
                    <div
                      key={acc.id}
                      className="rounded-2xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F8F9FC] dark:bg-[#1C2028] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelect({ accountId: acc.id, paymentModeLabel: acc.name });
                          onClose();
                        }}
                        className="w-full min-h-[58px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#EEF0F5]/60 dark:hover:bg-[#232833] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                              primarySelected
                                ? 'border-[#111318] dark:border-white'
                                : 'border-[#9CA3AF] dark:border-[#525B6D]'
                            }`}
                          >
                            {primarySelected && (
                              <span className="w-2.5 h-2.5 rounded-full bg-[#111318] dark:bg-white" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[15px] font-medium text-[#111318] dark:text-[#F4F5F8] truncate">
                              {acc.name}
                            </p>
                            <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4] truncate">
                              {acc.mask ? `•••• ${acc.mask}` : ACCOUNT_TYPE_LABELS[acc.type]}
                              {creditAcc && creditAvail !== null && showBalance
                                ? ` · ${formatCurrency(creditAvail, profile.currency)} avail`
                                : ''}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span
                            className={`block text-[15px] font-bold font-mono tabular-nums ${
                              creditAcc && creditUsed > 0
                                ? 'text-[#F06A6A]'
                                : 'text-[#111318] dark:text-[#F4F5F8]'
                            }`}
                          >
                            {showBalance
                              ? creditAcc
                                ? formatCurrency(creditUsed, profile.currency)
                                : formatCurrency(acc.balance, profile.currency)
                              : '••••••'}
                          </span>
                          {creditAcc && (
                            <span className="block text-[10px] font-medium text-[#646B78] dark:text-[#8C93A4]">
                              {creditUsed > 0 ? 'due' : 'settled'}
                            </span>
                          )}
                        </div>
                      </button>

                      {/* Linked Payment Modes (UPI, Debit Card, Net Banking) */}
                      {linkedModes.length > 0 && (
                        <div className="px-4 pb-3 pt-1 border-t border-[#E2E5EC]/70 dark:border-[#262A35]/80 flex flex-wrap gap-2">
                          {linkedModes.map((mode) => {
                            const fullLabel = `${acc.name} · ${mode}`;
                            const active = isSelected(acc, fullLabel);
                            return (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => {
                                  onSelect({ accountId: acc.id, paymentModeLabel: fullLabel });
                                  onClose();
                                }}
                                className={`min-h-[34px] px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#38BDF8] border-[#38BDF8] text-[#0E1014] font-semibold'
                                    : 'bg-white dark:bg-[#14171D] border-[#E2E5EC] dark:border-[#2D3340] text-[#4B5563] dark:text-[#C5CBD6] hover:border-[#38BDF8]/60'
                                }`}
                              >
                                <span
                                  className={`w-2 h-2 rounded-full ${
                                    active ? 'bg-[#0E1014]' : 'bg-[#38BDF8]'
                                  }`}
                                />
                                {mode}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Quick Add Account Button */}
          <button
            type="button"
            onClick={onAddAccount}
            className="w-full min-h-[48px] rounded-2xl border border-dashed border-[#CBD5E1] dark:border-[#2D3340] flex items-center justify-center gap-2 text-xs font-semibold text-[#646B78] dark:text-[#9CA3AF] hover:border-[#38BDF8] hover:text-[#38BDF8] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Bank, Wallet, Credit Card or Credit Line
          </button>
        </div>
      </div>
    </div>
  );
};
