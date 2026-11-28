import React, { useMemo, useState } from 'react';
import { Check, LayoutGrid, List, Pencil, Plus, X } from 'lucide-react';
import {
  CategoryMeta,
  EXPENSE_CATEGORY_LIST,
  INCOME_CATEGORY_LIST,
  getCategoryColor,
} from '../types/finance';
import { useVault } from '../context/VaultContext';
import { CategoryIcon } from './CategoryIcon';

interface SelectCategorySheetProps {
  kind: 'expense' | 'income';
  selectedCategory: string;
  onSelect: (category: string) => void;
  onClose: () => void;
}

export const SelectCategorySheet: React.FC<SelectCategorySheetProps> = ({
  kind,
  selectedCategory,
  onSelect,
  onClose,
}) => {
  const { customCategories, addCustomCategories } = useVault();
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [customName, setCustomName] = useState('');

  const fullList = useMemo<CategoryMeta[]>(() => {
    const baseList = kind === 'income' ? INCOME_CATEGORY_LIST : EXPENSE_CATEGORY_LIST;
    const baseLower = new Set(baseList.map((b) => b.name.toLowerCase()));
    const customMetas: CategoryMeta[] = customCategories
      .filter((name) => !baseLower.has(name.toLowerCase()))
      .map((name) => ({
        name,
        color: getCategoryColor(name),
        iconKey: 'others',
        kind,
      }));
    return [...baseList, ...customMetas];
  }, [kind, customCategories]);

  const handleAddCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim().slice(0, 40);
    if (!trimmed) return;
    await addCustomCategories([trimmed]);
    onSelect(trimmed);
    setCustomName('');
    setShowAddCustom(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Select Category"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[86vh] flex flex-col rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#171A21] border-t sm:border border-[#E2E5EC] dark:border-[#262A35] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-4 flex items-center justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight text-[#111318] dark:text-[#F4F5F8]">
            Select Category
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode((v) => (v === 'grid' ? 'list' : 'grid'))}
              aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
              className="w-10 h-10 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:opacity-85 transition-opacity cursor-pointer"
            >
              {viewMode === 'grid' ? <List className="w-4 h-4" /> : <LayoutGrid className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowAddCustom((s) => !s)}
              aria-label="Add custom category"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                showAddCustom
                  ? 'bg-[#38BDF8] text-[#0E1014]'
                  : 'bg-[#EEF0F5] dark:bg-[#242934] text-[#111318] dark:text-[#F4F5F8]'
              }`}
            >
              <Pencil className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close category sheet"
              className="w-10 h-10 rounded-full bg-[#EEF0F5] dark:bg-[#242934] flex items-center justify-center text-[#111318] dark:text-[#F4F5F8] hover:opacity-85 transition-opacity cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Optional Custom Category Form */}
        {showAddCustom && (
          <form onSubmit={handleAddCustom} className="px-5 pb-4 flex items-center gap-2">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={`New ${kind} category name...`}
              maxLength={32}
              autoFocus
              className="flex-1 min-h-[42px] rounded-xl bg-[#F6F7FA] dark:bg-[#0E1014] border border-[#E2E5EC] dark:border-[#262A35] px-3.5 text-sm text-[#111318] dark:text-[#F4F5F8] focus:outline-none focus:border-[#38BDF8]"
            />
            <button
              type="submit"
              disabled={!customName.trim()}
              className="min-h-[42px] px-4 rounded-xl bg-[#111318] dark:bg-white text-white dark:text-[#0E1014] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>
        )}

        {/* Categories Grid / List */}
        <div className="flex-1 overflow-y-auto px-4 pb-7">
          {viewMode === 'grid' ? (
            <div className="grid grid-cols-4 gap-x-2 gap-y-5">
              {fullList.map((cat) => {
                const active = cat.name === selectedCategory;
                return (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() => {
                      onSelect(cat.name);
                      onClose();
                    }}
                    className="flex flex-col items-center gap-2 group cursor-pointer focus:outline-none"
                  >
                    <span
                      className={`w-13 h-13 rounded-full flex items-center justify-center transition-transform group-hover:scale-105 ${
                        active
                          ? 'shadow-md'
                          : 'bg-[#F1F3F8] dark:bg-[#222630]'
                      }`}
                      style={active ? { backgroundColor: cat.color } : undefined}
                    >
                      <CategoryIcon
                        category={cat.name}
                        size={22}
                        colored={!active}
                        className={active ? 'text-[#0E1014]' : ''}
                      />
                    </span>
                    <span
                      className={`text-[11px] leading-tight text-center px-0.5 line-clamp-2 ${
                        active
                          ? 'font-semibold text-[#111318] dark:text-white'
                          : 'font-medium text-[#646B78] dark:text-[#A0A8B8]'
                      }`}
                    >
                      {cat.name}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="divide-y divide-[#E2E5EC] dark:divide-[#262A35]">
              {fullList.map((cat) => {
                const active = cat.name === selectedCategory;
                return (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() => {
                      onSelect(cat.name);
                      onClose();
                    }}
                    className="w-full min-h-[54px] px-2 flex items-center justify-between gap-3 hover:bg-[#F6F7FA] dark:hover:bg-[#1E222B] rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="w-10 h-10 rounded-full flex items-center justify-center"
                        style={
                          active
                            ? { backgroundColor: cat.color }
                            : { backgroundColor: `${cat.color}20` }
                        }
                      >
                        <CategoryIcon
                          category={cat.name}
                          size={18}
                          colored={!active}
                          className={active ? 'text-[#0E1014]' : ''}
                        />
                      </span>
                      <span className="text-sm font-medium text-[#111318] dark:text-[#F4F5F8]">
                        {cat.name}
                      </span>
                    </div>
                    {active && <Check className="w-4 h-4 text-[#38BDF8]" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
