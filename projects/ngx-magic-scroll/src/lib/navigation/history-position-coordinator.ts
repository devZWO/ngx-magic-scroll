import { Location } from '@angular/common';
import { DestroyRef, DOCUMENT, inject, InjectionToken, signal, untracked } from '@angular/core';
import {
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationSkippedCode,
  NavigationStart,
  Router,
  ROUTER_CONFIGURATION,
} from '@angular/router';
import type { MagicScrollPosition } from '../facade/magic-scroll.directive';
import { isPositionSnapshot } from '../facade/restore-position';
import { isMagicScrollPublication } from './linked-route-fragment';

const STATE_KEY = '__ngx_magic_scroll_position';
const WRITE_INTERVAL = 400;

interface Entry {
  readonly version: 1;
  readonly document: string;
  readonly id: number;
  readonly positions: Record<string, unknown>;
}

interface Registration {
  readonly capture: () => MagicScrollPosition | null;
  readonly port?: () => Element;
}

export interface HistoryPositionVisit {
  readonly entry: number | undefined;
  /** Stable across the browser notification, Router activation and entry allocation. */
  readonly requestId: symbol | number;
  readonly traversal: boolean;
  readonly continuation: boolean;
  readonly signal: AbortSignal;
}

export type HistoryPositionCoordinator = ReturnType<typeof createCoordinator>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asPosition(value: unknown): MagicScrollPosition | undefined {
  if (isRecord(value) && isPositionSnapshot(value) && value.anchor.trim() !== '') {
    return { anchor: value.anchor, displacement: value.displacement };
  }
  return undefined;
}

/** Internal and lazy: only an opted-in directive asks its app injector for this token. */
export const HISTORY_POSITION_COORDINATOR = new InjectionToken('History position coordinator', {
  providedIn: 'root',
  factory: () => {
    const view = inject(DOCUMENT).defaultView;
    return view
      ? createCoordinator(view, inject(Router), inject(Location), inject(DestroyRef))
      : null;
  },
});

function createCoordinator(view: Window, router: Router, location: Location, destroy: DestroyRef) {
  // A reload starts a new document lifetime, even when the browser keeps its history.state.
  const documentId = `${Date.now()}-${Math.random()}`;
  const config = inject(ROUTER_CONFIGURATION, { optional: true });
  // Retain only our namespace. The Router can replace the source state on rejection.
  let source: Entry | undefined;
  let returningTo: number | undefined;
  let lastId = 0;
  let timer: number | undefined;
  let fragmentReplacement: number | undefined;
  let active: HistoryPositionVisit | undefined;
  let controller: AbortController | undefined;
  const visit = signal<HistoryPositionVisit | undefined>(undefined);
  const registrations = new Map<string, Set<Registration>>();
  const registrationRevision = signal(0);
  const pending = new Map<number, Map<string, MagicScrollPosition>>();
  let browserTraversal: { readonly entry: number | undefined; readonly token: symbol } | undefined;
  let navigation: { readonly id: number; readonly target: Entry | undefined } | undefined;

  function readState(): Record<string, unknown> | undefined {
    try {
      const state: unknown = view.history.state;
      // A non-object application state cannot be merged without changing its shape.
      return state === null ? {} : isRecord(state) ? state : undefined;
    } catch {
      return undefined;
    }
  }

  function readEntry(state: unknown): Entry | undefined {
    const entry = isRecord(state) && state[STATE_KEY];
    if (
      !isRecord(entry) ||
      entry['version'] !== 1 ||
      entry['document'] !== documentId ||
      typeof entry['id'] !== 'number' ||
      !Number.isSafeInteger(entry['id']) ||
      entry['id'] < 1 ||
      entry['id'] > lastId ||
      !isRecord(entry['positions'])
    )
      return undefined;
    return { version: 1, document: documentId, id: entry['id'], positions: entry['positions'] };
  }

  function write(state: Record<string, unknown>, entry: Entry): boolean {
    // Router settlement and queued captures can outlive the last opted-in region.
    if (!registrations.size) return false;
    try {
      // Omitting the URL preserves the actual browser URL, including Router browserUrl and query.
      view.history.replaceState({ ...state, [STATE_KEY]: entry }, '');
      return true;
    } catch {
      return false;
    }
  }

  function stopTimer(): void {
    if (timer !== undefined) view.clearTimeout(timer);
    timer = undefined;
  }

  function discardCurrentMeasurement(key: string): void {
    // During traversal the paused source still owns its unflushed measurement.
    const id = untracked(visit)?.entry;
    if (id === undefined) return;
    const snapshots = pending.get(id);
    snapshots?.delete(key);
    if (snapshots?.size === 0) {
      pending.delete(id);
      stopTimer();
    }
  }

  function flush(): void {
    stopTimer();
    const id = visit()?.entry;
    if (id === undefined) return;
    const snapshots = pending.get(id);
    if (!snapshots) return;
    const state = readState();
    const entry = readEntry(state);
    // When Back is pressed the destination can already be visible before Angular hears about it.
    // Keep the unflushed measurement in memory under the source id, never under the destination.
    if (!state || entry?.id !== id) return;
    const positions = { ...entry.positions, ...Object.fromEntries(snapshots) };
    const updated = { ...entry, positions };
    if (write(state, updated)) {
      source = updated;
      pending.delete(id);
    }
  }

  function record(key: string, value: MagicScrollPosition | null): void {
    const id = visit()?.entry;
    if (id === undefined || registrations.get(key)?.size !== 1 || !value) return;
    const snapshots = pending.get(id) ?? new Map<string, MagicScrollPosition>();
    snapshots.set(key, value);
    pending.set(id, snapshots);
    if (fragmentReplacement === undefined) timer ??= view.setTimeout(flush, WRITE_INTERVAL);
  }

  function pause(): void {
    stopTimer();
    controller?.abort();
    visit.set(undefined);
  }

  function activate(
    kind: 'new' | 'traversal' | 'continuation',
    existing?: Entry,
    requestId: HistoryPositionVisit['requestId'] = Symbol(),
  ): void {
    controller = new AbortController();
    source = existing;
    returningTo = undefined;
    active = {
      entry: existing?.id,
      traversal: kind === 'traversal',
      continuation: kind === 'continuation',
      requestId,
      signal: controller.signal,
    };
    visit.set(active);
    if (existing && pending.has(existing.id)) timer = view.setTimeout(flush, WRITE_INTERVAL);
  }

  function ensureEntry(): void {
    const current = untracked(visit);
    if (!current || current.entry !== undefined || !registrations.size) return;
    const state = readState();
    if (!state) return;
    // Reserve an id only after an opted-in region reaches the settled visit. NavigationEnd can
    // precede the view's new options, even when the same directive instance stays mounted.
    const next: Entry = { version: 1, document: documentId, id: ++lastId, positions: {} };
    if (write(state, next)) {
      source = next;
      active = { ...current, entry: next.id };
      visit.set(active);
    }
  }

  function hasSuccessor(
    event: NavigationEnd | NavigationSkipped | NavigationCancel | NavigationError,
  ): boolean {
    return (
      event instanceof NavigationCancel &&
      (event.code === NavigationCancellationCode.SupersededByNewNavigation ||
        event.code === NavigationCancellationCode.Redirect)
    );
  }

  const inFlight = untracked(router.currentNavigation);
  if (!inFlight) activate('new');

  // Location.subscribe observes browser traversal, not our replaceState calls. Router can emit
  // IgnoredSameUrlNavigation without emitting NavigationStart, so its trigger alone is not enough.
  const browserEvents = location.subscribe((event) => {
    // Angular also marks hashchange as pop. It neither starts a Router traversal nor
    // supersedes an earlier popstate. Input can arrive before the Router assigns an id.
    if (!event.pop || event.type !== 'popstate') return;
    browserTraversal = { entry: readEntry(event.state)?.id, token: Symbol() };
    pause();
  });
  const routerEvents = router.events.subscribe((event) => {
    const current = untracked(router.currentNavigation);
    const library = isMagicScrollPublication(current);
    if (event instanceof NavigationStart) {
      if (library) {
        // The Router's replacement already has the entry state. Keep the visit/restore alive, but
        // wait to flush until that replacement commits, so its captured state cannot undo our write.
        stopTimer();
        fragmentReplacement = event.id;
        return;
      }
      if (event.navigationTrigger === 'imperative' && active && visit() === active) {
        for (const [key, group] of registrations) {
          if (group.size === 1) {
            for (const { capture } of group) record(key, capture());
          }
        }
        flush();
      }
      pause();
      navigation = { id: event.id, target: readEntry(event.restoredState) };
    } else if (event instanceof NavigationEnd) {
      if (library) {
        finishReplacement(event);
        return;
      }
      const entry = readEntry(readState());
      const target = navigation?.id === event.id ? navigation.target : undefined;
      const traversal = current?.trigger === 'popstate';
      const sameEntry =
        current?.extras.skipLocationChange ||
        (traversal && entry && (target?.id === entry.id || browserTraversal?.entry === entry.id));
      const requestId = traversal ? (browserTraversal?.token ?? event.id) : event.id;
      browserTraversal = undefined;
      navigation = undefined;
      if (traversal) arrive(sameEntry ? entry : undefined, requestId);
      else activate('new', sameEntry ? entry : undefined, requestId);
    } else if (event instanceof NavigationSkipped) {
      if (
        current?.trigger === 'popstate' &&
        browserTraversal &&
        event.code === NavigationSkippedCode.IgnoredSameUrlNavigation
      ) {
        const target = readEntry(current.extras.state);
        if (target?.id !== browserTraversal.entry) return;
        const entry = readEntry(readState());
        const matches = entry?.id === browserTraversal.entry;
        arrive(matches ? entry : undefined, browserTraversal.token);
      } else if (library) {
        finishReplacement(event);
      } else if (navigation?.id === event.id || browserTraversal) {
        resume();
      }
      if (!library) {
        browserTraversal = undefined;
        navigation = undefined;
      }
    } else if (event instanceof NavigationCancel || event instanceof NavigationError) {
      if (library) finishReplacement(event);
      else if (navigation?.id === event.id || inFlight?.id === event.id) {
        if (hasSuccessor(event)) return;
        // An eager push or a browser traversal may have changed the physical
        // entry. A replacement at that slot cannot inherit the original id.
        const displaced =
          !!browserTraversal ||
          (config?.urlUpdateStrategy === 'eager' &&
            !current?.extras.replaceUrl &&
            !current?.extras.skipLocationChange);
        browserTraversal = undefined;
        navigation = undefined;
        resume(displaced);
      }
    }
  });

  function finishReplacement(
    event: NavigationEnd | NavigationSkipped | NavigationCancel | NavigationError,
  ): void {
    const ownReplacement = fragmentReplacement === event.id;
    fragmentReplacement = undefined;
    // Lazy opt-in can miss NavigationStart. A paused visit still has an active identity.
    if (
      !active &&
      !browserTraversal &&
      !navigation &&
      returningTo === undefined &&
      !hasSuccessor(event)
    ) {
      activate('new');
    } else if (
      ownReplacement &&
      untracked(visit) &&
      (event instanceof NavigationCancel || event instanceof NavigationError) &&
      !hasSuccessor(event)
    ) {
      // Keep an opted-in visit and its signal alive. With no region left, reconcile
      // the settled entry so a later opt-in can start fresh if the Router erased it.
      if (registrations.size) repairSource(readState());
      else resume();
    }
    flush();
  }

  function arrive(entry: Entry | undefined, requestId: HistoryPositionVisit['requestId']): void {
    // Computed rollback also emits popstate, often followed by a same-URL skip.
    // Only the source identity confirms compensation. Another entry wins normally.
    if (returningTo !== undefined) {
      if (entry && entry.id === source?.id) return activate('continuation', entry, requestId);
      // A same-URL skip keeps the original public Router navigationId even
      // when another owner has removed the library metadata.
      if (!entry && readState()?.['navigationId'] === returningTo) return resume();
    }
    activate('traversal', entry?.id === source?.id ? undefined : entry, requestId);
  }

  // Only repair a missing namespace after a confirmed in-place rollback.
  // Merge into the latest state so concurrent edits survive and lost foreign data stays lost.
  function repairSource(state: Record<string, unknown> | undefined): boolean {
    return !!(
      source &&
      state &&
      !Object.hasOwn(state, STATE_KEY) &&
      typeof state['navigationId'] === 'number' &&
      state['navigationId'] === router.lastSuccessfulNavigation()?.id &&
      write(state, source)
    );
  }

  function resume(displaced = false): void {
    const state = readState();
    const entry = readEntry(state);
    if (entry && entry.id === source?.id) return activate('continuation', entry);
    if (displaced && config?.canceledNavigationResolution === 'computed') {
      // Angular requested a history traversal. Never write into its temporary destination.
      returningTo = router.lastSuccessfulNavigation()?.id;
      return;
    }
    if (entry) return;
    if (!displaced && repairSource(state)) return activate('continuation', source);
    // No reliable continuity. Keep ordinary operations available and let
    // ensureEntry reserve fresh storage only if the settled state permits it.
    activate('continuation');
  }

  destroy.onDestroy(() => {
    pause();
    browserEvents.unsubscribe();
    routerEvents.unsubscribe();
  });

  return {
    visit: visit.asReadonly(),
    currentRequestId: () =>
      browserTraversal?.token ??
      untracked(visit)?.requestId ??
      untracked(router.currentNavigation)?.id,
    ensureEntry,
    register(key: string, capture: () => MagicScrollPosition | null, port?: () => Element) {
      const group = registrations.get(key) ?? new Set();
      // Use a distinct identity even if two callers supply the same callback.
      const registration = { capture, port };
      group.add(registration);
      registrations.set(key, group);
      if (group.size > 1) discardCurrentMeasurement(key);
      ensureEntry();
      registrationRevision.update((revision) => revision + 1);
      const unique = () => {
        registrationRevision();
        return group.size === 1 && group.has(registration);
      };
      return {
        unique,
        ownsPort(current: HTMLElement): boolean {
          // A responsive layout can merge independent regions between render and movement.
          // Recheck the other ports here without choosing a winner by registration order.
          for (const regions of registrations.values()) {
            for (const other of regions) {
              if (other !== registration && other.port?.() === current) return false;
            }
          }
          return true;
        },
        snapshot(current: HistoryPositionVisit): MagicScrollPosition | undefined {
          if (
            !unique() ||
            visit() !== current ||
            !current.traversal ||
            current.entry === undefined
          ) {
            return undefined;
          }
          const entry = readEntry(readState());
          if (entry?.id !== current.entry) return undefined;
          const saved = Object.hasOwn(entry.positions, key) ? entry.positions[key] : undefined;
          return pending.get(entry.id)?.get(key) ?? asPosition(saved);
        },
        record(value: MagicScrollPosition | null) {
          if (unique()) record(key, value);
        },
        unregister() {
          if (!group.delete(registration)) return;
          if (!group.size) {
            registrations.delete(key);
            discardCurrentMeasurement(key);
          }
          registrationRevision.update((revision) => revision + 1);
        },
      };
    },
  };
}
