import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { VaultProvider } from './context/VaultContext.tsx';
import './index.css';

// Register Workbox PWA service worker for offline caching & auto-updates
registerSW({
  immediate: true,
  onRegisterError(err) {
    console.warn('PWA service worker registration skipped:', err);
  },
});

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <VaultProvider>
      <App />
    </VaultProvider>
  </ErrorBoundary>
);
