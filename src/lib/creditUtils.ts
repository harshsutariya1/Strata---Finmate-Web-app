import { BankAccount, EmiPlan, isCreditAccount } from '../types/finance';

export function formatOrdinalDay(day: number): string {
  const n = Math.min(31, Math.max(1, Math.round(day)));
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function clampedDate(year: number, monthIndex: number, dayOfMonth: number): Date {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(lastDay, Math.max(1, Math.round(dayOfMonth))));
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  return next;
}

function diffCalendarDays(from: Date, to: Date): number {
  const utcA = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const utcB = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

/**
 * Positive number representing how much credit is currently used / owed.
 * Credit accounts store outstanding dues as a negative balance (e.g., -4250 => 4250 used).
 */
export function getCreditUsed(account: BankAccount): number {
  if (!isCreditAccount(account.type)) return 0;
  return account.balance < 0 ? Number(Math.abs(account.balance).toFixed(2)) : 0;
}

export function getCreditSurplus(account: BankAccount): number {
  if (!isCreditAccount(account.type)) return 0;
  return account.balance > 0 ? Number(account.balance.toFixed(2)) : 0;
}

export function getAvailableCredit(account: BankAccount): number | null {
  if (!isCreditAccount(account.type)) return null;
  if (!account.creditLimit || account.creditLimit <= 0) return null;
  const used = getCreditUsed(account);
  const surplus = getCreditSurplus(account);
  return Number(Math.max(0, account.creditLimit - used + surplus).toFixed(2));
}

export function getCreditUtilizationPct(account: BankAccount): number | null {
  if (!isCreditAccount(account.type)) return null;
  if (!account.creditLimit || account.creditLimit <= 0) return null;
  const used = getCreditUsed(account);
  return Math.min(100, Math.round((used / account.creditLimit) * 100));
}

export function getActiveEmis(account: BankAccount): EmiPlan[] {
  return (account.emiPlans || []).filter((e) => e.paidMonths < e.totalMonths);
}

export function getMonthlyEmiTotal(account: BankAccount): number {
  return Number(
    getActiveEmis(account)
      .reduce((sum, e) => sum + Math.max(0, e.monthlyAmount), 0)
      .toFixed(2)
  );
}

export function getRemainingEmiBalance(account: BankAccount): number {
  return Number(
    getActiveEmis(account)
      .reduce((sum, e) => sum + Math.max(0, e.monthlyAmount * Math.max(0, e.totalMonths - e.paidMonths)), 0)
      .toFixed(2)
  );
}

export function computeEmiMonthlyPayment(
  principal: number,
  totalMonths: number,
  annualRatePct = 0
): number {
  if (!Number.isFinite(principal) || principal <= 0 || !Number.isFinite(totalMonths) || totalMonths <= 0) {
    return 0;
  }
  const n = Math.max(1, Math.round(totalMonths));
  const rate = Number.isFinite(annualRatePct) && annualRatePct > 0 ? annualRatePct : 0;
  if (rate === 0) {
    return Number((principal / n).toFixed(2));
  }
  const r = rate / 12 / 100;
  const factor = Math.pow(1 + r, n);
  const emi = (principal * r * factor) / (factor - 1);
  return Number(emi.toFixed(2));
}

export interface CreditBillingCycleInfo {
  hasBillingCycle: boolean;
  billingDay: number | null;
  dueDay: number | null;
  currentCycleStart: string | null;
  currentCycleEnd: string | null;
  lastCycleStart: string | null;
  lastCycleEnd: string | null;
  nextBillDate: string | null;
  daysUntilBill: number | null;
  nextDueDate: string | null;
  daysUntilDue: number | null;
}

export function getCreditBillingCycle(
  account: BankAccount,
  referenceDate: Date = new Date()
): CreditBillingCycleInfo {
  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  const billingDay =
    account.billingDay && account.billingDay >= 1 && account.billingDay <= 31
      ? Math.round(account.billingDay)
      : null;
  const dueDay =
    account.dueDay && account.dueDay >= 1 && account.dueDay <= 31
      ? Math.round(account.dueDay)
      : null;

  let nextDueDate: string | null = null;
  let daysUntilDue: number | null = null;

  if (dueDay !== null) {
    const thisMonthDue = clampedDate(today.getFullYear(), today.getMonth(), dueDay);
    const targetDue =
      diffCalendarDays(today, thisMonthDue) >= 0
        ? thisMonthDue
        : clampedDate(today.getFullYear(), today.getMonth() + 1, dueDay);
    nextDueDate = toIsoDate(targetDue);
    daysUntilDue = diffCalendarDays(today, targetDue);
  }

  if (billingDay === null) {
    return {
      hasBillingCycle: false,
      billingDay: null,
      dueDay,
      currentCycleStart: null,
      currentCycleEnd: null,
      lastCycleStart: null,
      lastCycleEnd: null,
      nextBillDate: null,
      daysUntilBill: null,
      nextDueDate,
      daysUntilDue,
    };
  }

  const thisMonthBill = clampedDate(today.getFullYear(), today.getMonth(), billingDay);
  const billPassedThisMonth = diffCalendarDays(today, thisMonthBill) < 0;

  const lastBillDate = billPassedThisMonth
    ? thisMonthBill
    : clampedDate(today.getFullYear(), today.getMonth() - 1, billingDay);

  const nextBillDateObj = billPassedThisMonth
    ? clampedDate(today.getFullYear(), today.getMonth() + 1, billingDay)
    : thisMonthBill;

  const prevBillDate = clampedDate(
    lastBillDate.getFullYear(),
    lastBillDate.getMonth() - 1,
    billingDay
  );

  const currentCycleStartObj = addDays(lastBillDate, 1);
  const lastCycleStartObj = addDays(prevBillDate, 1);

  return {
    hasBillingCycle: true,
    billingDay,
    dueDay,
    currentCycleStart: toIsoDate(currentCycleStartObj),
    currentCycleEnd: toIsoDate(nextBillDateObj),
    lastCycleStart: toIsoDate(lastCycleStartObj),
    lastCycleEnd: toIsoDate(lastBillDate),
    nextBillDate: toIsoDate(nextBillDateObj),
    daysUntilBill: diffCalendarDays(today, nextBillDateObj),
    nextDueDate,
    daysUntilDue,
  };
}

export type CreditCycleBucket = 'unbilled' | 'billed' | 'older';

export function classifyCreditTransactionCycle(
  txDate: string,
  cycle: CreditBillingCycleInfo
): CreditCycleBucket {
  if (!cycle.hasBillingCycle || !cycle.currentCycleStart || !cycle.lastCycleStart || !cycle.lastCycleEnd) {
    return 'unbilled';
  }
  if (txDate >= cycle.currentCycleStart) return 'unbilled';
  if (txDate >= cycle.lastCycleStart && txDate <= cycle.lastCycleEnd) return 'billed';
  return 'older';
}
