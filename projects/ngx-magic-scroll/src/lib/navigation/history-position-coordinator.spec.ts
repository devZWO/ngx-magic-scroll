import { Location } from '@angular/common';
import { DOCUMENT, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  type Event,
  type Navigation,
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  RouteConfigLoadStart,
  NavigationSkipped,
  NavigationSkippedCode,
  NavigationStart,
  Router,
  UrlTree,
} from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HISTORY_POSITION_COORDINATOR } from './history-position-coordinator';
import { MAGIC_SCROLL_ORIGIN_KEY, MAGIC_SCROLL_ORIGIN_SCROLL_SPY } from './linked-route-fragment';

const key = '__ngx_magic_scroll_position';
const url = '/document?mode=reading#project';
const first = { anchor: 'project', displacement: -45 };
const second = { anchor: 'project', displacement: -520.5 };

type BrowserEvent = Parameters<Parameters<Location['subscribe']>[0]>[0];

const publication = {
  state: { [MAGIC_SCROLL_ORIGIN_KEY]: MAGIC_SCROLL_ORIGIN_SCROLL_SPY },
  info: { [MAGIC_SCROLL_ORIGIN_KEY]: MAGIC_SCROLL_ORIGIN_SCROLL_SPY },
  replaceUrl: true,
};

function fixture(inFlight: boolean | 'publication' = false) {
  const events = new Subject<Event>();
  const browser = new Subject<BrowserEvent>();
  const currentNavigation = signal<Navigation | null>(null);
  const lastSuccessfulNavigation = signal<Navigation | null>(null);
  const next = (id: number, trigger: Navigation['trigger'], extras: Navigation['extras'] = {}) => {
    const tree = new UrlTree();
    currentNavigation.set({
      id,
      trigger,
      extras,
      initialUrl: tree,
      extractedUrl: tree,
      previousNavigation: null,
      abort: () => undefined,
    });
  };
  if (inFlight) next(1, 'imperative', inFlight === 'publication' ? publication : {});
  TestBed.configureTestingModule({
    providers: [
      {
        provide: Router,
        useValue: { currentNavigation, lastSuccessfulNavigation, events } satisfies Pick<
          Router,
          'currentNavigation' | 'lastSuccessfulNavigation' | 'events'
        >,
      },
      {
        provide: Location,
        useValue: { subscribe: (callback) => browser.subscribe(callback) } satisfies Pick<
          Location,
          'subscribe'
        >,
      },
    ],
  });
  const coordinator = TestBed.inject(HISTORY_POSITION_COORDINATOR)!;
  function start(id: number, trigger: Navigation['trigger'] = 'imperative') {
    next(id, trigger);
    events.next(
      new NavigationStart(id, url, trigger, trigger === 'popstate' ? history.state : null),
    );
  }
  function end(id: number) {
    lastSuccessfulNavigation.set(currentNavigation());
    events.next(new NavigationEnd(id, url, url));
    currentNavigation.set(null);
    coordinator.ensureEntry();
  }
  function pop(id: number, state: Record<string, unknown>, skip = true) {
    history.replaceState(state, '', url);
    browser.next({ pop: true, url, type: 'popstate', state });
    next(id, 'popstate', { state });
    if (skip)
      events.next(
        new NavigationSkipped(id, url, '', NavigationSkippedCode.IgnoredSameUrlNavigation),
      );
    else {
      events.next(new NavigationStart(id, url, 'popstate', { ...state, navigationId: id }));
      end(id);
    }
    coordinator.ensureEntry();
  }
  return { coordinator, currentNavigation, events, browser, next, start, end, pop };
}

describe('history position entry coordination', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    history.replaceState({ navigationId: 1, custom: 'keep' }, '', url);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.useRealTimers();
    history.replaceState(null, '', '/');
  });

  it('merges the newest snapshots and foreign state without changing the URL or adding entries', () => {
    const { coordinator } = fixture();
    const left = coordinator.register('left', () => null);
    const right = coordinator.register('__proto__', () => null);
    const writes = vi.spyOn(history, 'replaceState');
    const length = history.length;
    left.record(first);
    left.record(second);
    right.record(first);
    history.replaceState({ ...history.state, navigationId: 22, custom: { newer: true } }, '');
    vi.runOnlyPendingTimers();
    expect(writes).toHaveBeenCalledTimes(2);
    expect(history.state).toMatchObject({ navigationId: 22, custom: { newer: true } });
    expect(history.state[key].positions.left).toEqual(second);
    expect(
      Object.getOwnPropertyDescriptor(history.state[key].positions, '__proto__')?.value,
    ).toEqual(first);
    expect(location.pathname + location.search + location.hash).toBe(url);
    expect(history.length).toBe(length);
  });

  it('keeps different visits to one URL apart and prefers the pending source snapshot on Forward', () => {
    const { coordinator, start, end, pop } = fixture();
    const left = coordinator.register('left', () => first);
    const right = coordinator.register('right', () => first);
    const original = coordinator.visit()!;
    expect(left.snapshot(original)).toBeUndefined();
    start(2);
    const a = history.state;
    expect(original.signal.aborted).toBe(true);
    left.unregister();
    history.replaceState({ navigationId: 2 }, '');
    end(2);
    const recreated = coordinator.register('left', () => null);
    const b = history.state;
    recreated.record(second);
    // History already switched but Angular has not observed the traversal yet.
    history.replaceState(a, '');
    vi.runOnlyPendingTimers();
    expect(history.state).toEqual(a);
    pop(3, a);
    expect(recreated.snapshot(original)).toBeUndefined();
    expect(recreated.snapshot(coordinator.visit()!)).toEqual(first);
    expect(right.snapshot(coordinator.visit()!)).toEqual(first);
    pop(4, b, false);
    expect(recreated.snapshot(coordinator.visit()!)).toEqual(second);
    expect(right.snapshot(coordinator.visit()!)).toBeUndefined();
    vi.runOnlyPendingTimers();
    expect(history.state[key].positions.left).toEqual(second);
  });

  it('gives a fresh visit with copied state its own identity even at the same URL', () => {
    const { coordinator, next, events, end, pop } = fixture();
    const section = coordinator.register('section', () => first);
    section.record(first);
    vi.advanceTimersByTime(400);
    const original = history.state;
    next(2, 'imperative', { state: original });
    events.next(new NavigationStart(2, url, 'imperative'));
    history.replaceState({ ...original, navigationId: 2 }, '', url);
    end(2);
    const copied = history.state;
    expect(copied[key].id).not.toBe(original[key].id);
    expect(copied[key].positions).toEqual({});
    expect(copied.custom).toBe('keep');
    pop(3, original);
    expect(section.snapshot(coordinator.visit()!)).toEqual(first);
    pop(4, copied);
    expect(section.snapshot(coordinator.visit()!)).toBeUndefined();
  });

  it.each([
    new NavigationEnd(1, url, url),
    new NavigationSkipped(1, url, '', NavigationSkippedCode.IgnoredSameUrlNavigation),
    new NavigationCancel(1, url, 'guard', NavigationCancellationCode.GuardRejected),
    new NavigationError(1, url, Error('failed')),
  ])('starts capture when the first fragment replacement settles ($type)', (event) => {
    const { coordinator, events } = fixture('publication');
    const reader = coordinator.register('reader', () => first);
    expect(coordinator.visit()).toBeUndefined();
    expect(history.state[key]).toBeUndefined();
    events.next(event);
    expect(coordinator.visit()).toMatchObject({ traversal: false, continuation: false });
    coordinator.ensureEntry();
    reader.record(first);
    vi.runOnlyPendingTimers();
    expect(history.state[key].positions.reader).toEqual(first);
    expect(history.state.custom).toBe('keep');
  });

  it.each([
    NavigationCancellationCode.Redirect,
    NavigationCancellationCode.SupersededByNewNavigation,
  ])('waits for the successor of an interrupted first replacement (%s)', (code) => {
    const { coordinator, events, start, end } = fixture('publication');
    coordinator.register('reader', () => first);
    events.next(new NavigationCancel(1, url, 'interrupted', code));
    expect(coordinator.visit()).toBeUndefined();
    start(2);
    end(2);
    expect(coordinator.visit()?.entry).toBeDefined();
  });

  it.each([false, true])(
    'keeps a pending popstate paused across publication (lazy: %s)',
    (lazy) => {
      const { coordinator, browser, events, next } = fixture(lazy ? 'publication' : false);
      coordinator.register('reader', () => first);
      browser.next({ pop: true, type: 'popstate', url, state: history.state });
      if (!lazy) {
        next(2, 'imperative', publication);
        events.next(new NavigationStart(2, url));
      }
      const id = lazy ? 1 : 2;
      events.next(new NavigationEnd(id, url, url));
      expect(coordinator.visit()).toBeUndefined();
    },
  );

  it('defers writes during a library replacement and preserves the visit and its signal', () => {
    const { coordinator, next, events, end } = fixture();
    const section = coordinator.register('section', () => null);
    const original = coordinator.visit();
    const state = history.state;
    section.record(first);
    next(2, 'imperative', publication);
    events.next(new NavigationStart(2, url, 'imperative'));
    section.record(second);
    vi.runOnlyPendingTimers();
    expect(history.state).toEqual(state);
    history.replaceState({ ...state, navigationId: 2 }, '', '/document?mode=reading#other');
    end(2);
    expect(history.state[key].positions.section).toEqual(second);
    expect(coordinator.visit()).toBe(original);
    expect(location.hash).toBe('#other');
  });

  it('rejects old or foreign state and malformed positions, and ignores ambiguous regions', () => {
    const { coordinator, pop } = fixture();
    const section = coordinator.register('section', () => null);
    section.record(first);
    const duplicate = coordinator.register('section', () => null);
    const duplicateWithoutPending = coordinator.register('section', () => null);
    duplicateWithoutPending.unregister();
    const state = history.state;
    duplicate.record(second);
    vi.runOnlyPendingTimers();
    expect(history.state).toEqual(state);
    const { [key]: metadata } = state;
    pop(2, { [key]: { ...metadata, version: 0 } });
    expect(section.snapshot(coordinator.visit()!)).toBeUndefined();
    duplicate.unregister();
    const invalid = [
      { document: 'previous-document' },
      { id: '1' },
      { id: 1.5 },
      { id: 0 },
      { id: 100 },
      { positions: [] },
      ...[
        null,
        { anchor: 1 },
        { anchor: ' ' },
        { anchor: '#project' },
        { anchor: 'project', displacement: '0' },
        { anchor: 'project', displacement: Infinity },
      ].map((position) => ({ positions: { section: position } })),
    ];
    invalid.forEach((entry, index) => {
      pop(3 + index, { navigationId: index, [key]: { ...metadata, ...entry } });
      expect(section.snapshot(coordinator.visit()!)).toBeUndefined();
    });
    section.unregister();
    section.record(first);
    expect(section.unique()).toBe(false);
  });

  it('identifies the traversal from the Router when the browser notification was missed', () => {
    const { coordinator, start, end } = fixture();
    coordinator.register('section', () => null);
    start(2, 'popstate');
    const pending = coordinator.currentRequestId();
    expect(pending).toBeDefined();
    end(2);
    expect(coordinator.visit()?.requestId).toBe(pending);
  });

  it('keeps pending and future captures alive on hash changes without a Router traversal', () => {
    const { coordinator, browser } = fixture();
    const section = coordinator.register('section', () => null);
    const visit = coordinator.visit();
    section.record(first);
    browser.next({ pop: true, url, type: 'hashchange' });
    vi.runOnlyPendingTimers();
    expect(coordinator.visit()).toBe(visit);
    expect(history.state[key].positions).toEqual({ section: first });
    section.record(second);
    vi.runOnlyPendingTimers();
    expect(history.state[key].positions).toEqual({ section: second });
  });

  it('allows writes to resume after rejected departure and does not treat skips as Back', () => {
    const { coordinator, start, end, next, events, browser } = fixture();
    const section = coordinator.register('section', () => null);
    coordinator.register('duplicate', () => first);
    coordinator.register('duplicate', () => second);
    const id = coordinator.visit()?.entry;
    browser.next({ pop: false, url, type: 'hashchange' });
    next(2, 'imperative');
    events.next(new NavigationSkipped(2, url, '', NavigationSkippedCode.IgnoredSameUrlNavigation));
    expect(coordinator.visit()?.entry).toBe(id);
    start(3);
    section.record(first);
    events.next(new NavigationCancel(3, url, '', NavigationCancellationCode.GuardRejected));
    expect(coordinator.visit()?.traversal).toBe(false);
    section.record(second);
    vi.runOnlyPendingTimers();
    expect(history.state[key].positions).toEqual({ section: second });
    start(4);
    events.next(new NavigationError(4, url, Error('failed')));
    expect(coordinator.visit()?.entry).toBe(id);
    start(5);
    events.next(new NavigationCancel(5, url, '', NavigationCancellationCode.Redirect));
    expect(coordinator.visit()).toBeUndefined();
    start(6);
    next(6, 'imperative', { skipLocationChange: true });
    end(6);
    expect(coordinator.visit()?.entry).toBe(id);
  });

  it('degrades on server rendering or unavailable history and handles late creation', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: DOCUMENT, useValue: { defaultView: null } }],
    });
    expect(TestBed.inject(HISTORY_POSITION_COORDINATOR)).toBeNull();
    TestBed.resetTestingModule();
    const read = vi.spyOn(history, 'state', 'get').mockImplementation(() => {
      throw Error('denied');
    });
    const { coordinator, end, start } = fixture(true);
    coordinator.register('section', () => first);
    expect(coordinator.visit()).toBeUndefined();
    end(1);
    expect(coordinator.visit()?.entry).toBeUndefined();
    read.mockRestore();
    const write = vi.spyOn(history, 'replaceState').mockImplementation(() => {
      throw Error('denied');
    });
    start(2);
    end(2);
    expect(coordinator.visit()?.entry).toBeUndefined();
    write.mockRestore();
    start(3);
    end(3);
    expect(coordinator.visit()?.entry).toBeDefined();
  });

  it('correlates skips and cancellations, and never restores from a displaced entry', () => {
    history.replaceState(null, '', url);
    const { coordinator, events, browser, next, start, end, pop } = fixture();
    const section = coordinator.register('section', () => first);
    events.next(new RouteConfigLoadStart({ path: 'lazy' }));
    events.next(new NavigationError(97, url, Error('unrelated')));
    start(2);
    const a = history.state;
    history.replaceState({ navigationId: 2 }, '');
    end(2);
    const b = history.state;

    browser.next({ url, pop: true, type: 'popstate', state: a });
    next(3, 'popstate', { state: b });
    events.next(new NavigationSkipped(3, url, '', NavigationSkippedCode.IgnoredSameUrlNavigation));
    expect(coordinator.visit()).toBeUndefined();
    next(4, 'popstate', { state: a });
    events.next(
      new NavigationSkipped(4, url, '', NavigationSkippedCode.IgnoredByUrlHandlingStrategy),
    );
    expect(coordinator.visit()?.traversal).toBe(false);

    history.replaceState(a, '');
    browser.next({ url, pop: true, type: 'popstate', state: a });
    next(5, 'popstate', { state: a });
    events.next(new NavigationStart(5, url, 'popstate', null));
    end(5);
    const visit = coordinator.visit()!;
    expect(section.snapshot(visit)).toEqual(first);
    history.replaceState(b, '');
    expect(section.snapshot(visit)).toBeUndefined();
    start(6);
    events.next(new NavigationCancel(6, url, '', NavigationCancellationCode.GuardRejected));
    expect(coordinator.visit()).toBeUndefined();
    pop(7, b);
    expect(coordinator.visit()?.traversal).toBe(true);
  });

  it('does not import a displaced position when a skipped traversal settles on a different state', () => {
    const { coordinator, start, end, browser, next, events } = fixture();
    const section = coordinator.register('section', () => first);
    start(2);
    const a = history.state;
    history.replaceState({ navigationId: 2 }, '');
    end(2);
    browser.next({ url, pop: true, type: 'popstate', state: a });
    next(3, 'popstate', { state: a });
    events.next(new NavigationSkipped(3, url, '', NavigationSkippedCode.IgnoredSameUrlNavigation));
    coordinator.ensureEntry();
    expect(section.snapshot(coordinator.visit()!)).toBeUndefined();
    expect(coordinator.visit()?.entry).not.toBe(a[key].id);
  });

  it('settles private replacements that fail or skip, then flushes pending changes', () => {
    const { coordinator, next, events } = fixture();
    const section = coordinator.register('section', () => null);
    for (const event of [
      new NavigationError(2, url, Error('failed')),
      new NavigationSkipped(3, url, '', NavigationSkippedCode.IgnoredSameUrlNavigation),
    ]) {
      next(event.id, 'imperative', publication);
      events.next(new NavigationStart(event.id, url));
      section.record(event.id === 2 ? first : second);
      events.next(event);
      expect(history.state[key].positions.section).toEqual(event.id === 2 ? first : second);
    }
  });

  it.each([
    ['traversal', NavigationCancellationCode.GuardRejected],
    ['redirect', NavigationCancellationCode.Redirect],
    ['supersession', NavigationCancellationCode.SupersededByNewNavigation],
    ['different entry', NavigationCancellationCode.GuardRejected],
    ['foreign namespace', NavigationCancellationCode.GuardRejected],
  ] as const)('withholds publication repair on %s', (scenario, code) => {
    const { coordinator, next, events, browser, end } = fixture(true);
    end(1);
    const section = coordinator.register('section', () => first);
    next(2, 'imperative', publication);
    events.next(new NavigationStart(2, url));
    section.record(second);
    const state = {
      navigationId: scenario === 'different entry' ? 3 : 1,
      ...(scenario === 'foreign namespace' && { [key]: { document: 'other' } }),
    };
    history.replaceState(state, '');
    if (scenario === 'traversal') browser.next({ pop: true, type: 'popstate', state, url });
    const writes = vi.spyOn(history, 'replaceState');
    events.next(new NavigationCancel(2, url, 'interrupted', code));
    vi.runOnlyPendingTimers();
    expect(writes).not.toHaveBeenCalled();
    expect(history.state).toEqual(state);
  });

  it('handles a cancellation when created during navigation', () => {
    const { coordinator, events } = fixture(true);
    expect(coordinator.visit()).toBeUndefined();
    events.next(new NavigationError(1, url, Error('initial navigation failed')));
    expect(coordinator.visit()?.traversal).toBe(false);
  });

  it('does not reserve new entries after the last opted-in region leaves', () => {
    const { coordinator, start, events } = fixture();
    const section = coordinator.register('section', () => first);
    start(2);
    const state = { navigationId: 2, application: 'unchanged' };
    history.replaceState(state, '');
    events.next(new NavigationEnd(2, url, url));
    section.unregister();
    coordinator.ensureEntry();
    expect(history.state).toEqual(state);
    expect(coordinator.visit()?.entry).toBeUndefined();
  });

  it('discards a queued capture on opt-out without removing saved progress', () => {
    const { coordinator } = fixture();
    const region = coordinator.register('section', () => null);
    region.record(first);
    vi.runOnlyPendingTimers();
    const replace = vi.spyOn(history, 'replaceState');
    const timer = vi.spyOn(window, 'setTimeout');
    region.record(second);
    const queued = timer.mock.calls.at(-1)![0] as () => void;
    region.unregister();
    queued();
    vi.runOnlyPendingTimers();
    expect(replace).not.toHaveBeenCalled();
    expect(history.state[key].positions).toEqual({ section: first });

    const again = coordinator.register('section', () => null);
    vi.runOnlyPendingTimers();
    expect(replace).not.toHaveBeenCalled();
    again.record(second);
    // A stale cleanup must not unregister the new owner of the same key.
    region.unregister();
    vi.runOnlyPendingTimers();
    expect(history.state[key].positions).toEqual({ section: second });
  });

  it('flushes only the still registered region when a peer opts out', () => {
    const { coordinator } = fixture();
    const left = coordinator.register('left', () => null);
    const right = coordinator.register('right', () => null);
    left.record(first);
    right.record(second);
    left.unregister();
    vi.runOnlyPendingTimers();
    expect(history.state[key].positions).toEqual({ right: second });
  });

  it('does not flush an earlier visit on traversal without an opted-in region', () => {
    const { coordinator, pop, start, end } = fixture();
    const region = coordinator.register('section', () => null);
    const source = history.state;
    start(2);
    history.replaceState({ navigationId: 2 }, '');
    end(2);
    const destination = history.state;
    region.record(first);
    pop(3, source);
    region.unregister();
    pop(4, destination);
    const replace = vi.spyOn(history, 'replaceState');
    vi.runOnlyPendingTimers();
    expect(replace).not.toHaveBeenCalled();
    expect(history.state).toEqual(destination);
    const recreated = coordinator.register('section', () => null);
    expect(recreated.snapshot(coordinator.visit()!)).toEqual(first);
  });

  it('leaves non-record application state untouched', () => {
    const { coordinator } = fixture();
    history.replaceState(['foreign', 10], '');
    const section = coordinator.register('section', () => first);
    coordinator.register('section', () => second);
    section.record(first);
    vi.runOnlyPendingTimers();
    expect(history.state).toEqual(['foreign', 10]);
    expect(coordinator.visit()?.entry).toBeUndefined();
  });

  it('drops only the ambiguous region’s pending position', () => {
    const { coordinator } = fixture();
    coordinator.register('left', () => first).record(first);
    coordinator.register('right', () => second).record(second);
    coordinator.register('left', () => second);
    vi.runOnlyPendingTimers();
    expect(history.state[key].positions).toEqual({ right: second });
  });

  it('keeps a measured position in memory when the browser refuses a write', () => {
    const { coordinator, pop, start, end } = fixture();
    const section = coordinator.register('section', () => null);
    const entry: Record<string, unknown> = history.state;
    const replace = vi.spyOn(history, 'replaceState').mockImplementation(() => {
      throw Error('history write limit');
    });
    section.record(first);
    vi.runOnlyPendingTimers();
    start(2);
    expect(history.state).toEqual(entry);
    replace.mockRestore();
    history.replaceState({ navigationId: 2 }, '');
    end(2);
    pop(3, entry);
    expect(section.snapshot(coordinator.visit()!)).toEqual(first);
  });

  it('does not write through an already queued capture callback after teardown', () => {
    const { coordinator } = fixture();
    const region = coordinator.register('reading', () => null);
    const timer = vi.spyOn(window, 'setTimeout');
    region.record(first);
    const queued = timer.mock.calls.at(-1)![0] as () => void;
    TestBed.resetTestingModule();
    const replace = vi.spyOn(history, 'replaceState');
    queued();
    expect(replace).not.toHaveBeenCalled();
  });
});
