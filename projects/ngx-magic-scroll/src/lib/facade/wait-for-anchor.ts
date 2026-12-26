import { afterEveryRender, type AfterRenderRef, type Injector } from '@angular/core';

/** Internal result returned when one anchor wait task settles. */
export type WaitForAnchorResult =
  /** The target had a visible, measurable layout box at the time it was checked. */
  | { readonly status: 'ready' }
  /** The request was aborted or cancelled by its owning region. */
  | { readonly status: 'cancelled' }
  /** A newer request replaced this task in the same region. */
  | { readonly status: 'superseded' };

/** Lifecycle handle for one observation task created by {@link createWaitForAnchorTask}. */
export interface WaitForAnchorTask {
  /** Resolves once with the task's readiness or cancellation outcome. */
  readonly promise: Promise<WaitForAnchorResult>;
  /** Starts observation once; repeated calls have no effect. */
  start(): void;
  /**
   * Finishes the task and releases its observers, render hook, and abort listener.
   *
   * @param status - Resolves as `cancelled` or `superseded` according to the reason for finishing.
   */
  cancel(status: 'cancelled' | 'superseded'): void;
}

/** Dependencies used by the internal observer task; target selection stays with the directive. */
export interface WaitForAnchorOptions {
  /** Document used for DOM measurement and browser observer constructors. */
  readonly document: Document;
  /** Owning scroll region whose subtree and visibility ancestors are observed. */
  readonly host: HTMLElement;
  /** Injector passed to Angular's render callback registration. */
  readonly injector: Injector;
  /** Signal whose abort event cancels this task. */
  readonly signal: AbortSignal;
  /** Returns whether this task still represents the directive's current request. */
  readonly isCurrent: () => boolean;
  /** Resolves the latest candidate from the directive's anchor-selection rules. */
  readonly findTarget: () => HTMLElement | undefined;
}

const ANCHOR_ATTRIBUTES = [
  'id',
  'data-scroll-anchor',
  'data-scroll-anchor-visibility',
  'style',
  'class',
  'hidden',
  'open',
];
const VISIBILITY_ATTRIBUTES = ['style', 'class', 'hidden', 'open'];

function hasVisibleLayoutBox(element: HTMLElement, host: HTMLElement, document: Document): boolean {
  const view = document.defaultView;
  if (!view || !element.isConnected || element.closest('[magicScroll]') !== host) return false;

  const rect = element.getBoundingClientRect();
  if (
    element.getClientRects().length === 0 ||
    ![rect.x, rect.y, rect.top, rect.right, rect.bottom, rect.left, rect.width, rect.height].every(
      Number.isFinite,
    )
  ) {
    return false;
  }

  let ancestor: Element | null = element;
  while (ancestor) {
    const style = view.getComputedStyle(ancestor);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      style.contentVisibility === 'hidden'
    ) {
      return false;
    }
    ancestor = ancestor.parentElement;
  }
  return true;
}

/**
 * Creates a one-shot task that observes an anchor until it has a visible, finite layout box.
 *
 * @param options - Region, render, target lookup, and cancellation dependencies.
 * @returns A task that starts observation on demand and cleans up every registered resource when settled.
 *
 * @remarks
 * The task does not select IDs, scroll, or change navigation state. Its caller owns request identity
 * through `isCurrent`; stale notifications are ignored rather than completing a newer request.
 */
export function createWaitForAnchorTask(options: WaitForAnchorOptions): WaitForAnchorTask {
  let settled = false;
  let started = false;
  let mutationObserver: MutationObserver | undefined;
  let resizeObserver: ResizeObserver | undefined;
  let renderRef: AfterRenderRef | undefined;
  let onAbort: (() => void) | undefined;
  const observedElements = new Set<Element>();
  const observedMutationAncestors = new Set<Element>();
  let resolvePromise!: (result: WaitForAnchorResult) => void;
  const promise = new Promise<WaitForAnchorResult>((resolve) => (resolvePromise = resolve));

  const cleanup = () => {
    mutationObserver?.disconnect();
    mutationObserver = undefined;
    resizeObserver?.disconnect();
    resizeObserver = undefined;
    renderRef?.destroy();
    renderRef = undefined;
    if (onAbort) options.signal.removeEventListener('abort', onAbort);
    onAbort = undefined;
    observedElements.clear();
    observedMutationAncestors.clear();
  };

  const finish = (status: WaitForAnchorResult['status']) => {
    if (settled) return;
    settled = true;
    cleanup();
    resolvePromise({ status });
  };

  const updateMutationTargets = () => {
    if (!mutationObserver) return;
    const next = new Set<Element>();
    let ancestor = options.host.parentElement;
    while (ancestor) {
      next.add(ancestor);
      ancestor = ancestor.parentElement;
    }
    if (
      next.size === observedMutationAncestors.size &&
      [...next].every((element) => observedMutationAncestors.has(element))
    ) {
      return;
    }

    mutationObserver.disconnect();
    mutationObserver.observe(options.host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ANCHOR_ATTRIBUTES,
    });
    for (const element of next) {
      mutationObserver.observe(element, {
        attributes: true,
        attributeFilter: VISIBILITY_ATTRIBUTES,
        ...(element === options.host.parentElement ? { childList: true } : {}),
      });
    }
    observedMutationAncestors.clear();
    for (const element of next) observedMutationAncestors.add(element);
  };

  const updateResizeTargets = (target: HTMLElement | undefined) => {
    if (!resizeObserver) return;
    const next = new Set<Element>([options.host]);
    let ancestor = options.host.parentElement;
    while (ancestor) {
      next.add(ancestor);
      ancestor = ancestor.parentElement;
    }
    if (target) next.add(target);

    for (const element of observedElements) {
      if (!next.has(element)) resizeObserver.unobserve(element);
    }
    for (const element of next) {
      if (!observedElements.has(element)) resizeObserver.observe(element);
    }
    observedElements.clear();
    for (const element of next) observedElements.add(element);
  };

  const check = () => {
    // Observer and render notifications can arrive after this task was replaced; never act for a stale identity.
    if (settled || !options.isCurrent()) return;
    updateMutationTargets();
    const target = options.findTarget();
    updateResizeTargets(target);
    if (target && hasVisibleLayoutBox(target, options.host, options.document)) finish('ready');
  };

  const start = () => {
    if (started || settled) return;
    started = true;
    if (options.signal.aborted) {
      finish('cancelled');
      return;
    }
    check();
    if (settled) return;

    const view = options.document.defaultView;
    if (!view) {
      finish('cancelled');
      return;
    }

    const MutationObserverConstructor = view.MutationObserver;
    if (typeof MutationObserverConstructor === 'function') {
      mutationObserver = new MutationObserverConstructor(check);
      updateMutationTargets();
    }

    const ResizeObserverConstructor = view.ResizeObserver;
    if (typeof ResizeObserverConstructor === 'function') {
      resizeObserver = new ResizeObserverConstructor(check);
    }
    onAbort = () => finish('cancelled');
    options.signal.addEventListener('abort', onAbort, { once: true });
    if (options.signal.aborted) {
      finish('cancelled');
      return;
    }
    renderRef = afterEveryRender(check, { injector: options.injector });
    if (options.signal.aborted) {
      finish('cancelled');
      return;
    }
    // Recheck after registering observers, the render hook, and abort handling to close the missed-change gap.
    check();
  };

  return {
    promise,
    start,
    cancel: (status) => finish(status),
  };
}
