import React, { useState } from 'react';
import { SlidersHorizontal, Sparkles, Upload } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { AnalystView } from './AnalystView';
import { VaultView } from './VaultView';
import { BankSyncModal } from './BankSyncModal';

interface MoreViewProps {
  initialSection?: 'settings' | 'analyst';
}

export const MoreView: React.FC<MoreViewProps> = ({ initialSection = 'settings' }) => {
  const { alerts } = useVault();
  const [section, setSection] = useState<'settings' | 'analyst'>(initialSection);
  const [showImportModal, setShowImportModal] = useState(false);

  const unreadAlerts = alerts.filter((a) => !a.read).length;

  const currentMonth = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  })();

  return (
    <div className="space-y-6 pb-24">
      <header className="flex items-center justify-between gap-3 pt-1">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8]">
            More
          </h1>
          <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5">
            Preferences, statement imports, and AI insights
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowImportModal(true)}
          aria-label="Import PDF or CSV statement"
          className="min-h-[42px] px-4 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
        >
          <Upload className="w-4 h-4" />
          Import Statement
        </button>
      </header>

      {/* Clean Segmented Section Switcher */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#EEF0F5] dark:bg-[#171A21] border border-[#E2E5EC] dark:border-[#262A35]">
        <button
          type="button"
          onClick={() => setSection('settings')}
          className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
            section === 'settings'
              ? 'bg-white dark:bg-[#222630] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
              : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          Settings
          {unreadAlerts > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-[#0284C7] dark:text-[#38BDF8]">
              ({unreadAlerts})
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSection('analyst')}
          className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
            section === 'analyst'
              ? 'bg-white dark:bg-[#222630] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
              : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
          }`}
        >
          <Sparkles className="w-4 h-4 text-[#A78BFA]" />
          AI Analyst
        </button>
      </div>

      {section === 'analyst' ? (
        <AnalystView activeMonth={currentMonth} />
      ) : (
        <VaultView />
      )}

      {showImportModal && (
        <BankSyncModal
          initialMode="pdf"
          onClose={() => setShowImportModal(false)}
        />
      )}
    </div>
  );
};
