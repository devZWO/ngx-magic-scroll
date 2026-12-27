import { inject, Injectable } from '@angular/core';
import { DOCUMENT } from '@angular/common';

/**
 * Options for a scroll operation performed by ScrollService.
 */
export interface ScrollOptions {
  /**
   * Scrollable container. Defaults to the document's scrolling element.
   */
  scrollable?: HTMLElement;
  /**
   * Scroll behavior: 'instant' for an immediate jump, 'smooth' for animation,
   * or 'auto' to follow the browser's CSS scroll behavior. Defaults to 'instant'.
   */
  behavior?: ScrollBehavior;
  /**
   * Visibility condition under which scrolling is skipped:
   * - 'none': Always scroll (default).
   * - 'top': Skip when the element's top edge is visible.
   * - 'full': Skip when the entire element is visible.
   * - 'always': Skip when either the top or bottom edge is visible.
   */
  ignoreWhenInView?: 'none' | 'top' | 'full' | 'always';
  /**
   * Additional top offset for the target, in pixels, for example for a header or padding.
   * Defaults to 20 pixels.
   */
  topOffset?: number;
  /** Bottom offset defining the lower edge of the usable viewport. */
  bottomOffset?: number;
  /**
   * Target anchor-relative pixel displacement relative to the top offset boundary.
   * Negative values position the element higher (scrolled into), positive values lower.
   * Defaults to 0 (element top aligned to topOffset).
   */
  displacement?: number;
  /**
   * Whether to transfer DOM focus to the resolved anchor element.
   * Uses `preventScroll: true` and temporary `tabindex="-1"` for non-focusable targets.
   * Defaults to `false`.
   */
  focus?: boolean;
}

interface RevealScrollResult {
  readonly scrollable: HTMLElement;
  readonly scrollTop: number;
  readonly moved: boolean;
}

export interface ElementAlignment {
  readonly scrollable: HTMLElement;
  readonly displacement: number;
  readonly top: number;
  readonly clamped: boolean;
}

/**
 * Central service for scrolling to DOM elements and anchors.
 *
 * Supports explicit scroll containers or document scrolling, configurable header offsets,
 * visibility checks to avoid unnecessary movement, and smooth or instant scrolling.
 */
@Injectable({
  providedIn: 'root',
})
export class ScrollService {
  private readonly document = inject<Document>(DOCUMENT);
  private readonly TOP_OFFSET = 20;

  /**
   * Scrolls to the element identified by its ID.
   *
   * @param anchor - Target HTML element ID, with or without a leading #.
   * @param options - Scroll container, behavior, offset and visibility settings.
   * @returns True when the target exists and scrolling is initiated; otherwise false.
   * @example
   * ```ts
   * // Simple scrolling
   * scrollService.scroll('section-details');
   *
   * // With options
   * scrollService.scroll('card-123', {
   *   scrollable: scrollContainerElement,
   *   behavior: 'smooth',
   *   topOffset: 80,
   *   ignoreWhenInView: 'top'
   * });
   * ```
   */
  scroll(anchor: string, options?: ScrollOptions): boolean {
    const elementId = anchor.startsWith('#') ? anchor.slice(1) : anchor;
    const el = this.document.getElementById(elementId);

    if (!el) {
      return false;
    }

    return this.scrollElement(el, options);
  }

  /** Aligns an already resolved element without looking up its ID again. */
  scrollElement(el: HTMLElement, options?: ScrollOptions): boolean {
    const { scrollable, viewportTop, viewportHeight } = this.getScrollport(options?.scrollable);
    const rect = el.getBoundingClientRect();
    const alignmentTop = viewportTop + (options?.topOffset ?? this.TOP_OFFSET);
    const viewportBottom = viewportTop + viewportHeight;
    const isTopInView =
      rect.top >= Math.max(alignmentTop, viewportTop) - 1 && rect.top < viewportBottom;
    const isBottomInView = rect.bottom <= viewportBottom && rect.bottom > viewportTop;
    const ignoreWhenInView = options?.ignoreWhenInView ?? 'none';

    if (
      (ignoreWhenInView == 'top' && isTopInView) ||
      (ignoreWhenInView == 'full' && isTopInView && isBottomInView) ||
      (ignoreWhenInView == 'always' && (isTopInView || isBottomInView))
    ) {
      return false;
    }

    const target = this.calculateAlignment(
      scrollable,
      viewportHeight,
      rect.top - alignmentTop,
      options?.displacement ?? 0,
    );
    // One operation keeps offsets accurate during smooth scrolling and only moves the selected container.
    if (Math.abs(target.top - scrollable.scrollTop) < 0.5) return true;
    scrollable.scrollTo({ top: target.top, behavior: options?.behavior ?? 'instant' });
    return true;
  }

  /** Measures an already resolved element against the current scrollport and reading line. */
  measureAlignment(
    element: HTMLElement,
    container: HTMLElement | undefined,
    topOffset: number,
    displacement: number,
  ): ElementAlignment {
    const { scrollable, viewportTop, viewportHeight } = this.getScrollport(container);
    return this.calculateAlignment(
      scrollable,
      viewportHeight,
      element.getBoundingClientRect().top - (viewportTop + topOffset),
      displacement,
    );
  }

  private getScrollport(container: HTMLElement | undefined) {
    const scrollable =
      container ??
      (this.document.scrollingElement as HTMLElement | null) ??
      this.document.documentElement;
    const isDocument =
      scrollable === this.document.documentElement || scrollable === this.document.body;
    const viewportTop = isDocument
      ? 0
      : scrollable.getBoundingClientRect().top + scrollable.clientTop;
    const viewportHeight = isDocument
      ? this.document.documentElement.clientHeight
      : scrollable.clientHeight;
    return { scrollable, viewportTop, viewportHeight };
  }

  private calculateAlignment(
    scrollable: HTMLElement,
    viewportHeight: number,
    displacement: number,
    desiredDisplacement: number,
  ): ElementAlignment {
    // Viewport-relative boundary clamping ensures scrolling stays within valid container limits.
    const maxScrollTop =
      scrollable.scrollHeight > 0 && viewportHeight > 0
        ? Math.max(0, scrollable.scrollHeight - viewportHeight)
        : Infinity;
    const desired = scrollable.scrollTop + (displacement - desiredDisplacement);
    const top = Math.min(Math.max(desired, 0), maxScrollTop);
    return { scrollable, displacement, top, clamped: top !== desired };
  }

  /**
   * Reveals a rendered element without resolving or changing a route fragment.
   *
   * @returns The selected scroll container and its reached position, or undefined for an
   * unrendered/foreign target. `moved` is true only when the container position changed.
   */
  revealElement(target: HTMLElement, options?: ScrollOptions): RevealScrollResult | undefined {
    const view = this.document.defaultView;
    if (!view || target.ownerDocument !== this.document || !target.isConnected) return undefined;
    if (target.getClientRects().length === 0) return undefined;

    const style = view.getComputedStyle(target);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      return undefined;
    }

    const scrollable =
      options?.scrollable ??
      (this.document.scrollingElement as HTMLElement | null) ??
      this.document.documentElement;
    const isDocument =
      scrollable === this.document.documentElement || scrollable === this.document.body;
    const viewportTop = isDocument
      ? 0
      : scrollable.getBoundingClientRect().top + scrollable.clientTop;
    const viewportHeight = isDocument
      ? this.document.documentElement.clientHeight
      : scrollable.clientHeight;
    const viewportBottom = viewportTop + viewportHeight;
    const topBoundary = viewportTop + (options?.topOffset ?? this.TOP_OFFSET);
    const bottomBoundary = Math.max(
      topBoundary,
      viewportBottom - Math.max(0, options?.bottomOffset ?? 0),
    );
    const usableHeight = bottomBoundary - topBoundary;
    const initialScrollTop = scrollable.scrollTop;
    const result = (moved: boolean): RevealScrollResult => ({
      scrollable,
      scrollTop: scrollable.scrollTop,
      moved,
    });

    if (usableHeight <= 0) return result(false);

    const rect = target.getBoundingClientRect();
    const targetHeight = rect.height > 0 ? rect.height : Math.max(0, rect.bottom - rect.top);
    const fullyVisible = rect.top >= topBoundary - 1 && rect.bottom <= bottomBoundary + 1;
    const fillsUsableArea =
      targetHeight > usableHeight &&
      rect.top <= topBoundary + 1 &&
      rect.bottom >= bottomBoundary - 1;
    if ((targetHeight <= usableHeight && fullyVisible) || fillsUsableArea) {
      return result(false);
    }

    const maxScrollTop = Math.max(0, scrollable.scrollHeight - viewportHeight);
    const targetScrollTop = Math.min(
      Math.max(initialScrollTop + rect.top - topBoundary, 0),
      maxScrollTop,
    );
    if (Math.abs(targetScrollTop - initialScrollTop) < 1) return result(false);

    scrollable.scrollTo({ top: targetScrollTop, behavior: 'instant' });
    return result(scrollable.scrollTop !== initialScrollTop);
  }
}
