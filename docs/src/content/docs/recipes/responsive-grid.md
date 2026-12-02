---
title: Responsive card grid
description: Preserve a card across column changes while leaving passive query-driven sorting free of scroll jumps.
---

Use this recipe for a grid whose sort selection belongs in the URL. Register the component on an Angular Router route; the example uses document scrolling and works without any additional router configuration. The [live demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/responsive-grid) uses a scrollable viewport and a measured sticky header.

<!-- recipe-check: responsive-grid.ts -->

```ts
import { Component, computed, inject } from '@angular/core';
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
  imports: [MagicScrollDirective, ScrollAnchorDirective, RouterLink],
  template: `
    <label for="project-sort">Sort projects</label>
    <select id="project-sort" [value]="sort()" (change)="setSort($event)">
      <option value="ascending">Ascending</option>
      <option value="descending">Descending</option>
    </select>
    <a routerLink="." fragment="project-8" queryParamsHandling="preserve">Go to project 8</a>

    <div
      class="grid"
      magicScroll
      #scroll="magicScroll"
      [scrollSource]="ordered"
      [scrollOptions]="options"
    >
      @for (card of ordered(); track card.id) {
        <article [scrollAnchor]="card.id">
          <h2>{{ card.title }}</h2>
        </article>
      }
    </div>
    <p>Active anchor: {{ scroll.activeAnchor() }}</p>
  `,
  styles: `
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

  setSort(event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { sort: event.target.value },
      queryParamsHandling: 'merge',
      preserveFragment: true,
    });
  }
}
```

- **Resize:** `preserveOnResize` keeps the same card and its achievable distance from the reading boundary. For a fixed or sticky header, set `headerSelector` to a unique selector and optionally add `headerOffset` for a gap.
- **Sort:** Render the sorted array in DOM order and `track card.id`. Keep the sort control outside the reordered grid so it retains keyboard focus. Don't call `scrollTo()` from the sort handler. If you use Angular Router's own scrolling features, configure them so that query-only sorting does not independently move the viewport.
- **Restore:** Keep `[scrollSource]` even when `restoreOnDataChange` is off. For asynchronous data, pass a signal or resource that becomes ready when the requested sort order is available. Back/Forward can then restore the fragment in that order. `restoreOnDataChange: false` applies to later data corrections, not to deliberate navigation.

To verify the behavior, open a card link, resize across column breakpoints, and scroll again. Change the sort order while partway down the grid and check that the scroll offset and focus remain stable while the fragment catches up. Then use Back/Forward or reload a shared URL.

See [responsive reading position](../../concepts/responsive-reading-position/) for selection rules and layout limits.
