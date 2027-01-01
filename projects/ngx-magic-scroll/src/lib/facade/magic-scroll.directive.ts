import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  afterRenderEffect,
  computed,
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  Navigation,
  NavigationEnd,
  NavigationStart,
  Router,
} from '@angular/router';
import {
  HISTORY_POSITION_COORDINATOR,
  type HistoryPositionCoordinator,
  type HistoryPositionVisit,
} from '../navigation/history-position-coordinator';
import { isMagicScrollPublication, linkedRouteFragment } from '../navigation/linked-route-fragment';
import { injectScrollableParentElement } from '../navigation/inject-scrollable-parent';
import { NearestAnchorProvider } from '../navigation/nearest-anchor.provider';
import { ScrollOptions, ScrollService } from '../navigation/scroll-service';
import {
  MAGIC_SCROLL_OPTIONS,
  MagicScrollOptions,
  resolveMagicScrollOptions,
} from './magic-scroll-options';
import {
  getAnchorElements,
  getNearestPublicAnchor,
  isEligibleAnchor,
  isLocalAnchor,
} from './anchor-rules';
import { createRestorePositionTask, isPositionSnapshot } from './restore-position';
import { NO_SCROLL_SOURCE, readScrollSource, ScrollSource } from './scroll-source';
import { createWaitForAnchorTask, hasVisibleLayoutBox } from './wait-for-anchor';

/**
 * Per-action scroll options for programmatic navigation via {@link MagicScrollDirective.scrollTo}.
 * Top offsets and container scoping are resolved automatically by the directive facade.
 */
export type MagicScrollToOptions = Pick<
  ScrollOptions,
  'behavior' | 'topOffset' | 'ignoreWhenInView' | 'focus'
>;

/** JSON-serializable reading position relative to a public anchor in one scroll region. */
export interface MagicScrollPosition {
  /** Public anchor ID without a leading `#`. */
  readonly anchor: string;
  /** Signed distance from the current reading line to the anchor's top, in CSS pixels. */
  readonly displacement: number;
}

/** Options for an explicit reading-position restore in one scroll region. */
export interface MagicScrollRestorePositionOptions {
  /** Required cancellation signal, including while waiting or animating. */
  readonly signal: AbortSignal;
  /** Defaults to `instant`; reduced-motion preference overrides `smooth`. */
  readonly behavior?: 'instant' | 'smooth';
}

/** Outcome of an explicit reading-position restore, independent of router restoration. */
export type MagicScrollRestorePositionResult = {
  /** `completed` is within one CSS pixel; `clamped` settled at a physical scroll limit. */
  readonly status: 'completed' | 'clamped' | 'cancelled' | 'unavailable';
};

/** Options controlling a side-effect-free wait for an anchor to become measurable. */
export type MagicScrollWaitForAnchorOptions = {
  /** Required cancellation signal; aborting it resolves the wait as `cancelled`. */
  readonly signal: AbortSignal;
  /**
   * Cancels the wait on qualifying scroll input in this region's context.
   * Defaults to `false`; input in editable controls or foreign scroll regions does not qualify.
   */
  readonly cancelOnUserInteraction?: boolean;
};

/** Outcome of waiting for an anchor in one scroll region. */
export type MagicScrollWaitForAnchorResult =
  /** The target had a visible, measurable layout box when checked; it is not reserved. */
  | { readonly status: 'ready' }
  /** The request was aborted or cancelled by its region lifecycle or an opted-in interaction. */
  | { readonly status: 'cancelled' }
  /** A newer wait started in the same scroll region before this request completed. */
  | { readonly status: 'superseded' };

interface ActiveAnchorWait {
  readonly identity: symbol;
  readonly cancelOnUserInteraction: boolean;
  cancel(status: 'cancelled' | 'superseded'): void;
}

/** Read-only lifecycle state for the directive's current fragment restoration. */
export type MagicScrollRestorationStatus =
  | {
      readonly state: 'idle';
      readonly revision: number;
    }
  | {
      readonly state: 'pending';
      readonly revision: number;
      readonly destination: string;
    }
  | {
      readonly state: 'restored';
      readonly revision: number;
      readonly destination: string;
    }
  | {
      readonly state: 'cancelled';
      readonly revision: number;
      readonly destination: string;
      readonly reason: 'user-interaction';
    };

/**
 * Standard keyboard navigation keys that manipulate viewport scroll position.
 * Used by {@link MagicScrollDirective} to detect manual user scroll intent and cancel
 * pending automatic initial restorations prior to asynchronous data loading readiness.
 */
const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' ',
  'Spacebar',
  'Space',
]);

const OVERLAY_SCROLLBAR_EDGE_SIZE = 16;
const DESTINATION_HOLD_TOLERANCE = 1;

function isAtOverlayScrollbarEdge(
  position: number,
  start: number,
  end: number,
  direction: string,
): boolean {
  const edgeStart = direction === 'rtl' ? start : end - OVERLAY_SCROLLBAR_EDGE_SIZE;
  const edgeEnd = direction === 'rtl' ? start + OVERLAY_SCROLLBAR_EDGE_SIZE : end;
  return position >= edgeStart && position < edgeEnd;
}

/**
 * Determines whether an element is naturally focusable by default or possesses an explicit tabindex.
 */
function isNaturallyFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute('tabindex')) {
    return true;
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'button' || tag === 'select' || tag === 'textarea') {
    return !(el as HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement).disabled;
  }
  if (tag === 'input') {
    return (el as HTMLInputElement).type !== 'hidden' && !(el as HTMLInputElement).disabled;
  }
  if (tag === 'a' || tag === 'area') {
    return el.hasAttribute('href');
  }
  if (tag === 'iframe') {
    return true;
  }
  return false;
}

/**
 * Determines whether a keyboard event target is an interactive or editable text control.
 * Ensures typing and navigating within input fields, textareas, dropdowns, and contenteditable
 * areas do not mistakenly cancel pending initial scroll restoration.
 */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof Element)) return false;
  const tagName = target.tagName.toLowerCase();
  if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') return true;
  const editableHost = target.closest('[contenteditable]');
  const editableValue = editableHost?.getAttribute('contenteditable')?.toLowerCase();
  return Boolean(
    (target as HTMLElement).isContentEditable ||
    target.closest('input, textarea, select') ||
    editableValue === '' ||
    editableValue === 'true' ||
    editableValue === 'plaintext-only',
  );
}

/**
 * Complete facade directive coordinating anchor scrolling, two-tier route synchronization,
 * user-intent cancellation, data readiness restoration, and layout/data position preservation.
 * Use {@link MagicScrollDirective.capturePosition | capturePosition()} and
 * {@link MagicScrollDirective.restorePosition | restorePosition()} for explicit layout changes
 * in the same logical region without navigating.
 *
 * @remarks
 * ### Architectural Pillars:
 * 1. **Two-Tier Anchor State Model**:
 *    - `liveAnchor`: Immediate per-scroll evaluation representing the visible section currently in view.
 *      Used as the source of truth for immediate data and layout realignments.
 *    - `fragment` / `activeAnchor`: Debounced (default 500ms) URL router synchronization preventing browser
 *      history thrashing during continuous scrolling.
 * 2. **User Intent Detection & Cancellation**:
 *    - Captures manual user gestures (`wheel`, `touchstart`, `touchmove`, navigation `keydown`) occurring prior
 *      to asynchronous `scrollSource` readiness.
 *    - Invalidates pending delayed initial restorations so conscious user navigation is never overridden.
 *    - Safely excludes editable form controls (`<input>`, `<textarea>`, `contenteditable`).
 * 3. **Reactive Render Pipeline & Lifecycle Coordination**:
 *    - Sequenced `afterRenderEffect` execution blocks guarantee sticky header measurement and `ResizeObserver`
 *      monitoring are active before initial fragment restoration and data preservation execute.
 * 4. **Preservation & Realignment Engine**:
 *    - Automatic realignments (`preserve()`) on data updates and container/header resizes based on the live active section.
 * 5. **Container & Anchor Scoping**:
 *    - Automatic scroll container resolution (window vs scrollable element) and hierarchical anchor ownership isolation.
 *
 * @example
 * ```html
 * <div magicScroll #scroll="magicScroll" [scrollSource]="projects">
 *   <section id="project-1">...</section>
 *   <section id="project-2">...</section>
 * </div>
 * <button (click)="scroll.scrollTo('project-2')">Go to Project 2</button>
 * ```
 *
 * @category Directives
 */
@Directive({
  selector: '[magicScroll]',
  exportAs: 'magicScroll',
  providers: [NearestAnchorProvider],
  host: { '[attr.magicScroll]': '""' },
})
export class MagicScrollDirective {
  /**
   * Asynchronous data source or signal determining scroll readiness.
   * - When omitted (`NO_SCROLL_SOURCE`), initial restoration executes on the initial rendered DOM.
   * - When provided, initial restoration waits until `readScrollSource(source).ready === true`.
   *   Subsequent ready data updates trigger automatic position preservation when `restoreOnDataChange` is enabled.
   */
  readonly scrollSource = input<ScrollSource | typeof NO_SCROLL_SOURCE, ScrollSource>(
    NO_SCROLL_SOURCE,
    { transform: (value) => value },
  );

  /** Configuration overrides merged with global `provideMagicScroll` options. */
  readonly scrollOptions = input<MagicScrollOptions>({});

  private readonly defaults = inject(MAGIC_SCROLL_OPTIONS);
  private readonly options = computed(() =>
    resolveMagicScrollOptions(this.defaults, this.scrollOptions()),
  );
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly service = inject(ScrollService);
  private readonly nearest = inject(NearestAnchorProvider);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);

  /** Bidirectional route fragment synchronization signal (debounced URL writer and listener). */
  private readonly fragment = linkedRouteFragment((value) => this.canPublishPublicFragment(value));

  /** Initial route URL fragment snapshot captured upon directive instantiation. */
  private readonly route = inject(ActivatedRoute);
  private readonly initialAnchor = this.route.snapshot.fragment;

  private restorationRevision = 0;

  private readonly restorationStatusState = signal<MagicScrollRestorationStatus>(
    this.initialAnchor
      ? {
          state: 'pending',
          revision: this.restorationRevision,
          destination: this.initialAnchor,
        }
      : {
          state: 'idle',
          revision: this.restorationRevision,
        },
  );

  /** Current fragment restoration lifecycle, including the identity of a user-cancelled destination. */
  readonly restorationStatus = this.restorationStatusState.asReadonly();

  /** Dynamically measured header height via ResizeObserver. */
  private readonly measuredHeaderHeight = signal(0);

  /**
   * Real-time position target updated per scroll event, including eligible local anchors.
   * Serves as the source of truth for immediate data and layout realignments (`preserve`),
   * decoupling preservation from the debounced URL fragment signal.
   */
  private readonly liveAnchorState = signal<string | null>(this.initialAnchor);

  /** Read-only view of the current measured position target, independent of the public URL fragment. */
  readonly liveAnchor = this.liveAnchorState.asReadonly();

  /** Current URL anchor, suitable for active-navigation highlighting. */
  readonly activeAnchor = this.fragment.asReadonly();

  /** Measured header height, useful for sticky companion panels. */
  readonly headerHeight = this.measuredHeaderHeight.asReadonly();

  /** Complete effective top offset, including header height and configured gap. */
  readonly offset = computed(() => this.headerHeight() + this.options().headerOffset);

  /** Monotonically increasing revision counter triggering debounced URL fragment updates. */
  private readonly scrollRevision = signal(0);
  private discardedScrollRevision = 0;

  /** Flag indicating whether the initial restoration phase has been executed. */
  private initialized = false;

  /**
   * Flag indicating whether manual user interaction (wheel, touch, or navigation keys) occurred
   * before asynchronous data loading became ready. When true, delayed restoration is skipped.
   */
  private userInterrupted = false;

  /**
   * Region-local anchor-relative pixel displacement tracking the distance between
   * the active section's top boundary and the visible activation reading boundary.
   * Preserved during automatic reflows (data prepending, container/header resizing)
   * to keep the reader's view stable without jumping back to section headings.
   */
  private savedDisplacement = 0;

  /** Local positions belong to the measured field, not a later instance with the same ID. */
  private savedLocalAnchor?: HTMLElement;

  /** Pending destination anchor awaiting data readiness or DOM rendering. */
  private pendingDestination: string | null = this.initialAnchor ?? null;

  /**
   * Destination of the most recent deliberate navigation (`scrollTo`, deep link or external fragment).
   * It wins over geometry-based scroll-spy selection while it overlaps the visible reading area, so a
   * target that cannot reach the reading line (end of document, nested anchors) is not replaced.
   * Released by user scroll intent, by any other scroll that moves it relative to the reading line
   * (scrollbar drag, programmatic scrolling) or once the destination leaves the reading area.
   */
  private stickyDestination: string | null = null;

  /**
   * Displacement of {@link stickyDestination} from the top boundary once its navigation settled;
   * `undefined` until the destination was first measured inside the reading area.
   */
  private stickyDisplacement: number | undefined;

  private restorationScroll?: {
    readonly scrollable: Element;
    readonly scrollTop: number;
    readonly realign: boolean;
  };
  private pendingBrowserFragmentNavigation = false;

  /** Active {@link suspendPublication} holds; URL publication is skipped while greater than zero. */
  private publicationSuspensions = 0;

  /** Tracks the last fragment processed from route fragment synchronization. */
  private lastProcessedFragment = this.initialAnchor;
  private readonly navigationRevision = signal(0);
  private readonly passiveReorder = signal(false);
  private readonly pendingReset = signal<{ committed: boolean } | null>(null);

  private readonly target = signal<HTMLElement | Document | undefined>(undefined);
  private revealScroll?: {
    readonly scrollable: HTMLElement;
    scrollTop: number;
    settling: boolean;
    scrollbar?: 'held' | 'track' | 'released';
    endedWhilePressed?: boolean;
  };
  private scrollbarPress?: { readonly pointerId: number; readonly clientY: number };
  private timer?: ReturnType<typeof setTimeout>;
  /** Active DOM mutation observer used to retry pending scroll destinations once target anchor elements are inserted. */
  private retryObserver?: MutationObserver;
  /** Timeout timer bounding the lifetime of destination retries to prevent memory leaks from non-existent anchors. */
  private retryTimeoutTimer?: ReturnType<typeof setTimeout>;
  private activeAnchorWait?: ActiveAnchorWait;
  /** Handle for the active coalesced requestAnimationFrame layout correction. */
  private layoutCorrectionFrameId?: number;
  private passiveReorderLayoutSettlement?: 'awaiting-observer' | (() => void);
  /** Cleanups for elements given temporary tabindex="-1" to restore DOM state on blur or directive destruction. */
  private readonly temporaryTabindexCleanups = new Set<() => void>();
  /** Target element pending focus transfer after smooth scroll completion. */
  private pendingFocusTarget?: HTMLElement;
  /** Active scrollend event handler waiting for smooth scroll completion. */
  private scrollEndHandler?: () => void;
  /** Active EventTarget on which scrollEndHandler was registered. */
  private scrollEndTarget?: EventTarget;
  /** Safety timeout preventing a missed scrollend event from retaining a pending focus request. */
  private focusTimeoutTimer?: ReturnType<typeof setTimeout>;
  /** Element focused when the pending focus transfer was initiated. */
  private focusInitiator?: Element | null;
  private smoothNavigation?: 'programmatic' | 'native-fragment';
  /** Flag indicating a deferred layout preservation request while smooth navigation was active. */
  private pendingLayoutPreservation = false;
  /** Active scrollend event handler for programmatic smooth navigation settlement. */
  private smoothNavEndHandler?: () => void;
  /** Event target on which smoothNavEndHandler was registered. */
  private smoothNavTarget?: EventTarget;
  /** Safety timeout timer preventing smooth navigation lock if scrollend does not fire. */
  private smoothNavTimeoutTimer?: ReturnType<typeof setTimeout>;
  /** Active frame of the cancellable animation replacing browser-owned fragment scrolling. */
  private nativeScrollFrameId?: number;
  private nativeCompletionScroll?: {
    readonly target: HTMLElement | Document;
    readonly scrollable: Element;
    readonly scrollTop: number;
    readonly scrollLeft: number;
  };
  private positionRestore?: ReturnType<typeof createRestorePositionTask>;
  private historyRegion?: {
    key: string;
    coordinator: HistoryPositionCoordinator;
    registration: ReturnType<HistoryPositionCoordinator['register']>;
  };
  private historyVisit?: HistoryPositionVisit;
  private historyOverride?: HistoryPositionVisit['requestId'];
  private historyCaptureBlocked = false;
  private deferredHistoryDestination?: { target: string | null; browserFragment: boolean };
  private readonly historyFallbackRevision = signal(0);
  private readonly historyAnchor = signal<string | null>(null);
  private readonly historyDataReady = computed(() => readScrollSource(this.scrollSource()).ready);
  private readonly historyAnchorAbsent = computed(() => {
    const anchor = this.historyAnchor();
    const options = this.options().historyPosition;
    return anchor !== null && options !== false && options.isAnchorAbsent?.(anchor) === true;
  });
  private positionRestoreScroll?: {
    readonly target: HTMLElement | Document;
    readonly scrollable: HTMLElement;
    readonly top: number;
    readonly left: number;
  };
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    const destroyRef = this.destroyRef;
    const router = this.router;
    const initialNavigationId = this.currentNavigation()?.id;
    let previousUrl = router.url;
    router.events?.pipe(takeUntilDestroyed(destroyRef)).subscribe((event) => {
      if (event instanceof NavigationStart) {
        if (isMagicScrollPublication(this.currentNavigation())) return;
        this.deferredHistoryDestination = undefined;
        if (this.historyRegion && event.navigationTrigger === 'popstate')
          this.discardPendingPublication();
        this.positionRestore?.cancel();
        this.nativeCompletionScroll = undefined;
        if (!this.pendingReset()) return;
        // A same-fragment query navigation can be the update itself. Do not infer reset intent
        // from that navigation; only a competing destination can supersede this explicit request.
        const destination = router.parseUrl(event.url);
        const fragmentChanged = destination.fragment !== this.lastProcessedFragment;
        const previous = router.parseUrl(previousUrl);
        destination.fragment = previous.fragment = null;
        destination.queryParams = previous.queryParams = {};
        if (
          event.navigationTrigger === 'popstate' ||
          fragmentChanged ||
          router.serializeUrl(destination) !== router.serializeUrl(previous)
        ) {
          this.pendingReset.set(null);
        }
        return;
      }
      if (!(event instanceof NavigationEnd)) return;
      const nav = this.currentNavigation();
      if (nav?.id !== event.id) return;
      const before = router.parseUrl(previousUrl);
      const after = router.parseUrl(event.urlAfterRedirects);
      previousUrl = event.urlAfterRedirects;
      const target = after.fragment;
      const previous = this.lastProcessedFragment;
      this.lastProcessedFragment = target;
      if (isMagicScrollPublication(nav)) return;

      // A new region already captured this navigation's snapshot. For a reused region,
      // history still represents an explicit destination even when its fragment did not change.
      if (event.id === initialNavigationId) return;
      if (nav.trigger === 'popstate' || target !== previous) {
        const browserTriggered = nav.trigger === 'popstate' || nav.trigger === 'hashchange';
        before.fragment = after.fragment = null;
        this.pendingReset.set(null);
        const browserFragment =
          browserTriggered &&
          target !== previous &&
          router.serializeUrl(before) === router.serializeUrl(after);
        if (nav.trigger === 'popstate' && this.historyRegion) {
          this.deferredHistoryDestination = { target, browserFragment };
        } else {
          this.prepareRouteDestination(target, browserFragment);
        }
        this.navigationRevision.set(event.id);
        return;
      }

      const options = this.options();
      if (!options.restoreOnDataChange && !options.preserveOnLayoutChange) {
        before.fragment = after.fragment = null;
        const queryChanged = router.serializeUrl(before) !== router.serializeUrl(after);
        before.queryParams = after.queryParams = {};
        if (queryChanged && router.serializeUrl(before) === router.serializeUrl(after)) {
          this.prepareRouteDestination(null);
          this.passiveReorder.set(true);
          this.passiveReorderLayoutSettlement = 'awaiting-observer';
          this.navigationRevision.set(event.id);
        }
      }
    });
    afterNextRender(() => {
      this.refreshTarget();
      this.document.defaultView?.addEventListener('resize', this.onResize);
    });
    destroyRef.onDestroy(() => {
      this.historyRegion?.registration.unregister();
      this.positionRestore?.cancel();
      this.positionRestoreScroll = undefined;
      this.cancelActiveAnchorWait('cancelled');
      this.pendingReset.set(null);
      this.detachListeners();
      this.document.defaultView?.removeEventListener('resize', this.onResize);
      this.discardPendingPublication();
      this.stickyDestination = null;
      this.cancelDestinationRetry();
      this.cancelScheduledFocus();
      this.cancelLayoutPreservation();
      this.cancelPassiveReorderLayoutSettlement();
      this.cancelSmoothNavigation();
      for (const cleanup of this.temporaryTabindexCleanups) {
        cleanup();
      }
      this.temporaryTabindexCleanups.clear();
      this.pendingDestination = null;
    });

    // Phase 1: Header measurement & ResizeObserver tracking.
    // Sequenced first so accurate header dimensions and offsets are available before initial restoration.
    afterRenderEffect((onCleanup) => {
      const selector = this.options().headerSelector;
      const header = selector ? this.document.querySelector<HTMLElement>(selector) : null;
      const measure = () => {
        const height = header?.getBoundingClientRect().height ?? 0;
        if (height !== this.headerHeight()) {
          this.measuredHeaderHeight.set(height);
          this.positionRestore?.layoutChanged();
          if (this.options().preserveOnResize) this.scheduleLayoutPreservation();
        }
      };
      untracked(measure);
      if (header && typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(measure);
        observer.observe(header);
        onCleanup(() => observer.disconnect());
      }
    });

    // Phase 1b: Region and anchor layout reflow observation & animation frame coalesced preservation.
    // Observes host dimensions and region-owned anchors when preserveOnLayoutChange is enabled,
    // coalescing rapid asynchronous layout changes (e.g. image loads, accordion expansions)
    // into a single preservation per frame.
    afterRenderEffect((onCleanup) => {
      this.scrollSource();
      if (
        this.options().preserveOnLayoutChange &&
        typeof ResizeObserver !== 'undefined' &&
        typeof window !== 'undefined'
      ) {
        const observedDimensions = new Map<Element, { width: number; height: number }>();
        const measureAndStore = (el: Element) => {
          const rect = el.getBoundingClientRect();
          const dims = { width: rect.width, height: rect.height };
          observedDimensions.set(el, dims);
          return dims;
        };

        const observer = new ResizeObserver((entries?: ResizeObserverEntry[]) => {
          let hasRealChange = false;
          if (!entries || !Array.isArray(entries) || entries.length === 0) {
            hasRealChange = true;
          } else {
            for (const entry of entries) {
              const target = entry.target;
              const prev = observedDimensions.get(target);
              const rect = (target as HTMLElement).getBoundingClientRect?.();
              const width = entry.contentRect?.width ?? rect?.width ?? 0;
              const height = entry.contentRect?.height ?? rect?.height ?? 0;
              if (!prev) {
                observedDimensions.set(target, { width, height });
              } else if (prev.width !== width || prev.height !== height) {
                observedDimensions.set(target, { width, height });
                hasRealChange = true;
              }
            }
          }
          if (hasRealChange) {
            if (this.passiveReorderLayoutSettlement === undefined) {
              this.scheduleLayoutPreservation();
            } else {
              this.onScroll();
              this.schedulePassiveReorderLayoutSettlement();
            }
          }
        });

        measureAndStore(this.host);
        observer.observe(this.host);
        for (const anchor of this.anchors()) {
          measureAndStore(anchor);
          observer.observe(anchor);
        }
        if (this.passiveReorderLayoutSettlement !== undefined) {
          this.schedulePassiveReorderLayoutSettlement();
        }

        onCleanup(() => {
          observer.disconnect();
          observedDimensions.clear();
          this.cancelLayoutPreservation();
        });
      }
    });

    // Preserve on viewport size changes even when content-driven layout preservation is disabled.
    afterRenderEffect((onCleanup) => {
      if (!this.options().preserveOnResize || typeof ResizeObserver === 'undefined') return;
      const scrollTarget = this.target();
      const target = scrollTarget instanceof HTMLElement ? scrollTarget : this.host;
      let previous = target.getBoundingClientRect();
      const observer = new ResizeObserver(() => {
        const current = target.getBoundingClientRect();
        // A document-scrolling region is observed for width only: its height is content, not viewport.
        const changed =
          previous.width !== current.width ||
          (target === scrollTarget && previous.height !== current.height);
        previous = current;
        if (changed) this.scheduleLayoutPreservation();
      });
      observer.observe(target);
      onCleanup(() => observer.disconnect());
    });

    // Phase 2: Asynchronous scrollSource readiness, initial restoration, and data-change preservation.
    // Untracked execution guarantees execution triggers strictly on scrollSource readiness transitions.
    //
    // Note for developers: When scrollSource resolves (e.g. data loaded), target DOM elements may not
    // yet be rendered into the DOM (e.g. inside @for loops or child components).
    // Rather than discarding pendingDestination when execute() returns false (element not found),
    // we retain pendingDestination and schedule a bounded DOM MutationObserver retry to execute
    // immediately once child elements/anchor attributes are attached to the host DOM.
    afterRenderEffect(() => {
      this.navigationRevision();
      this.historyFallbackRevision();
      // Resolve the visit before the fragment path (including initial rendering of a new region).
      if (this.syncHistoryPosition()) return;
      const source = this.scrollSource();
      const state = readScrollSource(source);
      if (!state.ready) return;
      untracked(() => {
        if (!this.initialized) {
          this.initialized = true;
          if (!this.userInterrupted) {
            if (!this.tryExecutePendingDestination(this.options().behavior.restoration)) {
              if (this.pendingDestination) this.scheduleDestinationRetry();
            }
          } else {
            const nearest = this.calculateNearestAnchor() ?? null;
            this.liveAnchorState.set(nearest);
            if (nearest) this.updateSavedDisplacement(nearest);
            this.cancelDestinationRetry();
          }
        } else {
          if (this.pendingDestination && !this.userInterrupted) {
            if (!this.tryExecutePendingDestination(this.options().behavior.restoration)) {
              this.scheduleDestinationRetry();
            }
          } else if (this.passiveReorder()) {
            this.onScroll();
          } else if (source !== NO_SCROLL_SOURCE && this.options().restoreOnDataChange) {
            this.preserve();
          }
        }
      });
    });

    afterRenderEffect(() => {
      if (!this.pendingReset()?.committed || !readScrollSource(this.scrollSource()).ready) return;
      untracked(() => {
        this.pendingReset.set(null);
        this.prepareRouteDestination(null);
        const scrollable =
          this.scrollable() ?? this.document.scrollingElement ?? this.document.documentElement;
        // An anchor may sit below padding or a header. Reset the scroll offset itself and let
        // the normal spy choose a visible anchor, including when no scroll event will be emitted.
        this.revealScroll = undefined;
        scrollable.scrollTo({ top: 0, behavior: 'instant' });
        this.onScroll();
      });
    });

    // Data can become ready before a child renders the reordered cards. Remeasure on child
    // mutations too; unlike a destination retry, this path never calls ScrollService.
    afterRenderEffect((onCleanup) => {
      if (!this.passiveReorder()) return;
      const observer = new MutationObserver(() => {
        if (readScrollSource(this.scrollSource()).ready) this.onScroll();
      });
      observer.observe(this.host, { childList: true, subtree: true });
      onCleanup(() => observer.disconnect());
    });

    // Phase 3: Route fragment synchronization to liveAnchor and external navigation handling.
    // When the route fragment changes externally (e.g., router navigation), synchronize liveAnchor
    // and trigger scroll restoration to the target element. If the target DOM element is not yet attached,
    // pendingDestination is preserved and scheduled for retry via MutationObserver.
    const routeFragment = toSignal(this.route.fragment, { initialValue: this.initialAnchor });
    effect(() => {
      const frag = routeFragment();
      untracked(() => {
        // The real Router's fragment stream may emit during activation, before NavigationEnd.
        // Standalone route-fragment updates (without a navigation ID) still use this fallback.
        const nav = this.currentNavigation();
        if (nav?.id !== undefined || frag === this.lastProcessedFragment) return;
        this.lastProcessedFragment = frag;
        this.liveAnchorState.set(frag);

        if (frag) {
          if (!isMagicScrollPublication(nav)) {
            this.pendingReset.set(null);
            this.prepareRouteDestination(frag);
            const source = this.scrollSource();
            const state = readScrollSource(source);
            if (this.initialized && state.ready) {
              if (!this.tryExecutePendingDestination(this.options().behavior.restoration)) {
                this.scheduleDestinationRetry();
              }
            } else {
              this.cancelDestinationRetry();
            }
          }
        } else {
          this.pendingReset.set(null);
          this.prepareRouteDestination(null);
        }
      });
    });

    // Phase 4: Scroll revision debounced publication to URL fragment.
    // Re-evaluates nearest anchor and commits it to the URL router after debounce delay.
    effect(() => {
      const revision = this.scrollRevision();
      if (
        !revision ||
        revision <= this.discardedScrollRevision ||
        this.positionRestore !== undefined ||
        this.publicationSuspensions > 0 ||
        untracked(this.pendingReset) ||
        this.layoutCorrectionFrameId !== undefined
      )
        return;
      const anchor = this.resolveActiveAnchor();
      if (anchor) {
        this.setLocalFragment(anchor);
      }
    });
  }

  /**
   * Discards a debounced scroll-spy URL publication that has not been committed yet.
   *
   * @remarks
   * Use this before orchestrating a navigation of your own (for example closing a dialog and then
   * routing to a target) so that a publication scheduled by earlier scroll events cannot replace the
   * new destination. Later scroll events schedule publications again as usual.
   * Deliberate navigations through {@link scrollTo} or the router discard pending publications automatically.
   */
  discardPendingPublication(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.discardedScrollRevision = this.scrollRevision();
    this.fragment.discardPendingScrollSpyPublication();
  }

  /**
   * Suspends scroll-spy URL publication until the returned resume function is called.
   *
   * @returns An idempotent function that releases this suspension.
   *
   * @remarks
   * While at least one suspension is active, the debounced scroll-spy does not write the URL fragment;
   * `liveAnchor`-based position preservation and {@link scrollTo} keep working. Suspensions nest. Pending
   * publications are discarded when suspending; resuming does not publish immediately — the next scroll
   * event schedules a regular debounced publication. Always resume, for example in a `finally` block.
   *
   * @example
   * ```ts
   * const resume = scroll.suspendPublication();
   * try {
   *   await dialogRef.afterClosed();
   *   await router.navigate([], { fragment: 'project-2' });
   * } finally {
   *   resume();
   * }
   * ```
   */
  suspendPublication(): () => void {
    this.discardPendingPublication();
    this.publicationSuspensions++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.publicationSuspensions--;
    };
  }

  /**
   * Determines whether the active router navigation was initiated internally by scroll-spy.
   */
  private currentNavigation(): Navigation | null {
    const raw =
      typeof this.router.getCurrentNavigation === 'function'
        ? (this.router.getCurrentNavigation() ?? this.router.lastSuccessfulNavigation)
        : this.router.lastSuccessfulNavigation;
    return typeof raw === 'function' ? (raw as () => Navigation | null)() : (raw ?? null);
  }

  private syncHistoryPosition(): boolean {
    const options = this.options().historyPosition;
    const key = options ? options.regionKey.trim() || undefined : undefined;
    if (key !== this.historyRegion?.key) {
      this.historyRegion?.registration.unregister();
      if (this.historyAnchor()) this.positionRestore?.cancel();
      this.historyAnchor.set(null);
      this.historyRegion = undefined;
      this.historyVisit = undefined;
      if (key) {
        const coordinator = this.injector.get(HISTORY_POSITION_COORDINATOR);
        if (coordinator) {
          const registration = coordinator.register(
            key,
            () => {
              if (!this.historyCaptureBlocked && this.canCaptureHistory())
                return this.capturePosition();
              return null;
            },
            () =>
              this.scrollable() ?? this.document.scrollingElement ?? this.document.documentElement,
          );
          this.historyRegion = { key, coordinator, registration };
        }
      }
    }
    const region = this.historyRegion;
    // NavigationEnd can still see the source options of a reused view. Consume
    // the deferred destination once, after Angular has bound the destination.
    const deferred = this.deferredHistoryDestination;
    this.deferredHistoryDestination = undefined;
    if (!region) {
      if (deferred) this.prepareRouteDestination(deferred.target, deferred.browserFragment);
      return false;
    }
    region.coordinator.ensureEntry();
    const visit = region.coordinator.visit();
    if (!visit) return true;
    const unique = region.registration.unique();

    if (this.historyVisit !== visit) {
      this.historyAnchor.set(null);
      this.historyVisit = visit;
      if (visit.continuation) {
        // Observe future data changes without treating this continuation as one.
        const ready = readScrollSource(this.scrollSource()).ready;
        if (ready && !this.historyCaptureBlocked && this.canCaptureHistory()) {
          region.registration.record(untracked(() => this.capturePosition()));
        }
        return true;
      }
      this.historyCaptureBlocked = false;
      if (visit.traversal) {
        this.historyCaptureBlocked = true;
        if (this.historyOverride === visit.requestId) {
          this.pendingDestination = null;
          this.cancelDestinationRetry();
          return true;
        }
        const snapshot = region.registration.snapshot(visit);
        const fragment = this.route.snapshot.fragment;
        const browserFragment = deferred?.browserFragment ?? false;
        if (!snapshot) {
          this.historyCaptureBlocked = false;
          this.prepareRouteDestination(fragment, browserFragment);
        } else {
          this.pendingReset.set(null);
          this.prepareRouteDestination(null);
          this.initialized = true;
          this.historyAnchor.set(snapshot.anchor);
          const isCurrent = () =>
            !visit.signal.aborted &&
            !this.destroyRef.destroyed &&
            this.historyRegion === region &&
            region.registration.unique() &&
            this.historyOverride !== visit.requestId;
          void untracked(() =>
            this.runPositionRestore(
              snapshot,
              {
                signal: visit.signal,
                behavior: this.options().behavior.restoration === 'smooth' ? 'smooth' : 'instant',
              },
              { isCurrent, ownsPort: region.registration.ownsPort },
            ),
          ).then(({ status }) => {
            if (this.historyVisit !== visit || this.historyRegion !== region) return;
            this.historyAnchor.set(null);
            if (!isCurrent() || status === 'cancelled') return;
            this.historyCaptureBlocked = false;
            if (status === 'unavailable') {
              this.prepareRouteDestination(fragment, browserFragment);
              this.historyFallbackRevision.update((revision) => revision + 1);
            }
          });
        }
      }
    }
    if (this.historyAnchor()) {
      // Track both signals even when the application keeps the same cached DOM on screen.
      if (this.historyDataReady()) this.historyAnchorAbsent();
      if (!unique) this.positionRestore?.cancel();
      return true;
    }
    return false;
  }

  private canCaptureHistory(): boolean {
    return (
      this.initialized &&
      !this.positionRestore &&
      !this.pendingDestination &&
      !this.pendingReset() &&
      this.historyVisit === this.historyRegion?.coordinator.visit()
    );
  }

  private supersedeHistoryPosition(): void {
    this.historyOverride = this.historyRegion?.coordinator.currentRequestId();
  }

  private prepareRouteDestination(target: string | null, browserFragmentNavigation = false): void {
    this.positionRestore?.cancel();
    this.positionRestoreScroll = undefined;
    if (target) this.cancelActiveAnchorWait('cancelled');
    this.passiveReorder.set(false);
    this.cancelPassiveReorderLayoutSettlement();
    this.discardPendingPublication();
    this.prepareRevealForNavigation();
    this.restorationScroll = undefined;
    this.stickyDestination = null;
    this.cancelScheduledFocus();
    this.cancelLayoutPreservation();
    // Keep the retargeting context, but never drive the old destination while a new one waits.
    if (!target || this.smoothNavigation !== 'native-fragment') this.cancelSmoothNavigation();
    else this.cancelNativeScrollFrame();
    this.pendingBrowserFragmentNavigation = browserFragmentNavigation;
    this.pendingLayoutPreservation = false;
    this.savePosition(0);
    this.userInterrupted = false;
    this.pendingDestination = target;
    this.beginRestoration(target);
    this.liveAnchorState.set(target);
    this.cancelDestinationRetry();
  }

  private cancelActiveAnchorWait(status: 'cancelled' | 'superseded'): void {
    const request = this.activeAnchorWait;
    if (!request) return;
    this.activeAnchorWait = undefined;
    request.cancel(status);
  }

  private beginRestoration(destination: string | null): void {
    this.restorationRevision++;
    this.restorationStatusState.set(
      destination
        ? { state: 'pending', revision: this.restorationRevision, destination }
        : { state: 'idle', revision: this.restorationRevision },
    );
  }

  private completeRestoration(destination: string, revision: number): void {
    const status = this.restorationStatusState();
    if (
      status.state !== 'pending' ||
      status.destination !== destination ||
      status.revision !== revision
    ) {
      return;
    }
    this.restorationStatusState.set({
      state: 'restored',
      revision: status.revision,
      destination,
    });
  }

  private cancelRestorationForUserIntent(): void {
    const status = this.restorationStatusState();
    if (status.state !== 'pending' || status.destination !== this.pendingDestination) return;
    this.restorationStatusState.set({
      state: 'cancelled',
      revision: status.revision,
      destination: status.destination,
      reason: 'user-interaction',
    });
  }

  // Shared by public ID resolution and fragment publication; keep the lookup region-scoped.
  private getPublicAnchorForId(id: string): HTMLElement | undefined {
    const target = this.anchors().find((anchor) => anchor.id === id);
    return target?.isConnected
      ? getNearestPublicAnchor(target, this.host, this.options())
      : undefined;
  }

  private canPublishPublicFragment(value: string | null | undefined): boolean {
    if (this.historyRegion && !this.historyRegion.coordinator.visit()) return false;
    return Boolean(value && this.getPublicAnchorForId(value)?.id === value);
  }

  private setLocalFragment(value: string): void {
    // Untracked: phase 4 must only re-run on scroll revisions, never on fragment changes.
    const publicAnchor = this.getPublicAnchorForId(value);
    if (!publicAnchor) {
      this.fragment.discardPendingScrollSpyPublication();
      return;
    }
    if (publicAnchor.id === untracked(() => this.fragment())) return;
    this.fragment.setScrollSpy(publicAnchor.id);
  }

  /**
   * Requests an instant reset of the owning scroll container after an explicit content update.
   * Return true from `update` when the new state is committed, or false to skip the reset (for
   * example, when Router navigation is cancelled). Errors propagate without scheduling a reset.
   *
   * The returned promise tracks the update, not the scroll. The reset runs after Angular renders
   * with a ready `scrollSource`. For separately rendered content, keep that source unready until
   * the new view is ready. Focus stays where it is and the normal scroll spy reconciles the URL.
   * A newer reset, destination, user scroll gesture or directive destruction cancels pending work.
   */
  async resetToStartAfter(update: () => boolean | Promise<boolean>): Promise<void> {
    this.supersedeHistoryPosition();
    this.positionRestore?.cancel();
    const request = { committed: false };
    this.pendingReset.set(request);
    this.discardPendingPublication();
    this.cancelLayoutPreservation();
    this.cancelScheduledFocus();
    let committed = false;
    try {
      committed = await update();
    } finally {
      if (this.pendingReset() === request) {
        this.pendingReset.set(committed ? { committed: true } : null);
        if (!committed) this.onScroll();
      }
    }
  }

  /**
   * Synchronously reveals an already rendered target within this region without changing URL state.
   *
   * @param target - An eligible anchor ID (with or without `#`) or a descendant HTMLElement.
   * @returns `true` only when the region's scroll position actually changed.
   *
   * @remarks
   * Visible targets, missing or unrendered targets, and elements owned by another region return
   * `false`. This operation never transfers focus or changes restoration state.
   */
  reveal(target: string | HTMLElement): boolean {
    const view = this.document.defaultView;
    if (!view) return false;

    let targetEl: HTMLElement | undefined;
    if (typeof target === 'string') {
      const clean = target.replace(/^#/, '');
      targetEl = this.anchors().find((el) => el.id === clean);
    } else {
      if (
        target.ownerDocument !== this.document ||
        target === this.host ||
        !this.host.contains(target) ||
        target.closest('[magicScroll]') !== this.host
      ) {
        return false;
      }
      targetEl = target;
    }

    if (!targetEl?.isConnected) return false;

    const result = this.service.revealElement(targetEl, {
      scrollable: this.scrollable(),
      topOffset: this.offset(),
      bottomOffset: this.options().bottomOffset,
    });
    if (!result) return false;

    this.supersedeHistoryPosition();
    this.positionRestore?.cancel();

    this.discardPendingPublication();
    this.restorationScroll = undefined;
    this.cancelScheduledFocus();
    this.refreshTarget();
    this.cancelLayoutPreservation();
    const wasSmoothNavigating = this.smoothNavigation !== undefined;
    const settling = result.moved || this.revealScroll?.settling === true;
    this.revealScroll = {
      scrollable: result.scrollable,
      scrollTop: result.scrollTop,
      settling,
      scrollbar: settling && this.scrollbarPress ? 'held' : undefined,
    };
    if (!result.moved && wasSmoothNavigating) {
      result.scrollable.scrollTo({ top: result.scrollTop, behavior: 'instant' });
    }
    this.cancelSmoothNavigation();
    this.pendingLayoutPreservation = false;
    if (result.moved) {
      const anchor = this.resolveActiveAnchor();
      if (anchor) {
        this.liveAnchorState.set(anchor);
        this.updateSavedDisplacement(anchor);
      }
    }
    return result.moved;
  }

  /**
   * Waits for an anchor owned by this region to become connected and measurable without navigating.
   *
   * @param anchor - Target anchor ID (with or without a leading `#`); local targets follow the same
   *   eligibility rules as {@link scrollTo}.
   * @param options - Required abort signal and optional cancellation on qualifying user scroll input.
   * @returns `ready` when the target has a visible, measurable layout box, `cancelled` when this wait
   *   is cancelled, or `superseded` when a newer wait starts in this region.
   *
   * @remarks
   * The target may be outside the viewport. Missing or currently unmeasurable targets remain pending
   * without a timeout until the signal or region lifecycle cancels the request. A signal already
   * aborted when called resolves as `cancelled` and does not replace an active wait. Starting any
   * later wait in this region supersedes the earlier one, even when both use the same ID; other regions
   * are independent.
   *
   * `ready` records a measurement moment, not a reservation of the DOM node. Callers should verify
   * their request identity and signal after awaiting, then use {@link scrollTo} to resolve the current
   * target; that call can return `false` if the node is no longer available. `cancelled` also covers
   * server-side rendering, directive destruction, a new external route destination for this region,
   * and qualifying user scroll input when `cancelOnUserInteraction` is enabled.
   *
   * Waiting does not scroll, focus, load data, update the URL or history, or change restoration state.
   *
   * @category Navigation
   */
  waitForAnchor(
    anchor: string,
    options: MagicScrollWaitForAnchorOptions,
  ): Promise<MagicScrollWaitForAnchorResult> {
    if (options.signal.aborted || !this.document.defaultView) {
      return Promise.resolve({ status: 'cancelled' });
    }

    // Only a valid, non-aborted browser request replaces the active wait in this directive's region.
    this.cancelActiveAnchorWait('superseded');
    const identity = Symbol();
    const id = anchor.replace(/^#/, '');
    const task = createWaitForAnchorTask({
      document: this.document,
      host: this.host,
      injector: this.injector,
      signal: options.signal,
      // The helper may finish only while this request still owns the region's latest-wins slot.
      isCurrent: () => this.activeAnchorWait?.identity === identity,
      findTarget: () => this.anchors().find((element) => element.id === id),
    });
    const request: ActiveAnchorWait = {
      identity,
      cancelOnUserInteraction: options.cancelOnUserInteraction ?? false,
      cancel: task.cancel,
    };
    this.activeAnchorWait = request;
    request.cancel = task.cancel;
    void task.promise.then(() => {
      if (this.activeAnchorWait === request) this.activeAnchorWait = undefined;
    });
    task.start();
    return task.promise;
  }

  /**
   * Resolves the current public anchor ID for a target without performing navigation.
   *
   * @param id - An eligible target ID, optionally with one leading `#`.
   * @returns The public anchor ID without `#`, or `null` when the target is unavailable or has no
   *   eligible public ancestor in this region.
   *
   * @remarks
   * This read-only query checks the current DOM and options on every call. It does not scroll,
   * focus, change URL/history or signals, schedule corrections, wait for rendering, or cache a result.
   * It shares the region-scoped lookup used for fragment publication and reports only the current
   * public ID; creating and copying a link remain the consumer's responsibility.
   *
   * @category Anchors
   */
  resolvePublicAnchor(id: string): string | null {
    const clean = id.replace(/^#/, '');
    return this.getPublicAnchorForId(clean)?.id ?? null;
  }

  /**
   * Measures the current reading position without scrolling, focusing or publishing a fragment.
   * Prefers a deliberate navigation or restore target while it still overlaps the reading area
   * and its measured displacement is within one CSS pixel of the established hold. Otherwise,
   * selects geometrically among measurable anchors. A local winner contributes its nearest
   * eligible public ancestor's geometry.
   *
   * @returns A snapshot of the current public anchor, or `null` when none can be measured.
   * @category Navigation
   */
  capturePosition(): MagicScrollPosition | null {
    if (!this.document.defaultView) return null;
    const offset = this.measurePositionOffset();
    const anchors = this.anchors();
    const winner =
      this.getHeldReadingAnchor(anchors, offset) ?? this.getGeometricReadingAnchor(anchors, offset);
    const target = winner && getNearestPublicAnchor(winner, this.host, this.options());
    if (
      !target ||
      target.id.startsWith('#') ||
      !hasVisibleLayoutBox(target, this.host, this.document)
    )
      return null;
    const { displacement } = this.measureAnchorPosition(target, offset);
    return Number.isFinite(displacement) ? { anchor: target.id, displacement } : null;
  }

  private getHeldReadingAnchor(
    anchors: readonly HTMLElement[],
    offset: number,
  ): HTMLElement | undefined {
    const { stickyDestination, stickyDisplacement } = this;
    if (stickyDestination === null || stickyDisplacement === undefined) return undefined;
    const target = anchors.find((el) => el.id === stickyDestination);
    if (!target || !hasVisibleLayoutBox(target, this.host, this.document)) return undefined;
    const displacement = this.measureReadingAreaDisplacement(target, offset);
    return displacement !== undefined &&
      Math.abs(displacement - stickyDisplacement) <= DESTINATION_HOLD_TOLERANCE
      ? target
      : undefined;
  }

  private getGeometricReadingAnchor(
    anchors: readonly HTMLElement[],
    offset: number,
  ): HTMLElement | undefined {
    const candidates = anchors.filter((el) => hasVisibleLayoutBox(el, this.host, this.document));
    const active = this.calculateNearestAnchor(candidates, offset);
    return candidates.find((el) => el.id === active);
  }

  /**
   * Restores a snapshot captured in this logical scroll region without changing focus, URL or history.
   * Waits for the exact public anchor to become measurable, with no timeout while waiting.
   *
   * @param position - A JSON-compatible snapshot, including its signed CSS-pixel displacement.
   * @param options - Required abort signal and optional scroll behavior.
   * @returns `completed` within one CSS pixel, `clamped` at a physical scroll limit, `unavailable`
   *   for invalid data or an ineligible or lost target, or `cancelled` on abort, supersession,
   *   qualifying user input, navigation, destruction or server-side rendering.
   * @remarks Explicit restoration is independent of automatic layout preservation and does not
   *   change {@link restorationStatus}. Normal scroll-spy publication resumes on later independent
   *   scroll movement. The snapshot preserves a pixel distance, not a particular word or line
   *   after text reflow. The application owns the lifetime and storage of the snapshot.
   * @category Navigation
   */
  restorePosition(
    position: MagicScrollPosition,
    options: MagicScrollRestorePositionOptions,
  ): Promise<MagicScrollRestorePositionResult> {
    return this.runPositionRestore(position, options);
  }

  private runPositionRestore(
    position: MagicScrollPosition,
    options: MagicScrollRestorePositionOptions,
    history?: { isCurrent: () => boolean; ownsPort: (port: HTMLElement) => boolean },
  ): Promise<MagicScrollRestorePositionResult> {
    const view = this.document.defaultView;
    if (
      !view ||
      options.signal.aborted ||
      this.destroyRef.destroyed ||
      !this.host.isConnected ||
      this.pendingDestination ||
      this.pendingReset()
    ) {
      return Promise.resolve({ status: 'cancelled' });
    }
    if (!isPositionSnapshot(position)) return Promise.resolve({ status: 'unavailable' });

    // Only an admitted explicit restore may displace a waiting history request.
    if (!history) this.supersedeHistoryPosition();
    const { anchor, displacement } = position;
    this.positionRestore?.cancel();
    this.refreshTarget();
    this.discardPendingPublication();
    this.cancelLayoutPreservation();
    this.cancelPassiveReorderLayoutSettlement();
    this.cancelScheduledFocus();
    this.cancelSmoothNavigation();
    this.pendingLayoutPreservation = false;
    this.restorationScroll = undefined;
    this.revealScroll = undefined;

    let moved = false;
    const task = createRestorePositionTask({
      document: this.document,
      host: this.host,
      injector: this.injector,
      signal: options.signal,
      view,
      smooth:
        options.behavior === 'smooth' &&
        !view.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
      isCurrent: () =>
        this.positionRestore === task && this.host.isConnected && (history?.isCurrent() ?? true),
      history: history && { hasMoved: () => moved, ownsPort: history.ownsPort },
      findTarget: () => {
        // Check at observer notification and frame handoff. A refresh after the first
        // movement cannot restart a history request or suspend explicit restoration.
        if (history && !moved && !this.historyDataReady()) return undefined;
        const target = this.findPositionAnchor(anchor);
        if (
          history &&
          this.historyAnchorAbsent() &&
          (!target ||
            (target !== 'unavailable' && !hasVisibleLayoutBox(target, this.host, this.document)))
        ) {
          return 'unavailable';
        }
        return target;
      },
      measure: (target) => {
        this.refreshTarget();
        return this.service.measureAlignment(
          target,
          this.scrollable(),
          this.measurePositionOffset(),
          displacement,
        );
      },
      move: (scrollable, top) => {
        const previousTop = scrollable.scrollTop;
        this.setScrollTopInstant(scrollable, top);
        if (scrollable.scrollTop !== previousTop) {
          moved = true;
          this.rememberPositionRestoreScroll(scrollable);
        }
      },
      finish: (alignment) => {
        this.positionRestore = undefined;
        if (alignment) {
          this.rememberPositionRestoreScroll(alignment.scrollable);
          this.liveAnchorState.set(anchor);
          this.stickyDestination = anchor;
          this.stickyDisplacement = alignment.displacement;
          this.savePosition(alignment.displacement);
        } else if (moved) {
          // Cancellation finishes synchronously, before a superseding request takes ownership.
          this.rebasePreservation();
        }
      },
    });
    this.positionRestore = task;
    task.start();
    return task.promise;
  }

  private findPositionAnchor(id: string): HTMLElement | 'unavailable' | undefined {
    const target = [...this.host.querySelectorAll('[id]')].find(
      (element) => element.id === id && element.closest('[magicScroll]') === this.host,
    );
    if (!target) return undefined;
    return target instanceof HTMLElement &&
      isEligibleAnchor(target, this.host, this.options()) &&
      !isLocalAnchor(target)
      ? target
      : 'unavailable';
  }

  private rememberPositionRestoreScroll(scrollable: HTMLElement): void {
    this.positionRestoreScroll = {
      target: this.target()!,
      scrollable,
      top: scrollable.scrollTop,
      left: scrollable.scrollLeft,
    };
  }

  private positionRestorePortAtBaseline(): HTMLElement | undefined {
    const marker = this.positionRestoreScroll;
    if (!marker) return undefined;
    // Document receives the notification, but its scrolling element owns the coordinates.
    const scrollable =
      marker.target === this.document
        ? (this.document.scrollingElement ?? this.document.documentElement)
        : marker.target;
    return scrollable === marker.scrollable &&
      scrollable.scrollTop === marker.top &&
      scrollable.scrollLeft === marker.left
      ? marker.scrollable
      : undefined;
  }

  private measurePositionOffset(): number {
    const { headerSelector, headerOffset } = this.options();
    const header = headerSelector ? this.document.querySelector(headerSelector) : null;
    return (header?.getBoundingClientRect().height ?? 0) + headerOffset;
  }

  /**
   * Explicitly scrolls the viewport to the target anchor identifier.
   *
   * @param anchor - Target anchor ID (with or without leading `#`).
   * @param options - Per-call scroll overrides (behavior, top offset, ignoreWhenInView, focus).
   * @returns `true` if the target anchor was found and scrolling initiated; `false` otherwise.
   *
   * @remarks
   * A missing regional target leaves pending history restoration intact. An eligible target
   * supersedes it even when the target is already visible and this call returns `false`.
   *
   * Successful execution immediately synchronizes `liveAnchor` with the target and the router
   * `fragment` with its nearest public anchor, overriding any in-flight debounce delays.
   *
   * When `options.focus` is true, DOM focus is transferred to the resolved anchor element using
   * `preventScroll: true` without triggering secondary browser scrolling. For non-focusable containers,
   * a temporary `tabindex="-1"` is applied and removed upon blur or directive destruction.
   */
  scrollTo(anchor: string, options: MagicScrollToOptions = {}): boolean {
    this.cancelScheduledFocus();
    const clean = anchor.replace(/^#/, '');
    const targetEl = this.anchors().find((el) => el.id === clean);
    // Admission depends on the regional target. An accepted target may already be visible.
    if (!targetEl) return false;
    this.supersedeHistoryPosition();
    this.positionRestore?.cancel();
    this.refreshTarget();
    this.prepareRevealForNavigation();
    this.restorationScroll = undefined;
    this.discardPendingPublication();
    const willScroll = this.willScroll(targetEl, options);
    const behavior = options.behavior ?? this.options().behavior.interaction;
    const isSmooth = willScroll && this.hasSmoothScrollBehavior(behavior);
    if (isSmooth) {
      this.beginSmoothNavigation();
    } else {
      this.cancelSmoothNavigation();
    }
    const executed = this.execute(anchor, {
      behavior: this.options().behavior.interaction,
      ignoreWhenInView: this.options().ignoreWhenInView,
      ...options,
      displacement: 0,
    });
    if (executed) {
      this.pendingReset.set(null);
      this.passiveReorder.set(false);
      this.cancelPassiveReorderLayoutSettlement();
      this.beginRestoration(clean);
      this.completeRestoration(clean, this.restorationRevision);
      this.liveAnchorState.set(clean);
      this.holdDestination(clean);
      this.savePosition(0, targetEl);
      this.pendingDestination = null;
      this.cancelDestinationRetry();
      this.cancelLayoutPreservation();
      const publicAnchor = this.getPublicAnchorForId(clean);
      if (publicAnchor) {
        this.fragment.setIntentional(publicAnchor.id);
      } else {
        this.fragment.cancelPendingIntentionalPublication();
      }
    }
    if (options.focus) {
      if (executed && willScroll && this.hasSmoothScrollBehavior(behavior)) {
        this.scheduleFocus(targetEl);
      } else {
        this.applyFocus(targetEl);
      }
    }
    return executed;
  }

  /**
   * Attempts to execute navigation to the pending destination anchor.
   *
   * @param behavior - The scroll animation behavior to apply (`instant` or `smooth`).
   * @returns `true` if the destination was handled, including a recognized local target without a public ancestor;
   *   `false` if the requested element is not yet available.
   *
   * @remarks
   * A local target is redirected to its nearest public ancestor once it is rendered. If it has no public ancestor,
   * restoration ends without scrolling or further retries. If target elements are not yet present in the DOM
   * (e.g. data is ready before DOM elements render), `pendingDestination` remains queued so subsequent DOM updates can retry.
   */
  private tryExecutePendingDestination(behavior: ScrollBehavior): boolean {
    if (!this.pendingDestination) return false;
    const requestedDestination = this.pendingDestination.replace(/^#/, '');
    const restorationRevision = this.restorationStatusState().revision;
    const requestedTarget = this.anchors().find((el) => el.id === requestedDestination);
    if (!requestedTarget) return false;
    const publicTarget = getNearestPublicAnchor(requestedTarget, this.host, this.options());
    if (!publicTarget) {
      this.pendingDestination = null;
      this.pendingBrowserFragmentNavigation = false;
      this.pendingLayoutPreservation = false;
      this.cancelSmoothNavigation();
      this.cancelDestinationRetry();
      // The requested field was never a reading position. A later resize must not restore it.
      this.liveAnchorState.set(null);
      this.savePosition(0);
      this.restorationStatusState.set({ state: 'idle', revision: restorationRevision });
      return true;
    }

    const redirected = publicTarget !== requestedTarget;
    if (redirected) {
      this.pendingDestination = publicTarget.id;
      this.restorationStatusState.set({
        state: 'pending',
        revision: restorationRevision,
        destination: publicTarget.id,
      });
    }
    const destination = publicTarget.id;
    const targetEl = publicTarget;
    const retargetNativeScroll =
      (this.smoothNavigation === 'native-fragment' ||
        (this.pendingBrowserFragmentNavigation &&
          targetEl.contains(this.document.querySelector(':target')))) &&
      this.hasSmoothScrollBehavior('auto');
    const { scrollable, top } = this.getDestinationScrollTop(targetEl);
    const previousScrollTop = scrollable.scrollTop;
    const willScroll = Math.abs(top - previousScrollTop) >= 1;
    const isSmooth = retargetNativeScroll || (willScroll && this.hasSmoothScrollBehavior(behavior));
    if (isSmooth) {
      this.beginSmoothNavigation(retargetNativeScroll ? 'native-fragment' : 'programmatic');
    }
    const executed = retargetNativeScroll
      ? this.animateNativeFragmentScroll(scrollable, top)
      : this.execute(destination, { behavior, displacement: 0 });
    if (executed) {
      if (!isSmooth) {
        this.cancelSmoothNavigation();
        this.pendingLayoutPreservation = false;
      }
      this.pendingReset.set(null);
      this.discardPendingPublication();
      this.completeRestoration(destination, restorationRevision);
      this.liveAnchorState.set(destination);
      this.holdDestination(destination);
      const scrollTop = scrollable.scrollTop;
      if (!isSmooth && scrollTop !== previousScrollTop) {
        this.restorationScroll = { scrollable, scrollTop, realign: true };
      }
      this.savePosition(0);
      this.pendingDestination = null;
      this.cancelDestinationRetry();
      if (redirected) this.fragment.setIntentional(destination);
      return true;
    }
    return false;
  }

  /**
   * Schedules a bounded retry mechanism observing DOM additions and attribute modifications
   * within the directive host to re-attempt scrolling when the target anchor element is rendered.
   *
   * @remarks
   * Asynchronous rendering cycles (such as Angular `@for` loops, `@if` blocks, or asynchronous child components)
   * often resolve data/signals (`scrollSource`) before child DOM anchor nodes are attached to the document.
   *
   * To prevent dropped navigations without polling or manual timeouts, a `MutationObserver` watches host mutations
   * for child node insertions and anchor attribute modifications (`id`, `data-scroll-anchor`, and
   * `data-scroll-anchor-visibility`). When DOM mutations occur and the scroll source is ready, destination execution
   * is re-attempted.
   *
   * A bounded 1000ms safety timeout safeguards against indefinite observation if a non-existent anchor ID was requested.
   */
  private scheduleDestinationRetry(): void {
    if (!this.retryObserver) {
      this.retryObserver = new MutationObserver(() => {
        const state = readScrollSource(this.scrollSource());
        if (state.ready) {
          this.tryExecutePendingDestination(this.options().behavior.restoration);
        }
      });
      this.retryObserver.observe(this.host, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['id', 'data-scroll-anchor', 'data-scroll-anchor-visibility'],
      });
    }
    clearTimeout(this.retryTimeoutTimer);
    this.retryTimeoutTimer = setTimeout(() => this.cancelDestinationRetry(), 1000);
  }

  /**
   * Disconnects the DOM mutation observer and clears active retry timers.
   *
   * @remarks
   * Invoked whenever destination execution succeeds, a user interrupts navigation (via scroll, touch, or keyboard),
   * an explicit navigation supersedes the pending target, or the directive is destroyed.
   */
  private cancelDestinationRetry(): void {
    if (this.retryObserver) {
      this.retryObserver.disconnect();
      this.retryObserver = undefined;
    }
    clearTimeout(this.retryTimeoutTimer);
    this.retryTimeoutTimer = undefined;
  }

  /**
   * Queries and returns all eligible scroll anchor elements belonging strictly to this directive instance.
   *
   * @remarks
   * Anchors must possess a non-empty `id` and satisfy the configured selection strategy:
   * - In `'explicit'` mode: Only elements marked with the `data-scroll-anchor` attribute participate,
   *   ignoring prefix rules and excluding generated component/form IDs.
   * - In `'all'` mode (default): Elements matching any configured `anchorPrefixes` OR bearing
   *   the `data-scroll-anchor` attribute participate.
   *
   * The `closest('[magicScroll]') === this.host` check guarantees that nested child regions
   * retain strict isolation over their own anchors and do not leak across region boundaries.
   */
  private anchors(): HTMLElement[] {
    return getAnchorElements(this.host, this.options());
  }

  /**
   * Resolves the active scroll container element governing viewport offsets.
   *
   * @returns The scrollable container `HTMLElement`, or `undefined` when scrolling against the document root / window.
   */
  private scrollable(): HTMLElement | undefined {
    const overflow = getComputedStyle(this.host).overflowY;
    const container =
      overflow === 'auto' || overflow === 'scroll'
        ? this.host
        : injectScrollableParentElement(this.host);
    // Root scrolling emits events on document, even when overflow is set on body/html.
    return container === this.document.documentElement || container === this.document.body
      ? undefined
      : container;
  }

  /**
   * Computes the nearest visible anchor according to current viewport geometry, header offsets,
   * bottom offsets, and reading direction thresholds.
   */
  private calculateNearestAnchor(
    anchors = this.anchors(),
    offset = this.offset(),
  ): string | undefined {
    return this.nearest.getNearestAnchor({
      hostElement: this.host,
      anchors,
      scrollable: this.scrollable(),
      headerOffset: offset,
      bottomOffset: this.options().bottomOffset,
      activationThreshold: this.options().activationThreshold,
    });
  }

  /**
   * Resolves the anchor to publish: the deliberate destination while it overlaps the reading area,
   * otherwise the geometry-based nearest anchor. Releases a destination that is no longer visible.
   */
  private resolveActiveAnchor(): string | undefined {
    const sticky = this.stickyDestination;
    if (sticky) {
      // A smooth navigation is still moving towards the destination, which may not be visible yet.
      if (this.smoothNavigation) return sticky;
      const displacement = this.measureVisibleDisplacement(sticky);
      if (displacement !== undefined && this.isHeldAt(displacement)) return sticky;
      this.stickyDestination = null;
    }
    return this.calculateNearestAnchor();
  }

  /**
   * Marks the anchor as the deliberate destination and records its settled displacement.
   * During smooth navigation the displacement is recorded again when the navigation ends.
   */
  private holdDestination(anchorId: string): void {
    this.restorationScroll = undefined;
    this.stickyDestination = anchorId;
    this.stickyDisplacement = this.measureVisibleDisplacement(anchorId);
  }

  /**
   * Keeps a settled destination only while it has not moved by more than one pixel relative to the
   * reading line (sub-pixel tolerance). Layout preservation restores this displacement and therefore
   * keeps the destination.
   */
  private isHeldAt(displacement: number): boolean {
    this.stickyDisplacement ??= displacement;
    return Math.abs(displacement - this.stickyDisplacement) <= DESTINATION_HOLD_TOLERANCE;
  }

  /**
   * Returns the anchor's displacement from the top boundary when it overlaps the visible reading
   * area (same boundaries as {@link NearestAnchorProvider}); otherwise `undefined`.
   */
  private measureVisibleDisplacement(anchorId: string): number | undefined {
    const anchorEl = this.anchors().find((el) => el.id === anchorId);
    if (!anchorEl?.isConnected) return undefined;
    return this.measureReadingAreaDisplacement(anchorEl, this.offset());
  }

  private measureReadingAreaDisplacement(anchor: HTMLElement, offset: number): number | undefined {
    const { rect, displacement, topBoundary, viewportBottom } = this.measureAnchorPosition(
      anchor,
      offset,
    );
    const bottomBoundary = Math.max(
      topBoundary,
      viewportBottom - Math.max(0, this.options().bottomOffset),
    );
    return rect.bottom > topBoundary && rect.top < bottomBoundary ? displacement : undefined;
  }

  private measureAnchorPosition(anchor: HTMLElement, offset = this.offset()) {
    const scrollable = this.scrollable();
    const isDocument =
      !scrollable ||
      scrollable === this.document.documentElement ||
      scrollable === this.document.body;
    const viewportTop = isDocument
      ? 0
      : scrollable.getBoundingClientRect().top + scrollable.clientTop;
    const viewportHeight = isDocument
      ? this.document.documentElement.clientHeight
      : scrollable.clientHeight;
    // The anchor rect and the scrollport's inner edge are both viewport-relative.
    const topBoundary = viewportTop + offset;
    const rect = anchor.getBoundingClientRect();
    return {
      rect,
      topBoundary,
      viewportBottom: viewportTop + viewportHeight,
      displacement: rect.top - topBoundary,
    };
  }

  /**
   * Dispatches scrolling to the underlying {@link ScrollService} after validating target presence.
   */
  private execute(anchor: string | null | undefined, options: ScrollOptions): boolean {
    if (!anchor || !this.anchors().some((el) => el.id === anchor.replace(/^#/, ''))) return false;
    return this.service.scroll(anchor, {
      scrollable: this.scrollable(),
      topOffset: this.offset(),
      ...options,
    });
  }

  /**
   * Determines whether the requested navigation will change the scroll position after clamping.
   */
  private willScroll(targetEl: HTMLElement, options: MagicScrollToOptions): boolean {
    const { scrollable, top } = this.getDestinationScrollTop(targetEl, options.topOffset);
    return Math.abs(top - scrollable.scrollTop) >= 1;
  }

  private getDestinationScrollTop(
    targetEl: HTMLElement,
    topOffset = this.offset(),
  ): { scrollable: HTMLElement; top: number } {
    const scrollable =
      this.scrollable() ??
      (this.document.scrollingElement as HTMLElement | null) ??
      this.document.documentElement;
    const isDocument =
      scrollable === this.document.documentElement || scrollable === this.document.body;
    const containerTop = isDocument
      ? 0
      : scrollable.getBoundingClientRect().top + scrollable.clientTop;
    const viewportHeight = isDocument
      ? this.document.documentElement.clientHeight
      : scrollable.clientHeight;
    const delta = targetEl.getBoundingClientRect().top - containerTop - topOffset;
    const maxScrollTop =
      scrollable.scrollHeight > 0 && viewportHeight > 0
        ? Math.max(0, scrollable.scrollHeight - viewportHeight)
        : Infinity;
    return {
      scrollable,
      top: Math.min(Math.max(scrollable.scrollTop + delta, 0), maxScrollTop),
    };
  }

  /**
   * Resolves whether the browser will animate this request, including `auto` with smooth CSS behavior.
   */
  private hasSmoothScrollBehavior(behavior: ScrollBehavior): boolean {
    if (behavior === 'smooth') return true;
    if (behavior !== 'auto') return false;
    const scrollable = this.scrollable() ?? this.document.documentElement;
    return this.document.defaultView?.getComputedStyle(scrollable).scrollBehavior === 'smooth';
  }

  private animateNativeFragmentScroll(scrollable: HTMLElement, destination: number): boolean {
    const view = this.document.defaultView;
    const start = scrollable.scrollTop;
    this.setScrollTopInstant(scrollable, start);
    if (!view) {
      this.setScrollTopInstant(scrollable, destination);
      return true;
    }

    const duration = Math.min(600, Math.max(180, Math.abs(destination - start) * 0.35));
    const startedAt = view.performance.now();
    const animate: FrameRequestCallback = (timestamp) => {
      const progress = Math.max(0, Math.min((timestamp - startedAt) / duration, 1));
      const eased = progress < 0.5 ? 2 * progress ** 2 : 1 - 2 * (1 - progress) ** 2;
      const next = start + (destination - start) * eased;
      if (Math.abs(destination - next) < 1) {
        this.nativeScrollFrameId = undefined;
        this.endSmoothNavigation();
      } else {
        this.setScrollTopInstant(scrollable, next);
        this.nativeScrollFrameId = view.requestAnimationFrame(animate);
      }
    };
    this.nativeScrollFrameId = view.requestAnimationFrame(animate);
    return true;
  }

  private setScrollTopInstant(scrollable: HTMLElement, top: number): void {
    if (typeof scrollable.scrollTo === 'function') {
      scrollable.scrollTo({ top, behavior: 'instant' });
    } else {
      scrollable.scrollTop = top;
    }
  }

  private savePosition(displacement: number, target?: HTMLElement): void {
    this.savedDisplacement = displacement;
    this.savedLocalAnchor = target && isLocalAnchor(target) ? target : undefined;
  }

  private rebasePreservation(): void {
    const anchors = this.anchors();
    const offset = this.measurePositionOffset();
    const held = this.getHeldReadingAnchor(anchors, offset);
    if (!held) this.stickyDestination = null;
    const anchor = held ?? this.getGeometricReadingAnchor(anchors, offset);
    if (anchor) {
      const { displacement } = this.measureAnchorPosition(anchor, offset);
      if (Number.isFinite(displacement)) {
        this.liveAnchorState.set(anchor.id);
        this.savePosition(displacement, anchor);
        return;
      }
    }
    this.liveAnchorState.set(null);
    this.savePosition(0);
  }

  private preservationTarget(anchor: string, expected?: HTMLElement): HTMLElement | undefined {
    const current = this.anchors().find((element) => element.id === anchor);
    if (current && (!expected || current === expected)) return current;

    // Removal may not generate a scroll event. Drop the hold before measuring the remaining anchors.
    this.stickyDestination = null;
    this.liveAnchorState.set(null);
    this.savePosition(0);
    this.onScroll();
    return undefined;
  }

  private executePreservation(anchor: string, displacement: number): boolean {
    const restorePort = this.positionRestorePortAtBaseline();
    const preserved = this.execute(anchor, { behavior: 'instant', displacement });
    // A preservation correction at the suppressed offset is not independent movement either.
    if (preserved && restorePort) this.rememberPositionRestoreScroll(restorePort);
    return preserved;
  }

  /**
   * Realigns the viewport instantly to preserve anchor-relative reading position
   * during asynchronous data updates, container resizes, or header dimension changes.
   *
   * @remarks
   * Targets `liveAnchor` (the real-time visible section) and restores `savedDisplacement`
   * (the pixel offset between the anchor's top and the container's top boundary).
   * If native browser scroll anchoring (`overflow-anchor`) has already adjusted scroll position,
   * delta computes to 0, inherently avoiding double-compensation.
   * If the active anchor element is no longer present in the DOM, realignment is skipped deterministically.
   */
  private preserve(): void {
    if (this.positionRestore) return this.positionRestore.layoutChanged();
    if (this.initialized && !this.pendingReset() && this.layoutCorrectionFrameId === undefined) {
      if (this.smoothNavigation) {
        this.pendingLayoutPreservation = true;
        return;
      }
      const anchor = this.liveAnchor();
      if (!anchor || !this.preservationTarget(anchor, this.savedLocalAnchor)) return;
      this.executePreservation(anchor, this.savedDisplacement);
    }
  }

  /**
   * Schedules a coalesced layout realignment via requestAnimationFrame.
   * Batches multiple synchronous or rapid descendant reflows into a single correction per frame.
   */
  private scheduleLayoutPreservation(): void {
    if (this.positionRestore) return this.positionRestore.layoutChanged();
    if (!this.initialized || this.pendingReset() || typeof window === 'undefined') {
      return;
    }
    if (this.smoothNavigation) {
      this.pendingLayoutPreservation = true;
      return;
    }
    if (this.layoutCorrectionFrameId !== undefined) {
      return;
    }
    const anchor = this.liveAnchor();
    if (!anchor || this.pendingDestination) return;
    const expectedLocalAnchor = this.savedLocalAnchor;
    const anchorElement = this.preservationTarget(anchor, expectedLocalAnchor);
    if (!anchorElement) return;
    const displacement = this.savedDisplacement;
    this.discardPendingPublication();
    this.layoutCorrectionFrameId = window.requestAnimationFrame(() => {
      this.layoutCorrectionFrameId = undefined;
      if (!this.preservationTarget(anchor, expectedLocalAnchor)) return;
      const preserved = this.executePreservation(anchor, displacement);
      // Keep the same card through the correction's own scroll event (including clamping).
      // A subsequent change in displacement or a user gesture releases this hold as for scrollTo.
      if (preserved) this.holdDestination(anchor);
      this.onScroll();
    });
  }

  /**
   * Cancels any pending requestAnimationFrame layout realignment.
   */
  private cancelLayoutPreservation(): void {
    if (this.layoutCorrectionFrameId !== undefined && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.layoutCorrectionFrameId);
      this.layoutCorrectionFrameId = undefined;
    }
  }

  private schedulePassiveReorderLayoutSettlement(): void {
    this.cancelPassiveReorderLayoutSettlement();
    const scheduleFrame = (callback: FrameRequestCallback) => {
      const frameId = window.requestAnimationFrame(callback);
      this.passiveReorderLayoutSettlement = () => window.cancelAnimationFrame(frameId);
    };
    scheduleFrame(() => {
      scheduleFrame(() => {
        // Release in a task after rendering so ResizeObserver can still restart settlement
        // for changes made by later callbacks in this frame.
        const timerId = window.setTimeout(() => {
          this.passiveReorderLayoutSettlement = undefined;
          this.onScroll();
        }, 0);
        this.passiveReorderLayoutSettlement = () => window.clearTimeout(timerId);
      });
    });
  }

  private cancelPassiveReorderLayoutSettlement(): void {
    if (typeof this.passiveReorderLayoutSettlement === 'function') {
      this.passiveReorderLayoutSettlement();
    }
    this.passiveReorderLayoutSettlement = undefined;
  }

  /**
   * Captures and stores the pixel displacement between the active anchor's top edge
   * and the visible activation reading boundary (`containerTop + topOffset`).
   */
  private updateSavedDisplacement(anchorId: string): void {
    const clean = anchorId.replace(/^#/, '');
    const anchorEl = this.anchors().find((el) => el.id === clean);
    if (!anchorEl) return;
    this.savePosition(this.measureAnchorPosition(anchorEl).displacement, anchorEl);
  }

  /**
   * Updates target container references and re-binds passive event listeners whenever
   * the scroll container shifts dynamically.
   */
  private refreshTarget(): void {
    const target = this.scrollable() ?? this.document;
    if (target !== this.target()) {
      this.positionRestoreScroll = undefined;
      this.detachListeners();
      this.target.set(target);
      this.attachListeners(target);
    }
  }

  /**
   * Attaches passive scroll, gesture, and keyboard listeners to track user intent and scroll motion.
   */
  private attachListeners(target: EventTarget): void {
    target.addEventListener('scroll', this.onScroll);
    target.addEventListener('scrollend', this.onRevealScrollEnd);
    target.addEventListener('pointerdown', this.onScrollbarPointerDown, true);
    target.addEventListener('wheel', this.onUserIntent, { passive: true });
    target.addEventListener('touchstart', this.onUserIntent, { passive: true });
    target.addEventListener('touchmove', this.onUserIntent, { passive: true });
    target.addEventListener('keydown', this.onKeyDown);
    this.document.addEventListener('keydown', this.onKeyDown);
    const view = this.document.defaultView;
    view?.addEventListener('pointerup', this.onScrollbarPointerEnd, true);
    view?.addEventListener('pointercancel', this.onScrollbarPointerEnd, true);
    view?.addEventListener('blur', this.clearScrollbarPointer);
  }

  /**
   * Applies DOM focus safely to the target anchor element using `preventScroll: true`.
   * Automatically assigns a temporary `tabindex="-1"` to non-focusable landmark containers
   * and registers a one-time blur listener to cleanly remove it when focus shifts away.
   */
  private applyFocus(targetEl: HTMLElement): void {
    if (
      !this.document.defaultView ||
      typeof targetEl.focus !== 'function' ||
      !targetEl.isConnected ||
      !this.anchors().includes(targetEl)
    ) {
      return;
    }
    const addedTabindex = !isNaturallyFocusable(targetEl);
    let cleanup: (() => void) | undefined;
    if (addedTabindex) {
      targetEl.setAttribute('tabindex', '-1');
      const onBlur = () => cleanupFn();
      const cleanupFn = () => {
        targetEl.removeEventListener('blur', onBlur);
        if (targetEl.getAttribute('tabindex') === '-1') {
          targetEl.removeAttribute('tabindex');
        }
        this.temporaryTabindexCleanups.delete(cleanupFn);
      };
      cleanup = cleanupFn;
      this.temporaryTabindexCleanups.add(cleanupFn);
      targetEl.addEventListener('blur', onBlur, { once: true });
    }
    targetEl.focus({ preventScroll: true });
    if (this.document.activeElement !== targetEl && cleanup) {
      cleanup();
    }
  }

  /**
   * Schedules focus transfer to execute upon smooth scroll completion (`scrollend`).
   */
  private scheduleFocus(targetEl: HTMLElement): void {
    this.refreshTarget();
    this.cancelScheduledFocus();
    this.pendingFocusTarget = targetEl;
    this.focusInitiator = this.document.activeElement;
    this.document.addEventListener('focusin', this.onFocusIn);
    this.document.addEventListener('keydown', this.onFocusTransferKeyDown);
    this.document.addEventListener('pointerdown', this.onFocusTransferPointerDown, true);
    this.document.addEventListener('wheel', this.onFocusScrollIntent, { passive: true });
    this.document.addEventListener('touchstart', this.onFocusScrollIntent, { passive: true });
    this.document.addEventListener('touchmove', this.onFocusScrollIntent, { passive: true });
    const target = this.target()!;
    this.scrollEndTarget = target;
    this.scrollEndHandler = () => {
      this.cancelScheduledFocus();
      this.applyFocus(targetEl);
    };
    target.addEventListener('scrollend', this.scrollEndHandler, { once: true });
    this.focusTimeoutTimer = setTimeout(() => this.cancelScheduledFocus(), 5000);
  }

  /**
   * Cancels any pending scheduled focus transfer and unregisters the `scrollend` listener.
   */
  private cancelScheduledFocus(): void {
    if (this.scrollEndHandler && this.scrollEndTarget) {
      this.scrollEndTarget.removeEventListener('scrollend', this.scrollEndHandler);
      this.scrollEndHandler = undefined;
      this.scrollEndTarget = undefined;
    }
    clearTimeout(this.focusTimeoutTimer);
    this.focusTimeoutTimer = undefined;
    this.document.removeEventListener('focusin', this.onFocusIn);
    this.document.removeEventListener('keydown', this.onFocusTransferKeyDown);
    this.document.removeEventListener('pointerdown', this.onFocusTransferPointerDown, true);
    this.document.removeEventListener('wheel', this.onFocusScrollIntent);
    this.document.removeEventListener('touchstart', this.onFocusScrollIntent);
    this.document.removeEventListener('touchmove', this.onFocusScrollIntent);
    this.focusInitiator = undefined;
    this.pendingFocusTarget = undefined;
  }

  /**
   * Detaches all registered event listeners to ensure clean teardown without memory leaks.
   */
  private detachListeners(): void {
    this.revealScroll = undefined;
    this.restorationScroll = undefined;
    this.clearScrollbarPointer();
    const target = this.target();
    if (!target) return;
    this.cancelScheduledFocus();
    this.cancelSmoothNavigation();
    target.removeEventListener('scroll', this.onScroll);
    target.removeEventListener('scrollend', this.onRevealScrollEnd);
    target.removeEventListener('pointerdown', this.onScrollbarPointerDown, true);
    target.removeEventListener('wheel', this.onUserIntent);
    target.removeEventListener('touchstart', this.onUserIntent);
    target.removeEventListener('touchmove', this.onUserIntent);
    target.removeEventListener('keydown', this.onKeyDown);
    this.document.removeEventListener('keydown', this.onKeyDown);
    const view = this.document.defaultView;
    view?.removeEventListener('pointerup', this.onScrollbarPointerEnd, true);
    view?.removeEventListener('pointercancel', this.onScrollbarPointerEnd, true);
    view?.removeEventListener('blur', this.clearScrollbarPointer);
  }

  private readonly onScrollbarPointerDown = (event: Event) => {
    if (!(event instanceof PointerEvent) || event.pointerType !== 'mouse' || event.button !== 0)
      return;

    const target = this.target();
    const view = this.document.defaultView;
    if (!view) return;

    let trackY: number;
    let trackInset: number;
    let scrollbarWidth: number;
    if (target === this.document) {
      const root = this.document.documentElement;
      const overlayScrollbar = root.clientWidth === view.innerWidth;
      const gutterWidth = view.innerWidth - root.clientWidth;
      const direction = view.getComputedStyle(root).direction;
      const overlayEdge =
        overlayScrollbar && isAtOverlayScrollbarEdge(event.clientX, 0, view.innerWidth, direction);
      if (
        event.target !== root ||
        root.scrollHeight <= root.clientHeight ||
        (overlayScrollbar
          ? !overlayEdge
          : event.clientX < root.clientWidth || event.clientX >= view.innerWidth) ||
        event.clientY < 0 ||
        event.clientY >= root.clientHeight
      ) {
        return;
      }
      trackY = event.clientY;
      trackInset = gutterWidth;
      scrollbarWidth = overlayScrollbar ? OVERLAY_SCROLLBAR_EDGE_SIZE : gutterWidth;
    } else {
      if (!(target instanceof HTMLElement) || event.target !== target) return;
      if (target.scrollHeight <= target.clientHeight) return;
      const bounds = target.getBoundingClientRect();
      const x = ((event.clientX - bounds.left) * target.offsetWidth) / bounds.width;
      const y = ((event.clientY - bounds.top) * target.offsetHeight) / bounds.height;
      if (y < target.clientTop || y >= target.clientTop + target.clientHeight) return;
      const style = view.getComputedStyle(target);
      const left = Number.parseFloat(style.borderLeftWidth) || 0;
      const right = target.offsetWidth - (Number.parseFloat(style.borderRightWidth) || 0);
      const leftGutter = x >= left && x < target.clientLeft;
      const rightGutter = x >= target.clientLeft + target.clientWidth && x < right;
      const overlayScrollbar =
        !leftGutter &&
        !rightGutter &&
        isAtOverlayScrollbarEdge(
          x,
          target.clientLeft,
          target.clientLeft + target.clientWidth,
          style.direction,
        );
      if (!leftGutter && !rightGutter && !overlayScrollbar) return;
      if (
        (leftGutter || rightGutter) &&
        style.getPropertyValue('scrollbar-gutter').includes('both-edges') &&
        leftGutter !== (style.direction === 'rtl')
      )
        return;
      trackY = y - target.clientTop;
      trackInset = leftGutter
        ? target.clientLeft - left
        : rightGutter
          ? right - target.clientLeft - target.clientWidth
          : 0;
      scrollbarWidth = overlayScrollbar ? OVERLAY_SCROLLBAR_EDGE_SIZE : trackInset;
    }

    this.scrollbarPress = { pointerId: event.pointerId, clientY: event.clientY };
    this.supersedeHistoryPosition();
    this.positionRestore?.cancel();
    this.nativeCompletionScroll = undefined;
    const reveal = this.revealScroll;
    if (reveal?.settling) {
      reveal.endedWhilePressed = false;
      reveal.scrollTop = reveal.scrollable.scrollTop;
      reveal.scrollbar = this.isScrollbarTrackPress(
        view,
        reveal.scrollable,
        reveal.scrollTop,
        trackY,
        trackInset,
        scrollbarWidth,
      )
        ? 'track'
        : 'held';
    }
  };

  private isScrollbarTrackPress(
    view: Window & typeof globalThis,
    scrollable: HTMLElement,
    scrollTop: number,
    trackY: number,
    trackInset: number,
    scrollbarWidth: number,
  ): boolean {
    let customThumbHeight = 0;
    if (view.CSS?.supports('selector(::-webkit-scrollbar-thumb)')) {
      const { height, minHeight } = view.getComputedStyle(scrollable, '::-webkit-scrollbar-thumb');
      const resolvePixels = (value: string): number | undefined => {
        if (value === 'auto') return 0;
        if (!/^(?:\d+(?:\.\d*)?|\.\d+)px$/.test(value)) return undefined;
        return Number.parseFloat(value);
      };
      const resolvedHeight = resolvePixels(height);
      const resolvedMinHeight = resolvePixels(minHeight);
      if (resolvedHeight === undefined || resolvedMinHeight === undefined) return false;
      customThumbHeight = Math.max(resolvedHeight, resolvedMinHeight);
    }

    // Native scrollbar parts aren't DOM targets. Combine the scroll ratio with resolved CSS sizing,
    // using track insets only for classic scrollbars that reserve space for buttons.
    const { clientHeight, scrollHeight } = scrollable;
    const thumbHeight = Math.min(
      clientHeight,
      Math.max((clientHeight * clientHeight) / scrollHeight, 2 * scrollbarWidth, customThumbHeight),
    );
    const progress = Math.max(0, Math.min(1, scrollTop / (scrollHeight - clientHeight)));
    const thumbTop = (clientHeight - thumbHeight) * progress;
    return trackY < thumbTop - trackInset || trackY > thumbTop + thumbHeight + trackInset;
  }

  private readonly onScrollbarPointerEnd = (event: PointerEvent) => {
    const press = this.scrollbarPress;
    if (!press || event.pointerId !== press.pointerId) return;
    this.finishScrollbarPress(
      event.type === 'pointerup' &&
        (event.clientY !== press.clientY || this.revealScroll?.scrollbar === 'track'),
    );
  };

  private readonly clearScrollbarPointer = () => {
    this.finishScrollbarPress(false);
  };

  private finishScrollbarPress(userScroll: boolean): void {
    if (!this.scrollbarPress) return;
    this.scrollbarPress = undefined;
    const reveal = this.revealScroll;
    if (!reveal?.scrollbar) return;
    reveal.scrollbar = userScroll ? 'released' : undefined;
    if (userScroll) {
      // A native drag or track click may already have scrolled without a pointermove.
      // Let navigation revoke this release until a scroll actually changes the baseline.
      this.onScroll();
    } else if (reveal.endedWhilePressed) {
      this.settleRevealScroll();
    }
  }

  /**
   * Intercepts manual user gestures (`wheel`, `touchstart`, `touchmove`) to flag user interaction
   * and cancel delayed restorations prior to data readiness.
   */
  private readonly onUserIntent = (event?: Event) => {
    if (
      (this.positionRestore || this.historyRegion) &&
      event &&
      this.isWaitUserInteraction(event)
    ) {
      this.supersedeHistoryPosition();
      this.positionRestore?.cancel();
    }
    if (
      this.activeAnchorWait?.cancelOnUserInteraction &&
      event &&
      this.isWaitUserInteraction(event)
    ) {
      this.cancelActiveAnchorWait('cancelled');
    }
    this.settleRevealScroll();
    this.restorationScroll = undefined;
    this.pendingReset.set(null);
    this.userInterrupted = true;
    this.cancelRestorationForUserIntent();
    this.pendingDestination = null;
    this.stickyDestination = null;
    this.cancelDestinationRetry();
    this.cancelScheduledFocus();
    this.cancelLayoutPreservation();
    this.cancelSmoothNavigation();
    this.pendingLayoutPreservation = false;
  };

  private isWaitUserInteraction(event: Event): boolean {
    const target = event.target;
    if (!(target instanceof Element) || isEditableTarget(target)) return false;
    const owningRegion = target.closest('[magicScroll]');
    if (owningRegion === this.host) return true;

    const scrollable = this.scrollable();
    if (scrollable) {
      return target === scrollable || (scrollable.contains(target) && owningRegion === null);
    }
    return owningRegion === null;
  }

  /**
   * Intercepts navigation keyboard events (`ArrowUp`, `ArrowDown`, `PageUp`, `PageDown`, `Home`, `End`, `Space`).
   * Cancels pending restoration when navigation occurs within the relevant scroll context
   * while safely ignoring interactions on editable input elements.
   */
  private readonly onKeyDown = (event: Event) => {
    if (!(event instanceof KeyboardEvent)) return;
    if (isEditableTarget(event.target)) return;
    if (!SCROLL_KEYS.has(event.key)) return;
    const targetEl = event.target as Element | null;
    const scrollable = this.scrollable();
    const isInsideContext =
      !targetEl ||
      targetEl === this.document.body ||
      targetEl === this.document.documentElement ||
      (scrollable ? scrollable === targetEl || scrollable.contains(targetEl) : true);
    if (isInsideContext) {
      this.onUserIntent(event);
    }
  };

  private readonly onFocusScrollIntent = () => {
    this.cancelScheduledFocus();
  };

  private readonly onFocusIn = (event: Event) => {
    if (this.pendingFocusTarget && event.target !== this.focusInitiator) {
      this.cancelScheduledFocus();
    }
  };

  private readonly onFocusTransferKeyDown = (event: Event) => {
    if (!(event instanceof KeyboardEvent)) return;
    if (event.key === 'Tab') {
      this.cancelScheduledFocus();
      return;
    }
    if (isEditableTarget(event.target)) return;
    if (SCROLL_KEYS.has(event.key)) {
      this.cancelScheduledFocus();
    }
  };

  private readonly onFocusTransferPointerDown = (event: Event) => {
    const target = event.target;
    if (
      this.pendingFocusTarget &&
      target instanceof Node &&
      target !== this.focusInitiator &&
      !this.focusInitiator?.contains(target)
    ) {
      this.cancelScheduledFocus();
    }
  };

  private readonly onRevealScrollEnd = () => {
    const reveal = this.revealScroll;
    if (reveal?.scrollbar && reveal.scrollbar !== 'released') {
      // An instant reveal can emit scrollend while the scrollbar is still pressed.
      reveal.endedWhilePressed = true;
      return;
    }
    this.settleRevealScroll();
  };

  private settleRevealScroll(): void {
    const reveal = this.revealScroll;
    if (!reveal?.settling) return;
    // A notification can still be queued at handoff; require movement from this position.
    reveal.scrollTop = reveal.scrollable.scrollTop;
    reveal.settling = false;
    reveal.scrollbar = undefined;
  }

  private prepareRevealForNavigation(): void {
    // The old reveal's scroll event can still be queued even after navigation finishes.
    if (this.revealScroll?.settling) {
      this.revealScroll.scrollbar = undefined;
    } else {
      this.revealScroll = undefined;
    }
  }

  private consumeRestorationScroll(): boolean {
    const restoration = this.restorationScroll;
    this.restorationScroll = undefined;
    const destination = this.stickyDestination;
    if (!restoration || !destination || restoration.scrollable.scrollTop !== restoration.scrollTop)
      return false;

    // An instant scroll changes scrollTop before its notification. Layout can move the anchor
    // in between without moving the scrollport. Realign once; neither scroll should feed the spy.
    if (restoration.realign) {
      const displacement = this.measureVisibleDisplacement(destination);
      if (displacement === undefined || !this.isHeldAt(displacement)) {
        if (!this.execute(destination, { behavior: 'instant', displacement: 0 })) return false;
        this.holdDestination(destination);
        const scrollTop = restoration.scrollable.scrollTop;
        if (scrollTop !== restoration.scrollTop) {
          this.restorationScroll = { ...restoration, scrollTop, realign: false };
        }
      }
    }
    this.updateSavedDisplacement(destination);
    return true;
  }

  /**
   * Handles scroll events by immediately updating `liveAnchor` for position preservation,
   * while debouncing `scrollRevision` increments to update the browser URL fragment without thrashing history.
   */
  private readonly onScroll = (event?: Event) => {
    if (this.positionRestore) return;
    const positionScroll = this.positionRestoreScroll;
    if (positionScroll) {
      // Refresh the preservation baseline without consuming the marker or feeding the URL spy.
      if (!event) {
        if (!this.smoothNavigation && !this.pendingDestination) this.rebasePreservation();
        return;
      }
      if (event.target === positionScroll.target) {
        if (this.positionRestorePortAtBaseline()) return;
        this.positionRestoreScroll = undefined;
      }
    }
    const completion = this.nativeCompletionScroll;
    if (event && completion) {
      this.nativeCompletionScroll = undefined;
      if (
        event.target === completion.target &&
        completion.scrollable.scrollTop === completion.scrollTop &&
        completion.scrollable.scrollLeft === completion.scrollLeft
      ) {
        return;
      }
    }
    if (!this.initialized || this.pendingReset() || this.layoutCorrectionFrameId !== undefined)
      return;
    if (this.smoothNavigation === 'native-fragment' && this.pendingDestination) return;
    if (this.consumeRestorationScroll()) return;
    const reveal = this.revealScroll;
    if (reveal) {
      // The browser can coalesce position changes before delivering the correction's scroll events.
      if (
        (reveal.settling && reveal.scrollbar !== 'released') ||
        reveal.scrollable.scrollTop === reveal.scrollTop
      ) {
        return;
      }
      this.revealScroll = undefined;
    }
    // A newer scroll can invalidate an already deferred spy value before its
    // own debounce fires. Keep intentional commands and let the new sample win.
    if (event && this.historyRegion && !this.historyRegion.coordinator.visit()) {
      this.discardPendingPublication();
    }
    if (event && this.historyRegion?.registration.unique() && this.canCaptureHistory()) {
      this.historyCaptureBlocked = false;
      this.historyRegion.registration.record(this.capturePosition());
    }
    if (!this.smoothNavigation) {
      const anchor = this.resolveActiveAnchor();
      if (anchor) {
        this.liveAnchorState.set(anchor);
        this.updateSavedDisplacement(anchor);
      }
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => this.scrollRevision.update((revision) => revision + 1),
      this.options().debounceTime,
    );
  };

  /**
   * Handles window resize events by re-evaluating targets and optionally realigning the active anchor.
   */
  private readonly onResize = () => {
    this.refreshTarget();
    this.positionRestore?.layoutChanged();
    if (this.options().preserveOnResize) this.scheduleLayoutPreservation();
  };

  /**
   * Initiates smooth programmatic navigation protection, deferring layout realignments
   * and intermediate anchor snapping until scrolling completes (`scrollend`) or times out.
   */
  private beginSmoothNavigation(origin: 'programmatic' | 'native-fragment' = 'programmatic'): void {
    this.cancelSmoothNavigation();
    this.refreshTarget();
    this.smoothNavigation = origin;
    const target = this.target()!;
    this.smoothNavTarget = target;
    this.smoothNavEndHandler = () => {
      if (this.nativeScrollFrameId !== undefined) return;
      this.endSmoothNavigation();
    };
    if (origin === 'native-fragment') {
      // Deliver wheel before the compositor applies it, so it cannot race our last frame.
      // Only the active animation needs synchronous delivery; never cancel the default action.
      const wheelTarget = target === this.document ? this.document.defaultView : target;
      wheelTarget?.addEventListener('wheel', this.onUserIntent, { capture: true, passive: false });
    }
    target.addEventListener('scrollend', this.smoothNavEndHandler, { once: true });
    this.smoothNavTimeoutTimer = setTimeout(() => {
      this.endSmoothNavigation();
    }, 3000);
  }

  /**
   * Concludes smooth programmatic navigation, updating the reading position
   * at the settled destination and processing any deferred layout preservation requests.
   */
  private endSmoothNavigation(): void {
    const awaitingRetarget = this.smoothNavigation === 'native-fragment' && this.pendingDestination;
    let nativeDestination = this.smoothNavigation === 'native-fragment' && this.stickyDestination;
    this.cancelSmoothNavigation();
    if (awaitingRetarget) {
      this.pendingLayoutPreservation = false;
      return;
    }
    if (
      this.stickyDestination &&
      this.savedLocalAnchor &&
      !this.preservationTarget(this.stickyDestination, this.savedLocalAnchor)
    ) {
      nativeDestination = false;
    }
    if (nativeDestination) {
      // Align against current layout, not the destination measured before the animation.
      this.pendingLayoutPreservation = false;
      this.discardPendingPublication();
      const container = this.scrollable();
      const scrollable =
        container ?? this.document.scrollingElement ?? this.document.documentElement;
      const previousScrollTop = scrollable.scrollTop;
      if (
        this.execute(nativeDestination, { behavior: 'instant', displacement: 0 }) &&
        scrollable.scrollTop !== previousScrollTop
      ) {
        // A layout change can move the anchor before this correction's scroll event is delivered.
        this.nativeCompletionScroll = {
          target: container ?? this.document,
          scrollable,
          scrollTop: scrollable.scrollTop,
          scrollLeft: scrollable.scrollLeft,
        };
      }
    }
    if (this.stickyDestination) {
      this.holdDestination(this.stickyDestination);
    }
    const anchor = this.resolveActiveAnchor();
    if (anchor) {
      this.liveAnchorState.set(anchor);
      this.updateSavedDisplacement(anchor);
    }
    if (this.pendingLayoutPreservation) {
      this.pendingLayoutPreservation = false;
      this.scheduleLayoutPreservation();
    }
  }

  /**
   * Cancels active smooth navigation tracking and clears timeout timers and scrollend listeners.
   */
  private cancelNativeScrollFrame(): void {
    if (this.nativeScrollFrameId !== undefined) {
      this.document.defaultView?.cancelAnimationFrame(this.nativeScrollFrameId);
      this.nativeScrollFrameId = undefined;
    }
  }

  private cancelSmoothNavigation(): void {
    this.nativeCompletionScroll = undefined;
    this.cancelNativeScrollFrame();
    if (this.smoothNavEndHandler && this.smoothNavTarget) {
      const wheelTarget =
        this.smoothNavTarget === this.document ? this.document.defaultView : this.smoothNavTarget;
      wheelTarget?.removeEventListener('wheel', this.onUserIntent, true);
      this.smoothNavTarget.removeEventListener('scrollend', this.smoothNavEndHandler);
      this.smoothNavEndHandler = undefined;
      this.smoothNavTarget = undefined;
    }
    clearTimeout(this.smoothNavTimeoutTimer);
    this.smoothNavTimeoutTimer = undefined;
    this.smoothNavigation = undefined;
    this.pendingBrowserFragmentNavigation = false;
  }
}
