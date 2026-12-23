import type { AnchorSelectionMode } from './magic-scroll-options';

export interface AnchorRuleOptions {
  readonly anchorPrefixes: readonly string[];
  readonly anchorSelection: AnchorSelectionMode;
}

const LOCAL_ANCHOR_ATTRIBUTE = 'data-scroll-anchor-visibility';

export function isLocalAnchor(element: HTMLElement): boolean {
  return element.getAttribute(LOCAL_ANCHOR_ATTRIBUTE) === 'local';
}

/** Returns the anchor candidates owned by one scroll region. */
export function getAnchorElements(host: HTMLElement, options: AnchorRuleOptions): HTMLElement[] {
  return Array.from(host.querySelectorAll<HTMLElement>('[id]')).filter((element) =>
    isEligibleAnchor(element, host, options),
  );
}

/** Checks the existing selection rules without crossing into a nested scroll region. */
export function isEligibleAnchor(
  element: HTMLElement,
  host: HTMLElement,
  options: AnchorRuleOptions,
): boolean {
  if (!element.id || element.closest('[magicScroll]') !== host) return false;

  const isExplicit = element.hasAttribute('data-scroll-anchor');
  if (options.anchorSelection === 'explicit') return isExplicit;

  return isExplicit || options.anchorPrefixes.some((prefix) => element.id.startsWith(prefix));
}

/** Returns the nearest eligible public ancestor without including the region host itself. */
export function getNearestPublicAnchor(
  target: HTMLElement,
  host: HTMLElement,
  options: AnchorRuleOptions,
): HTMLElement | undefined {
  let candidate: HTMLElement | null = target;
  while (candidate && candidate !== host) {
    if (isEligibleAnchor(candidate, host, options) && !isLocalAnchor(candidate)) {
      return candidate;
    }
    candidate = candidate.parentElement;
  }
  return undefined;
}
