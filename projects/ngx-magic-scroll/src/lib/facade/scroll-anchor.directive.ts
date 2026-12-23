import { Directive, effect, ElementRef, inject, input } from '@angular/core';

/** Controls whether an anchor is published directly or only used as a local reading target. */
export type ScrollAnchorVisibility = 'public' | 'local';

/**
 * Optional explicit anchor. Its ID participates even outside the configured prefix.
 * Use `scrollAnchor` alongside an existing id, or `[scrollAnchor]="item.id"` to set it.
 * Visibility defaults to `public`; `local` keeps an editor field eligible for position tracking
 * while URL navigation resolves to its nearest public ancestor in the same region.
 */
@Directive({
  selector: '[scrollAnchor]',
  host: {
    '[attr.data-scroll-anchor]': '""',
    '[attr.data-scroll-anchor-visibility]': 'scrollAnchorVisibility() === "local" ? "local" : null',
  },
})
export class ScrollAnchorDirective {
  readonly scrollAnchor = input('');
  readonly scrollAnchorVisibility = input<ScrollAnchorVisibility>('public');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  constructor() {
    effect(() => {
      const id = this.scrollAnchor();
      if (id) this.host.nativeElement.id = id;
    });
  }
}
