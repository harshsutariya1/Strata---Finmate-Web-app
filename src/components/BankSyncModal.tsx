import React, { useState } from 'react';
import { FileSpreadsheet, FileText, X } from 'lucide-react';
import { StatementImportPanel } from './StatementImportPanel';

interface BankSyncModalProps {
  initialMode?: 'pdf' | 'csv';
  onClose: () => void;
}

export const BankSyncModal: React.FC<BankSyncModalProps> = ({
  initialMode = 'pdf',
  onClose,
}) => {
  const [mode, setMode] = useState<'pdf' | 'csv'>(initialMode);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import PDF or CSV Statement"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] bg-white dark:bg-[#171A21] p-5 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8]">
              Import Statement
            </h2>
            <p className="text-xs text-[#646B78] dark:text-[#8C93A4] mt-0.5 leading-relaxed">
              Upload Paytm multi-bank or individual bank statements for automatic AI matching and categorization.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] rounded-full bg-[#EEF0F5] dark:bg-[#222630] flex items-center justify-center text-[#646B78] dark:text-[#9CA3B5] hover:text-[#111318] dark:hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Format Switcher: PDF | CSV */}
        <div className="mt-4 grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#EEF0F5] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35]">
          <button
            type="button"
            onClick={() => setMode('pdf')}
            className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
              mode === 'pdf'
                ? 'bg-white dark:bg-[#222630] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
                : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
            }`}
          >
            <FileText className="w-4 h-4 text-[#38BDF8]" />
            PDF Statement
          </button>
          <button
            type="button"
            onClick={() => setMode('csv')}
            className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
              mode === 'csv'
                ? 'bg-white dark:bg-[#222630] text-[#111318] dark:text-[#F4F5F8] shadow-xs'
                : 'text-[#646B78] dark:text-[#8C93A4] hover:text-[#111318] dark:hover:text-[#F4F5F8]'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 text-[#4ADE80]" />
            CSV Statement
          </button>
        </div>

        <StatementImportPanel key={mode} mode={mode} onClose={onClose} />
      </div>
    </div>
  );
};
