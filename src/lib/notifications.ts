import { CurrencyCode, Transaction, formatCurrency } from '../types/finance';

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export async function dispatchSystemNotification(title: string, body: string) {
  if (!isNotificationSupported() || Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: `strata-${Date.now()}`,
        });
        return;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
    });
  } catch {
    // Gracefully fall back to in-app alert center
  }
}

export interface EvaluatedAlert {
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'alert';
  transactionId?: string;
}

export function evaluateTransactionAlerts(
  tx: Pick<Transaction, 'id' | 'merchant' | 'amount' | 'type' | 'category'>,
  alertThreshold: number,
  currency: CurrencyCode
): EvaluatedAlert[] {
  const alerts: EvaluatedAlert[] = [];

  if (tx.type === 'expense' && alertThreshold > 0 && tx.amount >= alertThreshold) {
    alerts.push({
      title: `Large expense at ${tx.merchant}`,
      message: `${formatCurrency(tx.amount, currency)} categorized under ${tx.category} exceeded your ${formatCurrency(alertThreshold, currency)} alert threshold.`,
      severity: 'alert',
      transactionId: tx.id,
    });
  }

  return alerts;
}
