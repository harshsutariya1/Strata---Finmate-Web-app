import React from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  Banknote,
  Bath,
  Briefcase,
  Building2,
  CreditCard,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Layers,
  MoreHorizontal,
  Percent,
  Receipt,
  RefreshCw,
  Route,
  Scale,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  Utensils,
  Wallet,
} from 'lucide-react';
import { ALL_CATEGORIES, AccountType, getCategoryColor } from '../types/finance';

export const CategoryIcon: React.FC<{
  category: string;
  size?: number;
  className?: string;
  colored?: boolean;
}> = ({ category, size = 20, className = '', colored = true }) => {
  const meta = ALL_CATEGORIES.find((c) => c.name === category);
  const color = colored ? getCategoryColor(category) : undefined;
  const props = {
    size,
    className,
    style: color ? { color } : undefined,
  };

  if (category === 'Transfer') return <ArrowLeftRight {...props} />;
  if (category === 'Balance Adjustment') return <Scale {...props} />;

  switch (meta?.iconKey) {
    case 'food':
      return <Utensils {...props} />;
    case 'shopping':
      return <ShoppingCart {...props} />;
    case 'travel':
      return <Route {...props} />;
    case 'entertainment':
      return <Gamepad2 {...props} />;
    case 'medical':
      return <HeartPulse {...props} />;
    case 'personal':
      return <Bath {...props} />;
    case 'education':
      return <GraduationCap {...props} />;
    case 'bills':
      return <Receipt {...props} />;
    case 'investments':
      return <TrendingUp {...props} />;
    case 'rent':
      return <Home {...props} />;
    case 'taxes':
      return <Percent {...props} />;
    case 'insurance':
      return <ShieldCheck {...props} />;
    case 'gifts':
      return <Gift {...props} />;
    case 'salary':
      return <Briefcase {...props} />;
    case 'freelance':
      return <Sparkles {...props} />;
    case 'cashback':
      return <ArrowDownLeft {...props} />;
    case 'refund':
      return <RefreshCw {...props} />;
    default:
      return <MoreHorizontal {...props} />;
  }
};

export const AccountTypeIcon: React.FC<{
  type: AccountType;
  size?: number;
  className?: string;
}> = ({ type, size = 18, className = '' }) => {
  switch (type) {
    case 'cash':
      return <Banknote size={size} className={`text-emerald-400 ${className}`} />;
    case 'bank':
      return <Building2 size={size} className={`text-sky-400 ${className}`} />;
    case 'wallet':
      return <Wallet size={size} className={`text-amber-400 ${className}`} />;
    case 'credit':
      return <CreditCard size={size} className={`text-purple-400 ${className}`} />;
    case 'credit_line':
      return <Layers size={size} className={`text-rose-400 ${className}`} />;
  }
};
