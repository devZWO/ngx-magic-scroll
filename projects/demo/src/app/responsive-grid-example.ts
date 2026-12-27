import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  MagicScrollDirective,
  MagicScrollOptions,
  type MagicScrollPosition,
  type MagicScrollRestorePositionResult,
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
      #viewport
      [class.grid-viewport]="!continuous"
      [attr.tabindex]="continuous ? null : 0"
      aria-labelledby="grid-reading-line"
    >
      <h2 id="grid-reading-line" class="grid-reading-line" [class.expanded]="expanded()">
        {{ continuous ? 'Document collection' : 'Card viewport · Reading line' }}
      </h2>
      <div
        #grid
        class="card-grid"
        [class.expanded]="expanded()"
        magicScroll
        #scroll="magicScroll"
        [scrollSource]="cards"
        [scrollOptions]="options()"
      >
        @if (shifted()) {
          <div class="layout-shift" aria-hidden="true"></div>
        }
        @for (card of cards(); track card.id) {
          @if (delayedAnchor() === card.id) {
            <div [style.min-height.px]="card.height" aria-hidden="true"></div>
          } @else {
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
        }
      </div>
    </section>
    <section class="position-controls" aria-label="Explicit reading position">
      <div class="grid-controls">
        <label for="grid-restore-scenario">Restore scenario</label>
        <select id="grid-restore-scenario" #scenario>
          <option value="normal">Normal</option>
          <option value="shift">Late layout shift</option>
          <option value="delay">Wait for card to render</option>
          <option value="upper">Clamp at start</option>
          <option value="lower">Clamp at end</option>
        </select>
        <button
          type="button"
          [attr.aria-disabled]="status() === 'Restoring'"
          (click)="switchLayout(scroll, viewport, grid, scenario.value)"
        >
          Switch layout and restore
        </button>
        <button type="button" [attr.aria-disabled]="status() !== 'Restoring'" (click)="cancel()">
          Cancel restore
        </button>
        <button
          type="button"
          [attr.aria-disabled]="!delayedAnchor()"
          (click)="delayedAnchor.set(null)"
        >
          Render waiting card
        </button>
        <button type="button" (click)="reset(scroll)">Reset demo</button>
      </div>
      <p role="status">Layout: {{ expanded() ? 'expanded' : 'compact' }} · {{ status() }}</p>
    </section>
    <aside class="grid-notes" aria-label="Reading position notes">
      <h2>Try explicit restoration</h2>
      <p>
        Scroll partway into a card and switch layouts. The saved distance is measured from the
        reading line to the top of that card: negative is above, positive is below. Completed means
        the distance matches within one CSS pixel. The clamp scenarios request a distance outside
        the scroll range and stop at the nearest limit.
      </p>
      <p>
        To test cancellation, choose “Wait for card to render”, switch layouts, cancel, then render
        the waiting card. It will not trigger a new scroll. Switching layouts never edits the URL or
        moves focus. Direct links still align the card rather than replaying a saved distance. Reset
        demo returns to the compact layout and scrolls to the start.
      </p>
      <p>
        Snapshot: <code data-testid="grid-position-snapshot">{{ snapshotJson() }}</code>
      </p>
      <p>
        Measured before: {{ snapshot()?.displacement ?? '—' }} CSS px · Requested:
        {{ requestedDisplacement() ?? '—' }} CSS px · Measured after:
        {{ measuredAfter() ?? '—' }} CSS px
      </p>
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
    .grid-reading-line.expanded {
      position: sticky;
      inset-block-start: 0;
      z-index: 1;
      margin: 0;
      padding: 1rem 0.75rem;
      background: #172d48;
      color: #fff;
    }
    .position-controls {
      position: sticky;
      inset-block-end: 0;
      z-index: 2;
      padding: 0.5rem;
      background: #f4f7fb;
      color: #14243a;
      border: 1px solid #60748b;
    }
    .position-controls p {
      margin: 0.25rem 0 0;
    }
    .position-controls button[aria-disabled='true'] {
      color: #43546b;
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
    .card-grid.expanded {
      grid-template-columns: minmax(0, 1fr);
      gap: 1.5rem;
    }
    .layout-shift {
      grid-column: 1 / -1;
      block-size: 72px;
    }
    :is(button, select, a, .grid-viewport):focus-visible {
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
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  readonly continuous = this.route.snapshot.data['continuous'] === true;
  readonly fragment = toSignal(this.route.fragment, { requireSync: true });
  readonly sort = computed(() =>
    this.query().get('sort') === 'descending' ? 'descending' : 'ascending',
  );
  readonly cards = computed(() => (this.sort() === 'descending' ? [...CARDS].reverse() : CARDS));
  readonly expanded = signal(false);
  readonly shifted = signal(false);
  readonly delayedAnchor = signal<string | null>(null);
  readonly snapshot = signal<MagicScrollPosition | null>(null);
  readonly snapshotJson = computed(() => JSON.stringify(this.snapshot()));
  readonly requestedDisplacement = signal<number | null>(null);
  readonly measuredAfter = signal<number | null>(null);
  readonly status = signal<
    'Ready' | 'Restoring' | 'No public anchor' | MagicScrollRestorePositionResult['status']
  >('Ready');
  private request?: AbortController;
  readonly options = computed<MagicScrollOptions>(() => ({
    anchorSelection: 'explicit',
    headerSelector: !this.continuous || this.expanded() ? '#grid-reading-line' : undefined,
    restoreOnDataChange: false,
    preserveOnLayoutChange: false,
    preserveOnResize: true,
  }));

  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel());
  }

  switchLayout(
    scroll: MagicScrollDirective,
    viewport: HTMLElement,
    grid: HTMLElement,
    scenario: string,
  ): void {
    if (this.request) return;
    const captured = scroll.capturePosition();
    this.snapshot.set(captured);
    this.requestedDisplacement.set(null);
    this.measuredAfter.set(null);
    if (!captured) {
      this.status.set('No public anchor');
      return;
    }
    const position =
      scenario === 'upper' || scenario === 'lower'
        ? { ...captured, displacement: scenario === 'upper' ? 100_000 : -100_000 }
        : captured;
    const request = new AbortController();
    this.requestedDisplacement.set(position.displacement);
    this.request = request;
    this.status.set('Restoring');
    this.expanded.update((value) => !value);
    this.shifted.set(false);
    this.delayedAnchor.set(scenario === 'delay' ? captured.anchor : null);
    if (scenario === 'delay') {
      // Start only once the existing anchor is gone, to demonstrate waiting rather than target loss.
      afterNextRender(
        () => {
          if (this.request === request)
            void this.restore(scroll, viewport, grid, position, request);
        },
        { injector: this.injector },
      );
      return;
    }
    const view = this.document.defaultView;
    if (scenario === 'shift') {
      view?.requestAnimationFrame(() => {
        view.requestAnimationFrame(() => {
          if (this.request === request && !request.signal.aborted) this.shifted.set(true);
        });
      });
    }
    void this.restore(scroll, viewport, grid, position, request);
  }

  private async restore(
    scroll: MagicScrollDirective,
    viewport: HTMLElement,
    grid: HTMLElement,
    position: MagicScrollPosition,
    request: AbortController,
  ): Promise<void> {
    const { status } = await scroll.restorePosition(position, { signal: request.signal });
    if (this.request !== request) return;
    this.request = undefined;
    this.status.set(status);
    if (status === 'completed' || status === 'clamped') {
      const target = [...grid.querySelectorAll('article')].find((el) => el.id === position.anchor);
      const header = viewport.querySelector('h2');
      const headerHeight =
        this.continuous && !this.expanded() ? 0 : (header?.getBoundingClientRect().height ?? 0);
      const contentTop = this.continuous
        ? 0
        : viewport.getBoundingClientRect().top + viewport.clientTop;
      if (target)
        this.measuredAfter.set(target.getBoundingClientRect().top - contentTop - headerHeight);
    }
  }

  cancel(): void {
    this.request?.abort();
  }

  async reset(scroll: MagicScrollDirective): Promise<void> {
    this.cancel();
    this.request = undefined;
    await scroll.resetToStartAfter(() => {
      this.expanded.set(false);
      this.shifted.set(false);
      this.delayedAnchor.set(null);
      this.snapshot.set(null);
      this.requestedDisplacement.set(null);
      this.measuredAfter.set(null);
      this.status.set('Ready');
      return true;
    });
  }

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
