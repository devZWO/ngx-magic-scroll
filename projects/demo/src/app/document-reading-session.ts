import { InjectionToken, signal } from '@angular/core';

/** State of the simulated successful project removal, shared by the two demo routes only. */
export const DOCUMENT_READING_SESSION = new InjectionToken('Document reading demo session', {
  providedIn: 'root',
  factory: () => signal(false),
});
