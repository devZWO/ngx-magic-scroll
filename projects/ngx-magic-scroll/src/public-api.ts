/** Public API of @devzwo/ngx-magic-scroll (pre-release). */
export {
  MagicScrollDirective,
  type MagicScrollPosition,
  type MagicScrollRestorationStatus,
  type MagicScrollRestorePositionOptions,
  type MagicScrollRestorePositionResult,
  type MagicScrollToOptions,
  type MagicScrollWaitForAnchorOptions,
  type MagicScrollWaitForAnchorResult,
} from './lib/facade/magic-scroll.directive';
export {
  provideMagicScroll,
  type MagicScrollOptions,
  type AnchorSelectionMode,
} from './lib/facade/magic-scroll-options';
export { ScrollAnchorDirective } from './lib/facade/scroll-anchor.directive';
export type { ScrollAnchorVisibility } from './lib/facade/scroll-anchor.directive';
export type { ScrollSource, ScrollResource } from './lib/facade/scroll-source';
export type { ScrollDataSource } from './lib/navigation/scroll-data-source';
export { isMagicScrollPublication } from './lib/navigation/linked-route-fragment';
