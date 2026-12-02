---
title: Responsive card grid
description: Preserve a card across column changes and choose between passive sorting and resetting an independent list.
---

Use this recipe for a grid whose sort selection belongs in the URL. Mount `ProjectsGrid` on an Angular Router route for a continuous document, or render `<projects-grid [independent]="true" />` in a routed view for an independently scrollable list. Try the [continuous document](https://devzwo.github.io/ngx-magic-scroll/demo/#/responsive-grid/document) and [independent list](https://devzwo.github.io/ngx-magic-scroll/demo/#/responsive-grid) demos.

<!-- recipe-check: responsive-grid.ts -->

```ts
import { Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  MagicScrollDirective,
  ScrollAnchorDirective,
  type MagicScrollOptions,
} from '@devzwo/ngx-magic-scroll';

const cards = Array.from({ length: 24 }, (_, index) => ({
  id: `project-${index + 1}`,
  title: `Project ${index + 1}`,
}));

@Component({
  selector: 'projects-grid',
  imports: [MagicScrollDirective, ScrollAnchorDirective, RouterLink],
  template: `
    <section aria-labelledby="project-heading">
      <h2 id="project-heading">Projects</h2>
      <label for="project-sort">Sort projects</label>
      <select id="project-sort" [value]="sort()" (change)="setSort($event, scroll)">
        <option value="ascending">Ascending</option>
        <option value="descending">Descending</option>
      </select>
      <a routerLink="." fragment="project-8" queryParamsHandling="preserve">Go to project 8</a>

      <div
        [class.viewport]="independent()"
        [attr.tabindex]="independent() ? 0 : null"
        [attr.role]="independent() ? 'region' : null"
        [attr.aria-label]="independent() ? 'Scrollable project list' : null"
      >
        <div
          class="grid"
          magicScroll
          #scroll="magicScroll"
          [scrollSource]="ordered"
          [scrollOptions]="options"
        >
          @for (card of ordered(); track card.id) {
            <article [scrollAnchor]="card.id">
              <h3>{{ card.title }}</h3>
            </article>
          }
        </div>
      </div>
      <p>Active anchor: {{ scroll.activeAnchor() }}</p>
    </section>
  `,
  styles: `
    .viewport {
      max-block-size: 60vh;
      overflow-y: auto;
    }
    .grid {
      display: grid;
      gap: 1rem;
      align-items: start;
    }
    article {
      min-block-size: 9rem;
    }
    @media (min-width: 40rem) {
      .grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (min-width: 60rem) {
      .grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
  `,
})
export class ProjectsGrid {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  readonly independent = input(false);
  readonly sort = computed(() =>
    this.query().get('sort') === 'descending' ? 'descending' : 'ascending',
  );
  readonly ordered = computed(() => (this.sort() === 'descending' ? [...cards].reverse() : cards));

  readonly options: MagicScrollOptions = {
    anchorSelection: 'explicit',
    restoreOnDataChange: false,
    preserveOnLayoutChange: false,
    preserveOnResize: true,
  };

  async setSort(event: Event, scroll: MagicScrollDirective): Promise<void> {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const select = event.target;
    const sort = select.value;
    const update = () =>
      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { sort },
        queryParamsHandling: 'merge',
        preserveFragment: true,
      });
    try {
      if (this.independent()) await scroll.resetToStartAfter(update);
      else await update();
    } finally {
      select.value = this.sort();
    }
  }
}
```

- **Resize:** `preserveOnResize` keeps the same card and its achievable distance from the reading boundary. For a fixed or sticky header, set `headerSelector` to a unique selector and optionally add `headerOffset` for a gap.
- **Continuous document:** Keep the sort control within the collection section but outside the reordered cards. Disable data and layout correction on the region. No library scroll correction runs; the browser may still adjust its own scroll position.
- **Independent list:** Place the same control outside the overflow viewport. Wrap the user-initiated update in `resetToStartAfter()`. The reset waits for a successful update and a ready view, touches only the owning scroll container, and does not change focus. Do not call it when query state is replayed from a link or history. `scrollTo()` would align an anchor rather than going to the true start.
- **Restore:** Keep `[scrollSource]` even when `restoreOnDataChange` is off. For asynchronous data, pass a signal or resource that becomes ready when the requested sort order is available. Back/Forward can then restore the fragment in that order. `restoreOnDataChange: false` applies to later data corrections, not to deliberate navigation.

If you use Angular Router's own scrolling features, configure them so that query-only sorting does not independently move the viewport. Verify that sorting only resets the independent list, and check that focus and unrelated query parameters survive in both layouts. Open a card link, resize across breakpoints, then use Back/Forward or reload a shared URL to verify restoration.

See [responsive reading position](../../concepts/responsive-reading-position/) for selection rules and layout limits.
