---
title: Restore reading position after a layout switch
description: Capture a JSON snapshot and restore the signed anchor-relative distance without navigation.
---

For automatic restoration on browser Back and Forward, use the [history reading position opt-in](../history-reading-position/) rather than managing the snapshot yourself.

Use this when switching layouts in the same logical scroll region. Keep anchor IDs stable and capture **before** changing the layout or replacing the cards. Keep the control that triggers the switch mounted so its focus stays in place.

You can repeat the switch: if a deliberately selected or restored card still overlaps the reading area and is within one CSS pixel of its established position relative to the reading line, the next capture measures that card again, even if another card leads the row. Otherwise capture selects a measurable anchor from the current layout as usual.

<!-- recipe-check: reading-position.ts -->

```ts
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { MagicScrollDirective, ScrollAnchorDirective } from '@devzwo/ngx-magic-scroll';

@Component({
  selector: 'app-reading-position',
  imports: [MagicScrollDirective, ScrollAnchorDirective],
  template: `
    <button type="button" (click)="switchLayout(scroll)">Switch layout</button>
    <button type="button" (click)="cancel()">Cancel restore</button>
    <p role="status">{{ status() }}</p>
    <section class="viewport" tabindex="0" aria-label="Reading list">
      <header id="reading-list-header" [class.expanded]="expanded()">Reading list</header>
      <div magicScroll #scroll="magicScroll" [scrollOptions]="options" [class.list]="expanded()">
        @for (item of items; track item.id) {
          <article [scrollAnchor]="item.id">
            <h2>{{ item.title }}</h2>
            <p>Scroll within the list, then switch layouts.</p>
          </article>
        }
      </div>
    </section>
  `,
  styles: `
    .viewport {
      block-size: 24rem;
      overflow: auto;
      border: 2px solid currentColor;
    }
    header {
      position: sticky;
      inset-block-start: 0;
      background: Canvas;
      color: CanvasText;
      padding: 0.5rem;
    }
    header.expanded {
      padding-block: 1rem;
    }
    [magicScroll] {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem;
    }
    [magicScroll].list {
      grid-template-columns: 1fr;
    }
    article {
      min-block-size: 12rem;
      padding: 0.5rem;
    }
  `,
})
export class ReadingPositionComponent {
  readonly items = Array.from({ length: 10 }, (_, i) => ({
    id: `chapter-${i}`,
    title: `Chapter ${i + 1}`,
  }));
  readonly expanded = signal(false);
  readonly status = signal('Ready');
  readonly options = { headerSelector: '#reading-list-header', preserveOnResize: false };
  private request?: AbortController;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel());
  }

  async switchLayout(scroll: MagicScrollDirective): Promise<void> {
    const position = scroll.capturePosition();
    if (!position) {
      this.status.set('No public anchor could be measured');
      return;
    }

    this.cancel();
    const request = new AbortController();
    this.request = request;
    this.status.set('Restoring reading position');
    this.expanded.update((expanded) => !expanded);
    const result = await scroll.restorePosition(position, { signal: request.signal });

    if (this.request !== request) return;
    this.request = undefined;
    this.status.set(`Restore: ${result.status}`);
  }

  cancel(): void {
    this.request?.abort();
  }
}
```

For layouts that **recreate** the anchor element, start the restore after the old view has been removed; otherwise it may become ready against the old element and return `unavailable` when that element disappears. A missing or hidden target remains pending until it is measurable or the request is cancelled. Abort when the application knows the target will not render. `instant` is the default; `smooth` is optional and yields to `prefers-reduced-motion`.

The snapshot is JSON-serializable, but the library does not persist it. The restored distance may be `clamped` if the new layout cannot reach it. A negative value means the anchor top is above the current reading line. This API does not preserve the exact word after text reflow, move focus, or edit the URL or history. Older package declarations that lack these methods do not offer an equivalent through `scrollTo()`, which aligns an anchor for navigation rather than restoring the measured distance.

- [Responsive Grid demo: independent list](/ngx-magic-scroll/demo/#/responsive-grid) and [continuous document](/ngx-magic-scroll/demo/#/responsive-grid/document): compare geometry, clamp at the limits, and cancel before rendering a card.
- [Position preservation](../../concepts/position-preservation/): coordinates, outcomes and passive layout preservation.
- [Return to a list](../return-to-list/): route-based return to an anchor, not a pixel snapshot.
- [`MagicScrollDirective` API](https://devzwo.github.io/ngx-magic-scroll/api/classes/magicscrolldirective/#restoreposition) and [`MagicScrollPosition`](https://devzwo.github.io/ngx-magic-scroll/api/interfaces/magicscrollposition/).
