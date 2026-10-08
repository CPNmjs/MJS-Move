import type { ReactNode } from 'react';
import { ToastProvider } from '@/ui';
import { SessionProvider } from './session';

/** Fournisseurs globaux de l'application. */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <SessionProvider>{children}</SessionProvider>
    </ToastProvider>
  );
}