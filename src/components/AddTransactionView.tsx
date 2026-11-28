import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Calculator,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Delete,
  FileText,
  Hash,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CURRENCY_SYMBOLS,
  DEFAULT_TAGS,
  EXPENSE_CATEGORY_LIST,
  INCOME_CATEGORY_LIST,
  Transaction,
  formatCurrency,
  formatCurrentTime12h,
  formatFullDate,
  getCategoryColor,
} from '../types/finance';
import { useVault } from '../context/VaultContext';
import { decryptField } from '../lib/crypto';
import { AccountTypeIcon, CategoryIcon } from './CategoryIcon';
import { SelectCategorySheet } from './SelectCategorySheet';
import { PaymentModeSelection, SelectPaymentModeSheet } from './SelectPaymentModeSheet';
import { AddAccountSheet } from './AddAccountSheet';

interface AddTransactionViewProps {
  editTransaction?: Transaction | null;
  defaultAccountId?: string;
  initialPrompt?: string;
  onClose: () => void;
}

type EntryMode = 'expense' | 'income' | 'transfer';

function safeEvalCalc(expr: string): number | null {
  const sanitized = expr.replace(/[^0-9+\-*/.()]/g, '');
  if (!sanitized) return null;
  try {
    const tokens = sanitized.match(/(\d+\.?\d*|\.\d+|[+\-*/()])/g);
    if (!tokens) return null;
    let idx = 0;
    const parseExpr = (): number => {
      let val = parseTerm();
      while (idx < tokens.length && (tokens[idx] === '+' || tokens[idx] === '-')) {
        const op = tokens[idx++];
        const right = parseTerm();
        val = op === '+' ? val + right : val - right;
      }
      return val;
    };
    const parseTerm = (): number => {
      let val = parseFactor();
      while (idx < tokens.length && (tokens[idx] === '*' || tokens[idx] === '/')) {
        const op = tokens[idx++];
        const right = parseFactor();
        val = op === '*' ? val * right : right === 0 ? 0 : val / right;
      }
      return val;
    };
    const parseFactor = (): number => {
      if (tokens[idx] === '+') {
        idx++;
        return parseFactor();
      }
      if (tokens[idx] === '-') {
        idx++;
        return -parseFactor();
      }
      if (tokens[idx] === '(') {
        idx++;
        const v = parseExpr();
        if (tokens[idx] === ')') idx++;
        return v;
      }
      const num = parseFloat(tokens[idx++] || '0');
      return Number.isFinite(num) ? num : 0;
    };
    const res = parseExpr();
    return Number.isFinite(res) ? Number(Math.abs(res).toFixed(2)) : null;
  } catch {
    return null;
  }
}

function to24hInput(time12: string): string {
  const match = time12.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return '12:00';
  let h = Number(match[1]);
  const m = match[2];
  const period = match[3].toUpperCase();
  if (period === 'PM' && h < 12) h += 12;
  if (period === 'AM' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m}`;
}

function from24hInput(time24: string): string {
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const m = mStr || '00';
  if (!Number.isFinite(h)) return formatCurrentTime12h();
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${m} ${period}`;
}

interface SpeechRecognitionEventLike {
  results: {
    [index: number]: {
      [index: number]: {
        transcript: string;
      };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export const AddTransactionView: React.FC<AddTransactionViewProps> = ({
  editTransaction,
  defaultAccountId,
  initialPrompt,
  onClose,
}) => {
  const {
    accounts,
    profile,
    customCategories,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    showToast,
  } = useVault();
  const isEditing = Boolean(editTransaction);

  const defaultFromAccount =
    accounts.find((a) => a.id === (editTransaction?.accountId || defaultAccountId)) || accounts[0];
  const defaultToAccount =
    accounts.find((a) => a.id === editTransaction?.toAccountId) ||
    accounts.find((a) => a.id !== defaultFromAccount?.id) ||
    accounts[0];

  const todayIso = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const [mode, setMode] = useState<EntryMode>(
    editTransaction?.type === 'income' || editTransaction?.type === 'transfer'
      ? editTransaction.type
      : 'expense'
  );
  const [date, setDate] = useState(editTransaction?.date || todayIso);
  const [time, setTime] = useState(editTransaction?.time || formatCurrentTime12h());
  const [amount, setAmount] = useState(editTransaction ? String(Math.abs(editTransaction.amount)) : '');
  const [category, setCategory] = useState(
    editTransaction?.category && editTransaction.category !== 'Transfer'
      ? editTransaction.category
      : 'Others'
  );

  // Payment mode / From & To accounts
  const [fromAccountId, setFromAccountId] = useState(defaultFromAccount?.id || '');
  const [paymentModeLabel, setPaymentModeLabel] = useState(
    editTransaction?.paymentModeLabel || defaultFromAccount?.name || 'Cash'
  );
  const [toAccountId, setToAccountId] = useState(defaultToAccount?.id || '');
  const [toModeLabel, setToModeLabel] = useState(defaultToAccount?.name || 'Bank Account');

  // Note, Tags, Attachment
  const [note, setNote] = useState(editTransaction?.merchant || '');
  const [tags, setTags] = useState<string[]>(editTransaction?.tags || []);
  const [customTagInput, setCustomTagInput] = useState('');
  const [attachmentName, setAttachmentName] = useState(editTransaction?.attachmentName || '');
  const [showMoreOptions, setShowMoreOptions] = useState(
    Boolean((editTransaction?.tags && editTransaction.tags.length > 0) || editTransaction?.attachmentName)
  );

  // Quick AI Fill (compact drawer toggled from header or auto-opened with initialPrompt)
  const [aiExpanded, setAiExpanded] = useState(Boolean(initialPrompt));
  const [aiSentence, setAiSentence] = useState(initialPrompt || '');
  const [aiParsing, setAiParsing] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [usedAiVoice, setUsedAiVoice] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Sub-sheets
  const [showCategorySheet, setShowCategorySheet] = useState(false);
  const [paymentSheetTarget, setPaymentSheetTarget] = useState<'from' | 'to' | null>(null);
  const [showAddAccountSheet, setShowAddAccountSheet] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [calcExpr, setCalcExpr] = useState('');
  const [saving, setSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const amountInputRef = useRef<HTMLInputElement | null>(null);

  const currencySymbol = CURRENCY_SYMBOLS[profile.currency] || '₹';

  // Decrypt note if editing an encrypted transaction note
  useEffect(() => {
    if (editTransaction?.encryptedNote) {
      void decryptField(editTransaction.encryptedNote, profile.userId).then((plain) => {
        if (plain && !editTransaction.merchant) setNote(plain);
      });
    }
  }, [editTransaction, profile.userId]);

  // Auto-parse if launched with an initial prompt from HomeView
  useEffect(() => {
    if (initialPrompt && initialPrompt.trim().length >= 2) {
      void handleAiParse(initialPrompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Stop voice recognition cleanly on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore if recognition already stopped
      }
    };
  }, []);

  const handleModeChange = (next: EntryMode) => {
    setMode(next);
    const isCustom = customCategories.some((c) => c.toLowerCase() === category.toLowerCase());
    if (isCustom) return;
    if (next === 'income' && !INCOME_CATEGORY_LIST.some((c) => c.name === category)) {
      setCategory('Salary');
    } else if (next === 'expense' && !EXPENSE_CATEGORY_LIST.some((c) => c.name === category)) {
      setCategory('Others');
    }
  };

  const handleSwapTransferAccounts = () => {
    const prevFromId = fromAccountId;
    const prevFromLabel = paymentModeLabel;
    setFromAccountId(toAccountId);
    setPaymentModeLabel(toModeLabel);
    setToAccountId(prevFromId);
    setToModeLabel(prevFromLabel);
  };

  const matchAccountByHint = (hint: string): PaymentModeSelection | null => {
    const h = hint.toLowerCase();
    if (!h) return null;
    for (const acc of accounts) {
      if (acc.linkedModes) {
        for (const lm of acc.linkedModes) {
          if (h.includes(lm.toLowerCase())) {
            return { accountId: acc.id, paymentModeLabel: `${acc.name} · ${lm}` };
          }
        }
      }
    }
    const byName = accounts.find(
      (a) =>
        h.includes(a.name.toLowerCase()) ||
        a.name.toLowerCase().includes(h) ||
        h.includes(a.institution.toLowerCase())
    );
    if (byName) return { accountId: byName.id, paymentModeLabel: byName.name };

    if (
      h.includes('credit line') ||
      h.includes('postpaid') ||
      h.includes('bnpl') ||
      h.includes('overdraft') ||
      h.includes('simpl') ||
      h.includes('lazypay')
    ) {
      const cl = accounts.find((a) => a.type === 'credit_line');
      if (cl) return { accountId: cl.id, paymentModeLabel: cl.name };
    }
    if (h.includes('credit')) {
      const cc = accounts.find((a) => a.type === 'credit' || a.type === 'credit_line');
      if (cc) return { accountId: cc.id, paymentModeLabel: cc.name };
    }
    if (h.includes('wallet') || h.includes('paytm') || h.includes('amazon')) {
      const wl = accounts.find((a) => a.type === 'wallet');
      if (wl) return { accountId: wl.id, paymentModeLabel: wl.name };
    }
    if (h.includes('bank') || h.includes('upi') || h.includes('debit')) {
      const bk = accounts.find((a) => a.type === 'bank');
      if (bk) return { accountId: bk.id, paymentModeLabel: bk.name };
    }
    if (h.includes('cash')) {
      const cs = accounts.find((a) => a.type === 'cash');
      if (cs) return { accountId: cs.id, paymentModeLabel: cs.name };
    }
    return null;
  };

  const handleAiParse = async (overrideSentence?: string) => {
    const sentence = (overrideSentence ?? aiSentence).trim();
    if (sentence.length < 2 || aiParsing) return;
    setAiParsing(true);
    try {
      const accountNames = accounts.flatMap((a) => [
        a.name,
        ...(a.linkedModes || []).map((m) => `${a.name} ${m}`),
      ]);
      const res = await fetch('/api/ai/parse-transaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sentence, accountNames, todayIso }),
      });
      if (!res.ok) {
        throw new Error('Could not parse sentence.');
      }
      const data = (await res.json()) as {
        type?: EntryMode;
        amount?: number;
        category?: string;
        merchant?: string;
        paymentModeHint?: string;
        toAccountHint?: string;
        date?: string;
        tags?: string[];
      };

      if (data.type) setMode(data.type);
      if (data.amount && data.amount > 0) setAmount(String(data.amount));
      if (data.category) setCategory(data.category);
      if (data.merchant) setNote(data.merchant);
      if (data.date && /^\d{4}-\d{2}-\d{2}$/.test(data.date)) setDate(data.date);
      if (data.tags && data.tags.length > 0) {
        setTags((prev) => Array.from(new Set([...prev, ...data.tags!])).slice(0, 8));
        setShowMoreOptions(true);
      }
      if (data.paymentModeHint) {
        const matched = matchAccountByHint(data.paymentModeHint);
        if (matched) {
          setFromAccountId(matched.accountId);
          setPaymentModeLabel(matched.paymentModeLabel);
        }
      }
      if (data.type === 'transfer' && data.toAccountHint) {
        const matchedTo = matchAccountByHint(data.toAccountHint);
        if (matchedTo) {
          setToAccountId(matchedTo.accountId);
          setToModeLabel(matchedTo.paymentModeLabel);
        }
      }
      setUsedAiVoice(true);
      showToast('Filled with AI', 'Review details and tap Save.', 'success');
    } catch {
      showToast('Quick fill unavailable', 'Please enter the details manually.', 'warning');
    } finally {
      setAiParsing(false);
    }
  };

  const toggleVoiceInput = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      showToast('Voice input unsupported', 'Type your sentence in the box instead.', 'warning');
      return;
    }
    const recognition = new Rec();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || '';
      if (transcript) {
        setAiSentence(transcript);
        void handleAiParse(transcript);
      }
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  };

  const toggleTag = (tag: string) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const addCustomTag = () => {
    const clean = customTagInput.trim().replace(/^#/, '').slice(0, 28);
    if (!clean) return;
    if (!tags.includes(clean)) setTags((prev) => [...prev, clean]);
    setCustomTagInput('');
  };

  const allTagOptions = Array.from(new Set([...DEFAULT_TAGS, ...tags]));

  const fromAccObj = accounts.find((a) => a.id === fromAccountId) || accounts[0];
  const toAccObj = accounts.find((a) => a.id === toAccountId) || accounts[1] || accounts[0];

  const numericAmount = Number(amount);
  const hasValidAmount = Number.isFinite(numericAmount) && numericAmount > 0;

  const handleSave = async () => {
    if (!hasValidAmount) {
      showToast('Enter an amount', 'Amount must be greater than zero.', 'warning');
      amountInputRef.current?.focus();
      return;
    }
    if (!fromAccountId) {
      showToast('Select a payment mode', 'Choose an account first.', 'warning');
      return;
    }
    if (mode === 'transfer' && fromAccountId === toAccountId) {
      showToast('Choose two different accounts', 'From and To accounts cannot be the same.', 'warning');
      return;
    }

    setSaving(true);
    try {
      const cleanMerchant =
        note.trim() ||
        (mode === 'transfer' ? `Transfer to ${toAccObj?.name || 'Account'}` : category);

      if (isEditing && editTransaction) {
        await updateTransaction(editTransaction.id, {
          type: mode,
          amount: numericAmount,
          category: mode === 'transfer' ? 'Transfer' : category,
          merchant: cleanMerchant,
          date,
          time,
          accountId: fromAccountId,
          toAccountId: mode === 'transfer' ? toAccountId : null,
          paymentModeLabel,
          tags,
          attachmentName,
          plainNote: note,
        });
      } else {
        await addTransaction({
          type: mode,
          amount: numericAmount,
          category: mode === 'transfer' ? 'Transfer' : category,
          merchant: cleanMerchant,
          date,
          time,
          accountId: fromAccountId,
          toAccountId: mode === 'transfer' ? toAccountId : null,
          paymentModeLabel,
          tags,
          attachmentName: attachmentName || undefined,
          source: usedAiVoice ? 'ai_voice' : 'manual',
          categorizedBy: usedAiVoice ? 'ai' : 'manual',
          plainNote: note,
        });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editTransaction) return;
    await deleteTransaction(editTransaction.id);
    onClose();
  };

  const calcButtons = ['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', 'C', '+'];
  const catColor = getCategoryColor(category);

  const modeAccent =
    mode === 'expense'
      ? 'text-[#F06A6A]'
      : mode === 'income'
        ? 'text-[#4ADE80]'
        : 'text-[#38BDF8]';

  const optionalSummaryParts: string[] = [];
  if (tags.length > 0) optionalSummaryParts.push(`${tags.length} ${tags.length === 1 ? 'tag' : 'tags'}`);
  if (attachmentName) optionalSummaryParts.push('1 receipt');

  const ctaLabel = isEditing
    ? 'Update Transaction'
    : mode === 'expense'
      ? 'Save Expense'
      : mode === 'income'
        ? 'Save Income'
        : 'Save Transfer';

  return (
    <div className="fixed inset-0 z-40 bg-[#F6F7FA] dark:bg-[#0E1014] overflow-y-auto">
      <div className="max-w-xl mx-auto min-h-screen flex flex-col px-4 sm:px-6 pb-28">
        {/* Compact Sticky Top Bar */}
        <header className="pt-3 pb-3 flex items-center justify-between gap-3 sticky top-0 z-10 bg-[#F6F7FA]/95 dark:bg-[#0E1014]/95 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go back"
              className="w-10 h-10 rounded-full bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:opacity-85 transition-opacity cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-lg font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8] truncate">
              {isEditing ? 'Edit Transaction' : 'New Transaction'}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAiExpanded((e) => !e)}
              aria-expanded={aiExpanded}
              className={`min-h-[40px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap cursor-pointer ${
                aiExpanded
                  ? 'bg-[#7C3AED] border-[#7C3AED] text-white'
                  : 'bg-[#7C3AED]/12 border-[#7C3AED]/30 text-[#7C3AED] dark:text-[#C4B5FD] hover:bg-[#7C3AED]/20'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI Fill
            </button>

            {isEditing && (
              <button
                type="button"
                onClick={() => void handleDelete()}
                aria-label="Delete transaction"
                className="w-10 h-10 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center hover:bg-red-500/20 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Collapsible Quick AI Input Drawer */}
        {aiExpanded && (
          <div className="mb-4 rounded-2xl border border-[#7C3AED]/40 bg-[#F5F0FF] dark:bg-[#171422] p-3.5 space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={aiSentence}
                onChange={(e) => setAiSentence(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAiParse();
                  }
                }}
                placeholder='e.g. "Paid 250 for coffee using Paytm"'
                aria-label="Describe transaction for AI"
                className="flex-1 min-h-[42px] rounded-xl bg-white dark:bg-[#0E1014] border border-[#7C3AED]/25 px-3 text-xs sm:text-sm text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] focus:outline-none focus:border-[#A78BFA]"
              />
              <button
                type="button"
                onClick={toggleVoiceInput}
                aria-label={isListening ? 'Stop voice input' : 'Speak transaction'}
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  isListening
                    ? 'bg-red-500 text-white'
                    : 'bg-[#7C3AED]/15 text-[#7C3AED] dark:text-[#C4B5FD] hover:bg-[#7C3AED]/25'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => void handleAiParse()}
                disabled={aiParsing || aiSentence.trim().length < 2}
                aria-label="Fill fields with AI"
                className="w-10 h-10 rounded-xl bg-[#7C3AED] text-white flex items-center justify-center shrink-0 disabled:opacity-40 cursor-pointer"
              >
                {aiParsing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </div>
            <p className="text-[11px] text-[#646B78] dark:text-[#9CA3B5]">
              Speak or type a sentence to auto-fill amount, category, account, and date.
            </p>
          </div>
        )}

        {/* 3-Segment Switcher: Expense | Income | Transfer */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#EEF0F5] dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35]">
          {(['expense', 'income', 'transfer'] as EntryMode[]).map((tab) => {
            const active = mode === tab;
            const activeText =
              tab === 'expense'
                ? 'text-[#F06A6A]'
                : tab === 'income'
                  ? 'text-[#16A34A] dark:text-[#4ADE80]'
                  : 'text-[#0284C7] dark:text-[#38BDF8]';
            return (
              <button
                key={tab}
                type="button"
                onClick={() => handleModeChange(tab)}
                className={`min-h-[42px] rounded-xl text-sm font-semibold capitalize transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? `bg-white dark:bg-[#222630] ${activeText} shadow-xs`
                    : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
                }`}
              >
                {tab}
              </button>
            );
          })}
        </div>

        {/* Hero Centered Amount Entry */}
        <section className="py-7 sm:py-8 flex flex-col items-center justify-center">
          <div className="flex items-center justify-center gap-2 w-full max-w-sm">
            <span className={`text-3xl sm:text-4xl font-bold select-none ${modeAccent}`}>
              {currencySymbol}
            </span>
            <input
              ref={amountInputRef}
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              autoFocus={!isEditing && !initialPrompt}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              aria-label="Transaction amount"
              className={`w-full max-w-[240px] bg-transparent text-center text-4xl sm:text-5xl font-bold font-mono tabular-nums tracking-tight focus:outline-none placeholder:text-[#CBD5E1] dark:placeholder:text-[#323846] ${modeAccent}`}
            />
            <button
              type="button"
              onClick={() => {
                setCalcExpr(amount || '');
                setShowCalculator(true);
              }}
              aria-label="Open calculator"
              title="Calculator"
              className="w-10 h-10 rounded-full bg-[#EEF0F5] dark:bg-[#1C2028] border border-[#E2E5EC] dark:border-[#262A35] flex items-center justify-center text-[#646B78] dark:text-[#9CA3B5] hover:text-[#111318] dark:hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <Calculator className="w-4 h-4" />
            </button>
          </div>
        </section>

        {/* Core Essentials Card */}
        <section className="rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] divide-y divide-[#E2E5EC]/75 dark:divide-[#242834] overflow-hidden">
          {mode === 'transfer' ? (
            <div className="relative divide-y divide-[#E2E5EC]/75 dark:divide-[#242834]">
              <button
                type="button"
                onClick={() => setPaymentSheetTarget('from')}
                className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FA] dark:hover:bg-[#1D212A] transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#EEF0F5] dark:bg-[#222630] flex items-center justify-center shrink-0">
                    <AccountTypeIcon type={fromAccObj?.type || 'cash'} size={19} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4]">
                      From Account
                    </p>
                    <p className="text-[15px] font-semibold text-[#111318] dark:text-[#F4F5F8] truncate">
                      {paymentModeLabel || fromAccObj?.name || 'Select account'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#8C93A4] group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>

              {accounts.length >= 2 && (
                <button
                  type="button"
                  onClick={handleSwapTransferAccounts}
                  aria-label="Swap source and destination accounts"
                  title="Swap accounts"
                  className="absolute right-11 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white dark:bg-[#222630] border border-[#E2E5EC] dark:border-[#2F3543] shadow-xs flex items-center justify-center text-[#38BDF8] hover:scale-105 transition-transform cursor-pointer"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setPaymentSheetTarget('to')}
                className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FA] dark:hover:bg-[#1D212A] transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#EEF0F5] dark:bg-[#222630] flex items-center justify-center shrink-0">
                    <AccountTypeIcon type={toAccObj?.type || 'bank'} size={19} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4]">
                      To Account
                    </p>
                    <p className="text-[15px] font-semibold text-[#111318] dark:text-[#F4F5F8] truncate">
                      {toModeLabel || toAccObj?.name || 'Select destination'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#8C93A4] group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>
            </div>
          ) : (
            <>
              {/* Category Picker Row */}
              <button
                type="button"
                onClick={() => setShowCategorySheet(true)}
                className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FA] dark:hover:bg-[#1D212A] transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${catColor}22` }}
                  >
                    <CategoryIcon category={category} size={19} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4]">
                      Category
                    </p>
                    <p className="text-[15px] font-semibold text-[#111318] dark:text-[#F4F5F8] truncate">
                      {category}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#8C93A4] group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>

              {/* Payment Mode / Account Picker Row */}
              <button
                type="button"
                onClick={() => setPaymentSheetTarget('from')}
                className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FA] dark:hover:bg-[#1D212A] transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#EEF0F5] dark:bg-[#222630] flex items-center justify-center shrink-0">
                    <AccountTypeIcon type={fromAccObj?.type || 'cash'} size={19} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-[#646B78] dark:text-[#8C93A4]">
                      Account
                    </p>
                    <p className="text-[15px] font-semibold text-[#111318] dark:text-[#F4F5F8] truncate">
                      {paymentModeLabel || fromAccObj?.name || 'Cash'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#8C93A4] group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>
            </>
          )}

          {/* Note / Merchant Row */}
          <div className="min-h-[58px] px-4 py-3 flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-[#EEF0F5] dark:bg-[#222630] flex items-center justify-center shrink-0 text-[#646B78] dark:text-[#9CA3B5]">
              <FileText className="w-4.5 h-4.5" />
            </span>
            <input
              type="text"
              maxLength={120}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                mode === 'transfer'
                  ? 'Add a note (optional)'
                  : 'Merchant or note (e.g. Coffee, Rent)'
              }
              aria-label="Merchant or note"
              className="flex-1 bg-transparent text-[15px] text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] focus:outline-none min-h-[36px]"
            />
          </div>

          {/* Date & Time Split Row (iframe-safe overlay inputs) */}
          <div className="grid grid-cols-2 divide-x divide-[#E2E5EC]/75 dark:divide-[#242834]">
            <label className="relative min-h-[56px] px-4 py-3 flex items-center gap-2.5 cursor-pointer hover:bg-[#F6F7FA] dark:hover:bg-[#1D212A] transition-colors">
              <Calendar className="w-4 h-4 text-[#38BDF8] shrink-0 pointer-events-none" />
              <span className="text-sm font-medium text-[#111318] dark:text-[#F4F5F8] truncate pointer-events-none">
                {formatFullDate(date)}
              </span>
              <input
                type="date"
                value={date}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                aria-label="Transaction date"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer"
              />
            </label>

            <label className="relative min-h-[56px] px-4 py-3 flex items-center gap-2.5 cursor-pointer hover:bg-[#F6F7FA] dark:hover:bg-[#1D212A] transition-colors">
              <Clock className="w-4 h-4 text-[#38BDF8] shrink-0 pointer-events-none" />
              <span className="text-sm font-medium text-[#111318] dark:text-[#F4F5F8] truncate pointer-events-none">
                {time}
              </span>
              <input
                type="time"
                value={to24hInput(time)}
                onChange={(e) => e.target.value && setTime(from24hInput(e.target.value))}
                aria-label="Transaction time"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer"
              />
            </label>
          </div>
        </section>

        {/* Prompt to add second account if Transfer mode has only 1 account */}
        {mode === 'transfer' && accounts.length < 2 && (
          <div className="mt-3 rounded-2xl bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] px-4 py-3 flex items-center justify-between gap-3">
            <p className="text-xs text-[#646B78] dark:text-[#9CA3B5] leading-relaxed">
              Add a second account to record transfers.
            </p>
            <button
              type="button"
              onClick={() => setShowAddAccountSheet(true)}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              + Add account
            </button>
          </div>
        )}

        {/* Collapsible Optional Details (Tags & Receipt Attachment) */}
        <section className="mt-4 rounded-[24px] bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowMoreOptions((s) => !s)}
            aria-expanded={showMoreOptions}
            className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FA] dark:hover:bg-[#1D212A] transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F5F8]">
                Tags &amp; Receipt
              </p>
              <p className="text-xs text-[#646B78] dark:text-[#8C93A4]">
                {optionalSummaryParts.length > 0
                  ? optionalSummaryParts.join(' · ')
                  : 'Optional labels or receipt file'}
              </p>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[#8C93A4] transition-transform shrink-0 ${
                showMoreOptions ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showMoreOptions && (
            <div className="px-4 pb-4 pt-3 border-t border-[#E2E5EC]/75 dark:border-[#242834] space-y-4">
              {/* Tags */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 rounded-xl bg-[#F6F7FA] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] px-3 focus-within:border-[#38BDF8] transition-colors">
                  <Hash className="w-4 h-4 text-[#8C93A4] shrink-0" />
                  <input
                    type="text"
                    maxLength={28}
                    value={customTagInput}
                    onChange={(e) => setCustomTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomTag();
                      }
                    }}
                    placeholder="Create a custom tag"
                    aria-label="Add custom tag"
                    className="flex-1 min-h-[42px] bg-transparent text-sm text-[#111318] dark:text-[#F4F5F8] placeholder:text-[#8C93A4] focus:outline-none"
                  />
                  {customTagInput.trim() && (
                    <button
                      type="button"
                      onClick={addCustomTag}
                      className="text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] px-2 py-1 cursor-pointer"
                    >
                      Add
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {allTagOptions.map((tag) => {
                    const selected = tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`min-h-[34px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#38BDF8] border-[#38BDF8] text-[#0E1014] font-semibold'
                            : 'bg-transparent border-[#E2E5EC] dark:border-[#2D3340] text-[#4B5563] dark:text-[#CBD5E1] hover:border-[#38BDF8]/60'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3 stroke-[3]" />}
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Attachment */}
              <div className="pt-3 border-t border-[#E2E5EC]/75 dark:border-[#242834]">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setAttachmentName(f.name);
                  }}
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[42px] flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <Paperclip className="w-4 h-4 text-[#38BDF8] shrink-0" />
                    <span
                      className={`text-sm truncate ${
                        attachmentName
                          ? 'text-[#111318] dark:text-[#F4F5F8] font-medium'
                          : 'text-[#646B78] dark:text-[#8C93A4]'
                      }`}
                    >
                      {attachmentName || 'Attach receipt image or PDF'}
                    </span>
                  </button>
                  {attachmentName && (
                    <button
                      type="button"
                      onClick={() => setAttachmentName('')}
                      aria-label="Remove attachment"
                      className="w-8 h-8 rounded-full bg-[#EEF0F5] dark:bg-[#222630] flex items-center justify-center text-[#646B78] dark:text-[#9CA3B5] cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Sticky Thumb-Zone Primary Save CTA Bar */}
      <div className="fixed bottom-0 inset-x-0 z-40 bg-gradient-to-t from-[#F6F7FA] via-[#F6F7FA]/95 to-transparent dark:from-[#0E1014] dark:via-[#0E1014]/95 pt-4 pb-5 px-4 sm:px-6 pb-safe">
        <div className="max-w-xl mx-auto">
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="w-full min-h-[52px] rounded-2xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-sm font-bold shadow-lg flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {saving
                ? 'Saving...'
                : hasValidAmount
                  ? `${ctaLabel} · ${formatCurrency(numericAmount, profile.currency)}`
                  : ctaLabel}
            </span>
          </button>
        </div>
      </div>

      {/* Category Bottom Sheet */}
      {showCategorySheet && mode !== 'transfer' && (
        <SelectCategorySheet
          kind={mode === 'income' ? 'income' : 'expense'}
          selectedCategory={category}
          onSelect={(cat) => setCategory(cat)}
          onClose={() => setShowCategorySheet(false)}
        />
      )}

      {/* Payment Mode Bottom Sheet */}
      {paymentSheetTarget && (
        <SelectPaymentModeSheet
          title={
            paymentSheetTarget === 'to'
              ? 'Select Destination Account'
              : mode === 'transfer'
                ? 'Select Source Account'
                : 'Select Account'
          }
          selectedAccountId={paymentSheetTarget === 'to' ? toAccountId : fromAccountId}
          selectedModeLabel={paymentSheetTarget === 'to' ? toModeLabel : paymentModeLabel}
          excludeAccountId={
            mode === 'transfer' && paymentSheetTarget === 'to' ? fromAccountId : undefined
          }
          onSelect={(sel) => {
            if (paymentSheetTarget === 'to') {
              setToAccountId(sel.accountId);
              setToModeLabel(sel.paymentModeLabel);
            } else {
              setFromAccountId(sel.accountId);
              setPaymentModeLabel(sel.paymentModeLabel);
            }
          }}
          onAddAccount={() => {
            setPaymentSheetTarget(null);
            setShowAddAccountSheet(true);
          }}
          onClose={() => setPaymentSheetTarget(null)}
        />
      )}

      {/* Inline Add Account Sheet */}
      {showAddAccountSheet && (
        <AddAccountSheet
          onCreated={(created) => {
            if (mode === 'transfer' && fromAccountId && fromAccountId !== created.id) {
              setToAccountId(created.id);
              setToModeLabel(created.name);
            } else {
              setFromAccountId(created.id);
              setPaymentModeLabel(created.name);
            }
          }}
          onClose={() => setShowAddAccountSheet(false)}
        />
      )}

      {/* Inline Mini Calculator Sheet */}
      {showCalculator && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px]"
          onClick={() => setShowCalculator(false)}
        >
          <div
            className="w-full sm:max-w-xs rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-bold text-[#111318] dark:text-[#F4F5F8]">Calculator</span>
              <button
                type="button"
                onClick={() => setShowCalculator(false)}
                aria-label="Close calculator"
                className="w-8 h-8 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-2xl bg-[#F6F7FA] dark:bg-[#0E1014] px-4 py-3 mb-4 text-right">
              <p className="text-xs text-[#8C93A4] font-mono min-h-[16px] truncate">
                {calcExpr || '0'}
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8]">
                {currencySymbol}
                {safeEvalCalc(calcExpr) ?? 0}
              </p>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {calcButtons.map((btn) => (
                <button
                  key={btn}
                  type="button"
                  onClick={() => {
                    if (btn === 'C') setCalcExpr('');
                    else setCalcExpr((prev) => prev + btn);
                  }}
                  className={`min-h-[46px] rounded-xl font-mono text-base font-semibold transition-colors cursor-pointer ${
                    ['/', '*', '-', '+'].includes(btn)
                      ? 'bg-[#38BDF8]/15 text-[#0284C7] dark:text-[#38BDF8]'
                      : btn === 'C'
                        ? 'bg-red-500/15 text-red-500'
                        : 'bg-[#EEF0F5] dark:bg-[#222630] text-[#111318] dark:text-[#F4F5F8]'
                  }`}
                >
                  {btn}
                </button>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCalcExpr((prev) => prev.slice(0, -1))}
                className="min-h-[46px] rounded-xl bg-[#EEF0F5] dark:bg-[#222630] text-[#111318] dark:text-[#F4F5F8] flex items-center justify-center gap-1.5 text-sm font-medium cursor-pointer"
              >
                <Delete className="w-4 h-4" />
                Back
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = safeEvalCalc(calcExpr);
                  if (res !== null) setAmount(String(res));
                  setShowCalculator(false);
                }}
                className="min-h-[46px] rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-sm font-bold cursor-pointer"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
