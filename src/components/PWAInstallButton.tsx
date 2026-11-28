import React, { useState } from 'react';
import { CloudOff, Download, RefreshCw, Share, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { useVault } from '../context/VaultContext';

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'full' }> = ({ variant = 'compact' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleTrigger = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleTrigger}
        className={
          variant === 'full'
            ? 'w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#E5E7EB] dark:border-[#23272B] bg-white dark:bg-[#181B1E] px-4 py-2.5 text-sm font-medium text-[#111315] dark:text-[#F4F5F6] hover:border-emerald-500/60 transition-colors whitespace-nowrap cursor-pointer'
            : 'inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#23272B] bg-white dark:bg-[#181B1E] px-3 py-2 text-xs font-medium text-[#111315] dark:text-[#F4F5F6] hover:border-emerald-500/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
        }
      >
        <Download className="w-3.5 h-3.5 text-emerald-500" />
        {isIOS ? 'Install on iOS' : 'Install App'}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install Strata PWA"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E5E7EB] dark:border-[#23272B] bg-white dark:bg-[#111315] p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#111315] dark:text-[#F4F5F6]">
                Install Strata App
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#5C636E] dark:text-[#8E959E] hover:bg-[#F4F5F6] dark:hover:bg-[#181B1E] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-2 text-sm text-[#5C636E] dark:text-[#8E959E] leading-relaxed">
              Install Strata to your home screen for standalone full-screen launch and offline ledger caching.
            </p>
            <ol className="mt-4 space-y-2.5 text-sm text-[#111315] dark:text-[#F4F5F6]">
              {isIOS ? (
                <>
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-emerald-500 mt-0.5">01</span>
                    <span>
                      Tap the <Share className="inline w-3.5 h-3.5 mx-0.5" /> <strong>Share</strong> button in Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-emerald-500 mt-0.5">02</span>
                    <span>
                      Scroll down and select <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                </>
              ) : (
                <>
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-emerald-500 mt-0.5">01</span>
                    <span>Open your browser menu or address bar install icon.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-emerald-500 mt-0.5">02</span>
                    <span>Select <strong>Install Strata</strong> or <strong>Add to Home Screen</strong>.</span>
                  </li>
                </>
              )}
            </ol>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-[#111315] dark:bg-[#F4F5F6] text-white dark:text-[#090A0B] text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { syncMeta, isCloudMode } = useVault();

  if (isOnline && !(isCloudMode && syncMeta.hasPendingWrites)) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-20 lg:bottom-5 left-4 z-40 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-[#111315]/95 px-3.5 py-2 text-xs font-medium text-amber-300 backdrop-blur-md shadow-lg"
    >
      {!isOnline ? (
        <>
          <CloudOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline Mode · Cached ledger active, syncs automatically when reconnected</span>
        </>
      ) : (
        <>
          <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
          <span>Synchronizing pending offline changes to cloud...</span>
        </>
      )}
    </div>
  );
};
