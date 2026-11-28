import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  Cloud,
  HardDrive,
  Loader2,
  LogIn,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  CURRENCIES,
  CURRENCY_SYMBOLS,
  CurrencyCode,
  formatCurrency,
} from '../types/finance';
import { useVault } from '../context/VaultContext';
import {
  dispatchSystemNotification,
  getNotificationPermission,
  requestNotificationPermission,
} from '../lib/notifications';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export const VaultView: React.FC = () => {
  const {
    user,
    isCloudMode,
    profile,
    alerts,
    syncMeta,
    signInGoogle,
    signOutCloud,
    updatePreferences,
    markAlertRead,
    markAllAlertsRead,
    resetAllData,
    showToast,
  } = useVault();

  const isOnline = useOnlineStatus();
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );

  // Preference drafts
  const [alertThresholdDraft, setAlertThresholdDraft] = useState(String(profile.alertThreshold));
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  useEffect(() => {
    setAlertThresholdDraft(String(profile.alertThreshold));
  }, [profile.alertThreshold]);

  const hasAlertChanges = String(profile.alertThreshold) !== alertThresholdDraft;

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('prefs');
    try {
      await updatePreferences({
        alertThreshold: Math.max(0, Number(alertThresholdDraft) || 0),
      });
      showToast('Preferences saved', 'Spend alert threshold updated.', 'success');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTogglePush = async () => {
    if (profile.pushEnabled) {
      await updatePreferences({ pushEnabled: false });
      showToast('Push alerts muted', 'Alerts remain visible in your feed.', 'neutral');
      return;
    }
    const perm = await requestNotificationPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      await updatePreferences({ pushEnabled: true });
      void dispatchSystemNotification(
        'Strata Alerts Active',
        `You will receive alerts for expenses above ${formatCurrency(profile.alertThreshold, profile.currency)}.`
      );
      showToast('Push notifications enabled', 'Real-time transaction alerts are active.', 'success');
    } else {
      showToast(
        'Permission not granted',
        'Enable notifications in your browser settings to receive OS alerts.',
        'warning'
      );
    }
  };

  const handleConfirmResetAll = async () => {
    setBusyAction('reset');
    try {
      await resetAllData();
      setShowResetConfirm(false);
    } finally {
      setBusyAction(null);
    }
  };

  const unreadCount = alerts.filter((a) => !a.read).length;
  const currencySymbol = CURRENCY_SYMBOLS[profile.currency] || '₹';
  const displayName = isCloudMode ? user?.displayName || profile.displayName || 'Synced Account' : 'Local Device Vault';
  const avatarLetter = displayName.trim().charAt(0).toUpperCase() || 'S';

  return (
    <div className="space-y-5">
      {/* Account & Cloud Sync Card */}
      <section className="rounded-[24px] border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#EEF0F5] dark:bg-[#222630] border border-[#E2E5EC] dark:border-[#2C313E] flex items-center justify-center text-base font-bold text-[#111318] dark:text-[#F4F5F8] shrink-0">
              {isCloudMode ? avatarLetter : <HardDrive className="w-5 h-5 text-[#646B78] dark:text-[#8C93A4]" />}
            </div>

            <div className="min-w-0">
              <p className="text-base font-bold text-[#111318] dark:text-[#F4F5F8] truncate">
                {displayName}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#646B78] dark:text-[#8C93A4]">
                {isCloudMode ? (
                  <>
                    <span className="truncate">{user?.email}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#0284C7] dark:text-[#38BDF8] font-medium">
                      <Cloud className="w-3.5 h-3.5" />
                      {isOnline
                        ? syncMeta.hasPendingWrites
                          ? 'Syncing changes'
                          : 'Cloud synced'
                        : 'Offline cache'}
                    </span>
                  </>
                ) : (
                  <span>Sign in with Google to sync across devices</span>
                )}
              </div>
            </div>
          </div>

          {isCloudMode ? (
            <button
              type="button"
              onClick={() => void signOutCloud()}
              className="min-h-[44px] px-4 rounded-xl border border-[#E2E5EC] dark:border-[#2D3340] bg-[#F6F7FA] dark:bg-[#1E222B] text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] hover:border-red-500/60 hover:text-red-500 inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInGoogle()}
              className="min-h-[44px] px-5 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in with Google
            </button>
          )}
        </div>

        <div className="mt-4 pt-3.5 border-t border-[#E2E5EC]/80 dark:border-[#242834] flex items-center gap-2 text-xs text-[#646B78] dark:text-[#8C93A4]">
          <ShieldCheck className="w-4 h-4 text-[#4ADE80] shrink-0" />
          <span>AES-256-GCM field encryption protects private notes and account metadata.</span>
        </div>
      </section>

      {/* Main 2-Column Settings Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Appearance, Currency & Alert Controls */}
        <section className="rounded-[24px] border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-[#111318] dark:text-[#F4F5F8]">
              Preferences & Alerts
            </h2>
            <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5">
              Display theme, currency, and large-expense notifications
            </p>

            <form onSubmit={handleSavePreferences} className="mt-5 space-y-5">
              {/* Theme & Currency */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <span className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5">
                    Theme
                  </span>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF0F5] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35]">
                    <button
                      type="button"
                      onClick={() => void updatePreferences({ theme: 'dark' })}
                      className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        profile.theme === 'dark'
                          ? 'bg-[#222630] text-white shadow-xs'
                          : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-white'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      Dark
                    </button>
                    <button
                      type="button"
                      onClick={() => void updatePreferences({ theme: 'light' })}
                      className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        profile.theme === 'light'
                          ? 'bg-white text-[#111318] shadow-xs'
                          : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-white'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      Light
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="pref-currency"
                    className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                  >
                    Currency
                  </label>
                  <select
                    id="pref-currency"
                    value={profile.currency}
                    onChange={(e) =>
                      void updatePreferences({ currency: e.target.value as CurrencyCode })
                    }
                    className="w-full min-h-[48px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] px-3.5 text-sm font-mono font-medium text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8] transition-colors"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c} ({CURRENCY_SYMBOLS[c]})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Large Expense Threshold Input */}
              <div className="pt-4 border-t border-[#E2E5EC]/80 dark:border-[#242834] space-y-3.5">
                <div>
                  <label
                    htmlFor="pref-threshold"
                    className="block text-xs font-medium text-[#646B78] dark:text-[#8C93A4] mb-1.5"
                  >
                    Large Expense Alert Threshold
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3 text-xs font-mono text-[#646B78] dark:text-[#8C93A4] pointer-events-none">
                      {currencySymbol}
                    </span>
                    <input
                      id="pref-threshold"
                      type="number"
                      min="0"
                      step="10"
                      value={alertThresholdDraft}
                      onChange={(e) => setAlertThresholdDraft(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[#E2E5EC] dark:border-[#262A35] bg-[#F6F7FA] dark:bg-[#0E1014] pl-7 pr-3 text-sm font-mono tabular-nums text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8] transition-colors"
                    />
                  </div>
                </div>

                {/* Push Alerts Switch Row */}
                <div className="pt-2 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Bell className="w-4 h-4 text-[#38BDF8] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111318] dark:text-[#F4F5F8]">
                        Push Notifications
                      </p>
                      <p className="text-[11px] text-[#646B78] dark:text-[#8C93A4] truncate">
                        {notifPerm === 'denied'
                          ? 'Blocked in browser settings'
                          : 'Notify when an expense crosses your threshold'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(profile.pushEnabled)}
                    aria-label="Toggle push notifications"
                    onClick={() => void handleTogglePush()}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 cursor-pointer ${
                      profile.pushEnabled
                        ? 'bg-[#38BDF8]'
                        : 'bg-[#D1D5DB] dark:bg-[#262A35]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        profile.pushEnabled ? 'translate-x-5.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={busyAction === 'prefs' || !hasAlertChanges}
                  className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-semibold hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer"
                >
                  {busyAction === 'prefs' ? 'Saving...' : 'Save Alert Rules'}
                </button>
              </div>
            </form>
          </div>
        </section>

        {/* Transaction Alerts Feed */}
        <section className="rounded-[24px] border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] p-5 sm:p-6 flex flex-col">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-[#111318] dark:text-[#F4F5F8]">
                Alerts
              </h2>
              <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5">
                {unreadCount === 0
                  ? 'All caught up'
                  : `${unreadCount} unread ${unreadCount === 1 ? 'alert' : 'alerts'}`}
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllAlertsRead()}
                className="min-h-[36px] px-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:underline whitespace-nowrap cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="flex-1 max-h-72 overflow-y-auto divide-y divide-[#E2E5EC]/80 dark:divide-[#242834]">
            {alerts.length === 0 ? (
              <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-center px-4">
                <Bell className="w-6 h-6 text-[#8C93A4]/60 mb-2" />
                <p className="text-sm font-medium text-[#111318] dark:text-[#F4F5F8]">
                  No alerts yet
                </p>
                <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-1 max-w-xs">
                  Large expense alerts appear automatically as you record transactions.
                </p>
              </div>
            ) : (
              alerts.map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => void markAlertRead(alert.id)}
                  className={`w-full py-3.5 text-left transition-opacity cursor-pointer ${
                    alert.read ? 'opacity-55 hover:opacity-80' : 'opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#111318] dark:text-[#F4F5F8] truncate">
                      {alert.title}
                    </span>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        alert.severity === 'alert'
                          ? 'text-[#F06A6A]'
                          : alert.severity === 'warning'
                            ? 'text-amber-500'
                            : 'text-[#4ADE80]'
                      }`}
                    >
                      {alert.severity === 'alert'
                        ? 'Alert'
                        : alert.severity === 'warning'
                          ? 'Warning'
                          : 'Notice'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#646B78] dark:text-[#8C93A4] leading-relaxed">
                    {alert.message}
                  </p>
                </button>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Start Fresh / Remove All Data */}
      <section className="rounded-[24px] border border-red-500/25 bg-white dark:bg-[#171A21] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-red-500/10 text-red-500 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#111318] dark:text-[#F4F5F8]">
                Start Fresh
              </h2>
              <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5 leading-relaxed">
                Permanently erase all transactions, payment accounts, AI chats, and alerts to start over from zero.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowResetConfirm(true)}
            className="min-h-[44px] px-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 hover:bg-red-500 hover:text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove All Data
          </button>
        </div>
      </section>

      {/* Confirmation Dialog */}
      {showResetConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm remove all data"
          onClick={() => busyAction !== 'reset' && setShowResetConfirm(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-500/15 text-red-500 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#111318] dark:text-[#F4F5F8]">
                  Remove all your data?
                </h3>
                <p className="text-xs text-[#646B78] dark:text-[#8C93A4]">
                  This action cannot be undone.
                </p>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-[#646B78] dark:text-[#A4ACB9] leading-relaxed">
              Every transaction, bank account, wallet, credit card, custom category, AI analyst message, and alert in your{' '}
              {isCloudMode ? 'cloud-synced vault' : 'local vault'} will be permanently deleted, leaving a single fresh{' '}
              <strong className="text-[#111318] dark:text-white">
                Cash ({formatCurrency(0, profile.currency)})
              </strong>{' '}
              account ready to start over.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={busyAction === 'reset'}
                onClick={() => setShowResetConfirm(false)}
                className="min-h-[44px] px-4 rounded-xl text-xs font-semibold text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction === 'reset'}
                onClick={() => void handleConfirmResetAll()}
                className="min-h-[44px] px-5 rounded-xl bg-red-500 text-white text-xs font-bold inline-flex items-center gap-2 hover:bg-red-600 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {busyAction === 'reset' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {busyAction === 'reset' ? 'Erasing...' : 'Yes, Erase Everything'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
