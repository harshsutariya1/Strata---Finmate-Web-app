import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CreditCard,
  FileText,
  Hash,
  Loader2,
  Paperclip,
  Pencil,
  Receipt,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  ACCOUNT_TYPE_LABELS,
  Transaction,
  formatCurrency,
  formatFullDate,
  getCategoryColor,
} from '../types/finance';
import { decryptField } from '../lib/crypto';
import { useVault } from '../context/VaultContext';
import { AccountTypeIcon, CategoryIcon } from './CategoryIcon';

interface TransactionDetailViewProps {
  transaction: Transaction;
  onBack: () => void;
  onEdit: (tx: Transaction) => void;
  onOpenAccount?: (accountId: string) => void;
}

const TYPE_LABELS: Record<Transaction['type'], string> = {
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  adjustment: 'Balance Adjustment',
};

const SOURCE_LABELS: Record<Transaction['source'], string> = {
  manual: 'Manual Entry',
  ai_voice: 'AI Quick Entry',
  pdf_import: 'PDF Statement Import',
  csv_import: 'CSV Statement Import',
  bank_sync: 'Bank Import',
};

export const TransactionDetailView: React.FC<TransactionDetailViewProps> = ({
  transaction,
  onBack,
  onEdit,
  onOpenAccount,
}) => {
  const { accounts, transactions, profile, deleteTransaction } = useVault();

  // Keep reactive live copy in case the user edits it and returns here
  const tx = useMemo(
    () => transactions.find((t) => t.id === transaction.id) || transaction,
    [transactions, transaction]
  );

  const [plainNote, setPlainNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (tx.encryptedNote) {
      void decryptField(tx.encryptedNote, profile.userId).then((decrypted) => {
        if (!cancelled) setPlainNote(decrypted || '');
      });
    } else {
      setPlainNote('');
    }
    return () => {
      cancelled = true;
    };
  }, [tx.encryptedNote, profile.userId]);

  const fromAccount = useMemo(
    () => accounts.find((a) => a.id === tx.accountId) || null,
    [accounts, tx.accountId]
  );
  const toAccount = useMemo(
    () => (tx.toAccountId ? accounts.find((a) => a.id === tx.toAccountId) || null : null),
    [accounts, tx.toAccountId]
  );

  const catColor = getCategoryColor(tx.category);
  const isEditable = tx.type !== 'adjustment';

  const amountColor =
    tx.type === 'expense'
      ? 'text-[#F06A6A]'
      : tx.type === 'income'
        ? 'text-[#4ADE80]'
        : tx.type === 'transfer'
          ? 'text-[#38BDF8]'
          : 'text-[#111318] dark:text-[#F4F5F8]';

  const amountPrefix = tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : '';

  const handleConfirmDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteTransaction(tx.id);
      onBack();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5 pb-28">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back"
            className="w-11 h-11 rounded-xl bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:opacity-85 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-lg font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8] truncate">
            Transaction Details
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isEditable && (
            <button
              type="button"
              onClick={() => onEdit(tx)}
              aria-label="Edit transaction"
              className="min-h-[44px] px-4 rounded-xl bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] hover:border-[#38BDF8] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            aria-label="Delete transaction"
            className="w-11 h-11 rounded-xl bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] flex items-center justify-center text-[#646B78] dark:text-[#9CA3B5] hover:text-red-500 hover:border-red-500/40 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Hero Receipt Summary Card */}
      <section className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] px-6 py-7 text-center">
        <div
          className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center"
          style={{ backgroundColor: `${catColor}20` }}
        >
          <CategoryIcon category={tx.category} size={26} />
        </div>

        <p className="mt-4 text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
          {TYPE_LABELS[tx.type]}
          {tx.recurring ? ' · Recurring' : ''}
        </p>

        <p
          className={`mt-1.5 text-4xl sm:text-5xl font-bold font-mono tabular-nums tracking-tight ${amountColor}`}
        >
          {amountPrefix}
          {formatCurrency(Math.abs(tx.amount), profile.currency)}
        </p>

        <h2 className="mt-3 text-lg font-bold text-[#111318] dark:text-[#F4F5F8] break-words">
          {tx.merchant}
        </h2>

        <p className="mt-1 text-xs text-[#646B78] dark:text-[#8C93A4]">
          {formatFullDate(tx.date)}
          {tx.time ? ` · ${tx.time}` : ''}
        </p>
      </section>

      {/* Structured Details Card */}
      <section className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] divide-y divide-[#E2E5EC]/70 dark:divide-[#242834] overflow-hidden">
        {/* Category */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2.5 text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
            <Tag className="w-4 h-4 shrink-0" />
            Category
          </span>
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#111318] dark:text-[#F4F5F8]">
            <CategoryIcon category={tx.category} size={16} />
            {tx.category}
          </span>
        </div>

        {/* Payment Method / Transfer Flow */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2.5 text-xs font-medium text-[#646B78] dark:text-[#8C93A4] shrink-0">
            <CreditCard className="w-4 h-4 shrink-0" />
            {tx.type === 'transfer' ? 'Accounts' : 'Payment Method'}
          </span>

          {tx.type === 'transfer' ? (
            <div className="flex items-center gap-1.5 text-sm font-semibold text-[#111318] dark:text-[#F4F5F8] text-right min-w-0">
              <span className="truncate">{fromAccount?.name || tx.paymentModeLabel || 'Source'}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              <span className="truncate">{toAccount?.name || 'Destination'}</span>
            </div>
          ) : fromAccount && onOpenAccount ? (
            <button
              type="button"
              onClick={() => onOpenAccount(fromAccount.id)}
              className="inline-flex items-center gap-2 text-sm font-semibold text-[#111318] dark:text-[#F4F5F8] hover:text-[#38BDF8] transition-colors text-right cursor-pointer min-w-0"
            >
              <AccountTypeIcon type={fromAccount.type} size={15} />
              <span className="truncate">
                {tx.paymentModeLabel || fromAccount.name}
              </span>
            </button>
          ) : (
            <span className="text-sm font-semibold text-[#111318] dark:text-[#F4F5F8] text-right truncate">
              {tx.paymentModeLabel || fromAccount?.name || 'Cash'}
            </span>
          )}
        </div>

        {/* Account Type & Mask */}
        {fromAccount && (
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-2.5 text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
              <Receipt className="w-4 h-4 shrink-0" />
              Account Type
            </span>
            <span className="text-sm font-medium text-[#111318] dark:text-[#F4F5F8]">
              {ACCOUNT_TYPE_LABELS[fromAccount.type]}
              {fromAccount.mask ? ` · •••• ${fromAccount.mask}` : ''}
            </span>
          </div>
        )}

        {/* Date & Time */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2.5 text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
            <Calendar className="w-4 h-4 shrink-0" />
            Date & Time
          </span>
          <span className="text-sm font-medium text-[#111318] dark:text-[#F4F5F8]">
            {formatFullDate(tx.date)}
            {tx.time ? ` · ${tx.time}` : ''}
          </span>
        </div>

        {/* Source */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2.5 text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
            <FileText className="w-4 h-4 shrink-0" />
            Added Via
          </span>
          <span className="text-sm font-medium text-[#111318] dark:text-[#F4F5F8]">
            {SOURCE_LABELS[tx.source] || 'Manual Entry'}
          </span>
        </div>

        {/* Tags */}
        {tx.tags && tx.tags.length > 0 && (
          <div className="px-5 py-4 flex items-start justify-between gap-4">
            <span className="inline-flex items-center gap-2.5 text-xs font-medium text-[#646B78] dark:text-[#8C93A4] shrink-0">
              <Hash className="w-4 h-4 shrink-0" />
              Tags
            </span>
            <span className="text-sm font-medium text-[#0284C7] dark:text-[#38BDF8] text-right">
              {tx.tags.map((t) => `#${t}`).join(' · ')}
            </span>
          </div>
        )}

        {/* Attachment Name */}
        {tx.attachmentName && (
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-2.5 text-xs font-medium text-[#646B78] dark:text-[#8C93A4] shrink-0">
              <Paperclip className="w-4 h-4 shrink-0" />
              Receipt File
            </span>
            <span className="text-sm font-medium text-[#111318] dark:text-[#F4F5F8] truncate">
              {tx.attachmentName}
            </span>
          </div>
        )}

        {/* Note */}
        {plainNote.trim().length > 0 && (
          <div className="px-5 py-4 space-y-1.5">
            <span className="inline-flex items-center gap-2.5 text-xs font-medium text-[#646B78] dark:text-[#8C93A4]">
              <FileText className="w-4 h-4 shrink-0" />
              Note
            </span>
            <p className="text-sm text-[#111318] dark:text-[#E5E7EB] leading-relaxed whitespace-pre-wrap pl-6.5">
              {plainNote}
            </p>
          </div>
        )}
      </section>

      {/* Primary Action Buttons */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
        {isEditable && (
          <button
            type="button"
            onClick={() => onEdit(tx)}
            className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
            Edit Transaction
          </button>
        )}
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          className={`${
            isEditable ? 'sm:w-auto' : 'w-full'
          } min-h-[48px] px-5 rounded-xl border border-red-500/30 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer`}
        >
          <Trash2 className="w-4 h-4" />
          Delete
        </button>
      </div>

      {/* Confirm Delete Dialog */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Delete transaction"
          onClick={() => !deleting && setConfirmDelete(false)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold text-[#111318] dark:text-[#F4F5F8]">
                Delete this transaction?
              </h3>
              <p className="mt-1.5 text-xs text-[#646B78] dark:text-[#8C93A4] leading-relaxed">
                Deleting <strong className="text-[#111318] dark:text-white">{tx.merchant}</strong> (
                {formatCurrency(Math.abs(tx.amount), profile.currency)}) will also reverse its effect on your account balance.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                className="min-h-[42px] px-4 rounded-xl text-xs font-semibold text-[#646B78] dark:text-[#8C93A4] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[42px] px-5 rounded-xl bg-red-500 text-white text-xs font-bold inline-flex items-center gap-2 hover:bg-red-600 disabled:opacity-60 cursor-pointer"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
