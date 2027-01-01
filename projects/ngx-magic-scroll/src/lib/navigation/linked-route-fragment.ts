import { DestroyRef, effect, inject, linkedSignal, untracked, WritableSignal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  Router,
  type Navigation,
} from '@angular/router';

/**
 * Key used to tag internal library-initiated scroll-spy navigation events.
 */
export const MAGIC_SCROLL_ORIGIN_KEY = '__ngx_magic_scroll_origin';

/**
 * Value identifying an internal scroll-spy navigation origin.
 */
export const MAGIC_SCROLL_ORIGIN_SCROLL_SPY = 'scroll-spy';

type FragmentValue = string | null | undefined;
type FragmentWriteOrigin = 'scroll-spy' | 'intentional';

export type FragmentPublicationGuard = (value: FragmentValue) => boolean;

interface PendingFragmentWrite {
  readonly value: FragmentValue;
  readonly origin: FragmentWriteOrigin;
}

export interface LinkedRouteFragment extends WritableSignal<FragmentValue> {
  setScrollSpy(value: FragmentValue): void;
  setIntentional(value: FragmentValue): void;
  cancelPendingIntentionalPublication(): void;
  discardPendingScrollSpyPublication(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasOrigin(value: unknown): boolean {
  return isRecord(value) && value[MAGIC_SCROLL_ORIGIN_KEY] === MAGIC_SCROLL_ORIGIN_SCROLL_SPY;
}

/**
 * Classifies whether the supplied current Router navigation is a Magic Scroll fragment publication.
 * The imperative replacement trigger is checked before matching internal markers in both `info`
 * and `state`: state can be copied by an application, and Angular can forward `info` and
 * `replaceUrl` to a guard redirect without the original state. This is not a security check.
 *
 * @category Navigation
 */
export function isMagicScrollPublication(navigation: Navigation | null | undefined): boolean {
  return (
    navigation?.trigger === 'imperative' &&
    navigation.extras?.replaceUrl === true &&
    !navigation.extras.skipLocationChange &&
    hasOrigin(navigation.extras.info) &&
    hasOrigin(navigation.extras.state)
  );
}

function pathKey(router: Router, url: string): string {
  const tree = router.parseUrl(url);
  tree.fragment = null;
  tree.queryParams = {};
  return router.serializeUrl(tree);
}

/**
 * Creates an Angular signal synchronized bidirectionally with the URL fragment (#fragment).
 *
 * Reads the current route fragment as a writable signal (WritableSignal).
 * - Reading reacts to URL fragment changes through ActivatedRoute.fragment.
 * - Writing, for example fragmentSignal.set('anchor-id'), asynchronously updates the URL
 *   through Router.navigateByUrl with replaceUrl: true and origin tagging. This preserves query parameters
 *   and avoids adding a history entry for each scroll update while distinguishing scroll-spy updates from
 *   external user navigations.
 *
 * @returns A WritableSignal<string | null | undefined> linked to the URL fragment.
 * @example
 * ```ts
 * @Component({ ... })
 * export class MyViewComponent {
 *   // Initialize the signal
 *   protected readonly routeFragment = linkedRouteFragment();
 *
 *   onAnchorReached(anchorId: string) {
 *     // Update the URL fragment without adding history entries (#anchorId)
 *     this.routeFragment.set(anchorId);
 *   }
 * }
 * ```
 */
export function linkedRouteFragment(canPublish?: FragmentPublicationGuard): LinkedRouteFragment {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const destroyRef = inject(DestroyRef);
  const fragment = toSignal(route.fragment);

  const actualFragment = linkedSignal(() => fragment());
  const currentNavigation = router.currentNavigation;
  const events = router.events;
  const canProtectNavigation = typeof currentNavigation === 'function' && Boolean(events);
  let deferredPath: string | undefined;
  let pendingWrite: PendingFragmentWrite | undefined;
  let deferredWrite: PendingFragmentWrite | undefined;

  function writeFragment(value: FragmentValue, origin: FragmentWriteOrigin): void {
    const write = { value, origin };
    pendingWrite = write;
    if (deferredWrite?.value === value) deferredWrite = write;
    actualFragment.set(value);
    if (value === fragment()) {
      pendingWrite = undefined;
      deferredWrite = undefined;
      deferredPath = undefined;
    }
  }

  function discardPendingScrollSpyPublication(): void {
    const pendingSpyWrite = pendingWrite?.origin === 'scroll-spy' ? pendingWrite : undefined;
    const deferredSpyWrite = deferredWrite?.origin === 'scroll-spy' ? deferredWrite : undefined;
    if (!pendingSpyWrite && !deferredSpyWrite) return;

    if (pendingSpyWrite) pendingWrite = undefined;
    if (deferredSpyWrite) {
      deferredWrite = undefined;
      deferredPath = undefined;
    }

    const currentValue = untracked(actualFragment);
    const currentRouteValue = untracked(fragment);
    const discardedWrite = [deferredSpyWrite, pendingSpyWrite].find(
      (write) => write?.value === currentValue,
    );
    if (discardedWrite && currentValue !== currentRouteValue) {
      actualFragment.set(currentRouteValue);
    }
  }

  function cancelPendingIntentionalPublication(): void {
    if (deferredWrite?.origin !== 'intentional') return;
    pendingWrite = undefined;
    deferredWrite = undefined;
    deferredPath = undefined;
    actualFragment.set(untracked(fragment));
  }

  if (!canProtectNavigation) {
    console.warn(
      'ngx-magic-scroll: Router is missing currentNavigation() or events; protection against in-flight navigation is disabled.',
    );
  }

  if (canProtectNavigation) {
    events?.pipe(takeUntilDestroyed(destroyRef)).subscribe((event) => {
      if (event instanceof NavigationEnd) {
        const navigation = untracked(() => currentNavigation());
        if (navigation?.id === event.id && navigation.trigger === 'popstate') {
          // ActivatedRoute does not emit when history restores the same fragment. Explicitly
          // discard the old writable value so a pending spy cannot replace that history entry.
          deferredPath = undefined;
          pendingWrite = undefined;
          deferredWrite = undefined;
          actualFragment.set(untracked(fragment));
          return;
        }
        if (deferredPath === undefined) return;
        // A query-only navigation keeps the same route, so its scroll position remains relevant.
        const samePath = pathKey(router, event.urlAfterRedirects) === deferredPath;
        deferredPath = undefined;
        if (samePath) publishDeferredWhenNeeded();
        else {
          pendingWrite = undefined;
          deferredWrite = undefined;
        }
        return;
      }

      if (deferredPath === undefined) return;

      if (
        event instanceof NavigationCancel ||
        event instanceof NavigationError ||
        event instanceof NavigationSkipped
      ) {
        deferredPath = undefined;
        publishDeferredWhenNeeded();
      }
    });
  }

  function publish(value: string | null | undefined): void {
    if (canPublish && !untracked(() => canPublish(value))) {
      pendingWrite = undefined;
      deferredWrite = undefined;
      deferredPath = undefined;
      actualFragment.set(untracked(fragment));
      return;
    }

    const tree = router.createUrlTree([], {
      relativeTo: route,
      fragment: value ?? undefined,
      queryParamsHandling: 'preserve',
    });

    const state = typeof history === 'undefined' ? {} : history.state;
    router
      .navigateByUrl(tree, {
        replaceUrl: true,
        state: {
          ...state,
          [MAGIC_SCROLL_ORIGIN_KEY]: MAGIC_SCROLL_ORIGIN_SCROLL_SPY,
        },
        info: { [MAGIC_SCROLL_ORIGIN_KEY]: MAGIC_SCROLL_ORIGIN_SCROLL_SPY },
      })
      .catch((error: Error) => {
        console.log(`Cant set fragment ${value}`, error);
      });
  }

  /**
   * Defers the write while a foreign (user) navigation is in flight, because navigateByUrl would
   * supersede it. Only the current route identity is retained; the value stays in actualFragment.
   */
  function deferWhileForeignNavigation(): boolean {
    const navigation =
      typeof currentNavigation === 'function' ? untracked(() => currentNavigation()) : null;
    if (!canProtectNavigation || !navigation || isMagicScrollPublication(navigation)) return false;

    deferredPath = pathKey(router, router.url);
    const value = untracked(actualFragment);
    deferredWrite = pendingWrite?.value === value ? pendingWrite : undefined;
    return true;
  }

  function publishDeferredWhenNeeded(): void {
    // Let the Router finish the current event before starting a replacement fragment navigation.
    queueMicrotask(() => {
      if (destroyRef.destroyed) return;
      const value = untracked(actualFragment);
      if (value === untracked(fragment)) {
        pendingWrite = undefined;
        deferredWrite = undefined;
        deferredPath = undefined;
        return;
      }
      // A redirect, superseding navigation or another event subscriber may have started a new user
      // navigation in the meantime; keep waiting for that one instead of cancelling it.
      if (deferWhileForeignNavigation()) return;

      pendingWrite = undefined;
      deferredWrite = undefined;
      deferredPath = undefined;
      publish(value);
    });
  }

  effect(() => {
    const newFragment = actualFragment();
    const currentRouteFragment = fragment();
    if (currentRouteFragment === newFragment) {
      pendingWrite = undefined;
      deferredWrite = undefined;
      deferredPath = undefined;
      return;
    }

    if (deferWhileForeignNavigation()) return;

    pendingWrite = undefined;
    deferredWrite = undefined;
    deferredPath = undefined;
    publish(newFragment);
  });

  return Object.assign(actualFragment, {
    setScrollSpy: (value: FragmentValue) => writeFragment(value, 'scroll-spy'),
    setIntentional: (value: FragmentValue) => writeFragment(value, 'intentional'),
    cancelPendingIntentionalPublication,
    discardPendingScrollSpyPublication,
  });
}
