import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  CloudOff,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  PlusCircle,
  RefreshCw,
  Sparkles,
  Tag,
  Upload,
} from 'lucide-react';
import {
  ACCOUNT_TYPE_LABELS,
  ALL_CATEGORIES,
  AccountType,
  BankAccount,
  ParsedStatementResult,
  ParsedStatementTransaction,
  StatementScope,
  Transaction,
  formatCurrency,
  formatShortDay,
} from '../types/finance';
import { PdfImportCommitItem, PdfNewAccountSpec, useVault } from '../context/VaultContext';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { AccountTypeIcon } from './CategoryIcon';

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_CSV_BYTES = 2.5 * 1024 * 1024; // 2.5 MB
const MISSING_GROUP_KEY = '__missing_payment_mode__';

interface ReviewRow extends ParsedStatementTransaction {
  selected: boolean;
  duplicateKind: 'none' | 'exact' | 'cross_statement';
  groupKey: string;
  rowAccountOverride?: string; // Optional per-row account key override
  suggestedCatKey?: string;
  rowCategoryOverride?: string;
}

interface DetectedAccountGroup {
  groupKey: string;
  detectedName: string;
  detectedType: AccountType;
  detectedMask?: string;
  paymentModeMissing: boolean;
  aiMatchedId?: string;
  matchReason?: string;
  channels: string[];
  txCount: number;
}

interface AccountResolution {
  action: 'existing' | 'create' | 'unassigned';
  existingAccountId: string;
  newName: string;
  newType: AccountType;
  newMask?: string;
  openingBalance: string;
}

interface SuggestedCategoryGroup {
  key: string;
  suggestedName: string;
  fallbackCategory: string;
  reason?: string;
  sampleMerchants: string[];
  txCount: number;
}

interface CategoryResolution {
  action: 'create' | 'existing';
  newName: string;
  existingCategory: string;
}

interface StatementImportPanelProps {
  mode: 'pdf' | 'csv';
  onClose: () => void;
}

function normalizeText(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function tokenizeWords(str: string): string[] {
  const stopWords = new Set(['bank', 'ltd', 'limited', 'account', 'ac', 'a/c', 'the', 'of', 'india', 'card', 'primary', 'main']);
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      if (!base64) reject(new Error('Could not encode PDF file.'));
      else resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read the selected PDF file.'));
    reader.readAsDataURL(file);
  });
}

function buildSamplePaytmMultiBankCsv(): string {
  const now = new Date();
  const isoOffset = (daysAgo: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - daysAgo));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  return [
    'Date,Time,Transaction Details,Your Account,Amount,Status,Tags',
    `${isoOffset(0)},01:15 PM,Paid to Zomato Food Delivery,HDFC BANK LTD - 4821,-465.00,SUCCESS,Dining`,
    `${isoOffset(0)},05:40 PM,Paid to Paws & Claws Pet Clinic,Paytm Wallet,-1250.00,SUCCESS,Pet Care`,
    `${isoOffset(1)},09:10 AM,Paid to Bajaj Finserv Home Loan EMI,Kotak Mahindra Bank - 7712,-8500.00,SUCCESS,Loan EMI`,
    `${isoOffset(1)},06:22 PM,Paid to Uber Auto Ride,HDFC Bank XX4821,-185.00,SUCCESS,Commute`,
    `${isoOffset(2)},11:05 AM,Paid to Blinkit Groceries,HDFC Regalia Credit Card - 9034,-890.00,SUCCESS,Supermarket`,
    `${isoOffset(2)},03:30 PM,Paid to Local Tea Stall,,-60.00,SUCCESS,Snacks`,
    `${isoOffset(3)},10:00 AM,Received from Cashback Reward,Paytm Wallet,+50.00,SUCCESS,Cashback`,
    `${isoOffset(3)},04:15 PM,Paid to Swiggy Instamart,HDFC BANK LTD - 4821,-320.00,FAILED,Groceries`,
  ].join('\n');
}

function buildSampleBankOnlyCsv(): string {
  const now = new Date();
  const isoOffset = (daysAgo: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - daysAgo));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  return [
    'HDFC Bank Savings Account Statement - Account XX4821',
    'Date,Narration,Withdrawal Amt,Deposit Amt',
    `${isoOffset(0)},UPI/THIRD WAVE COFFEE/43119201,260.00,`,
    `${isoOffset(1)},UPI/AIRTEL FIBER BROADBAND/43118102,999.00,`,
    `${isoOffset(2)},NEFT CR/FREELANCE CONSULTING PAYOUT,,14500.00`,
    `${isoOffset(3)},POS/APOLLO PHARMACY/99210,540.00,`,
    `${isoOffset(4)},ACH DR/CAR LOAN EMI/88310,11200.00,`,
  ].join('\n');
}

function fuzzyMatchExistingAccount(
  detectedName: string,
  detectedType: AccountType,
  detectedMask: string | undefined,
  aiMatchedId: string | undefined,
  existingAccounts: BankAccount[]
): { accountId: string; reason: string } | null {
  // 1. Respect AI's semantic match if valid and type-compatible
  if (aiMatchedId) {
    const found = existingAccounts.find((a) => a.id === aiMatchedId);
    if (found) {
      // Guard against conflicting 4-digit mask on same bank
      if (detectedMask && found.mask && detectedMask !== found.mask) {
        // Different account number at the same bank -> do not force-merge
      } else {
        return { accountId: found.id, reason: `Matched to ${found.name}` };
      }
    }
  }

  const normDetected = normalizeText(detectedName);
  if (!normDetected) return null;

  // 2. Match by exact 4-digit mask + compatible type
  if (detectedMask && detectedMask.length === 4) {
    const maskMatch = existingAccounts.find(
      (a) => a.mask === detectedMask && a.type === detectedType
    );
    if (maskMatch) {
      return { accountId: maskMatch.id, reason: `Matched card/account •••• ${detectedMask}` };
    }
  }

  // 3. Semantic token overlap within same account type
  const detTokens = tokenizeWords(detectedName);
  const sameTypeAccounts = existingAccounts.filter((a) => a.type === detectedType);
  for (const acc of sameTypeAccounts) {
    if (detectedMask && acc.mask && detectedMask !== acc.mask) continue;
    const nName = normalizeText(acc.name);
    const nInst = normalizeText(acc.institution);
    if (
      nName === normDetected ||
      nInst === normDetected ||
      (normDetected.length >= 4 && (nName.includes(normDetected) || normDetected.includes(nName))) ||
      (nInst.length >= 4 && (normDetected.includes(nInst) || nInst.includes(normDetected)))
    ) {
      return { accountId: acc.id, reason: `Similar wording → ${acc.name}` };
    }
    const accTokens = new Set([...tokenizeWords(acc.name), ...tokenizeWords(acc.institution)]);
    const overlap = detTokens.filter((t) => accTokens.has(t));
    if (overlap.length > 0 && overlap.some((t) => t.length >= 3)) {
      return { accountId: acc.id, reason: `Similar name (${overlap[0]}) → ${acc.name}` };
    }
  }

  // 4. Cash fallback
  if (detectedType === 'cash') {
    const cashAcc = existingAccounts.find((a) => a.type === 'cash');
    if (cashAcc) return { accountId: cashAcc.id, reason: `Matched to ${cashAcc.name}` };
  }

  return null;
}

function detectDuplicateKind(
  tx: ParsedStatementTransaction,
  resolvedExistingAccountId: string | null,
  existing: Transaction[]
): 'none' | 'exact' | 'cross_statement' {
  const normMerchant = normalizeText(tx.merchant);
  const txWords = tx.merchant
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  for (const ex of existing) {
    if (ex.date !== tx.date) continue;
    if (ex.type !== tx.type) continue;
    if (Math.abs(Math.abs(ex.amount) - tx.amount) > 0.01) continue;

    const exNorm = normalizeText(ex.merchant);
    if (!normMerchant || !exNorm) return 'exact';
    if (
      exNorm.includes(normMerchant.slice(0, 6)) ||
      normMerchant.includes(exNorm.slice(0, 6)) ||
      txWords.some((w) => exNorm.includes(w))
    ) {
      return 'exact';
    }
    // Same account + exact same date + exact same amount across Paytm & Bank statement
    if (resolvedExistingAccountId && ex.accountId === resolvedExistingAccountId) {
      return 'cross_statement';
    }
  }
  return 'none';
}

export const StatementImportPanel: React.FC<StatementImportPanelProps> = ({ mode, onClose }) => {
  const { accounts, transactions, profile, customCategories, importPdfTransactions } = useVault();
  const isOnline = useOnlineStatus();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [statementHint, setStatementHint] = useState<StatementScope>('auto');
  const [hintedAccountId, setHintedAccountId] = useState<string>('');
  const [fileName, setFileName] = useState('');
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  const [statementMeta, setStatementMeta] = useState<{
    issuer: string;
    statementScope: 'multi_account' | 'single_account';
    periodLabel: string;
    skippedFailedCount: number;
  } | null>(null);

  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [accountResolutions, setAccountResolutions] = useState<Record<string, AccountResolution>>({});
  const [categoryResolutions, setCategoryResolutions] = useState<Record<string, CategoryResolution>>({});
  const [updateBalances, setUpdateBalances] = useState(true);

  const existingCategoryNames = useMemo(() => {
    const builtIn = ALL_CATEGORIES.map((c) => c.name);
    const seen = new Set(builtIn.map((n) => n.toLowerCase()));
    const combined = [...builtIn];
    for (const c of customCategories) {
      if (!seen.has(c.toLowerCase())) {
        seen.add(c.toLowerCase());
        combined.push(c);
      }
    }
    return combined;
  }, [customCategories]);

  // Build detected payment mode groups
  const detectedGroups = useMemo<DetectedAccountGroup[]>(() => {
    const map = new Map<string, DetectedAccountGroup>();
    for (const r of rows) {
      const existing = map.get(r.groupKey);
      if (existing) {
        existing.txCount += 1;
        if (r.paymentChannel && !existing.channels.includes(r.paymentChannel)) {
          existing.channels.push(r.paymentChannel);
        }
        if (!existing.detectedMask && r.detectedAccountMask) {
          existing.detectedMask = r.detectedAccountMask;
        }
      } else {
        map.set(r.groupKey, {
          groupKey: r.groupKey,
          detectedName: r.paymentModeMissing ? 'No Payment Mode Listed' : r.detectedAccountName,
          detectedType: r.detectedAccountType,
          detectedMask: r.detectedAccountMask,
          paymentModeMissing: r.paymentModeMissing,
          aiMatchedId: r.matchedAccountId,
          matchReason: r.accountMatchReason,
          channels: r.paymentChannel ? [r.paymentChannel] : [],
          txCount: 1,
        });
      }
    }
    // Sort so Missing Payment Modes appear first, then New Unmatched, then Matched
    return Array.from(map.values()).sort((a, b) => {
      if (a.paymentModeMissing !== b.paymentModeMissing) return a.paymentModeMissing ? -1 : 1;
      const aMatched = Boolean(a.aiMatchedId);
      const bMatched = Boolean(b.aiMatchedId);
      if (aMatched !== bMatched) return aMatched ? 1 : -1;
      return b.txCount - a.txCount;
    });
  }, [rows]);

  // Build suggested new category groups
  const suggestedCategoryGroups = useMemo<SuggestedCategoryGroup[]>(() => {
    const map = new Map<string, SuggestedCategoryGroup>();
    for (const r of rows) {
      if (r.type === 'transfer' || !r.suggestedCatKey || !r.suggestedNewCategory) continue;
      const existing = map.get(r.suggestedCatKey);
      if (existing) {
        existing.txCount += 1;
        if (existing.sampleMerchants.length < 3 && !existing.sampleMerchants.includes(r.merchant)) {
          existing.sampleMerchants.push(r.merchant);
        }
      } else {
        map.set(r.suggestedCatKey, {
          key: r.suggestedCatKey,
          suggestedName: r.suggestedNewCategory,
          fallbackCategory: r.category,
          reason: r.categoryMatchReason,
          sampleMerchants: [r.merchant],
          txCount: 1,
        });
      }
    }
    return Array.from(map.values());
  }, [rows]);

  // Helper to get effective resolved category for a row
  const getEffectiveCategory = (row: ReviewRow): string => {
    if (row.type === 'transfer') return 'Transfer';
    if (row.rowCategoryOverride) return row.rowCategoryOverride;
    if (row.suggestedCatKey) {
      const res = categoryResolutions[row.suggestedCatKey];
      if (res) {
        return res.action === 'create'
          ? res.newName.trim() || res.existingCategory
          : res.existingCategory;
      }
    }
    return row.category;
  };

  // Helper to get effective account display label for a row
  const getEffectiveAccountLabel = (row: ReviewRow): { label: string; isUnresolved: boolean } => {
    if (row.rowAccountOverride) {
      const existing = accounts.find((a) => a.id === row.rowAccountOverride);
      if (existing) return { label: existing.name, isUnresolved: false };
      if (row.rowAccountOverride.startsWith('new_')) {
        const gKey = row.rowAccountOverride.slice(4);
        const res = accountResolutions[gKey];
        if (res && res.action === 'create' && res.newName.trim()) {
          return { label: `${res.newName.trim()} (New)`, isUnresolved: false };
        }
      }
    }
    const res = accountResolutions[row.groupKey];
    if (!res || res.action === 'unassigned') {
      return { label: 'Needs payment mode', isUnresolved: true };
    }
    if (res.action === 'existing') {
      const acc = accounts.find((a) => a.id === res.existingAccountId);
      return acc
        ? { label: acc.name, isUnresolved: false }
        : { label: 'Needs payment mode', isUnresolved: true };
    }
    if (!res.newName.trim()) {
      return { label: 'Enter new account name', isUnresolved: true };
    }
    return { label: `${res.newName.trim()} (New)`, isUnresolved: false };
  };

  // All available categories for inline row dropdown (existing + approved new)
  const allDropdownCategories = useMemo(() => {
    const list = [...existingCategoryNames];
    const seen = new Set(list.map((n) => n.toLowerCase()));
    for (const res of Object.values(categoryResolutions)) {
      if (res.action === 'create' && res.newName.trim()) {
        const clean = res.newName.trim();
        if (!seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          list.push(clean);
        }
      }
    }
    return [...list, 'Transfer'];
  }, [existingCategoryNames, categoryResolutions]);

  // All selectable account targets for per-row override (existing + newly created groups)
  const perRowAccountChoices = useMemo(() => {
    const items: Array<{ key: string; label: string }> = accounts.map((a) => ({
      key: a.id,
      label: `${a.name} (${ACCOUNT_TYPE_LABELS[a.type]})`,
    }));
    for (const g of detectedGroups) {
      const res = accountResolutions[g.groupKey];
      if (res?.action === 'create' && res.newName.trim()) {
        items.push({
          key: `new_${g.groupKey}`,
          label: `+ ${res.newName.trim()} (${ACCOUNT_TYPE_LABELS[res.newType]})`,
        });
      }
    }
    return items;
  }, [accounts, detectedGroups, accountResolutions]);

  // Compute summary stats and blocking validation checks
  const summaryStats = useMemo(() => {
    let selectedCount = 0;
    let duplicateCount = 0;
    let totalExpense = 0;
    let totalIncome = 0;
    let unresolvedAccountTxCount = 0;
    let unresolvedCategoryTxCount = 0;

    const usedNewAccountGroupKeys = new Set<string>();
    const usedNewCategoryKeys = new Set<string>();

    for (const r of rows) {
      if (r.duplicateKind !== 'none') duplicateCount++;
      if (!r.selected) continue;
      selectedCount++;
      if (r.type === 'expense') totalExpense += r.amount;
      else if (r.type === 'income') totalIncome += r.amount;

      // Check account resolution
      const effAcc = getEffectiveAccountLabel(r);
      if (effAcc.isUnresolved) {
        unresolvedAccountTxCount++;
      } else if (r.rowAccountOverride) {
        if (r.rowAccountOverride.startsWith('new_')) {
          usedNewAccountGroupKeys.add(r.rowAccountOverride.slice(4));
        }
      } else {
        const res = accountResolutions[r.groupKey];
        if (res?.action === 'create') {
          usedNewAccountGroupKeys.add(r.groupKey);
        }
      }

      // Check category resolution
      if (r.type !== 'transfer' && !r.rowCategoryOverride && r.suggestedCatKey) {
        const cRes = categoryResolutions[r.suggestedCatKey];
        if (cRes?.action === 'create') {
          if (!cRes.newName.trim()) unresolvedCategoryTxCount++;
          else usedNewCategoryKeys.add(r.suggestedCatKey);
        }
      }
    }

    return {
      selectedCount,
      duplicateCount,
      totalExpense: Number(totalExpense.toFixed(2)),
      totalIncome: Number(totalIncome.toFixed(2)),
      newAccountCount: usedNewAccountGroupKeys.size,
      newCategoryCount: usedNewCategoryKeys.size,
      unresolvedAccountTxCount,
      unresolvedCategoryTxCount,
    };
  }, [rows, accountResolutions, categoryResolutions, accounts]);

  const hydrateParsedResult = (data: ParsedStatementResult) => {
    if (!data.transactions || data.transactions.length === 0) {
      setError(
        `No completed transactions were found in this ${mode.toUpperCase()}. Ensure it is a readable Paytm, UPI, bank, or credit card statement.`
      );
      return;
    }

    const initialAccountRes: Record<string, AccountResolution> = {};
    const initialCategoryRes: Record<string, CategoryResolution> = {};
    const groupMatchReasons: Record<string, string | undefined> = {};

    const reviewRows: ReviewRow[] = data.transactions.map((tx) => {
      const groupKey = tx.paymentModeMissing
        ? MISSING_GROUP_KEY
        : `${tx.detectedAccountType}:${tx.detectedAccountName.toLowerCase()}${tx.detectedAccountMask ? `:${tx.detectedAccountMask}` : ''}`;

      if (!initialAccountRes[groupKey]) {
        if (tx.paymentModeMissing) {
          // Explicitly ask user — do NOT silently assign to an arbitrary account
          initialAccountRes[groupKey] = {
            action: 'unassigned',
            existingAccountId: accounts[0]?.id || '',
            newName: '',
            newType: 'bank',
            openingBalance: '',
          };
        } else {
          const matched = fuzzyMatchExistingAccount(
            tx.detectedAccountName,
            tx.detectedAccountType,
            tx.detectedAccountMask,
            tx.matchedAccountId,
            accounts
          );
          if (matched) {
            groupMatchReasons[groupKey] = tx.accountMatchReason || matched.reason;
            initialAccountRes[groupKey] = {
              action: 'existing',
              existingAccountId: matched.accountId,
              newName: tx.detectedAccountName,
              newType: tx.detectedAccountType,
              newMask: tx.detectedAccountMask,
              openingBalance: '',
            };
          } else {
            // Entirely different payment mode -> pre-select Create New so user can approve/edit or switch to existing
            initialAccountRes[groupKey] = {
              action: 'create',
              existingAccountId: accounts[0]?.id || '',
              newName: tx.detectedAccountName,
              newType: tx.detectedAccountType,
              newMask: tx.detectedAccountMask,
              openingBalance: '',
            };
          }
        }
      }

      let suggestedCatKey: string | undefined;
      if (tx.type !== 'transfer' && tx.categoryMatchStatus === 'suggested_new' && tx.suggestedNewCategory) {
        suggestedCatKey = tx.suggestedNewCategory.toLowerCase();
        if (!initialCategoryRes[suggestedCatKey]) {
          initialCategoryRes[suggestedCatKey] = {
            action: 'create',
            newName: tx.suggestedNewCategory,
            existingCategory: tx.category || 'Others',
          };
        }
      }

      const resolvedExistingAccId =
        initialAccountRes[groupKey]?.action === 'existing'
          ? initialAccountRes[groupKey].existingAccountId
          : null;
      const duplicateKind = detectDuplicateKind(tx, resolvedExistingAccId, transactions);

      return {
        ...tx,
        accountMatchReason: groupMatchReasons[groupKey] || tx.accountMatchReason,
        groupKey,
        suggestedCatKey,
        duplicateKind,
        selected: duplicateKind === 'none',
      };
    });

    setStatementMeta({
      issuer: data.issuer || (mode === 'pdf' ? 'Statement PDF' : 'CSV Statement'),
      statementScope: data.statementScope || 'single_account',
      periodLabel: data.periodLabel || '',
      skippedFailedCount: data.skippedFailedCount || 0,
    });
    setAccountResolutions(initialAccountRes);
    setCategoryResolutions(initialCategoryRes);
    setRows(reviewRows);
  };

  const callParseEndpoint = async (payload: {
    endpoint: string;
    body: Record<string, unknown>;
    displayFileName: string;
  }) => {
    setError('');
    if (!isOnline) {
      setError('You are offline. Reconnect to the internet to analyze statements with AI.');
      return;
    }

    setFileName(payload.displayFileName);
    setParsing(true);
    setStatementMeta(null);
    setRows([]);

    try {
      const res = await fetch(payload.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload.body,
          fileName: payload.displayFileName,
          statementHint,
          ...(statementHint === 'single_account' && hintedAccountId ? { hintedAccountId } : {}),
          existingAccounts: accounts.map((a) => ({
            id: a.id,
            name: a.name,
            type: a.type,
            institution: a.institution,
            ...(a.mask ? { mask: a.mask } : {}),
            linkedModes: a.linkedModes || [],
          })),
          existingCategories: existingCategoryNames,
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Failed to analyze statement (HTTP ${res.status}).`);
      }

      const data = (await res.json()) as ParsedStatementResult;
      hydrateParsedResult(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Could not read this ${mode.toUpperCase()} statement. Please try again.`
      );
    } finally {
      setParsing(false);
    }
  };

  const processFile = async (file: File | null) => {
    if (!file) return;
    setError('');

    if (mode === 'pdf') {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      if (!isPdf) {
        setError('Please select a PDF statement file (.pdf).');
        return;
      }
      if (file.size > MAX_PDF_BYTES) {
        setError('PDF file is larger than 10 MB. Please upload a smaller monthly or quarterly statement.');
        return;
      }
      try {
        const pdfBase64 = await readFileAsBase64(file);
        await callParseEndpoint({
          endpoint: '/api/ai/parse-pdf-statement',
          body: { pdfBase64 },
          displayFileName: file.name,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to read PDF file.');
      }
    } else {
      const isCsv =
        file.type === 'text/csv' ||
        file.type === 'application/vnd.ms-excel' ||
        file.name.toLowerCase().endsWith('.csv') ||
        file.name.toLowerCase().endsWith('.txt');
      if (!isCsv) {
        setError('Please select a CSV statement file (.csv).');
        return;
      }
      if (file.size > MAX_CSV_BYTES) {
        setError('CSV file is larger than 2.5 MB. Please upload a smaller statement.');
        return;
      }
      try {
        const csvText = await file.text();
        await callParseEndpoint({
          endpoint: '/api/ai/parse-csv-statement',
          body: { csvText },
          displayFileName: file.name,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to read CSV file.');
      }
    }
  };

  const handleLoadSampleCsv = async (kind: 'paytm_multi' | 'single_bank') => {
    const csvText =
      kind === 'paytm_multi' ? buildSamplePaytmMultiBankCsv() : buildSampleBankOnlyCsv();
    const sampleName =
      kind === 'paytm_multi' ? 'Paytm_Passbook_MultiBank.csv' : 'HDFC_Savings_Statement.csv';
    await callParseEndpoint({
      endpoint: '/api/ai/parse-csv-statement',
      body: { csvText },
      displayFileName: sampleName,
    });
  };

  const toggleRow = (tempId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, selected: !r.selected } : r))
    );
  };

  const updateRowType = (tempId: string, nextType: 'expense' | 'income' | 'transfer') => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.tempId !== tempId) return r;
        const next: ReviewRow = { ...r, type: nextType };
        if (nextType === 'transfer') {
          next.rowCategoryOverride = 'Transfer';
        } else if (r.rowCategoryOverride === 'Transfer' || r.category === 'Transfer') {
          next.rowCategoryOverride = nextType === 'income' ? 'Salary' : 'Others';
        }
        return next;
      })
    );
  };

  const updateRowCategory = (tempId: string, nextCat: string) => {
    setRows((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, rowCategoryOverride: nextCat } : r))
    );
  };

  const updateRowAccountOverride = (tempId: string, nextKey: string) => {
    setRows((prev) =>
      prev.map((r) =>
        r.tempId === tempId
          ? { ...r, rowAccountOverride: nextKey === '__group__' ? undefined : nextKey }
          : r
      )
    );
  };

  const updateAccountRes = (groupKey: string, patch: Partial<AccountResolution>) => {
    setAccountResolutions((prev) => ({
      ...prev,
      [groupKey]: {
        ...(prev[groupKey] || {
          action: 'existing',
          existingAccountId: accounts[0]?.id || '',
          newName: '',
          newType: 'bank',
          openingBalance: '',
        }),
        ...patch,
      },
    }));
  };

  const updateCategoryRes = (catKey: string, patch: Partial<CategoryResolution>) => {
    setCategoryResolutions((prev) => ({
      ...prev,
      [catKey]: {
        ...(prev[catKey] || {
          action: 'existing',
          newName: '',
          existingCategory: 'Others',
        }),
        ...patch,
      },
    }));
  };

  const handleReset = () => {
    setRows([]);
    setStatementMeta(null);
    setAccountResolutions({});
    setCategoryResolutions({});
    setFileName('');
    setError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCommitImport = async () => {
    const selectedRows = rows.filter((r) => r.selected);
    if (
      selectedRows.length === 0 ||
      importing ||
      summaryStats.unresolvedAccountTxCount > 0 ||
      summaryStats.unresolvedCategoryTxCount > 0
    ) {
      return;
    }

    setImporting(true);
    setError('');
    try {
      // 1. Collect newly approved accounts
      const newAccounts: PdfNewAccountSpec[] = [];
      const createdKeys = new Set<string>();

      for (const g of detectedGroups) {
        const res = accountResolutions[g.groupKey];
        if (!res || res.action !== 'create') continue;
        const newKey = `new_${g.groupKey}`;
        const isUsed = selectedRows.some(
          (r) =>
            r.rowAccountOverride === newKey ||
            (!r.rowAccountOverride && r.groupKey === g.groupKey)
        );
        if (!isUsed || createdKeys.has(newKey)) continue;
        createdKeys.add(newKey);
        const parsedBal = Number(res.openingBalance);
        newAccounts.push({
          accountKey: newKey,
          name: res.newName.trim() || g.detectedName,
          type: res.newType,
          institution: res.newName.trim() || g.detectedName,
          ...(res.newMask ? { mask: res.newMask } : {}),
          ...(res.openingBalance.trim() !== '' && Number.isFinite(parsedBal)
            ? { openingBalance: parsedBal }
            : {}),
          linkedModes: res.newType === 'bank' ? g.channels.slice(0, 6) : [],
        });
      }

      // 2. Collect newly approved custom categories
      const newCustomCategories: string[] = [];
      const addedCatLower = new Set<string>();
      for (const g of suggestedCategoryGroups) {
        const cRes = categoryResolutions[g.key];
        if (!cRes || cRes.action !== 'create') continue;
        const cleanName = cRes.newName.trim().slice(0, 40);
        if (!cleanName) continue;
        const isUsed = selectedRows.some(
          (r) =>
            r.type !== 'transfer' &&
            getEffectiveCategory(r).toLowerCase() === cleanName.toLowerCase()
        );
        if (isUsed && !addedCatLower.has(cleanName.toLowerCase())) {
          addedCatLower.add(cleanName.toLowerCase());
          newCustomCategories.push(cleanName);
        }
      }

      // 3. Build commit items
      const existingById = new Map(accounts.map((a) => [a.id, a]));
      const newByKey = new Map(newAccounts.map((a) => [a.accountKey, a]));

      const commitItems: PdfImportCommitItem[] = selectedRows.map((r) => {
        let accountKey: string;
        if (r.rowAccountOverride) {
          accountKey = r.rowAccountOverride;
        } else {
          const res = accountResolutions[r.groupKey];
          accountKey =
            res?.action === 'create' ? `new_${r.groupKey}` : res?.existingAccountId || accounts[0]?.id || '';
        }

        const resolvedAccName =
          newByKey.get(accountKey)?.name ||
          existingById.get(accountKey)?.name ||
          r.detectedAccountName ||
          'Account';

        const paymentModeLabel =
          r.paymentChannel && !resolvedAccName.toLowerCase().includes(r.paymentChannel.toLowerCase())
            ? `${resolvedAccName} · ${r.paymentChannel}`
            : resolvedAccName;

        // Resolve transfer destination account if detected
        let toAccountKey: string | null = null;
        if (r.type === 'transfer' && r.toAccountName) {
          const normTo = normalizeText(r.toAccountName);
          const matchedTo = accounts.find(
            (a) =>
              normalizeText(a.name).includes(normTo) || normTo.includes(normalizeText(a.name))
          );
          if (matchedTo && matchedTo.id !== accountKey) {
            toAccountKey = matchedTo.id;
          } else {
            const matchedNew = newAccounts.find(
              (a) =>
                a.accountKey !== accountKey &&
                (normalizeText(a.name).includes(normTo) || normTo.includes(normalizeText(a.name)))
            );
            if (matchedNew) toAccountKey = matchedNew.accountKey;
          }
        }

        return {
          date: r.date,
          time: r.time,
          merchant: r.merchant,
          amount: r.amount,
          type: r.type,
          category: getEffectiveCategory(r),
          accountKey,
          toAccountKey,
          paymentModeLabel,
          recurring: r.recurring,
          tags: r.tags,
        };
      });

      await importPdfTransactions({
        items: commitItems,
        newAccounts,
        newCustomCategories,
        updateBalances,
        issuerLabel: statementMeta?.issuer || (mode === 'pdf' ? 'PDF Statement' : 'CSV Statement'),
        source: mode === 'pdf' ? 'pdf_import' : 'csv_import',
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to save imported transactions. Please try again.'
      );
    } finally {
      setImporting(false);
    }
  };

  // STEP 1: Upload or Parsing State
  if (rows.length === 0) {
    return (
      <div className="mt-5 space-y-4">
        {!isOnline && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
            <CloudOff className="w-4 h-4 shrink-0" />
            Reconnect to analyze {mode.toUpperCase()} statements with AI.
          </div>
        )}

        {/* Statement Scope Hint */}
        <div className="rounded-2xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#FAFAFA] dark:bg-[#0E1014] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#646B78] dark:text-[#8C93A4]">
              Statement Scope
            </span>
            <span className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
              Handles multi-bank &amp; single-bank files
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'auto', label: 'Auto-detect' },
                { id: 'multi_account', label: 'Paytm / Multi-Bank' },
                { id: 'single_account', label: 'Single Bank / Card' },
              ] as const
            ).map((opt) => {
              const active = statementHint === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatementHint(opt.id)}
                  className={`min-h-[36px] px-2 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#111318] dark:bg-white text-white dark:text-[#0E1014]'
                      : 'bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35] text-[#5C636E] dark:text-[#A4ACB9] hover:text-[#111318] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {statementHint === 'single_account' && (
            <div className="pt-0.5">
              <label
                htmlFor="single-bank-hint-select"
                className="block text-[11px] font-medium text-[#5C636E] dark:text-[#8E959E] mb-1.5"
              >
                Target Bank / Card Account (optional — AI also auto-detects from file)
              </label>
              <select
                id="single-bank-hint-select"
                value={hintedAccountId}
                onChange={(e) => setHintedAccountId(e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] px-3 text-xs text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
              >
                <option value="">Auto-detect bank / card from statement</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({ACCOUNT_TYPE_LABELS[acc.type]}
                    {acc.mask ? ` · •••• ${acc.mask}` : ''})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* File Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const dropped = e.dataTransfer.files?.[0] || null;
            void processFile(dropped);
          }}
          className={`rounded-2xl border-2 border-dashed p-6 sm:p-7 text-center transition-colors ${
            dragging
              ? 'border-[#38BDF8] bg-[#38BDF8]/10'
              : 'border-[#E2E5EC] dark:border-[#262A35] bg-[#FAFAFA] dark:bg-[#0E1014]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={mode === 'pdf' ? '.pdf,application/pdf' : '.csv,text/csv'}
            className="hidden"
            onChange={(e) => void processFile(e.target.files?.[0] || null)}
          />

          {parsing ? (
            <div className="py-5 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#38BDF8]/15 text-[#38BDF8] flex items-center justify-center mx-auto">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#111315] dark:text-[#F4F5F6]">
                  Analyzing {fileName}...
                </p>
                <p className="mt-1 text-xs text-[#5C636E] dark:text-[#8E959E] max-w-sm mx-auto leading-relaxed">
                  Detecting linked banks, wallets &amp; cards, matching similar names to your accounts &amp; categories, and flagging any missing or new ones.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                  mode === 'pdf'
                    ? 'bg-[#38BDF8]/15 text-[#38BDF8]'
                    : 'bg-emerald-500/15 text-emerald-500'
                }`}
              >
                {mode === 'pdf' ? (
                  <FileText className="w-6 h-6" />
                ) : (
                  <FileSpreadsheet className="w-6 h-6" />
                )}
              </div>
              <p className="mt-3 text-sm font-semibold text-[#111315] dark:text-[#F4F5F6]">
                {mode === 'pdf'
                  ? 'Upload Paytm or Bank Statement PDF'
                  : 'Upload Paytm or Bank Statement CSV'}
              </p>
              <p className="mt-1 text-xs text-[#5C636E] dark:text-[#8E959E] max-w-md mx-auto leading-relaxed">
                AI matches similar payment mode &amp; category names automatically, and asks before creating any missing or new payment modes and categories.
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                {['Paytm Multi-Bank', 'Bank-Only Statements', 'Smart Name Matching', 'Custom Categories'].map(
                  (label) => (
                    <span
                      key={label}
                      className="rounded-full bg-[#EEF0F5] dark:bg-[#1C2028] px-2.5 py-1 text-[11px] font-medium text-[#5C636E] dark:text-[#A4ACB9]"
                    >
                      {label}
                    </span>
                  )
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[44px] px-5 rounded-full bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {mode === 'pdf' ? 'Choose PDF Statement (max 10 MB)' : 'Choose CSV Statement'}
                </button>
              </div>

              {mode === 'csv' && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => void handleLoadSampleCsv('paytm_multi')}
                    className="min-h-[34px] px-3 rounded-full border border-[#E2E5EC] dark:border-[#262A35] text-[11px] font-medium text-[#5C636E] dark:text-[#A4ACB9] hover:text-[#111318] dark:hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    Try Sample Paytm Multi-Bank CSV
                  </button>
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => void handleLoadSampleCsv('single_bank')}
                    className="min-h-[34px] px-3 rounded-full border border-[#E2E5EC] dark:border-[#262A35] text-[11px] font-medium text-[#5C636E] dark:text-[#A4ACB9] hover:text-[#111318] dark:hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    Try Sample Bank-Only CSV
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-3 flex items-start gap-2.5 text-xs text-red-500 dark:text-red-400"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{error}</span>
          </div>
        )}

        <div className="rounded-xl bg-[#F4F5F6] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] px-3.5 py-3 flex items-start gap-2.5 text-[11px] text-[#5C636E] dark:text-[#8E959E] leading-relaxed">
          <Sparkles className="w-4 h-4 text-[#A78BFA] shrink-0 mt-0.5" />
          <span>
            {mode === 'pdf' ? (
              <>
                Works for both <strong>Paytm multi-bank PDFs</strong> (Balance &amp; History → Download Statement) and <strong>individual bank PDFs</strong>. If a bank PDF is password-protected, print-to-PDF without a password first.
              </>
            ) : (
              <>
                Supports <strong>Paytm CSV exports</strong> (multiple banks/wallets in one file) and <strong>single-bank CSV statements</strong> (HDFC, SBI, ICICI, Axis, etc.) with automatic cross-statement duplicate detection.
              </>
            )}
          </span>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-xl border border-[#E5E7EB] dark:border-[#23272B] text-xs font-medium text-[#5C636E] dark:text-[#8E959E] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  // STEP 2: Smart Review, Payment Mode Mapping & Category Suggestions
  const hasBlockingIssues =
    summaryStats.unresolvedAccountTxCount > 0 || summaryStats.unresolvedCategoryTxCount > 0;

  return (
    <div className="mt-5 space-y-4">
      {/* Statement Summary Header */}
      <div className="rounded-2xl bg-[#F6F7FA] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-bold text-[#111318] dark:text-[#F4F5F8] truncate">
              {statementMeta?.issuer}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#38BDF8]/15 text-[#38BDF8] px-2 py-0.5 text-[10px] font-semibold">
              {statementMeta?.statementScope === 'multi_account' ? (
                <>
                  <Layers className="w-3 h-3" />
                  Multi-Account
                </>
              ) : (
                <>
                  <Building2 className="w-3 h-3" />
                  Single Account
                </>
              )}
            </span>
            {statementMeta?.periodLabel && (
              <span className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                · {statementMeta.periodLabel}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4] mt-1">
            {summaryStats.selectedCount} of {rows.length} selected · Spend{' '}
            <span className="font-mono text-[#F06A6A] font-semibold">
              {formatCurrency(summaryStats.totalExpense, profile.currency)}
            </span>{' '}
            · Income{' '}
            <span className="font-mono text-[#4ADE80] font-semibold">
              {formatCurrency(summaryStats.totalIncome, profile.currency)}
            </span>
            {statementMeta && statementMeta.skippedFailedCount > 0
              ? ` · ${statementMeta.skippedFailedCount} failed skipped`
              : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="min-h-[34px] px-3 rounded-full border border-[#E2E5EC] dark:border-[#262A35] text-xs font-medium text-[#646B78] dark:text-[#A4ACB9] hover:text-[#111318] dark:hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Upload another
        </button>
      </div>

      {/* SECTION A: Detected Payment Modes -> Smart Matching & Create New */}
      <div className="rounded-2xl border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#14171E] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#646B78] dark:text-[#8C93A4]">
            Payment Modes ({detectedGroups.length})
          </h3>
          <span className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
            Review matches or add missing modes
          </span>
        </div>

        <div className="space-y-2.5">
          {detectedGroups.map((group) => {
            const res = accountResolutions[group.groupKey] || {
              action: group.paymentModeMissing ? 'unassigned' : 'create',
              existingAccountId: accounts[0]?.id || '',
              newName: group.paymentModeMissing ? '' : group.detectedName,
              newType: group.detectedType,
              newMask: group.detectedMask,
              openingBalance: '',
            };
            const isMissing = group.paymentModeMissing;
            const isUnassigned = res.action === 'unassigned';
            const isCreating = res.action === 'create';
            const isMatchedExisting = !isMissing && Boolean(group.matchReason) && res.action === 'existing';

            const borderStyle = isMissing && isUnassigned
              ? 'border-amber-500/50 bg-amber-500/[0.06]'
              : isCreating
                ? 'border-[#38BDF8]/45 bg-[#38BDF8]/[0.05]'
                : 'border-[#E2E5EC]/80 dark:border-[#242834] bg-[#F6F7FA] dark:bg-[#0E1014]';

            return (
              <div key={group.groupKey} className={`rounded-xl border p-3 space-y-2.5 ${borderStyle}`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {isMissing ? (
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    ) : (
                      <div className="mt-0.5 shrink-0">
                        <AccountTypeIcon type={isCreating ? res.newType : group.detectedType} size={17} />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] truncate">
                          {group.detectedName}
                          {group.detectedMask ? ` · •••• ${group.detectedMask}` : ''}
                        </p>
                        {isMissing ? (
                          <span className="rounded-full bg-amber-500/15 text-amber-500 px-2 py-0.5 text-[10px] font-semibold">
                            Action needed
                          </span>
                        ) : isMatchedExisting ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-500 px-2 py-0.5 text-[10px] font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            Matched
                          </span>
                        ) : isCreating ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#38BDF8]/15 text-[#38BDF8] px-2 py-0.5 text-[10px] font-semibold">
                            <PlusCircle className="w-3 h-3" />
                            New payment mode
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4] mt-0.5">
                        {isMissing
                          ? `${group.txCount} ${group.txCount === 1 ? 'transaction has' : 'transactions have'} no payment mode on the statement — assign an existing one or create a new mode.`
                          : `${group.txCount} ${group.txCount === 1 ? 'tx' : 'txs'}${
                              group.channels.length > 0 ? ` · ${group.channels.join(', ')}` : ''
                            }${isMatchedExisting && group.matchReason ? ` · ${group.matchReason}` : ''}`}
                      </p>
                    </div>
                  </div>

                  {/* Mode Action Toggle */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        updateAccountRes(group.groupKey, {
                          action: 'existing',
                          existingAccountId: res.existingAccountId || accounts[0]?.id || '',
                        })
                      }
                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        res.action === 'existing'
                          ? 'bg-[#111318] dark:bg-white text-white dark:text-[#0E1014]'
                          : 'bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#2A303D] text-[#5C636E] dark:text-[#A4ACB9]'
                      }`}
                    >
                      Use existing
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateAccountRes(group.groupKey, {
                          action: 'create',
                          newName: res.newName || (isMissing ? '' : group.detectedName),
                        })
                      }
                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        isCreating
                          ? 'bg-[#38BDF8] text-[#0E1014]'
                          : 'bg-white dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#2A303D] text-[#5C636E] dark:text-[#A4ACB9]'
                      }`}
                    >
                      <PlusCircle className="w-3 h-3" />
                      Create new
                    </button>
                  </div>
                </div>

                {/* Inline Configuration Area */}
                {res.action === 'existing' ? (
                  <select
                    aria-label={`Select existing account for ${group.detectedName}`}
                    value={res.existingAccountId}
                    onChange={(e) =>
                      updateAccountRes(group.groupKey, {
                        action: 'existing',
                        existingAccountId: e.target.value,
                      })
                    }
                    className="w-full min-h-[36px] rounded-lg border border-[#E2E5EC] dark:border-[#2A303D] bg-white dark:bg-[#171A21] px-2.5 text-xs text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({ACCOUNT_TYPE_LABELS[acc.type]}
                        {acc.mask ? ` · •••• ${acc.mask}` : ''})
                      </option>
                    ))}
                  </select>
                ) : res.action === 'create' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5">
                      <input
                        type="text"
                        aria-label={`New payment mode name for ${group.detectedName}`}
                        placeholder="Payment mode name (e.g. Kotak Bank)"
                        maxLength={80}
                        value={res.newName}
                        onChange={(e) =>
                          updateAccountRes(group.groupKey, { newName: e.target.value })
                        }
                        className="w-full min-h-[36px] rounded-lg border border-[#E2E5EC] dark:border-[#2A303D] bg-white dark:bg-[#171A21] px-2.5 text-xs text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <select
                        aria-label={`New payment mode type for ${group.detectedName}`}
                        value={res.newType}
                        onChange={(e) =>
                          updateAccountRes(group.groupKey, {
                            newType: e.target.value as AccountType,
                          })
                        }
                        className="w-full min-h-[36px] rounded-lg border border-[#E2E5EC] dark:border-[#2A303D] bg-white dark:bg-[#171A21] px-2.5 text-xs text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                      >
                        <option value="bank">Bank Account</option>
                        <option value="wallet">Wallets</option>
                        <option value="credit">Credit Card</option>
                        <option value="credit_line">Credit Line</option>
                        <option value="cash">Cash</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="number"
                        step="0.01"
                        aria-label={`Opening balance for ${group.detectedName}`}
                        placeholder="Opening bal (0)"
                        value={res.openingBalance}
                        onChange={(e) =>
                          updateAccountRes(group.groupKey, { openingBalance: e.target.value })
                        }
                        className="w-full min-h-[36px] rounded-lg border border-[#E2E5EC] dark:border-[#2A303D] bg-white dark:bg-[#171A21] px-2.5 text-xs font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
                      />
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                    Choose &ldquo;Use existing&rdquo; or &ldquo;Create new&rdquo; above to assign these transactions.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION B: Suggested New Categories (when statement has distinct categories not in app) */}
      {suggestedCategoryGroups.length > 0 && (
        <div className="rounded-2xl border border-[#A78BFA]/40 bg-[#A78BFA]/[0.05] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#A78BFA] inline-flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5" />
              New Categories Suggested ({suggestedCategoryGroups.length})
            </h3>
            <span className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
              Add to your app or map to existing
            </span>
          </div>

          <div className="space-y-2">
            {suggestedCategoryGroups.map((catGroup) => {
              const cRes = categoryResolutions[catGroup.key] || {
                action: 'create',
                newName: catGroup.suggestedName,
                existingCategory: catGroup.fallbackCategory,
              };
              const isCreating = cRes.action === 'create';

              return (
                <div
                  key={catGroup.key}
                  className="rounded-xl border border-[#E2E5EC] dark:border-[#2A303D] bg-white dark:bg-[#14171E] p-3 space-y-2"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111318] dark:text-[#F4F5F8]">
                        &ldquo;{catGroup.suggestedName}&rdquo;{' '}
                        <span className="font-normal text-[#646B78] dark:text-[#8C93A4]">
                          · {catGroup.txCount} {catGroup.txCount === 1 ? 'tx' : 'txs'}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4] truncate">
                        e.g. {catGroup.sampleMerchants.join(', ')}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCategoryRes(catGroup.key, { action: 'create' })}
                        className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                          isCreating
                            ? 'bg-[#A78BFA] text-[#0E1014]'
                            : 'bg-[#F6F7FA] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#2A303D] text-[#5C636E] dark:text-[#A4ACB9]'
                        }`}
                      >
                        <PlusCircle className="w-3 h-3" />
                        Add category
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCategoryRes(catGroup.key, { action: 'existing' })}
                        className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          !isCreating
                            ? 'bg-[#111318] dark:bg-white text-white dark:text-[#0E1014]'
                            : 'bg-[#F6F7FA] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#2A303D] text-[#5C636E] dark:text-[#A4ACB9]'
                        }`}
                      >
                        Map existing
                      </button>
                    </div>
                  </div>

                  {isCreating ? (
                    <input
                      type="text"
                      aria-label={`New category name for ${catGroup.suggestedName}`}
                      maxLength={40}
                      placeholder="New category name"
                      value={cRes.newName}
                      onChange={(e) =>
                        updateCategoryRes(catGroup.key, { newName: e.target.value })
                      }
                      className="w-full min-h-[36px] rounded-lg border border-[#E2E5EC] dark:border-[#2A303D] bg-[#F6F7FA] dark:bg-[#0E1014] px-2.5 text-xs text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#A78BFA]"
                    />
                  ) : (
                    <select
                      aria-label={`Map existing category for ${catGroup.suggestedName}`}
                      value={cRes.existingCategory}
                      onChange={(e) =>
                        updateCategoryRes(catGroup.key, { existingCategory: e.target.value })
                      }
                      className="w-full min-h-[36px] rounded-lg border border-[#E2E5EC] dark:border-[#2A303D] bg-[#F6F7FA] dark:bg-[#0E1014] px-2.5 text-xs text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#A78BFA]"
                    >
                      {existingCategoryNames.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Balance Update Toggle & Bulk Selection Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <label className="inline-flex items-center gap-2 text-xs text-[#111318] dark:text-[#D1D5DB] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={updateBalances}
            onChange={(e) => setUpdateBalances(e.target.checked)}
            className="w-4 h-4 rounded accent-[#38BDF8] cursor-pointer"
          />
          <span>Update account balances with imported totals</span>
        </label>

        <div className="flex items-center gap-2 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setRows((prev) => prev.map((r) => ({ ...r, selected: true })))}
            className="text-[#38BDF8] hover:underline cursor-pointer"
          >
            Select all
          </button>
          {summaryStats.duplicateCount > 0 && (
            <>
              <span className="text-[#646B78]">·</span>
              <button
                type="button"
                onClick={() =>
                  setRows((prev) => prev.map((r) => ({ ...r, selected: r.duplicateKind === 'none' })))
                }
                className="text-amber-500 hover:underline cursor-pointer"
              >
                Skip duplicates ({summaryStats.duplicateCount})
              </button>
            </>
          )}
          <span className="text-[#646B78]">·</span>
          <button
            type="button"
            onClick={() => setRows((prev) => prev.map((r) => ({ ...r, selected: false })))}
            className="text-[#646B78] dark:text-[#8C93A4] hover:underline cursor-pointer"
          >
            None
          </button>
        </div>
      </div>

      {/* SECTION C: Extracted Transactions Review List */}
      <div className="rounded-2xl border border-[#E2E5EC] dark:border-[#262A35] overflow-hidden">
        <div className="max-h-72 overflow-y-auto divide-y divide-[#E2E5EC]/70 dark:divide-[#242834]">
          {rows.map((row) => {
            const amountColor =
              row.type === 'expense'
                ? 'text-[#F06A6A]'
                : row.type === 'income'
                  ? 'text-[#4ADE80]'
                  : 'text-[#38BDF8]';
            const effAcc = getEffectiveAccountLabel(row);
            const effCategory = getEffectiveCategory(row);

            return (
              <div
                key={row.tempId}
                className={`px-3.5 py-3 flex items-start gap-3 transition-opacity ${
                  row.selected ? 'opacity-100' : 'opacity-45'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleRow(row.tempId)}
                  aria-label={row.selected ? `Exclude ${row.merchant}` : `Include ${row.merchant}`}
                  className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    row.selected
                      ? 'bg-[#38BDF8] border-[#38BDF8] text-[#0E1014]'
                      : 'border-[#9CA3AF] dark:border-[#4B5563] bg-transparent'
                  }`}
                >
                  {row.selected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </button>

                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs sm:text-sm font-semibold text-[#111318] dark:text-[#F4F5F8] truncate">
                          {row.merchant}
                        </p>
                        {row.duplicateKind === 'exact' && (
                          <span className="rounded-full bg-amber-500/15 text-amber-500 px-2 py-0.5 text-[10px] font-semibold">
                            Duplicate
                          </span>
                        )}
                        {row.duplicateKind === 'cross_statement' && (
                          <span className="rounded-full bg-amber-500/15 text-amber-500 px-2 py-0.5 text-[10px] font-semibold">
                            Possible Paytm/Bank duplicate
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4]">
                        {formatShortDay(row.date)} · {row.time} ·{' '}
                        <span className={effAcc.isUnresolved ? 'text-amber-500 font-semibold' : ''}>
                          {effAcc.label}
                        </span>
                        {row.paymentChannel ? ` (${row.paymentChannel})` : ''}
                      </p>
                    </div>

                    <span
                      className={`text-xs sm:text-sm font-bold font-mono tabular-nums shrink-0 ${amountColor}`}
                    >
                      {row.type === 'income' ? '+' : row.type === 'expense' ? '-' : ''}
                      {formatCurrency(row.amount, profile.currency)}
                    </span>
                  </div>

                  {/* Inline Type, Category & Per-Row Payment Mode Override */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label={`Type for ${row.merchant}`}
                      value={row.type}
                      onChange={(e) =>
                        updateRowType(
                          row.tempId,
                          e.target.value as 'expense' | 'income' | 'transfer'
                        )
                      }
                      className="min-h-[28px] rounded-lg border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-2 text-[11px] text-[#111318] dark:text-[#D1D5DB] focus:outline-none focus:border-[#38BDF8]"
                    >
                      <option value="expense">Expense</option>
                      <option value="income">Income</option>
                      <option value="transfer">Transfer</option>
                    </select>

                    <select
                      aria-label={`Category for ${row.merchant}`}
                      value={effCategory}
                      disabled={row.type === 'transfer'}
                      onChange={(e) => updateRowCategory(row.tempId, e.target.value)}
                      className="min-h-[28px] max-w-[165px] rounded-lg border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-2 text-[11px] text-[#111318] dark:text-[#D1D5DB] focus:outline-none focus:border-[#38BDF8] disabled:opacity-50"
                    >
                      {allDropdownCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label={`Payment mode override for ${row.merchant}`}
                      value={row.rowAccountOverride || '__group__'}
                      onChange={(e) => updateRowAccountOverride(row.tempId, e.target.value)}
                      className="min-h-[28px] max-w-[170px] rounded-lg border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-2 text-[11px] text-[#111318] dark:text-[#D1D5DB] focus:outline-none focus:border-[#38BDF8]"
                    >
                      <option value="__group__">Account: {effAcc.label}</option>
                      {perRowAccountChoices.map((choice) => (
                        <option key={choice.key} value={choice.key}>
                          {choice.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {hasBlockingIssues && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {summaryStats.unresolvedAccountTxCount > 0
              ? `Assign or create a payment mode above for ${summaryStats.unresolvedAccountTxCount} selected ${
                  summaryStats.unresolvedAccountTxCount === 1 ? 'transaction' : 'transactions'
                } before importing.`
              : 'Enter a name for each newly added category above before importing.'}
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-500"
        >
          {error}
        </div>
      )}

      {/* Footer Action Buttons */}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={importing}
          onClick={onClose}
          className="min-h-[44px] px-4 rounded-xl border border-[#E5E7EB] dark:border-[#23272B] text-sm font-medium text-[#5C636E] dark:text-[#8E959E] cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void handleCommitImport()}
          disabled={importing || summaryStats.selectedCount === 0 || hasBlockingIssues}
          className="min-h-[44px] px-5 inline-flex items-center gap-2 rounded-xl bg-emerald-600 dark:bg-emerald-500 text-white dark:text-[#090A0B] text-sm font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          {importing && <Loader2 className="w-4 h-4 animate-spin" />}
          {importing
            ? 'Saving to Accounts...'
            : (() => {
                const parts: string[] = [
                  `${summaryStats.selectedCount} ${
                    summaryStats.selectedCount === 1 ? 'Transaction' : 'Transactions'
                  }`,
                ];
                if (summaryStats.newAccountCount > 0) {
                  parts.push(
                    `${summaryStats.newAccountCount} ${
                      summaryStats.newAccountCount === 1 ? 'Account' : 'Accounts'
                    }`
                  );
                }
                if (summaryStats.newCategoryCount > 0) {
                  parts.push(
                    `${summaryStats.newCategoryCount} ${
                      summaryStats.newCategoryCount === 1 ? 'Category' : 'Categories'
                    }`
                  );
                }
                return `Add ${parts.join(', ')}`;
              })()}
        </button>
      </div>
    </div>
  );
};
