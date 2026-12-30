import { InjectionToken, signal } from '@angular/core';

/** Simulated server state shared only by the two reading demo routes. */
export const DOCUMENT_READING_SESSION = new InjectionToken('Document reading demo session', {
  providedIn: 'root',
  factory: () => signal<'initial' | 'removed' | 'refreshing' | 'updated'>('initial'),
});
