import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ALL_CATEGORIES,
  AccountType,
  BankAccount,
  CategoryBudget,
  ChartSpec,
  ChatMessage,
  CurrencyCode,
  EmiPlan,
  SyncStatusMeta,
  Transaction,
  TransactionAlert,
  TransactionType,
  UserProfile,
  formatCurrency,
  formatCurrentTime12h,
  isCreditAccount,
  makeDocId,
  sanitizeId,
} from '../types/finance';
import { OperationType, auth, db, handleFirestoreError, signInWithGoogle, signOutUser } from '../lib/firebase';
import {
  InstitutionOption,
  ParsedCsvRow,
  buildInitialSeedData,
  categorizeBatchWithAI,
  generateSyncedTransactionsBatch,
} from '../lib/bankSync';
import { encryptField } from '../lib/crypto';
import { dispatchSystemNotification, evaluateTransactionAlerts } from '../lib/notifications';

const LOCAL_STORAGE_KEY = 'strata_local_vault_v2';

interface LocalVaultSnapshot {
  profile: UserProfile;
  accounts: BankAccount[];
  transactions: Transaction[];
  budgets: CategoryBudget[];
  chatMessages: ChatMessage[];
  alerts: TransactionAlert[];
}

function createInitialLocalVault(): LocalVaultSnapshot {
  const uid = 'local_vault_user';
  const cashId = 'acc_cash_primary';
  const bankId = 'acc_hdfc_savings';
  const walletId = 'acc_paytm_wallet';
  const creditId = 'acc_hdfc_regalia';
  const nowIso = new Date().toISOString();

  const accounts: BankAccount[] = [
    {
      id: cashId,
      userId: uid,
      institution: 'Cash',
      name: 'Cash',
      type: 'cash',
      balance: 2000,
      currency: 'INR',
      linkedModes: [],
      status: 'connected',
      lastSyncedAt: nowIso,
    },
    {
      id: bankId,
      userId: uid,
      institution: 'HDFC Bank',
      name: 'HDFC Savings',
      type: 'bank',
      mask: '4821',
      balance: 48500,
      currency: 'INR',
      linkedModes: ['UPI', 'Debit Card'],
      status: 'connected',
      lastSyncedAt: nowIso,
    },
    {
      id: walletId,
      userId: uid,
      institution: 'Paytm',
      name: 'Paytm Wallet',
      type: 'wallet',
      balance: 1850,
      currency: 'INR',
      linkedModes: [],
      status: 'connected',
      lastSyncedAt: nowIso,
    },
    {
      id: creditId,
      userId: uid,
      institution: 'HDFC Bank',
      name: 'HDFC Regalia Credit',
      type: 'credit',
      mask: '9034',
      balance: -4250,
      currency: 'INR',
      linkedModes: [],
      creditLimit: 200000,
      billingDay: 15,
      dueDay: 5,
      emiPlans: [],
      status: 'connected',
      lastSyncedAt: nowIso,
    },
  ];

  const seedRows = buildInitialSeedData({ cashId, bankId, walletId, creditId });
  const transactions: Transaction[] = seedRows.map((r, i) => ({
    id: `tx_seed_${i + 1}`,
    userId: uid,
    accountId: r.accountId,
    paymentModeLabel: r.paymentModeLabel,
    merchant: r.merchant,
    amount: r.amount,
    type: r.type,
    category: r.category,
    date: r.date,
    time: r.time,
    month: r.date.slice(0, 7),
    tags: r.tags,
    recurring: r.recurring,
    source: r.source,
    categorizedBy: r.categorizedBy,
  }));

  const profile: UserProfile = {
    userId: uid,
    displayName: 'Personal Vault',
    email: 'local@strata.app',
    currency: 'INR',
    monthlyBudget: 45000,
    theme: 'dark',
    showBalances: true,
    alertThreshold: 5000,
    budgetWarningPct: 80,
    pushEnabled: false,
    biometricEnabled: false,
  };

  const alerts: TransactionAlert[] = [
    {
      id: 'alrt_welcome',
      userId: uid,
      title: 'All Payment Modes Ready',
      message: 'Track Cash, Bank Accounts (with UPI & Debit Card), Wallets, and Credit Cards with encrypted sync.',
      severity: 'info',
      read: false,
      createdAt: nowIso,
    },
  ];

  return {
    profile,
    accounts,
    transactions,
    budgets: [],
    chatMessages: [],
    alerts,
  };
}

function loadLocalVault(): LocalVaultSnapshot {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalVaultSnapshot;
      if (parsed && parsed.profile && Array.isArray(parsed.accounts) && parsed.accounts.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage parse error
  }
  return createInitialLocalVault();
}

export interface AddAccountInput {
  type: AccountType;
  name: string;
  balance: number;
  institution?: string;
  mask?: string;
  linkedModes?: string[];
  creditLimit?: number | null;
  billingDay?: number | null;
  dueDay?: number | null;
  interestRate?: number | null;
  emiPlans?: EmiPlan[];
}

export interface UpdateAccountPatch {
  name?: string;
  institution?: string;
  mask?: string;
  linkedModes?: string[];
  creditLimit?: number | null;
  billingDay?: number | null;
  dueDay?: number | null;
  interestRate?: number | null;
  emiPlans?: EmiPlan[];
}

export interface AddTransactionInput {
  accountId: string;
  toAccountId?: string | null;
  paymentModeLabel?: string;
  merchant: string;
  amount: number;
  type: TransactionType;
  category: string;
  date: string;
  time?: string;
  tags?: string[];
  attachmentName?: string;
  recurring?: boolean;
  source?: 'bank_sync' | 'csv_import' | 'pdf_import' | 'manual' | 'ai_voice';
  categorizedBy?: 'ai' | 'manual' | 'rule';
  plainNote?: string;
}

export interface PdfNewAccountSpec {
  accountKey: string;
  name: string;
  type: AccountType;
  institution?: string;
  mask?: string;
  openingBalance?: number;
  linkedModes?: string[];
}

export interface PdfImportCommitItem {
  date: string;
  time?: string;
  merchant: string;
  amount: number;
  type: 'expense' | 'income' | 'transfer';
  category: string;
  accountKey: string;
  toAccountKey?: string | null;
  paymentModeLabel: string;
  recurring: boolean;
  tags?: string[];
}

export interface ToastNotice {
  id: string;
  title: string;
  description?: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
}

interface VaultContextValue {
  user: User | null;
  authReady: boolean;
  isCloudMode: boolean;
  isLoadingData: boolean;
  profile: UserProfile;
  accounts: BankAccount[];
  transactions: Transaction[];
  budgets: CategoryBudget[];
  customCategories: string[];
  chatMessages: ChatMessage[];
  alerts: TransactionAlert[];
  syncMeta: SyncStatusMeta;
  toast: ToastNotice | null;
  dismissToast: () => void;
  showToast: (title: string, description?: string, tone?: ToastNotice['tone']) => void;
  signInGoogle: () => Promise<void>;
  signOutCloud: () => Promise<void>;
  updatePreferences: (
    patch: Partial<
      Pick<
        UserProfile,
        'displayName' | 'currency' | 'monthlyBudget' | 'theme' | 'showBalances' | 'alertThreshold' | 'budgetWarningPct' | 'pushEnabled'
      >
    >
  ) => Promise<void>;
  addCustomCategories: (names: string[]) => Promise<string[]>;
  addAccount: (input: AddAccountInput) => Promise<BankAccount>;
  updateAccountDetails: (accountId: string, patch: UpdateAccountPatch) => Promise<void>;
  adjustAccountBalance: (accountId: string, newBalance: number) => Promise<void>;
  payCreditBill: (creditAccountId: string, fromAccountId: string, amount: number, note?: string) => Promise<void>;
  recordEmiPayment: (accountId: string, emiId: string, payFromAccountId?: string) => Promise<void>;
  linkBankAccount: (inst: InstitutionOption, customName?: string, initialBalance?: number) => Promise<BankAccount>;
  syncBankAccounts: (targetAccountId?: string) => Promise<number>;
  removeBankAccount: (accountId: string) => Promise<void>;
  addTransaction: (input: AddTransactionInput) => Promise<void>;
  updateTransaction: (
    txId: string,
    patch: Partial<
      Pick<
        Transaction,
        'merchant' | 'amount' | 'type' | 'category' | 'date' | 'time' | 'accountId' | 'toAccountId' | 'paymentModeLabel' | 'tags' | 'attachmentName' | 'recurring' | 'categorizedBy'
      >
    > & { plainNote?: string }
  ) => Promise<void>;
  deleteTransaction: (txId: string) => Promise<void>;
  importCsvTransactions: (rows: ParsedCsvRow[], accountId: string) => Promise<number>;
  importPdfTransactions: (options: {
    items: PdfImportCommitItem[];
    newAccounts: PdfNewAccountSpec[];
    newCustomCategories?: string[];
    updateBalances: boolean;
    issuerLabel: string;
    source?: 'pdf_import' | 'csv_import';
  }) => Promise<{ importedCount: number; createdAccountsCount: number; createdCategoriesCount: number }>;
  updateCategoryBudget: (category: string, limit: number) => Promise<void>;
  appendChatMessage: (
    role: 'user' | 'assistant',
    text: string,
    chartSpec?: ChartSpec | null,
    extras?: { highlights?: string[]; followUps?: string[] }
  ) => Promise<void>;
  clearChatHistory: () => Promise<void>;
  markAlertRead: (alertId: string) => Promise<void>;
  markAllAlertsRead: () => Promise<void>;
  resetAllData: () => Promise<void>;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export const VaultProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(true);

  const [localVault, setLocalVault] = useState<LocalVaultSnapshot>(() => loadLocalVault());

  const [cloudProfile, setCloudProfile] = useState<UserProfile | null>(null);
  const [cloudAccounts, setCloudAccounts] = useState<BankAccount[]>([]);
  const [cloudTransactions, setCloudTransactions] = useState<Transaction[]>([]);
  const [cloudBudgets, setCloudBudgets] = useState<CategoryBudget[]>([]);
  const [cloudChat, setCloudChat] = useState<ChatMessage[]>([]);
  const [cloudAlerts, setCloudAlerts] = useState<TransactionAlert[]>([]);
  const [syncMeta, setSyncMeta] = useState<SyncStatusMeta>({
    fromCache: false,
    hasPendingWrites: false,
    lastSyncedAt: null,
  });

  const [toast, setToast] = useState<ToastNotice | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const isCloudMode = Boolean(user);

  const profile = isCloudMode && cloudProfile ? cloudProfile : localVault.profile;
  const accounts = isCloudMode ? cloudAccounts : localVault.accounts;
  const transactions = isCloudMode ? cloudTransactions : localVault.transactions;
  const budgets = isCloudMode ? cloudBudgets : localVault.budgets;
  const chatMessages = isCloudMode ? cloudChat : localVault.chatMessages;
  const alerts = isCloudMode ? cloudAlerts : localVault.alerts;

  const customCategories = useMemo<string[]>(() => {
    const builtInLower = new Set(ALL_CATEGORIES.map((c) => c.name.toLowerCase()));
    const merged: string[] = [];
    const seen = new Set<string>();
    const addName = (raw: string) => {
      const clean = raw.trim().slice(0, 40);
      if (!clean) return;
      const lower = clean.toLowerCase();
      if (builtInLower.has(lower) || lower === 'transfer' || lower === 'balance adjustment') return;
      if (!seen.has(lower)) {
        seen.add(lower);
        merged.push(clean);
      }
    };
    (profile.customCategories || []).forEach(addName);
    try {
      const legacyRaw = localStorage.getItem('strata_custom_categories_v1');
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as Array<{ name?: string } | string>;
        if (Array.isArray(parsed)) {
          parsed.forEach((item) => {
            if (typeof item === 'string') addName(item);
            else if (item && typeof item.name === 'string') addName(item.name);
          });
        }
      }
    } catch {
      // Ignore storage parse error
    }
    return merged.slice(0, 40);
  }, [profile.customCategories]);

  const showToast = useCallback(
    (title: string, description?: string, tone: ToastNotice['tone'] = 'neutral') => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ id: makeDocId('toast'), title, description, tone });
      toastTimerRef.current = window.setTimeout(() => setToast(null), 3800);
    },
    []
  );

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  useEffect(() => {
    if (!isCloudMode) {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(localVault));
      } catch {
        // Ignore quota errors
      }
    }
  }, [localVault, isCloudMode]);

  useEffect(() => {
    const root = document.documentElement;
    if (profile.theme === 'dark') {
      root.classList.add('dark');
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0E1014');
    } else {
      root.classList.remove('dark');
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#F6F7FA');
    }
  }, [profile.theme]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      if (!fbUser) {
        setCloudProfile(null);
        setCloudAccounts([]);
        setCloudTransactions([]);
        setCloudBudgets([]);
        setCloudChat([]);
        setCloudAlerts([]);
        setIsLoadingData(false);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const uid = user.uid;
    setIsLoadingData(true);

    const userDocRef = doc(db, 'users', uid);

    async function ensureBootstrapped() {
      try {
        const snap = await getDoc(userDocRef);
        if (!snap.exists()) {
          const cashId = makeDocId('acc');
          const bankId = makeDocId('acc');
          const walletId = makeDocId('acc');
          const creditId = makeDocId('acc');
          const nowIso = new Date().toISOString();

          const batch = writeBatch(db);
          batch.set(userDocRef, {
            userId: uid,
            displayName: (user!.displayName || 'Personal Vault').slice(0, 80),
            email: (user!.email || 'member@strata.app').slice(0, 160),
            currency: 'INR',
            monthlyBudget: 45000,
            theme: 'dark',
            showBalances: true,
            alertThreshold: 5000,
            budgetWarningPct: 80,
            pushEnabled: false,
            biometricEnabled: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          const encBank = await encryptField('HDFC Bank Primary Savings · UPI & Debit Card', uid);

          batch.set(doc(db, 'users', uid, 'accounts', cashId), {
            userId: uid,
            institution: 'Cash',
            name: 'Cash',
            type: 'cash',
            balance: 2000,
            currency: 'INR',
            linkedModes: [],
            status: 'connected',
            lastSyncedAt: nowIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          batch.set(doc(db, 'users', uid, 'accounts', bankId), {
            userId: uid,
            institution: 'HDFC Bank',
            name: 'HDFC Savings',
            type: 'bank',
            mask: '4821',
            balance: 48500,
            currency: 'INR',
            linkedModes: ['UPI', 'Debit Card'],
            encryptedMeta: encBank,
            status: 'connected',
            lastSyncedAt: nowIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          batch.set(doc(db, 'users', uid, 'accounts', walletId), {
            userId: uid,
            institution: 'Paytm',
            name: 'Paytm Wallet',
            type: 'wallet',
            balance: 1850,
            currency: 'INR',
            linkedModes: [],
            status: 'connected',
            lastSyncedAt: nowIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          batch.set(doc(db, 'users', uid, 'accounts', creditId), {
            userId: uid,
            institution: 'HDFC Bank',
            name: 'HDFC Regalia Credit',
            type: 'credit',
            mask: '9034',
            balance: -4250,
            currency: 'INR',
            linkedModes: [],
            creditLimit: 200000,
            billingDay: 15,
            dueDay: 5,
            emiPlans: [],
            status: 'connected',
            lastSyncedAt: nowIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          const seedTxs = buildInitialSeedData({ cashId, bankId, walletId, creditId });
          seedTxs.forEach((tx, idx) => {
            batch.set(doc(db, 'users', uid, 'transactions', `tx_init_${idx + 1}`), {
              userId: uid,
              accountId: tx.accountId,
              paymentModeLabel: tx.paymentModeLabel,
              merchant: tx.merchant,
              amount: tx.amount,
              type: tx.type,
              category: tx.category,
              date: tx.date,
              time: tx.time,
              month: tx.date.slice(0, 7),
              tags: tx.tags,
              recurring: tx.recurring,
              source: tx.source,
              categorizedBy: tx.categorizedBy,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });

          await batch.commit();
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('offline')) return;
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
      }
    }

    const unsubscribers: Array<() => void> = [];

    void ensureBootstrapped().then(() => {
      if (!active) return;

      unsubscribers.push(
        onSnapshot(
          userDocRef,
          { includeMetadataChanges: true },
          (snap) => {
            if (snap.exists()) setCloudProfile(snap.data() as UserProfile);
            setSyncMeta({
              fromCache: snap.metadata.fromCache,
              hasPendingWrites: snap.metadata.hasPendingWrites,
              lastSyncedAt: new Date().toISOString(),
            });
            setIsLoadingData(false);
          },
          (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'users', uid, 'accounts'), where('userId', '==', uid)),
          { includeMetadataChanges: true },
          (snap) => {
            setCloudAccounts(
              snap.docs.map((d) => {
                const raw = d.data() as Omit<BankAccount, 'id'>;
                // Map any legacy account types cleanly into the 5 payment groups
                const normalizedType: AccountType =
                  raw.type === 'cash' ||
                  raw.type === 'bank' ||
                  raw.type === 'wallet' ||
                  raw.type === 'credit' ||
                  raw.type === 'credit_line'
                    ? raw.type
                    : (raw.type as string) === 'checking' || (raw.type as string) === 'savings'
                      ? 'bank'
                      : 'wallet';
                return { id: d.id, ...raw, type: normalizedType };
              })
            );
            setSyncMeta((prev) => ({
              ...prev,
              fromCache: snap.metadata.fromCache,
              hasPendingWrites: snap.metadata.hasPendingWrites,
            }));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/accounts`)
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'users', uid, 'transactions'), where('userId', '==', uid)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Transaction, 'id'>) }))
              .sort((a, b) => b.date.localeCompare(a.date));
            setCloudTransactions(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/transactions`)
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'users', uid, 'budgets'), where('userId', '==', uid)),
          (snap) => {
            setCloudBudgets(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CategoryBudget, 'id'>) })));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/budgets`)
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'users', uid, 'chatMessages'), where('userId', '==', uid)),
          (snap) => {
            const msgs = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
              .sort((a, b) => {
                const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
                const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
                return ta - tb;
              });
            setCloudChat(msgs);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/chatMessages`)
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'users', uid, 'alerts'), where('userId', '==', uid)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<TransactionAlert, 'id'>) }))
              .sort((a, b) => {
                const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
                const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
                return tb - ta;
              });
            setCloudAlerts(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/alerts`)
        )
      );
    });

    return () => {
      active = false;
      unsubscribers.forEach((u) => u());
    };
  }, [user]);

  const createAlert = useCallback(
    async (
      title: string,
      message: string,
      severity: 'info' | 'warning' | 'alert',
      transactionId?: string
    ) => {
      const alertId = makeDocId('alrt');
      if (profile.pushEnabled) {
        void dispatchSystemNotification(title, message);
      }
      if (user) {
        try {
          const payload: Record<string, unknown> = {
            userId: user.uid,
            title: title.slice(0, 120),
            message: message.slice(0, 400),
            severity,
            read: false,
            createdAt: serverTimestamp(),
          };
          if (transactionId) payload.transactionId = transactionId.slice(0, 128);
          await setDoc(doc(db, 'users', user.uid, 'alerts', alertId), payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/alerts/${alertId}`);
        }
      } else {
        const entry: TransactionAlert = {
          id: alertId,
          userId: localVault.profile.userId,
          title,
          message,
          severity,
          transactionId,
          read: false,
          createdAt: new Date().toISOString(),
        };
        setLocalVault((prev) => ({ ...prev, alerts: [entry, ...prev.alerts].slice(0, 50) }));
      }
    },
    [user, profile.pushEnabled, localVault.profile.userId]
  );

  const signInGoogle = useCallback(async () => {
    try {
      await signInWithGoogle();
      showToast('Cloud sync connected', 'Your accounts and transactions now sync across devices.', 'success');
    } catch (err) {
      showToast('Sign-in failed', err instanceof Error ? err.message : 'Sign-in cancelled.', 'danger');
    }
  }, [showToast]);

  const signOutCloud = useCallback(async () => {
    try {
      await signOutUser();
      showToast('Signed out', 'Returned to local device vault.', 'neutral');
    } catch (err) {
      showToast('Sign-out error', err instanceof Error ? err.message : 'Could not sign out.', 'danger');
    }
  }, [showToast]);

  const updatePreferences = useCallback<VaultContextValue['updatePreferences']>(
    async (patch) => {
      if (user) {
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            ...patch,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
        }
      } else {
        setLocalVault((prev) => ({ ...prev, profile: { ...prev.profile, ...patch } }));
      }
    },
    [user]
  );

  const addCustomCategories = useCallback<VaultContextValue['addCustomCategories']>(
    async (names) => {
      const builtInLower = new Set(ALL_CATEGORIES.map((c) => c.name.toLowerCase()));
      const existingLower = new Set(customCategories.map((c) => c.toLowerCase()));
      const added: string[] = [];

      for (const raw of names) {
        const clean = raw.replace(/\s+/g, ' ').trim().slice(0, 40);
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (
          builtInLower.has(lower) ||
          existingLower.has(lower) ||
          lower === 'transfer' ||
          lower === 'balance adjustment'
        ) {
          continue;
        }
        existingLower.add(lower);
        added.push(clean);
      }

      if (added.length === 0) return [];

      const nextList = [...customCategories, ...added].slice(0, 40);

      try {
        localStorage.setItem(
          'strata_custom_categories_v1',
          JSON.stringify(nextList.map((name) => ({ name, iconKey: 'others', kind: 'expense' })))
        );
      } catch {
        // Ignore storage error
      }

      if (user) {
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            customCategories: nextList,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          profile: { ...prev.profile, customCategories: nextList },
        }));
      }

      return added;
    },
    [customCategories, user]
  );

  const sanitizeEmiPlans = (plans?: EmiPlan[]): EmiPlan[] => {
    if (!Array.isArray(plans)) return [];
    const today = new Date().toISOString().slice(0, 10);
    return plans
      .slice(0, 15)
      .map((p) => {
        const totalAmount = Number(Math.max(0.01, Number(p.totalAmount) || 0).toFixed(2));
        const monthlyAmount = Number(Math.max(0.01, Number(p.monthlyAmount) || 0).toFixed(2));
        const totalMonths = Math.min(360, Math.max(1, Math.round(Number(p.totalMonths) || 1)));
        const paidMonths = Math.min(totalMonths, Math.max(0, Math.round(Number(p.paidMonths) || 0)));
        const dueDay = Math.min(31, Math.max(1, Math.round(Number(p.dueDay) || 5)));
        const startDate = /^\d{4}-\d{2}-\d{2}$/.test(p.startDate || '') ? p.startDate : today;
        const cleanPlan: EmiPlan = {
          id: sanitizeId(p.id || makeDocId('emi')),
          title: String(p.title || 'EMI Plan').trim().slice(0, 80) || 'EMI Plan',
          totalAmount,
          monthlyAmount,
          totalMonths,
          paidMonths,
          startDate,
          dueDay,
        };
        if (p.interestRate !== undefined && p.interestRate !== null && Number.isFinite(Number(p.interestRate))) {
          cleanPlan.interestRate = Number(Math.min(100, Math.max(0, Number(p.interestRate))).toFixed(2));
        }
        return cleanPlan;
      });
  };

  const addAccount = useCallback<VaultContextValue['addAccount']>(
    async (input) => {
      const uid = user ? user.uid : localVault.profile.userId;
      const accountId = makeDocId('acc');
      const nowIso = new Date().toISOString();
      const cleanName = input.name.trim().slice(0, 80);
      const institution = (input.institution?.trim() || cleanName).slice(0, 64);
      const balance = Number((Number.isFinite(input.balance) ? input.balance : 0).toFixed(2));
      const linkedModes = (input.linkedModes || [])
        .map((m) => m.trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 10);
      const providedMask = (input.mask || '').replace(/[^0-9]/g, '').slice(-4);
      const mask =
        providedMask.length > 0
          ? providedMask
          : input.type === 'bank' || isCreditAccount(input.type)
            ? String(Math.floor(1000 + Math.random() * 9000))
            : '';

      const isCredit = isCreditAccount(input.type);
      const creditLimit =
        isCredit && input.creditLimit !== undefined && input.creditLimit !== null && Number.isFinite(Number(input.creditLimit)) && Number(input.creditLimit) >= 0
          ? Number(Number(input.creditLimit).toFixed(2))
          : undefined;
      const billingDay =
        isCredit && input.billingDay !== undefined && input.billingDay !== null && Number.isFinite(Number(input.billingDay))
          ? Math.min(31, Math.max(1, Math.round(Number(input.billingDay))))
          : undefined;
      const dueDay =
        isCredit && input.dueDay !== undefined && input.dueDay !== null && Number.isFinite(Number(input.dueDay))
          ? Math.min(31, Math.max(1, Math.round(Number(input.dueDay))))
          : undefined;
      const interestRate =
        isCredit && input.interestRate !== undefined && input.interestRate !== null && Number.isFinite(Number(input.interestRate)) && Number(input.interestRate) >= 0
          ? Number(Math.min(100, Number(input.interestRate)).toFixed(2))
          : undefined;
      const emiPlans = isCredit ? sanitizeEmiPlans(input.emiPlans) : undefined;

      const encryptedMeta = await encryptField(`${institution} (${input.type})`, uid);

      const created: BankAccount = {
        id: accountId,
        userId: uid,
        institution,
        name: cleanName,
        type: input.type,
        ...(mask ? { mask } : {}),
        balance,
        currency: profile.currency,
        linkedModes,
        ...(creditLimit !== undefined ? { creditLimit } : {}),
        ...(billingDay !== undefined ? { billingDay } : {}),
        ...(dueDay !== undefined ? { dueDay } : {}),
        ...(interestRate !== undefined ? { interestRate } : {}),
        ...(emiPlans !== undefined ? { emiPlans } : {}),
        encryptedMeta,
        status: 'connected',
        lastSyncedAt: nowIso,
      };

      if (user) {
        try {
          const payload: Record<string, unknown> = {
            userId: user.uid,
            institution: created.institution,
            name: created.name,
            type: created.type,
            balance: created.balance,
            currency: created.currency,
            linkedModes,
            encryptedMeta,
            status: 'connected',
            lastSyncedAt: nowIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (mask) payload.mask = mask;
          if (creditLimit !== undefined) payload.creditLimit = creditLimit;
          if (billingDay !== undefined) payload.billingDay = billingDay;
          if (dueDay !== undefined) payload.dueDay = dueDay;
          if (interestRate !== undefined) payload.interestRate = interestRate;
          if (emiPlans !== undefined) payload.emiPlans = emiPlans;
          await setDoc(doc(db, 'users', user.uid, 'accounts', accountId), payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/accounts/${accountId}`);
        }
      } else {
        setLocalVault((prev) => ({ ...prev, accounts: [...prev.accounts, created] }));
      }

      showToast('Payment method added', `${cleanName} is ready to track.`, 'success');
      return created;
    },
    [user, localVault.profile.userId, profile.currency, showToast]
  );

  const updateAccountDetails = useCallback<VaultContextValue['updateAccountDetails']>(
    async (accountId, patch) => {
      const updates: Record<string, unknown> = {};
      if (patch.name !== undefined) updates.name = patch.name.trim().slice(0, 80);
      if (patch.institution !== undefined) updates.institution = patch.institution.trim().slice(0, 64);
      if (patch.mask !== undefined) {
        const cleanMask = patch.mask.replace(/[^0-9]/g, '').slice(-4);
        updates.mask = cleanMask;
      }
      if (patch.linkedModes !== undefined) {
        updates.linkedModes = patch.linkedModes
          .map((m) => m.trim().slice(0, 40))
          .filter(Boolean)
          .slice(0, 10);
      }
      if (patch.creditLimit !== undefined) {
        updates.creditLimit =
          patch.creditLimit === null || !Number.isFinite(Number(patch.creditLimit))
            ? null
            : Number(Math.max(0, Number(patch.creditLimit)).toFixed(2));
      }
      if (patch.billingDay !== undefined) {
        updates.billingDay =
          patch.billingDay === null || !Number.isFinite(Number(patch.billingDay))
            ? null
            : Math.min(31, Math.max(1, Math.round(Number(patch.billingDay))));
      }
      if (patch.dueDay !== undefined) {
        updates.dueDay =
          patch.dueDay === null || !Number.isFinite(Number(patch.dueDay))
            ? null
            : Math.min(31, Math.max(1, Math.round(Number(patch.dueDay))));
      }
      if (patch.interestRate !== undefined) {
        updates.interestRate =
          patch.interestRate === null || !Number.isFinite(Number(patch.interestRate))
            ? null
            : Number(Math.min(100, Math.max(0, Number(patch.interestRate))).toFixed(2));
      }
      if (patch.emiPlans !== undefined) {
        updates.emiPlans = sanitizeEmiPlans(patch.emiPlans);
      }

      if (user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'accounts', accountId), {
            ...updates,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/accounts/${accountId}`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          accounts: prev.accounts.map((a) => (a.id === accountId ? ({ ...a, ...updates } as BankAccount) : a)),
        }));
      }
      showToast('Payment method updated', 'Changes saved.', 'success');
    },
    [user, showToast]
  );

  const adjustAccountBalance = useCallback(
    async (accountId: string, newBalance: number) => {
      const target = accounts.find((a) => a.id === accountId);
      if (!target) return;
      const cleanNew = Number(newBalance.toFixed(2));
      const delta = Number((cleanNew - target.balance).toFixed(2));
      if (delta === 0) return;

      const uid = user ? user.uid : localVault.profile.userId;
      const txId = makeDocId('tx');
      const now = new Date();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const timeStr = formatCurrentTime12h();

      const adjustmentTx: Transaction = {
        id: txId,
        userId: uid,
        accountId,
        paymentModeLabel: target.name,
        merchant: 'Balance Adjustment',
        amount: delta,
        type: 'adjustment',
        category: 'Balance Adjustment',
        date: dateStr,
        time: timeStr,
        month: dateStr.slice(0, 7),
        tags: [],
        recurring: false,
        source: 'manual',
        categorizedBy: 'manual',
      };

      if (user) {
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'users', user.uid, 'transactions', txId), {
            userId: user.uid,
            accountId,
            paymentModeLabel: target.name,
            merchant: 'Balance Adjustment',
            amount: delta,
            type: 'adjustment',
            category: 'Balance Adjustment',
            date: dateStr,
            time: timeStr,
            month: dateStr.slice(0, 7),
            tags: [],
            recurring: false,
            source: 'manual',
            categorizedBy: 'manual',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'users', user.uid, 'accounts', accountId), {
            balance: cleanNew,
            status: 'connected',
            lastSyncedAt: now.toISOString(),
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/accounts/${accountId}`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          transactions: [adjustmentTx, ...prev.transactions],
          accounts: prev.accounts.map((a) =>
            a.id === accountId ? { ...a, balance: cleanNew, lastSyncedAt: now.toISOString() } : a
          ),
        }));
      }

      showToast(
        'Balance adjusted',
        `${target.name} updated to ${formatCurrency(cleanNew, profile.currency)}.`,
        'success'
      );
    },
    [accounts, user, localVault.profile.userId, profile.currency, showToast]
  );

  const linkBankAccount = useCallback<VaultContextValue['linkBankAccount']>(
    async (inst, customName, initialBalance) => {
      return addAccount({
        type: inst.defaultType,
        institution: inst.name,
        name: customName?.trim() || inst.defaultAccountName,
        balance: initialBalance ?? inst.typicalBalance,
        linkedModes: inst.defaultLinkedModes || [],
      });
    },
    [addAccount]
  );

  const removeBankAccount = useCallback(
    async (accountId: string) => {
      if (accounts.length <= 1) {
        showToast('Keep at least one account', 'At least one active payment account is required.', 'warning');
        return;
      }
      if (user) {
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'accounts', accountId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/accounts/${accountId}`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          accounts: prev.accounts.filter((a) => a.id !== accountId),
        }));
      }
      showToast('Account removed', 'Payment account deleted.', 'neutral');
    },
    [accounts.length, user, showToast]
  );

  const addTransaction = useCallback<VaultContextValue['addTransaction']>(
    async (input) => {
      const uid = user ? user.uid : localVault.profile.userId;
      const txId = makeDocId('tx');
      const month = input.date.slice(0, 7);
      const amount = Number(Math.abs(input.amount).toFixed(2));
      const cleanTags = (input.tags || []).map((t) => t.trim().slice(0, 32)).filter(Boolean).slice(0, 10);
      const encryptedNote = input.plainNote?.trim()
        ? await encryptField(input.plainNote.trim().slice(0, 500), uid)
        : '';

      const fromAcc = accounts.find((a) => a.id === input.accountId);
      const toAcc = input.toAccountId ? accounts.find((a) => a.id === input.toAccountId) : undefined;
      const paymentModeLabel = (input.paymentModeLabel || fromAcc?.name || 'Cash').slice(0, 80);

      const merchant =
        input.merchant.trim().slice(0, 120) ||
        (input.type === 'transfer'
          ? `Transfer to ${toAcc?.name || 'Account'}`
          : input.category || 'Transaction');

      const txDoc: Transaction = {
        id: txId,
        userId: uid,
        accountId: input.accountId,
        toAccountId: input.type === 'transfer' ? input.toAccountId || null : null,
        paymentModeLabel,
        merchant,
        amount,
        type: input.type,
        category: input.type === 'transfer' ? 'Transfer' : input.category,
        date: input.date,
        time: input.time || formatCurrentTime12h(),
        month,
        tags: cleanTags,
        ...(input.attachmentName ? { attachmentName: input.attachmentName.slice(0, 160) } : {}),
        recurring: Boolean(input.recurring),
        source: input.source || 'manual',
        categorizedBy: input.categorizedBy || 'manual',
        ...(encryptedNote ? { encryptedNote } : {}),
      };

      const nowIso = new Date().toISOString();

      if (user) {
        try {
          const batch = writeBatch(db);
          const payload: Record<string, unknown> = {
            userId: user.uid,
            accountId: txDoc.accountId,
            paymentModeLabel: txDoc.paymentModeLabel,
            merchant: txDoc.merchant,
            amount: txDoc.amount,
            type: txDoc.type,
            category: txDoc.category,
            date: txDoc.date,
            time: txDoc.time,
            month: txDoc.month,
            tags: cleanTags,
            recurring: txDoc.recurring,
            source: txDoc.source,
            categorizedBy: txDoc.categorizedBy,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (txDoc.toAccountId) payload.toAccountId = txDoc.toAccountId;
          if (txDoc.attachmentName) payload.attachmentName = txDoc.attachmentName;
          if (encryptedNote) payload.encryptedNote = encryptedNote;

          batch.set(doc(db, 'users', user.uid, 'transactions', txId), payload);

          if (fromAcc) {
            const fromDelta = input.type === 'income' ? amount : -amount;
            batch.update(doc(db, 'users', user.uid, 'accounts', fromAcc.id), {
              balance: Number((fromAcc.balance + fromDelta).toFixed(2)),
              status: 'connected',
              lastSyncedAt: nowIso,
              updatedAt: serverTimestamp(),
            });
          }
          if (input.type === 'transfer' && toAcc && toAcc.id !== fromAcc?.id) {
            batch.update(doc(db, 'users', user.uid, 'accounts', toAcc.id), {
              balance: Number((toAcc.balance + amount).toFixed(2)),
              status: 'connected',
              lastSyncedAt: nowIso,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/transactions/${txId}`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          transactions: [txDoc, ...prev.transactions],
          accounts: prev.accounts.map((a) => {
            if (a.id === input.accountId && input.type === 'transfer' && input.toAccountId === a.id) {
              return a;
            }
            if (a.id === input.accountId) {
              const delta = input.type === 'income' ? amount : -amount;
              return { ...a, balance: Number((a.balance + delta).toFixed(2)), lastSyncedAt: nowIso };
            }
            if (input.type === 'transfer' && input.toAccountId && a.id === input.toAccountId) {
              return { ...a, balance: Number((a.balance + amount).toFixed(2)), lastSyncedAt: nowIso };
            }
            return a;
          }),
        }));
      }

      if (txDoc.type === 'expense') {
        const triggered = evaluateTransactionAlerts(
          txDoc,
          profile.alertThreshold,
          profile.currency
        );
        for (const alert of triggered) {
          await createAlert(alert.title, alert.message, alert.severity, alert.transactionId);
        }
        if (triggered.length > 0) {
          showToast(triggered[0].title, triggered[0].message, triggered[0].severity === 'alert' ? 'danger' : 'warning');
          return;
        }
      }

      showToast(
        input.type === 'transfer' ? 'Transfer logged' : 'Transaction saved',
        `${txDoc.merchant} · ${formatCurrency(txDoc.amount, profile.currency)}`,
        'success'
      );
    },
    [user, localVault.profile.userId, accounts, transactions, profile, createAlert, showToast]
  );

  const updateTransaction = useCallback<VaultContextValue['updateTransaction']>(
    async (txId, patch) => {
      const uid = user ? user.uid : localVault.profile.userId;
      const existing = transactions.find((t) => t.id === txId);
      if (!existing) return;

      const updateFields: Record<string, unknown> = {};
      if (patch.merchant !== undefined) {
        const cleanMerchant = patch.merchant.trim().slice(0, 120);
        if (cleanMerchant) updateFields.merchant = cleanMerchant;
      }
      if (patch.amount !== undefined) {
        const cleanAmt = Number(Math.abs(patch.amount).toFixed(2));
        if (Number.isFinite(cleanAmt) && cleanAmt > 0) {
          updateFields.amount = cleanAmt;
        }
      }
      if (patch.type !== undefined) updateFields.type = patch.type;
      if (patch.category !== undefined) {
        const cleanCat = patch.category.trim().slice(0, 64);
        if (cleanCat) updateFields.category = cleanCat;
      }
      if (patch.date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(patch.date)) {
        updateFields.date = patch.date;
        updateFields.month = patch.date.slice(0, 7);
      }
      if (patch.time !== undefined) updateFields.time = patch.time.slice(0, 16);
      if (patch.accountId !== undefined) updateFields.accountId = patch.accountId;
      if (patch.toAccountId !== undefined) updateFields.toAccountId = patch.toAccountId;
      if (patch.paymentModeLabel !== undefined) updateFields.paymentModeLabel = patch.paymentModeLabel.slice(0, 80);
      if (patch.tags !== undefined) {
        updateFields.tags = patch.tags
          .map((t) => t.trim().slice(0, 32))
          .filter(Boolean)
          .slice(0, 10);
      }
      if (patch.attachmentName !== undefined) updateFields.attachmentName = patch.attachmentName.slice(0, 160);
      if (patch.recurring !== undefined) updateFields.recurring = patch.recurring;
      if (patch.categorizedBy !== undefined) updateFields.categorizedBy = patch.categorizedBy;
      if (patch.plainNote !== undefined) {
        updateFields.encryptedNote = patch.plainNote.trim()
          ? await encryptField(patch.plainNote.trim().slice(0, 500), uid)
          : '';
      }

      // Compute exact account balance deltas: reverse old effect, apply new effect
      const nextTx: Transaction = { ...existing, ...(updateFields as Partial<Transaction>) };
      const deltas = new Map<string, number>();
      const addDelta = (accId: string | null | undefined, delta: number) => {
        if (!accId || delta === 0) return;
        deltas.set(accId, Number(((deltas.get(accId) || 0) + delta).toFixed(2)));
      };

      const applyTxEffect = (tx: Transaction, sign: 1 | -1) => {
        const amt = Math.abs(tx.amount);
        if (tx.type === 'income') {
          addDelta(tx.accountId, sign * amt);
        } else if (tx.type === 'expense') {
          addDelta(tx.accountId, sign * -amt);
        } else if (tx.type === 'transfer') {
          if (tx.toAccountId && tx.toAccountId !== tx.accountId) {
            addDelta(tx.accountId, sign * -amt);
            addDelta(tx.toAccountId, sign * amt);
          }
        } else if (tx.type === 'adjustment') {
          addDelta(tx.accountId, sign * tx.amount);
        }
      };

      applyTxEffect(existing, -1);
      applyTxEffect(nextTx, 1);

      const nowIso = new Date().toISOString();

      if (user) {
        try {
          const batch = writeBatch(db);
          batch.update(doc(db, 'users', user.uid, 'transactions', txId), {
            ...updateFields,
            updatedAt: serverTimestamp(),
          });
          for (const [accId, delta] of deltas.entries()) {
            const acc = accounts.find((a) => a.id === accId);
            if (!acc || delta === 0) continue;
            batch.update(doc(db, 'users', user.uid, 'accounts', accId), {
              balance: Number((acc.balance + delta).toFixed(2)),
              status: 'connected',
              lastSyncedAt: nowIso,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/transactions/${txId}`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          transactions: prev.transactions.map((t) => (t.id === txId ? nextTx : t)),
          accounts: prev.accounts.map((a) => {
            const delta = deltas.get(a.id);
            if (!delta) return a;
            return { ...a, balance: Number((a.balance + delta).toFixed(2)), lastSyncedAt: nowIso };
          }),
        }));
      }
      showToast('Transaction updated', 'Changes and balances saved.', 'success');
    },
    [user, localVault.profile.userId, transactions, accounts, showToast]
  );

  const deleteTransaction = useCallback(
    async (txId: string) => {
      const target = transactions.find((t) => t.id === txId);
      if (!target) return;

      const deltas = new Map<string, number>();
      const addDelta = (accId: string | null | undefined, delta: number) => {
        if (!accId || delta === 0) return;
        deltas.set(accId, Number(((deltas.get(accId) || 0) + delta).toFixed(2)));
      };

      const amt = Math.abs(target.amount);
      if (target.type === 'income') {
        addDelta(target.accountId, -amt);
      } else if (target.type === 'expense') {
        addDelta(target.accountId, amt);
      } else if (target.type === 'transfer') {
        if (target.toAccountId && target.toAccountId !== target.accountId) {
          addDelta(target.accountId, amt);
          addDelta(target.toAccountId, -amt);
        }
      } else if (target.type === 'adjustment') {
        addDelta(target.accountId, -target.amount);
      }

      const nowIso = new Date().toISOString();

      if (user) {
        try {
          const batch = writeBatch(db);
          batch.delete(doc(db, 'users', user.uid, 'transactions', txId));
          for (const [accId, delta] of deltas.entries()) {
            const acc = accounts.find((a) => a.id === accId);
            if (!acc || delta === 0) continue;
            batch.update(doc(db, 'users', user.uid, 'accounts', accId), {
              balance: Number((acc.balance + delta).toFixed(2)),
              status: 'connected',
              lastSyncedAt: nowIso,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/transactions/${txId}`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          transactions: prev.transactions.filter((t) => t.id !== txId),
          accounts: prev.accounts.map((a) => {
            const delta = deltas.get(a.id);
            if (!delta) return a;
            return { ...a, balance: Number((a.balance + delta).toFixed(2)), lastSyncedAt: nowIso };
          }),
        }));
      }
      showToast('Transaction deleted', `${target.merchant} removed and balance adjusted.`, 'neutral');
    },
    [transactions, accounts, user, showToast]
  );

  const syncBankAccounts = useCallback(
    async (targetAccountId?: string): Promise<number> => {
      const targetAcc =
        accounts.find((a) => a.id === targetAccountId) ||
        accounts.find((a) => a.type === 'bank') ||
        accounts[0];
      if (!targetAcc) return 0;

      const rawBatch = generateSyncedTransactionsBatch(3);
      const tagged = rawBatch.map((r) => ({ ...r, id: makeDocId('tx') }));
      const aiMap = await categorizeBatchWithAI(tagged);
      const nowIso = new Date().toISOString();
      const uid = user ? user.uid : localVault.profile.userId;

      let netDelta = 0;
      const createdTxs: Transaction[] = tagged.map((item) => {
        const catResult = aiMap.get(item.id) || { category: 'Others', recurring: false, categorizedBy: 'rule' as const };
        netDelta += item.type === 'income' ? item.amount : -item.amount;
        return {
          id: item.id,
          userId: uid,
          accountId: targetAcc.id,
          paymentModeLabel: targetAcc.linkedModes?.[0]
            ? `${targetAcc.name} · ${targetAcc.linkedModes[0]}`
            : targetAcc.name,
          merchant: item.merchant,
          amount: item.amount,
          type: item.type,
          category: catResult.category,
          date: item.date,
          time: formatCurrentTime12h(),
          month: item.date.slice(0, 7),
          tags: [],
          recurring: catResult.recurring,
          source: 'bank_sync',
          categorizedBy: catResult.categorizedBy,
        };
      });

      if (user) {
        try {
          const batch = writeBatch(db);
          for (const tx of createdTxs) {
            batch.set(doc(db, 'users', user.uid, 'transactions', tx.id), {
              userId: user.uid,
              accountId: tx.accountId,
              paymentModeLabel: tx.paymentModeLabel,
              merchant: tx.merchant,
              amount: tx.amount,
              type: tx.type,
              category: tx.category,
              date: tx.date,
              time: tx.time,
              month: tx.month,
              tags: [],
              recurring: tx.recurring,
              source: tx.source,
              categorizedBy: tx.categorizedBy,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          batch.update(doc(db, 'users', user.uid, 'accounts', targetAcc.id), {
            balance: Number((targetAcc.balance + netDelta).toFixed(2)),
            status: 'connected',
            lastSyncedAt: nowIso,
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/transactions`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          transactions: [...createdTxs, ...prev.transactions],
          accounts: prev.accounts.map((a) =>
            a.id === targetAcc.id
              ? { ...a, balance: Number((a.balance + netDelta).toFixed(2)), lastSyncedAt: nowIso }
              : a
          ),
        }));
      }

      showToast(
        `Synced ${createdTxs.length} transactions`,
        `Auto-categorized into ${targetAcc.name}.`,
        'success'
      );
      return createdTxs.length;
    },
    [accounts, user, localVault.profile.userId, showToast]
  );

  const importCsvTransactions = useCallback<VaultContextValue['importCsvTransactions']>(
    async (rows, accountId) => {
      if (rows.length === 0) return 0;
      const uid = user ? user.uid : localVault.profile.userId;
      const targetAcc = accounts.find((a) => a.id === accountId);
      const tagged = rows.map((r) => ({
        id: makeDocId('tx'),
        merchant: r.merchant,
        amount: r.amount,
        type: r.type,
        date: r.date,
      }));

      const aiMap = await categorizeBatchWithAI(tagged);
      let netDelta = 0;
      const nowIso = new Date().toISOString();
      const createdTxs: Transaction[] = tagged.map((item) => {
        const res = aiMap.get(item.id) || { category: 'Others', recurring: false, categorizedBy: 'rule' as const };
        netDelta += item.type === 'income' ? item.amount : -item.amount;
        return {
          id: item.id,
          userId: uid,
          accountId,
          paymentModeLabel: targetAcc?.name || 'Account',
          merchant: item.merchant.slice(0, 120),
          amount: item.amount,
          type: item.type,
          category: res.category,
          date: item.date,
          time: formatCurrentTime12h(),
          month: item.date.slice(0, 7),
          tags: [],
          recurring: res.recurring,
          source: 'csv_import',
          categorizedBy: res.categorizedBy,
        };
      });

      if (user) {
        try {
          for (let i = 0; i < createdTxs.length; i += 400) {
            const chunk = createdTxs.slice(i, i + 400);
            const batch = writeBatch(db);
            for (const tx of chunk) {
              batch.set(doc(db, 'users', user.uid, 'transactions', tx.id), {
                userId: user.uid,
                accountId: tx.accountId,
                paymentModeLabel: tx.paymentModeLabel,
                merchant: tx.merchant,
                amount: tx.amount,
                type: tx.type,
                category: tx.category,
                date: tx.date,
                time: tx.time,
                month: tx.month,
                tags: [],
                recurring: tx.recurring,
                source: tx.source,
                categorizedBy: tx.categorizedBy,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            if (i + 400 >= createdTxs.length && targetAcc && netDelta !== 0) {
              batch.update(doc(db, 'users', user.uid, 'accounts', targetAcc.id), {
                balance: Number((targetAcc.balance + netDelta).toFixed(2)),
                status: 'connected',
                lastSyncedAt: nowIso,
                updatedAt: serverTimestamp(),
              });
            }
            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/transactions`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          transactions: [...createdTxs, ...prev.transactions],
          accounts: prev.accounts.map((a) =>
            a.id === accountId
              ? { ...a, balance: Number((a.balance + netDelta).toFixed(2)), lastSyncedAt: nowIso }
              : a
          ),
        }));
      }

      showToast('CSV import complete', `${createdTxs.length} entries categorized & added.`, 'success');
      return createdTxs.length;
    },
    [user, localVault.profile.userId, accounts, showToast]
  );

  const importPdfTransactions = useCallback<VaultContextValue['importPdfTransactions']>(
    async ({
      items,
      newAccounts,
      newCustomCategories = [],
      updateBalances,
      issuerLabel,
      source = 'pdf_import',
    }) => {
      if (items.length === 0) {
        return { importedCount: 0, createdAccountsCount: 0, createdCategoriesCount: 0 };
      }

      const uid = user ? user.uid : localVault.profile.userId;
      const nowIso = new Date().toISOString();

      // 0. Persist any newly approved custom categories first so they are available app-wide
      const addedCategories =
        newCustomCategories.length > 0 ? await addCustomCategories(newCustomCategories) : [];

      // 1. Prepare any newly auto-created accounts from detected payment modes
      const keyToRealAccountId = new Map<string, string>();
      const createdAccounts: BankAccount[] = [];

      for (const spec of newAccounts) {
        const accountId = makeDocId('acc');
        const cleanName = spec.name.trim().slice(0, 80) || 'Statement Account';
        const institution = (spec.institution?.trim() || cleanName).slice(0, 64);
        const linkedModes = (spec.linkedModes || [])
          .map((m) => m.trim().slice(0, 40))
          .filter(Boolean)
          .slice(0, 10);
        const providedMask = (spec.mask || '').replace(/[^0-9]/g, '').slice(-4);
        const mask =
          providedMask.length === 4
            ? providedMask
            : spec.type === 'bank' || isCreditAccount(spec.type)
              ? String(Math.floor(1000 + Math.random() * 9000))
              : '';
        const openingBal =
          spec.openingBalance !== undefined && Number.isFinite(spec.openingBalance)
            ? Number(spec.openingBalance.toFixed(2))
            : 0;
        const encryptedMeta = await encryptField(`${institution} (${spec.type})`, uid);

        const created: BankAccount = {
          id: accountId,
          userId: uid,
          institution,
          name: cleanName,
          type: spec.type,
          ...(mask ? { mask } : {}),
          balance: openingBal,
          currency: profile.currency,
          linkedModes,
          encryptedMeta,
          status: 'connected',
          lastSyncedAt: nowIso,
        };
        createdAccounts.push(created);
        keyToRealAccountId.set(spec.accountKey, accountId);
      }

      const allAccountsById = new Map<string, BankAccount>();
      accounts.forEach((a) => allAccountsById.set(a.id, a));
      createdAccounts.forEach((a) => allAccountsById.set(a.id, a));

      const fallbackAccId = accounts[0]?.id || createdAccounts[0]?.id || '';
      const resolveAccountId = (key: string | null | undefined): string => {
        if (!key) return fallbackAccId;
        if (keyToRealAccountId.has(key)) return keyToRealAccountId.get(key)!;
        if (allAccountsById.has(key)) return key;
        return fallbackAccId;
      };

      // 2. Build normalized Transaction records & accumulate per-account balance deltas
      const balanceDeltas = new Map<string, number>();
      const addDelta = (accId: string | null | undefined, delta: number) => {
        if (!accId || !Number.isFinite(delta) || delta === 0) return;
        balanceDeltas.set(accId, Number(((balanceDeltas.get(accId) || 0) + delta).toFixed(2)));
      };

      const createdTxs: Transaction[] = [];
      for (const item of items) {
        const amount = Number(Math.abs(item.amount).toFixed(2));
        if (!Number.isFinite(amount) || amount <= 0) continue;

        const accountId = resolveAccountId(item.accountKey);
        if (!accountId) continue;

        const toAccountId =
          item.type === 'transfer' && item.toAccountKey
            ? resolveAccountId(item.toAccountKey)
            : null;
        const accObj = allAccountsById.get(accountId);
        const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(item.date)
          ? item.date
          : nowIso.slice(0, 10);
        const cleanMerchant = item.merchant.trim().slice(0, 120) || 'Statement Entry';
        const cleanCategory =
          item.type === 'transfer' ? 'Transfer' : item.category.trim().slice(0, 64) || 'Others';
        const cleanModeLabel = (item.paymentModeLabel || accObj?.name || 'Account')
          .trim()
          .slice(0, 80);
        const cleanTags = (item.tags || [])
          .map((t) => t.trim().slice(0, 40))
          .filter(Boolean)
          .slice(0, 10);

        if (updateBalances) {
          if (item.type === 'income') {
            addDelta(accountId, amount);
          } else if (item.type === 'expense') {
            addDelta(accountId, -amount);
          } else if (item.type === 'transfer') {
            if (toAccountId && toAccountId !== accountId) {
              addDelta(accountId, -amount);
              addDelta(toAccountId, amount);
            } else {
              addDelta(accountId, -amount);
            }
          }
        }

        createdTxs.push({
          id: makeDocId('tx'),
          userId: uid,
          accountId,
          toAccountId: toAccountId && toAccountId !== accountId ? toAccountId : null,
          paymentModeLabel: cleanModeLabel,
          merchant: cleanMerchant,
          amount,
          type: item.type,
          category: cleanCategory,
          date: cleanDate,
          time: (item.time || '12:00 PM').slice(0, 16),
          month: cleanDate.slice(0, 7),
          tags: cleanTags,
          recurring: Boolean(item.recurring),
          source,
          categorizedBy: 'ai',
        });
      }

      if (createdTxs.length === 0) {
        return {
          importedCount: 0,
          createdAccountsCount: 0,
          createdCategoriesCount: addedCategories.length,
        };
      }

      // 3. Commit to Firestore (accounts first so existsAfter rules always pass) or local vault
      if (user) {
        try {
          if (createdAccounts.length > 0) {
            const accBatch = writeBatch(db);
            for (const acc of createdAccounts) {
              const delta = updateBalances ? balanceDeltas.get(acc.id) || 0 : 0;
              const payload: Record<string, unknown> = {
                userId: user.uid,
                institution: acc.institution,
                name: acc.name,
                type: acc.type,
                balance: Number((acc.balance + delta).toFixed(2)),
                currency: acc.currency,
                linkedModes: acc.linkedModes || [],
                encryptedMeta: acc.encryptedMeta,
                status: 'connected',
                lastSyncedAt: nowIso,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };
              if (acc.mask) payload.mask = acc.mask;
              accBatch.set(doc(db, 'users', user.uid, 'accounts', acc.id), payload);
            }
            await accBatch.commit();
          }

          const newlyCreatedIdSet = new Set(createdAccounts.map((a) => a.id));

          for (let i = 0; i < createdTxs.length; i += 350) {
            const chunk = createdTxs.slice(i, i + 350);
            const batch = writeBatch(db);
            for (const tx of chunk) {
              const payload: Record<string, unknown> = {
                userId: user.uid,
                accountId: tx.accountId,
                paymentModeLabel: tx.paymentModeLabel,
                merchant: tx.merchant,
                amount: tx.amount,
                type: tx.type,
                category: tx.category,
                date: tx.date,
                time: tx.time,
                month: tx.month,
                tags: tx.tags || [],
                recurring: tx.recurring,
                source: tx.source,
                categorizedBy: tx.categorizedBy,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };
              if (tx.toAccountId) payload.toAccountId = tx.toAccountId;
              batch.set(doc(db, 'users', user.uid, 'transactions', tx.id), payload);
            }

            // Update existing affected accounts in the final chunk
            if (i + 350 >= createdTxs.length && updateBalances) {
              for (const [accId, delta] of balanceDeltas.entries()) {
                if (newlyCreatedIdSet.has(accId) || delta === 0) continue;
                const existingAcc = accounts.find((a) => a.id === accId);
                if (!existingAcc) continue;
                batch.update(doc(db, 'users', user.uid, 'accounts', accId), {
                  balance: Number((existingAcc.balance + delta).toFixed(2)),
                  status: 'connected',
                  lastSyncedAt: nowIso,
                  updatedAt: serverTimestamp(),
                });
              }
            }

            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/transactions`);
        }
      } else {
        const finalizedNewAccounts = createdAccounts.map((acc) => {
          const delta = updateBalances ? balanceDeltas.get(acc.id) || 0 : 0;
          return {
            ...acc,
            balance: Number((acc.balance + delta).toFixed(2)),
          };
        });
        const newlyCreatedIdSet = new Set(createdAccounts.map((a) => a.id));

        setLocalVault((prev) => ({
          ...prev,
          accounts: [
            ...prev.accounts.map((a) => {
              if (!updateBalances || newlyCreatedIdSet.has(a.id)) return a;
              const delta = balanceDeltas.get(a.id);
              if (!delta) return a;
              return {
                ...a,
                balance: Number((a.balance + delta).toFixed(2)),
                lastSyncedAt: nowIso,
              };
            }),
            ...finalizedNewAccounts,
          ],
          transactions: [...createdTxs, ...prev.transactions],
        }));
      }

      const extras: string[] = [];
      if (createdAccounts.length > 0) {
        extras.push(`${createdAccounts.length} new ${createdAccounts.length === 1 ? 'account' : 'accounts'}`);
      }
      if (addedCategories.length > 0) {
        extras.push(`${addedCategories.length} new ${addedCategories.length === 1 ? 'category' : 'categories'}`);
      }
      const extraNote = extras.length > 0 ? ` + ${extras.join(' & ')}` : '';
      showToast(
        `${issuerLabel || 'Statement'} imported`,
        `Added ${createdTxs.length} categorized ${createdTxs.length === 1 ? 'transaction' : 'transactions'}${extraNote}.`,
        'success'
      );

      return {
        importedCount: createdTxs.length,
        createdAccountsCount: createdAccounts.length,
        createdCategoriesCount: addedCategories.length,
      };
    },
    [user, localVault.profile.userId, profile.currency, accounts, addCustomCategories, showToast]
  );

  const updateCategoryBudget = useCallback(
    async (category: string, limit: number) => {
      const safeLimit = Math.max(0, Number(limit.toFixed(2)));
      const budgetId = sanitizeId(`bgt_${category.toLowerCase()}`);
      if (user) {
        try {
          const existing = budgets.find((b) => b.category === category);
          if (existing) {
            await updateDoc(doc(db, 'users', user.uid, 'budgets', existing.id), {
              limit: safeLimit,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(doc(db, 'users', user.uid, 'budgets', budgetId), {
              userId: user.uid,
              category,
              limit: safeLimit,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/budgets/${budgetId}`);
        }
      } else {
        setLocalVault((prev) => {
          const exists = prev.budgets.some((b) => b.category === category);
          return {
            ...prev,
            budgets: exists
              ? prev.budgets.map((b) => (b.category === category ? { ...b, limit: safeLimit } : b))
              : [...prev.budgets, { id: budgetId, userId: prev.profile.userId, category, limit: safeLimit }],
          };
        });
      }
    },
    [user, budgets]
  );

  const appendChatMessage = useCallback<VaultContextValue['appendChatMessage']>(
    async (role, text, chartSpec = null, extras) => {
      const uid = user ? user.uid : localVault.profile.userId;
      const msgId = makeDocId('msg');
      const cleanText = text.trim().slice(0, 4000);
      if (!cleanText) return;

      const cleanChart: ChartSpec | null = chartSpec
        ? {
            type: chartSpec.type,
            title: chartSpec.title.slice(0, 120),
            ...(chartSpec.subtitle ? { subtitle: chartSpec.subtitle.slice(0, 200) } : {}),
            ...(chartSpec.unit ? { unit: chartSpec.unit.slice(0, 16) } : {}),
            data: chartSpec.data.slice(0, 24),
          }
        : null;

      if (user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'chatMessages', msgId), {
            userId: user.uid,
            role,
            text: cleanText,
            chartSpec: cleanChart,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/chatMessages/${msgId}`);
        }
      } else {
        const msg: ChatMessage = {
          id: msgId,
          userId: uid,
          role,
          text: cleanText,
          chartSpec: cleanChart,
          highlights: extras?.highlights,
          followUps: extras?.followUps,
          createdAt: new Date().toISOString(),
        };
        setLocalVault((prev) => ({ ...prev, chatMessages: [...prev.chatMessages, msg] }));
      }
    },
    [user, localVault.profile.userId]
  );

  const clearChatHistory = useCallback(async () => {
    if (user) {
      try {
        for (let i = 0; i < cloudChat.length; i += 400) {
          const batch = writeBatch(db);
          cloudChat.slice(i, i + 400).forEach((m) => {
            batch.delete(doc(db, 'users', user.uid, 'chatMessages', m.id));
          });
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/chatMessages`);
      }
    } else {
      setLocalVault((prev) => ({ ...prev, chatMessages: [] }));
    }
    showToast('Conversation cleared', 'Started a fresh AI analyst thread.', 'neutral');
  }, [user, cloudChat, showToast]);

  const markAlertRead = useCallback(
    async (alertId: string) => {
      if (user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'alerts', alertId), { read: true });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/alerts/${alertId}`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          alerts: prev.alerts.map((a) => (a.id === alertId ? { ...a, read: true } : a)),
        }));
      }
    },
    [user]
  );

  const markAllAlertsRead = useCallback(async () => {
    const unread = alerts.filter((a) => !a.read);
    if (unread.length === 0) return;
    if (user) {
      try {
        for (let i = 0; i < unread.length; i += 400) {
          const batch = writeBatch(db);
          unread.slice(i, i + 400).forEach((a) => {
            batch.update(doc(db, 'users', user.uid, 'alerts', a.id), { read: true });
          });
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/alerts`);
      }
    } else {
      setLocalVault((prev) => ({
        ...prev,
        alerts: prev.alerts.map((a) => ({ ...a, read: true })),
      }));
    }
  }, [alerts, user]);

  const resetAllData = useCallback(async () => {
    const nowIso = new Date().toISOString();
    const freshCashId = makeDocId('acc');

    try {
      localStorage.removeItem('strata_custom_categories_v1');
    } catch {
      // ignore storage errors
    }

    if (user) {
      const uid = user.uid;
      try {
        const subcollections = ['transactions', 'budgets', 'chatMessages', 'alerts', 'accounts'] as const;
        const refsToDelete: Array<ReturnType<typeof doc>> = [];

        for (const sub of subcollections) {
          const snap = await getDocs(
            query(collection(db, 'users', uid, sub), where('userId', '==', uid))
          );
          snap.docs.forEach((d) => refsToDelete.push(d.ref));
        }

        // Delete in batches of 400 to stay safely below Firestore's 500-write batch limit
        for (let i = 0; i < refsToDelete.length; i += 400) {
          const batch = writeBatch(db);
          refsToDelete.slice(i, i + 400).forEach((ref) => batch.delete(ref));
          await batch.commit();
        }

        // Reset custom categories on user profile as well
        await updateDoc(doc(db, 'users', uid), {
          customCategories: [],
          updatedAt: serverTimestamp(),
        });

        // Create a single clean Cash account at 0.00 balance so the user starts completely fresh
        await setDoc(doc(db, 'users', uid, 'accounts', freshCashId), {
          userId: uid,
          institution: 'Cash',
          name: 'Cash',
          type: 'cash',
          balance: 0,
          currency: profile.currency,
          linkedModes: [],
          status: 'connected',
          lastSyncedAt: nowIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
        return;
      }
    } else {
      const freshAccount: BankAccount = {
        id: freshCashId,
        userId: localVault.profile.userId,
        institution: 'Cash',
        name: 'Cash',
        type: 'cash',
        balance: 0,
        currency: profile.currency,
        linkedModes: [],
        status: 'connected',
        lastSyncedAt: nowIso,
      };
      setLocalVault((prev) => ({
        profile: { ...prev.profile, customCategories: [] },
        accounts: [freshAccount],
        transactions: [],
        budgets: [],
        chatMessages: [],
        alerts: [],
      }));
    }

    showToast('All data cleared', 'Your vault has been reset with a fresh Cash (0.00) account.', 'success');
  }, [user, profile.currency, localVault.profile.userId, showToast]);

  const payCreditBill = useCallback<VaultContextValue['payCreditBill']>(
    async (creditAccountId, fromAccountId, amount, note) => {
      const creditAcc = accounts.find((a) => a.id === creditAccountId);
      const fromAcc = accounts.find((a) => a.id === fromAccountId);
      const cleanAmt = Number(Math.abs(amount).toFixed(2));
      if (!creditAcc || !fromAcc || !Number.isFinite(cleanAmt) || cleanAmt <= 0) return;

      const now = new Date();
      const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      await addTransaction({
        accountId: fromAcc.id,
        toAccountId: creditAcc.id,
        paymentModeLabel: fromAcc.name,
        merchant: note?.trim() || `${creditAcc.name} Bill Payment`,
        amount: cleanAmt,
        type: 'transfer',
        category: 'Transfer',
        date: todayIso,
        time: formatCurrentTime12h(),
        tags: ['bill-payment'],
        recurring: false,
        source: 'manual',
        categorizedBy: 'manual',
      });
    },
    [accounts, addTransaction]
  );

  const recordEmiPayment = useCallback<VaultContextValue['recordEmiPayment']>(
    async (accountId, emiId, payFromAccountId) => {
      const creditAcc = accounts.find((a) => a.id === accountId);
      if (!creditAcc) return;
      const existingPlans = creditAcc.emiPlans || [];
      const targetPlan = existingPlans.find((p) => p.id === emiId);
      if (!targetPlan || targetPlan.paidMonths >= targetPlan.totalMonths) return;

      const nextPaid = Math.min(targetPlan.totalMonths, targetPlan.paidMonths + 1);
      const updatedPlans = sanitizeEmiPlans(
        existingPlans.map((p) => (p.id === emiId ? { ...p, paidMonths: nextPaid } : p))
      );

      const sourceAcc = payFromAccountId
        ? accounts.find((a) => a.id === payFromAccountId) || creditAcc
        : creditAcc;

      const uid = user ? user.uid : localVault.profile.userId;
      const txId = makeDocId('tx');
      const now = new Date();
      const nowIso = now.toISOString();
      const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const timeStr = formatCurrentTime12h();
      const emiAmount = Number(Math.abs(targetPlan.monthlyAmount).toFixed(2));
      const merchant = `EMI (${nextPaid}/${targetPlan.totalMonths}) · ${targetPlan.title}`.slice(0, 120);

      const txDoc: Transaction = {
        id: txId,
        userId: uid,
        accountId: sourceAcc.id,
        toAccountId: null,
        paymentModeLabel: sourceAcc.name,
        merchant,
        amount: emiAmount,
        type: 'expense',
        category: 'Bills and Utilities',
        date: todayIso,
        time: timeStr,
        month: todayIso.slice(0, 7),
        tags: ['emi'],
        recurring: true,
        source: 'manual',
        categorizedBy: 'manual',
      };

      if (user) {
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'users', user.uid, 'transactions', txId), {
            userId: user.uid,
            accountId: txDoc.accountId,
            paymentModeLabel: txDoc.paymentModeLabel,
            merchant: txDoc.merchant,
            amount: txDoc.amount,
            type: txDoc.type,
            category: txDoc.category,
            date: txDoc.date,
            time: txDoc.time,
            month: txDoc.month,
            tags: txDoc.tags,
            recurring: true,
            source: 'manual',
            categorizedBy: 'manual',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (sourceAcc.id === creditAcc.id) {
            batch.update(doc(db, 'users', user.uid, 'accounts', creditAcc.id), {
              emiPlans: updatedPlans,
              balance: Number((creditAcc.balance - emiAmount).toFixed(2)),
              lastSyncedAt: nowIso,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.update(doc(db, 'users', user.uid, 'accounts', creditAcc.id), {
              emiPlans: updatedPlans,
              updatedAt: serverTimestamp(),
            });
            batch.update(doc(db, 'users', user.uid, 'accounts', sourceAcc.id), {
              balance: Number((sourceAcc.balance - emiAmount).toFixed(2)),
              status: 'connected',
              lastSyncedAt: nowIso,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/accounts/${creditAcc.id}`);
        }
      } else {
        setLocalVault((prev) => ({
          ...prev,
          transactions: [txDoc, ...prev.transactions],
          accounts: prev.accounts.map((a) => {
            if (a.id === creditAcc.id && a.id === sourceAcc.id) {
              return {
                ...a,
                emiPlans: updatedPlans,
                balance: Number((a.balance - emiAmount).toFixed(2)),
                lastSyncedAt: nowIso,
              };
            }
            if (a.id === creditAcc.id) {
              return { ...a, emiPlans: updatedPlans };
            }
            if (a.id === sourceAcc.id) {
              return {
                ...a,
                balance: Number((a.balance - emiAmount).toFixed(2)),
                lastSyncedAt: nowIso,
              };
            }
            return a;
          }),
        }));
      }

      showToast(
        'EMI installment recorded',
        `${targetPlan.title} (${nextPaid}/${targetPlan.totalMonths}) · ${formatCurrency(emiAmount, profile.currency)}`,
        'success'
      );
    },
    [accounts, user, localVault.profile.userId, profile.currency, showToast]
  );

  const value = useMemo<VaultContextValue>(
    () => ({
      user,
      authReady,
      isCloudMode,
      isLoadingData,
      profile,
      accounts,
      transactions,
      budgets,
      customCategories,
      chatMessages,
      alerts,
      syncMeta,
      toast,
      dismissToast,
      showToast,
      signInGoogle,
      signOutCloud,
      updatePreferences,
      addCustomCategories,
      addAccount,
      updateAccountDetails,
      adjustAccountBalance,
      payCreditBill,
      recordEmiPayment,
      linkBankAccount,
      syncBankAccounts,
      removeBankAccount,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      importCsvTransactions,
      importPdfTransactions,
      updateCategoryBudget,
      appendChatMessage,
      clearChatHistory,
      markAlertRead,
      markAllAlertsRead,
      resetAllData,
    }),
    [
      user,
      authReady,
      isCloudMode,
      isLoadingData,
      profile,
      accounts,
      transactions,
      budgets,
      customCategories,
      chatMessages,
      alerts,
      syncMeta,
      toast,
      dismissToast,
      showToast,
      signInGoogle,
      signOutCloud,
      updatePreferences,
      addCustomCategories,
      addAccount,
      updateAccountDetails,
      adjustAccountBalance,
      payCreditBill,
      recordEmiPayment,
      linkBankAccount,
      syncBankAccounts,
      removeBankAccount,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      importCsvTransactions,
      importPdfTransactions,
      updateCategoryBudget,
      appendChatMessage,
      clearChatHistory,
      markAlertRead,
      markAllAlertsRead,
      resetAllData,
    ]
  );

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
};

export function useVault() {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error('useVault must be used within VaultProvider');
  return ctx;
}
