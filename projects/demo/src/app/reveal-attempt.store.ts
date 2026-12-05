import { InjectionToken, signal, WritableSignal } from '@angular/core';

export interface RevealReturnAttempt {
  readonly destination: string;
  readonly revision: number;
  readonly historyEntryToken: string;
  readonly restorationRevision?: number;
}

export const revealReturnAttempt = new InjectionToken<WritableSignal<RevealReturnAttempt | null>>(
  'revealReturnAttempt',
  { providedIn: 'root', factory: () => signal(null) },
);
