import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { injectScrollableParentElement } from './inject-scrollable-parent';
import { injectedHeaderHeight } from './inject-header-size';

/**
 * Options for finding the nearest anchor.
 */
export interface NearestAnchorOptions {
  /** Explicit scroll container, including a host that is itself scrollable. */
  scrollable?: HTMLElement;
  /** Preselected anchor elements (e.g. scoped, explicit anchors in the facade). */
  anchors?: readonly HTMLElement[];
  /**
   * Optional host element within which to find anchor elements.
   * Defaults to searching the entire Document.
   */
  hostElement?: HTMLElement;
  /**
   * CSS selector for eligible anchors, for example '[id^="item-card-"]'.
   * Defaults to '[id]'.
   */
  selector?: string;
  /**
   * Static top offset, in pixels, such as a fixed gap or padding.
   */
  headerOffset?: number;
  /**
   * CSS selector for a fixed or sticky header, for example '.header'.
   * Its measured height is added to the offset so covered elements are not selected
   * as the topmost visible anchor.
   */
  headerSelector?: string;
  /**
   * Static bottom offset, in pixels, such as a sticky footer gap or bottom margin.
   */
  bottomOffset?: number;
  /**
   * Relative activation threshold (0.0 to 1.0) defining the trigger line within the visible reading area.
   */
  activationThreshold?: number;
}

/**
 * Finds the anchor representing the currently read section based on full containment and activation boundaries.
 *
 * Supports scroll-spy behavior to identify the current section while scrolling and
 * synchronize the URL fragment. A section is activated immediately when fully visible in the
 * viewport below sticky headers, or remains active while scrolling through its content until
 * the next section crosses the activation boundary or becomes fully visible.
 *
 * @remarks
 * This service does not use providedIn: 'root'. Register it in application or component
 * providers when using it internally. The facade provides its own instance.
 */
@Injectable()
export class NearestAnchorProvider {
  private readonly document = inject(DOCUMENT);

  /**
   * Calculates the ID of the active anchor based on scroll position and visible area boundaries.
   *
   * 1. Evaluates all eligible anchors within the host or document.
   * 2. Determines the visible reading area from the inner scrollport (`topBoundary = scrollportTop + headerOffset + headerHeight`, `bottomBoundary = scrollportBottom - bottomOffset`), or from the document viewport.
   * 3. Prioritizes fully contained anchors (`top >= topBoundary - 1` and `bottom <= bottomBoundary + 1`), selecting the topmost one.
   * 4. Falls back to the anchor that crossed `triggerLine` most recently (`top <= triggerLine + 1`).
   * 5. Falls back to the first anchor if no anchor has crossed the boundary yet.
   * 6. In the selected row, prefers the first visibly overlapping card in DOM order.
   *
   * @param options - Host element, selector, scroll container and header-offset settings.
   * @returns The active anchor's element ID, or undefined if no eligible element exists.
   * @example
   * ```ts
   * const nearestId = nearestAnchorProvider.getNearestAnchor({
   *   hostElement: listContainer,
   *   selector: '[id^="card-"]',
   *   headerSelector: '.app-header',
   *   bottomOffset: 40
   * });
   * ```
   */
  public getNearestAnchor(options?: NearestAnchorOptions): string | undefined {
    const host = options?.hostElement ?? this.document;
    const selector = options?.selector ?? '[id]';
    const offset =
      (options?.headerOffset ?? 0) +
      (options?.headerSelector ? injectedHeaderHeight(options.headerSelector, this.document) : 0);

    // Collects all HTML elements with an id – these are our potential anchor targets
    const anchors = options?.anchors ?? Array.from(host.querySelectorAll<HTMLElement>(selector));
    if (anchors.length === 0) {
      return undefined;
    }

    const scrollable =
      options?.scrollable ??
      (options?.hostElement ? injectScrollableParentElement(options.hostElement) : undefined);
    const isDocument =
      !scrollable ||
      scrollable === this.document.documentElement ||
      scrollable === this.document.body;
    const scrollport =
      !isDocument && scrollable
        ? { element: scrollable, rect: scrollable.getBoundingClientRect() }
        : undefined;
    const scrollportTop = scrollport ? scrollport.rect.top + scrollport.element.clientTop : 0;
    const topBoundary = scrollportTop + offset;
    const viewportBottom = scrollport
      ? scrollportTop + scrollport.element.clientHeight
      : (this.document.defaultView?.innerHeight ?? this.document.documentElement.clientHeight);
    const bottomBoundary = Math.max(
      topBoundary,
      viewportBottom - Math.max(0, options?.bottomOffset ?? 0),
    );

    // The original containment/reading-line priority selects a row, not necessarily its first card.
    const threshold = Math.max(0, Math.min(1, options?.activationThreshold ?? 0));
    const triggerLine = topBoundary + (bottomBoundary - topBoundary) * threshold;
    const candidates = anchors.map((element) => ({
      element,
      rect: element.getBoundingClientRect(),
    }));
    const topmost = (best: (typeof candidates)[number], current: (typeof candidates)[number]) =>
      current.rect.top < best.rect.top ? current : best;
    const contained = candidates.filter(
      ({ rect }) => rect.top >= topBoundary - 1 && rect.bottom <= bottomBoundary + 1,
    );
    const passed = candidates.filter(({ rect }) => rect.top <= triggerLine + 1);
    const seed =
      contained.length > 0
        ? contained.reduce(topmost)
        : passed.length > 0
          ? passed.reduce((best, current) => (current.rect.top > best.rect.top ? current : best))
          : candidates.reduce(topmost);

    // Only direct, horizontally separate peers can share the seed's row. Bound the entire
    // group to one CSS pixel from its topmost edge rather than chaining pairwise tolerances.
    const row = candidates.filter(
      ({ element, rect }) =>
        element === seed.element ||
        (Math.abs(rect.top - seed.rect.top) <= 1 &&
          (rect.right <= seed.rect.left || rect.left >= seed.rect.right) &&
          !element.contains(seed.element) &&
          !seed.element.contains(element)),
    );
    const rowTop = row.reduce(topmost).rect.top;
    let firstVisible: HTMLElement | undefined;
    for (const { element, rect } of row) {
      if (
        rect.top - rowTop <= 1 &&
        Math.min(rect.bottom, bottomBoundary) > Math.max(rect.top, topBoundary) &&
        (!firstVisible ||
          element.compareDocumentPosition(firstVisible) & element.DOCUMENT_POSITION_FOLLOWING)
      ) {
        firstVisible = element;
      }
    }
    return (firstVisible ?? seed.element).id;
  }
}
