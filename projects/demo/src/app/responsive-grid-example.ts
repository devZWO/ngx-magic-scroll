import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  MagicScrollDirective,
  MagicScrollOptions,
  ScrollAnchorDirective,
} from '@devzwo/ngx-magic-scroll';

const CARDS = Array.from({ length: 15 }, (_, index) => ({
  id: `grid-card-${index + 1}`,
  title: `Card ${index + 1}`,
  // Mirror the heights so the middle card stays at the same offset when sorting a single column.
  height: [180, 240, 160, 210][Math.min(index, 14 - index) % 4],
}));

@Component({
  imports: [MagicScrollDirective, ScrollAnchorDirective, RouterLink],
  host: { '[class.continuous]': 'continuous' },
  template: `
    <h1>Responsive Grid · Keep your reading position</h1>
    <nav aria-label="Responsive grid examples">
      <a routerLink="/responsive-grid">Independent list</a> ·
      <a routerLink="/responsive-grid/document">Continuous document</a>
    </nav>
    @if (continuous) {
      <section class="document-intro">
        <h2>Earlier document content</h2>
        <p>Scroll to the collection below. Its controls and cards share this document viewport.</p>
        <p>Sorting here does not initiate a scroll correction, so the section stays in context.</p>
      </section>
    } @else {
      <p>
        Scroll deep into the independent list, then sort from outside it. The list returns to its
        start without moving the page or changing focus.
      </p>
    }
    <div class="grid-controls">
      <label for="grid-sort">Sort cards</label>
      <select id="grid-sort" [value]="sort()" (change)="setSort($event, scroll)">
        <option value="ascending">Ascending</option>
        <option value="descending">Descending</option>
      </select>
      <a routerLink="." fragment="grid-card-8" queryParamsHandling="preserve">Go to card 8</a>
    </div>
    <p class="grid-status">
      Sort: <span data-testid="grid-sort-status">{{ sort() }}</span> · Active anchor:
      <span data-testid="grid-active">{{ scroll.activeAnchor() ?? 'none' }}</span> · Fragment:
      <span data-testid="grid-fragment">{{ fragment() ?? 'none' }}</span>
    </p>

    <section
      [class.grid-viewport]="!continuous"
      [attr.tabindex]="continuous ? null : 0"
      aria-labelledby="grid-reading-line"
    >
      <h2 id="grid-reading-line" class="grid-reading-line">
        {{ continuous ? 'Document collection' : 'Card viewport · Reading line' }}
      </h2>
      <div
        class="card-grid"
        magicScroll
        #scroll="magicScroll"
        [scrollSource]="cards"
        [scrollOptions]="options"
      >
        @for (card of cards(); track card.id) {
          <article
            [scrollAnchor]="card.id"
            [style.min-height.px]="card.height"
            [class.current]="scroll.activeAnchor() === card.id"
          >
            <h3>{{ card.title }}</h3>
            <p>
              Stable anchor: <code>{{ card.id }}</code>
            </p>
          </article>
        }
      </div>
    </section>
    <aside class="grid-notes" aria-label="Reading position notes">
      <p>Resize to reflow the cards, or try a card link, reload, Back and Forward after sorting.</p>
      <p>
        The browser's history restores deliberate destinations rather than replaying a sort reset.
      </p>
    </aside>
  `,
  styles: `
    .grid-controls,
    .grid-status {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .document-intro {
      min-block-size: 65vh;
    }
    .grid-notes {
      min-block-size: 45vh;
    }
    :host(.continuous) {
      display: block;
      /* Disable native scroll anchoring here to make the no-correction demo observable. */
      overflow-anchor: none;
    }
    .grid-viewport {
      block-size: 390px;
      padding: 0;
      overflow: auto;
      overflow-anchor: none;
      scrollbar-gutter: stable;
      border: 1px solid #60748b;
      background: #f4f7fb;
      color: #14243a;
    }
    .grid-viewport .grid-reading-line {
      position: sticky;
      inset-block-start: 0;
      z-index: 1;
      margin: 0;
      padding: 0.5rem 0.75rem;
      background: #172d48;
      color: #fff;
      font-size: 1rem;
    }
    .card-grid {
      display: grid;
      gap: 0.75rem;
      padding: 0.75rem;
      align-items: start;
    }
    article {
      box-sizing: border-box;
      padding: 0.75rem;
      background: #fff;
      border: 2px solid #6b7d93;
    }
    article h3 {
      margin-block: 0 0.5rem;
    }
    article.current {
      border-color: #0b4e99;
      background: #e3f0ff;
    }
    :is(select, a, .grid-viewport):focus-visible {
      outline: 3px solid #0b4e99;
      outline-offset: 2px;
    }
    @media (min-width: 620px) {
      .card-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (min-width: 900px) {
      .card-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
  `,
})
export class ResponsiveGridExample {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  readonly continuous = this.route.snapshot.data['continuous'] === true;
  readonly fragment = toSignal(this.route.fragment, { requireSync: true });
  readonly sort = computed(() =>
    this.query().get('sort') === 'descending' ? 'descending' : 'ascending',
  );
  readonly cards = computed(() => (this.sort() === 'descending' ? [...CARDS].reverse() : CARDS));
  readonly options: MagicScrollOptions = {
    anchorSelection: 'explicit',
    headerSelector: this.continuous ? undefined : '.grid-reading-line',
    headerOffset: this.continuous ? 0 : 1, // Inside the independent viewport's border.
    restoreOnDataChange: false,
    preserveOnLayoutChange: false,
    preserveOnResize: true,
  };

  async setSort(event: Event, scroll: MagicScrollDirective): Promise<void> {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const select = event.target;
    const sort = select.value;
    const navigate = () =>
      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { sort },
        queryParamsHandling: 'merge',
        preserveFragment: true,
      });
    try {
      if (this.continuous) await navigate();
      else await scroll.resetToStartAfter(navigate);
    } finally {
      select.value = this.sort();
    }
  }
}
