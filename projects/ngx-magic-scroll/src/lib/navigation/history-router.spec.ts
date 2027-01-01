import { BrowserPlatformLocation, Location, PlatformLocation } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import {
  NavigationCancel,
  NavigationSkipped,
  NavigationEnd,
  NavigationStart,
  provideRouter,
  Router,
  withRouterConfig,
  type RouterConfigOptions,
  type UrlTree,
} from '@angular/router';
import { filter, firstValueFrom, Subject } from 'rxjs';
import { afterEach, expect, it, vi } from 'vitest';
import { isMagicScrollPublication } from '../../public-api';
import { HISTORY_POSITION_COORDINATOR } from './history-position-coordinator';
import { linkedRouteFragment, MAGIC_SCROLL_ORIGIN_KEY } from './linked-route-fragment';

const key = '__ngx_magic_scroll_position';
const reading = { anchor: 'chapter', displacement: -85 };

// Keep Angular's actual state manager and browser writes. TestBed normally supplies
// a mock platform location backed by a different history than the directive sees.
async function setup(config: RouterConfigOptions) {
  const sourceGuard = vi.fn<() => boolean | UrlTree>(() => true);
  const guard = new Subject<boolean>();
  const started = new Subject<void>();
  TestBed.configureTestingModule({
    providers: [
      { provide: PlatformLocation, useClass: BrowserPlatformLocation },
      provideRouter(
        [
          {
            path: 'source',
            children: [],
            runGuardsAndResolvers: 'always',
            canActivate: [sourceGuard],
          },
          { path: 'winner', children: [] },
          { path: 'reject', children: [], canActivate: [() => false] },
          {
            path: 'error',
            children: [],
            canActivate: [
              () => {
                throw Error('guard error');
              },
            ],
          },
          { path: 'redirect', children: [], canActivate: [() => router.parseUrl('/winner')] },
          {
            path: 'wait',
            children: [],
            canActivate: [
              () => {
                started.next();
                return guard;
              },
            ],
          },
        ],
        withRouterConfig(config),
      ),
    ],
  });
  const router = TestBed.inject(Router);
  router.setUpLocationChangeListener();
  await router.navigateByUrl('/source#chapter', {
    replaceUrl: true,
    state: { old: 'application' },
  });
  const coordinator = TestBed.inject(HISTORY_POSITION_COORDINATOR)!;
  const capture = vi.fn<() => typeof reading | null>(() => reading);
  const region = coordinator.register('reading', capture);
  return { router, coordinator, capture, region, started, sourceGuard, guard };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

it.each([
  ['replace', 'deferred'],
  ['replace', 'eager'],
  ['computed', 'deferred'],
  ['computed', 'eager'],
] as const)(
  'continues after rejected departure with %s and %s',
  async (canceledNavigationResolution, urlUpdateStrategy) => {
    const { router, coordinator } = await setup({
      canceledNavigationResolution,
      urlUpdateStrategy,
    });
    const id = coordinator.visit()!.entry;
    const computed = canceledNavigationResolution === 'computed';
    const eager = urlUpdateStrategy === 'eager';
    const rollback =
      computed && eager
        ? firstValueFrom(router.events.pipe(filter((e) => e instanceof NavigationSkipped)))
        : undefined;
    const replace = vi.spyOn(history, 'replaceState');
    expect(await router.navigateByUrl('/reject')).toBe(false);
    if (rollback) {
      expect(coordinator.visit()).toBeUndefined();
      expect(history.state[key]).toBeUndefined();
      await rollback;
    }
    if (!computed) {
      expect(replace.mock.calls.some(([state]) => state.navigationId && !state[key])).toBe(true);
      expect(history.state.old).toBeUndefined();
    }
    coordinator.ensureEntry();
    expect(coordinator.visit()?.traversal).toBe(false);
    expect(coordinator.visit()?.entry).toBeDefined();
    if (computed || !eager) {
      expect(history.state[key].id).toBe(id);
      expect(history.state[key].positions.reading).toEqual(reading);
    } else {
      expect(history.state[key].id).not.toBe(id);
    }
    expect(router.url).toBe('/source#chapter');
  },
);

it('retains the last good measurement across errors and repeated rejections', async () => {
  const { router, coordinator, capture } = await setup({});
  const id = coordinator.visit()!.entry;
  await expect(router.navigateByUrl('/error')).rejects.toThrow('guard error');
  capture.mockReturnValue(null);
  for (let i = 0; i < 2; i++) {
    expect(await router.navigateByUrl('/reject')).toBe(false);
    expect(history.state[key]).toMatchObject({ id, positions: { reading } });
  }
});

it('merges owned metadata into the latest state after the Router replaces state', async () => {
  const { router, coordinator } = await setup({});
  const id = coordinator.visit()!.entry;
  const unsubscribe = TestBed.inject(Location).onUrlChange(() => {
    history.replaceState({ ...history.state, concurrent: 'keep' }, '');
  });
  await router.navigateByUrl('/reject');
  unsubscribe();
  expect(history.state).toMatchObject({
    concurrent: 'keep',
    [key]: { id, positions: { reading } },
  });
  expect(history.state.old).toBeUndefined();
});

it.each(['redirect', 'supersession'])(
  'lets the winning navigation settle after %s',
  async (kind) => {
    const { router, coordinator, started } = await setup({});
    const id = coordinator.visit()!.entry;
    if (kind === 'redirect') await router.navigateByUrl('/redirect');
    else {
      const pending = firstValueFrom(started);
      const old = router.navigateByUrl('/wait');
      await pending;
      await router.navigateByUrl('/winner');
      expect(await old).toBe(false);
    }
    coordinator.ensureEntry();
    expect(router.url).toBe('/winner');
    expect(history.state[key].id).not.toBe(id);
    expect(history.state[key].positions).toEqual({});
  },
);

it('recovers a computed return from its Router id when the source namespace was lost', async () => {
  const { router, coordinator } = await setup({
    canceledNavigationResolution: 'computed',
    urlUpdateStrategy: 'eager',
  });
  const id = coordinator.visit()!.entry;
  const state = { ...history.state };
  delete state[key];
  history.replaceState(state, '');
  const settled = firstValueFrom(router.events.pipe(filter((e) => e instanceof NavigationSkipped)));
  await router.navigateByUrl('/reject');
  await settled;
  expect(coordinator.visit()?.continuation).toBe(true);
  expect(history.state[key].id).toBe(id);
});

it('does not swallow a genuine traversal to a third entry during compensation', async () => {
  const { router, coordinator, region } = await setup({
    canceledNavigationResolution: 'computed',
    urlUpdateStrategy: 'eager',
  });
  await router.navigateByUrl('/winner');
  coordinator.ensureEntry();
  const winner = history.state;
  await router.navigateByUrl('/source#chapter');
  coordinator.ensureEntry();
  // Hold the Router's asynchronous history.go until a different user action wins.
  const go = vi.spyOn(TestBed.inject(Location), 'historyGo').mockImplementation(() => undefined);
  await router.navigateByUrl('/reject');
  expect(go).toHaveBeenCalledOnce();
  expect(coordinator.visit()).toBeUndefined();
  region.record(reading);
  expect(history.state[key]).toBeUndefined();
  const settled = firstValueFrom(router.events.pipe(filter((e) => e instanceof NavigationEnd)));
  history.replaceState(winner, '', '/winner');
  window.dispatchEvent(new PopStateEvent('popstate', { state: winner }));
  await settled;
  expect(coordinator.visit()).toMatchObject({ traversal: true, entry: winner[key].id });
});

it('degrades after a rejected repair and can capture on the next visit', async () => {
  const { router, coordinator } = await setup({});
  const original = history.replaceState.bind(history);
  const replace = vi.spyOn(history, 'replaceState').mockImplementation((state, title, url) => {
    if (state[key]) throw Error('unavailable');
    original(state, title, url);
  });
  await router.navigateByUrl('/reject');
  coordinator.ensureEntry();
  expect(coordinator.visit()).toMatchObject({ traversal: false, entry: undefined });
  replace.mockRestore();
  await router.navigateByUrl('/winner');
  coordinator.ensureEntry();
  expect(history.state[key].id).toBeDefined();
  expect(history.state[key].positions).toEqual({});
});

// Publish through the real writer. A manually tagged navigation cannot exercise the
// difference between the current navigation's extras and a later copy of history.state.
async function publicationFixture(config: RouterConfigOptions = {}) {
  const env = await setup(config);
  const { router, coordinator, region } = env;
  const writer = TestBed.runInInjectionContext(() => linkedRouteFragment());
  const original = coordinator.visit()!;
  const record = (value: typeof reading) => {
    vi.useFakeTimers();
    try {
      region.record(value);
      vi.runOnlyPendingTimers();
    } finally {
      vi.useRealTimers();
    }
  };
  record(reading);
  const ended = () => firstValueFrom(router.events.pipe(filter((e) => e instanceof NavigationEnd)));
  const publish = async (rejected = false) => {
    const settled = rejected
      ? firstValueFrom(router.events.pipe(filter((e) => e instanceof NavigationCancel)))
      : ended();
    writer.setScrollSpy('published');
    TestBed.tick();
    await settled;
  };
  const traverse = async (direction: 'back' | 'forward') => {
    const settled = ended();
    history[direction]();
    await settled;
    const visit = coordinator.visit()!;
    expect(visit.traversal).toBe(true);
    return region.snapshot(visit);
  };
  return { ...env, original, record, publish, traverse, writer };
}

const later = { anchor: 'later', displacement: -27 };

it.each([
  { rejected: false, outcome: 'accepted' },
  { rejected: true, outcome: 'guard rejected' },
] as const)(
  'classifies the real scroll-spy write at NavigationStart when $outcome',
  async ({ rejected }) => {
    const { router, publish, sourceGuard } = await publicationFixture();
    const starts: boolean[] = [];
    const subscription = router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        starts.push(isMagicScrollPublication(router.currentNavigation()));
      }
    });
    if (rejected) sourceGuard.mockReturnValueOnce(false);

    await publish(rejected);
    subscription.unsubscribe();

    expect(starts).toEqual([true]);
    expect(router.url).toBe(rejected ? '/source#chapter' : '/source#published');
  },
);

it.each(['departure', 'publication'])(
  'leaves a rejected %s to the Router after the last region opts out',
  async (kind) => {
    const { router, region, coordinator, capture, sourceGuard, publish } =
      await publicationFixture();
    expect(history.state[key].positions.reading).toEqual(reading);
    const replace = vi.spyOn(history, 'replaceState');
    region.unregister();
    expect(replace).not.toHaveBeenCalled();
    if (kind === 'departure') {
      expect(await router.navigateByUrl('/reject')).toBe(false);
    } else {
      sourceGuard.mockReturnValueOnce(false);
      await publish(true);
    }

    // The Router drops our namespace on rollback. Check every write, including transient repairs.
    expect(router.url).toBe('/source#chapter');
    expect(replace.mock.calls.some(([state]) => state.navigationId && !state[key])).toBe(true);
    expect(replace.mock.calls.some(([state]) => Object.hasOwn(state, key))).toBe(false);
    expect(history.state[key]).toBeUndefined();
    expect(capture).not.toHaveBeenCalled();

    // Re-enabling on the same view must be able to save a fresh measurement.
    const enabled = coordinator.register('reading', () => later);
    expect(enabled.snapshot(coordinator.visit()!)).toBeUndefined();
    expect(history.state[key].positions).toEqual({});
    expect(await router.navigateByUrl('/reject')).toBe(false);
    expect(history.state[key].positions.reading).toEqual(later);
  },
);

it('rechecks registration when an outstanding guard rejects the departure', async () => {
  const { router, region, started, guard } = await publicationFixture();
  const waiting = firstValueFrom(started);
  const departure = router.navigateByUrl('/wait');
  await waiting;
  region.unregister();
  const replace = vi.spyOn(history, 'replaceState');
  guard.next(false);
  expect(await departure).toBe(false);
  expect(replace.mock.calls.some(([state]) => Object.hasOwn(state, key))).toBe(false);
  expect(history.state[key]).toBeUndefined();
});

it.each([false, true])(
  'isolates an application push after publication (copy marker: %s)',
  async (copyMarker) => {
    const { router, coordinator, original, publish, traverse, record, capture } =
      await publicationFixture();
    await publish();
    expect(coordinator.visit()).toBe(original);
    expect(history.state[MAGIC_SCROLL_ORIGIN_KEY]).toBeDefined();
    const state = { ...history.state };
    if (!copyMarker) delete state[MAGIC_SCROLL_ORIGIN_KEY];
    const applicationStarts: boolean[] = [];
    const subscription = router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        applicationStarts.push(isMagicScrollPublication(router.currentNavigation()));
      }
    });
    await router.navigateByUrl('/winner', { state });
    expect(applicationStarts).toEqual([false]);
    coordinator.ensureEntry();
    expect(history.state.old).toBe('application');
    expect(history.state[key].id).not.toBe(original.entry);
    expect(history.state[key].positions).toEqual({});
    expect(original.signal.aborted).toBe(true);
    capture.mockReturnValue(later);
    record(later);
    expect(await traverse('back')).toEqual(reading);
    expect(await traverse('forward')).toEqual(later);
    subscription.unsubscribe();
    expect(applicationStarts).toEqual([false, false, false]);
  },
);

it.each(['deferred', 'eager'] as const)(
  'keeps the visit writable after a guard rejects publication (%s)',
  async (urlUpdateStrategy) => {
    const { router, coordinator, original, publish, traverse, capture, sourceGuard, record } =
      await publicationFixture({ urlUpdateStrategy });
    const unsubscribe = TestBed.inject(Location).onUrlChange(() => {
      history.replaceState({ ...history.state, concurrent: 'keep' }, '');
    });
    const replace = vi.spyOn(history, 'replaceState');
    sourceGuard.mockReturnValueOnce(false);
    await publish(true);
    unsubscribe();
    expect(replace.mock.calls.some(([state]) => state.navigationId && !state[key])).toBe(true);
    expect(router.url).toBe('/source#chapter');
    expect(coordinator.visit()).toBe(original);
    expect(original.signal.aborted).toBe(false);
    expect(history.state).toMatchObject({
      concurrent: 'keep',
      [key]: { id: original.entry, positions: { reading } },
    });
    expect(history.state.old).toBeUndefined();
    record(later);
    expect(history.state[key].positions.reading).toEqual(later);
    capture.mockReturnValue(null);
    await router.navigateByUrl('/winner');
    coordinator.ensureEntry();
    expect(await traverse('back')).toEqual(later);
  },
);

it('does not mistake an application replacement with copied state for a publication', async () => {
  const { router, coordinator, original, publish } = await publicationFixture();
  await publish();
  const applicationStarts: boolean[] = [];
  const subscription = router.events.subscribe((event) => {
    if (event instanceof NavigationStart) {
      applicationStarts.push(isMagicScrollPublication(router.currentNavigation()));
    }
  });
  await router.navigateByUrl('/winner', { replaceUrl: true, state: { ...history.state } });
  subscription.unsubscribe();
  expect(applicationStarts).toEqual([false]);
  coordinator.ensureEntry();
  expect(original.signal.aborted).toBe(true);
  expect(history.state[key].id).not.toBe(original.entry);
  expect(history.state[key].positions).toEqual({});
});

it('treats a guard redirect from a publication as a new destination', async () => {
  const { router, coordinator, original, publish, sourceGuard } = await publicationFixture();
  const starts: { url: string; isPublication: boolean }[] = [];
  const subscription = router.events.subscribe((event) => {
    if (event instanceof NavigationStart) {
      starts.push({
        url: event.url,
        isPublication: isMagicScrollPublication(router.currentNavigation()),
      });
    }
  });
  sourceGuard.mockReturnValueOnce(router.parseUrl('/winner'));
  await publish();
  subscription.unsubscribe();
  expect(starts).toEqual([
    { url: '/source#published', isPublication: true },
    { url: '/winner', isPublication: false },
  ]);
  coordinator.ensureEntry();
  expect(router.url).toBe('/winner');
  expect(original.signal.aborted).toBe(true);
  expect(history.state[key].id).not.toBe(original.entry);
  expect(history.state[key].positions).toEqual({});
});

it('defers a second publication while a copied-state application push awaits its guard', async () => {
  const { router, coordinator, original, publish, started, guard, writer } =
    await publicationFixture();
  await publish();
  const waiting = firstValueFrom(started);
  const departure = router.navigateByUrl('/wait', { state: { ...history.state } });
  await waiting;
  writer.setScrollSpy('obsolete');
  TestBed.tick();
  guard.next(true);
  expect(await departure).toBe(true);
  coordinator.ensureEntry();
  expect(router.url).toBe('/wait');
  expect(history.state[key].id).not.toBe(original.entry);
});

it('flushes the newest measurement after a publication error without replacing the visit', async () => {
  const { coordinator, original, region, router, writer, sourceGuard } = await publicationFixture();
  const navigate = vi.spyOn(router, 'navigateByUrl');
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const remove = TestBed.inject(Location).onUrlChange(() => region.record(later));
  const error = Error('cannot publish');
  sourceGuard.mockImplementationOnce(() => {
    throw error;
  });
  writer.setScrollSpy('failed');
  TestBed.tick();
  await expect(navigate.mock.results[0].value).rejects.toBe(error);
  remove();
  expect(log).toHaveBeenCalledWith(expect.any(String), error);
  expect(coordinator.visit()).toBe(original);
  expect(history.state[key]).toMatchObject({ id: original.entry, positions: { reading: later } });
});
