/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Home,
  LayoutGrid,
  Loader2,
  Plus,
  Wallet,
  X,
} from 'lucide-react';
import { BankAccount, MainTab, Transaction } from './types/finance';
import { VaultProvider, useVault } from './context/VaultContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/PWAInstallButton';
import { HomeView } from './components/HomeView';
import { AllTransactionsView } from './components/AllTransactionsView';
import { AnalysisView } from './components/AnalysisView';
import { AccountsView } from './components/AccountsView';
import { AccountDetailView } from './components/AccountDetailView';
import { MoreView } from './components/MoreView';
import { AddTransactionView } from './components/AddTransactionView';
import { TransactionDetailView } from './components/TransactionDetailView';

const AppShell: React.FC = () => {
  const { accounts, transactions, isLoadingData, toast, dismissToast, alerts } = useVault();

  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [moreSection, setMoreSection] = useState<'settings' | 'analyst'>('settings');
  const [selectedAccount, setSelectedAccount] = useState<BankAccount | null>(null);
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [showAllTransactionsPage, setShowAllTransactionsPage] = useState(false);

  // Add / Edit Transaction Overlay state
  const [txOverlay, setTxOverlay] = useState<{
    open: boolean;
    editTx?: Transaction | null;
    defaultAccountId?: string;
    initialPrompt?: string;
  }>({ open: false });

  const unreadAlerts = alerts.filter((a) => !a.read).length;
  const liveSelectedTransaction = selectedTransaction
    ? transactions.find((t) => t.id === selectedTransaction.id) || null
    : null;

  const openAddTransaction = (opts?: {
    editTx?: Transaction | null;
    defaultAccountId?: string;
    initialPrompt?: string;
  }) => {
    setTxOverlay({
      open: true,
      editTx: opts?.editTx ?? null,
      defaultAccountId: opts?.defaultAccountId,
      initialPrompt: opts?.initialPrompt,
    });
  };

  const handleTabChange = (tab: MainTab) => {
    setActiveTab(tab);
    setShowAllTransactionsPage(false);
    setSelectedTransaction(null);
    if (tab !== 'accounts') setSelectedAccount(null);
  };

  const handleOpenAccountFromDetail = (accountId: string) => {
    const acc = accounts.find((a) => a.id === accountId);
    if (!acc) return;
    setSelectedTransaction(null);
    setShowAllTransactionsPage(false);
    setSelectedAccount(acc);
    setActiveTab('accounts');
  };

  const navItems: Array<{ id: MainTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'analysis', label: 'Analysis', icon: BarChart3 },
    { id: 'accounts', label: 'Accounts', icon: Wallet },
    { id: 'more', label: 'More', icon: LayoutGrid },
  ];

  return (
    <div className="min-h-screen bg-[#F6F7FA] dark:bg-[#0E1014] text-[#111318] dark:text-[#F4F5F8] transition-colors">
      {/* Desktop Left Sidebar (lg+) */}
      <aside className="hidden lg:flex lg:fixed lg:inset-y-0 lg:left-0 lg:w-64 lg:flex-col border-r border-[#E2E5EC] dark:border-[#20242E] bg-white dark:bg-[#13161C] px-4 py-6 z-20 no-print">
        <div className="flex items-center gap-3 px-2 mb-7">
          <div className="w-9 h-9 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] flex items-center justify-center font-bold text-base">
            S
          </div>
          <div>
            <p className="text-base font-bold tracking-tight leading-none">Strata</p>
            <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4] mt-0.5">
              Personal Finance
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openAddTransaction()}
          className="mb-6 w-full min-h-[46px] rounded-full bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity shadow-md cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          Add transaction
        </button>

        <nav className="flex-1 space-y-1.5" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabChange(item.id)}
                className={`w-full min-h-[46px] px-4 rounded-2xl flex items-center justify-between text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#EEF0F5] dark:bg-[#222630] text-[#111318] dark:text-white'
                    : 'text-[#646B78] dark:text-[#8C93A4] hover:bg-[#F6F7FA] dark:hover:bg-[#1A1E26] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4.5 h-4.5" />
                  {item.label}
                </span>
                {item.id === 'more' && unreadAlerts > 0 && (
                  <span className="w-2 h-2 rounded-full bg-[#38BDF8]" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-[#E2E5EC] dark:border-[#20242E] px-2">
          <OfflineIndicator />
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="lg:pl-64 min-h-screen">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-4">
          <div className="lg:hidden mb-2 no-print">
            <OfflineIndicator />
          </div>

          {isLoadingData ? (
            <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-[#646B78] dark:text-[#8C93A4]">
              <Loader2 className="w-6 h-6 animate-spin text-[#38BDF8]" />
              <p className="text-sm font-medium">Loading your vault...</p>
            </div>
          ) : liveSelectedTransaction ? (
            <TransactionDetailView
              transaction={liveSelectedTransaction}
              onBack={() => setSelectedTransaction(null)}
              onEdit={(tx) => openAddTransaction({ editTx: tx })}
              onOpenAccount={handleOpenAccountFromDetail}
            />
          ) : activeTab === 'home' ? (
            showAllTransactionsPage ? (
              <AllTransactionsView
                onBack={() => setShowAllTransactionsPage(false)}
                onAddTransaction={() => openAddTransaction()}
                onSelectTransaction={(tx) => setSelectedTransaction(tx)}
              />
            ) : (
              <HomeView
                onQuickAiPrompt={(sentence) => openAddTransaction({ initialPrompt: sentence })}
                onEditTransaction={(tx) => setSelectedTransaction(tx)}
                onOpenAiAnalyst={() => {
                  setMoreSection('analyst');
                  setActiveTab('more');
                }}
                onOpenAccounts={() => handleTabChange('accounts')}
                onViewAllTransactions={() => setShowAllTransactionsPage(true)}
              />
            )
          ) : activeTab === 'analysis' ? (
            <AnalysisView onSelectTransaction={(tx) => setSelectedTransaction(tx)} />
          ) : activeTab === 'accounts' ? (
            selectedAccount ? (
              <AccountDetailView
                account={selectedAccount}
                onBack={() => setSelectedAccount(null)}
                onAddTransactionForAccount={(accId) =>
                  openAddTransaction({ defaultAccountId: accId })
                }
                onEditTransaction={(tx) => setSelectedTransaction(tx)}
              />
            ) : (
              <AccountsView onSelectAccount={(acc) => setSelectedAccount(acc)} />
            )
          ) : (
            <MoreView key={moreSection} initialSection={moreSection} />
          )}
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar with Centered Elevated White '+' FAB (Matching Screenshots 5, 6, 8) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#14171E]/95 backdrop-blur-lg border-t border-[#E2E5EC] dark:border-[#222630] pb-safe no-print"
      >
        <div className="max-w-md mx-auto grid grid-cols-5 items-center h-16 px-2 relative">
          {/* Home */}
          <button
            type="button"
            onClick={() => handleTabChange('home')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors cursor-pointer ${
              activeTab === 'home'
                ? 'text-[#111318] dark:text-white'
                : 'text-[#8C93A4]'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[11px] font-medium">Home</span>
          </button>

          {/* Analysis */}
          <button
            type="button"
            onClick={() => handleTabChange('analysis')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors cursor-pointer ${
              activeTab === 'analysis'
                ? 'text-[#111318] dark:text-white'
                : 'text-[#8C93A4]'
            }`}
          >
            <BarChart3 className="w-5 h-5" />
            <span className="text-[11px] font-medium">Analysis</span>
          </button>

          {/* Center Elevated Circular White '+' FAB */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => openAddTransaction()}
              aria-label="Add transaction"
              className="-mt-6 w-14 h-14 rounded-full bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] shadow-xl ring-4 ring-[#F6F7FA] dark:ring-[#0E1014] flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer"
            >
              <Plus className="w-7 h-7 stroke-[2.5]" />
            </button>
          </div>

          {/* Accounts */}
          <button
            type="button"
            onClick={() => handleTabChange('accounts')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors cursor-pointer ${
              activeTab === 'accounts'
                ? 'text-[#111318] dark:text-white'
                : 'text-[#8C93A4]'
            }`}
          >
            <Wallet className="w-5 h-5" />
            <span className="text-[11px] font-medium">Accounts</span>
          </button>

          {/* More */}
          <button
            type="button"
            onClick={() => {
              setMoreSection('settings');
              handleTabChange('more');
            }}
            className={`relative flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors cursor-pointer ${
              activeTab === 'more'
                ? 'text-[#111318] dark:text-white'
                : 'text-[#8C93A4]'
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
            <span className="text-[11px] font-medium">More</span>
            {unreadAlerts > 0 && (
              <span className="absolute top-1.5 right-5 w-2 h-2 rounded-full bg-[#38BDF8]" />
            )}
          </button>
        </div>
      </nav>

      {/* Full-Screen Add / Edit Transaction Overlay */}
      {txOverlay.open && (
        <AddTransactionView
          editTransaction={txOverlay.editTx}
          defaultAccountId={txOverlay.defaultAccountId}
          initialPrompt={txOverlay.initialPrompt}
          onClose={() => setTxOverlay({ open: false })}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-50 rounded-2xl border border-[#E2E5EC] dark:border-[#2A303D] bg-white/95 dark:bg-[#1A1E27]/95 backdrop-blur-md px-4 py-3.5 shadow-2xl flex items-start gap-3 no-print"
        >
          <CheckCircle2
            className={`w-5 h-5 shrink-0 mt-0.5 ${
              toast.tone === 'danger'
                ? 'text-[#F06A6A]'
                : toast.tone === 'warning'
                  ? 'text-amber-400'
                  : 'text-[#4ADE80]'
            }`}
          />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-[#111318] dark:text-[#F4F5F8]">
              {toast.title}
            </p>
            {toast.description && (
              <p className="text-xs text-[#646B78] dark:text-[#9CA3B5] mt-0.5 leading-snug">
                {toast.description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="text-[#8C93A4] hover:text-[#111318] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <VaultProvider>
        <AppShell />
      </VaultProvider>
    </ErrorBoundary>
  );
}
