import {
  Component,
  afterRenderEffect,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationStart,
  Router,
  RouterLink,
} from '@angular/router';
import { MatDrawerContent, MatSidenavModule } from '@angular/material/sidenav';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { delay, map, of, timer } from 'rxjs';
import { AnchorStrategyOption, ScrollOptionsPanel, VisibilityMode } from './scroll-options';
import { ActiveZoneOverlay } from './active-zone-overlay';
import { ParamHelpButton } from './param-help';
import {
  MagicScrollDirective,
  MagicScrollOptions,
  isMagicScrollPublication,
  provideMagicScroll,
  ScrollAnchorDirective,
  type ScrollDataSource,
} from '@devzwo/ngx-magic-scroll';
import { DOCUMENT_READING_SESSION } from './document-reading-session';

@Component({
  imports: [
    MagicScrollDirective,
    ScrollAnchorDirective,
    RouterLink,
    ScrollOptionsPanel,
    ActiveZoneOverlay,
    MatFormFieldModule,
    MatInputModule,
    ParamHelpButton,
  ],
  providers: [provideMagicScroll({ anchorPrefixes: ['kapitel-'] })],
  styles: [
    '.reading-project { min-block-size: 84rem; }',
    '.reading-project .reading-paragraph { min-block-size: 31rem; }',
    '.reading-project .reading-marker { margin-block-start: 0; }',
    '.reading-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; }',
  ],
  template: `<h1>Document · Synchronize anchors</h1>
    <p>Scrolling updates the active section and the URL fragment.</p>
    <p><a routerLink="/slow-lazy">Open delayed lazy page</a></p>
    <app-scroll-options
      [(behavior)]="behavior"
      [(offset)]="offset"
      [(bottomOffset)]="bottomOffset"
      [(activationThreshold)]="activationThreshold"
      [(overlay)]="showOverlay"
      [(visibility)]="visibility"
      [(debounceTime)]="debounceTime"
      [(onlyPrefixed)]="onlyPrefixed"
      [(strategy)]="strategy"
      [(focus)]="focusTransfer"
      [(preserveOnLayoutChange)]="preserveOnLayoutChange"
      [showVisibility]="true"
      [showSpy]="true"
      [showStrategy]="true"
      [showFocusToggle]="true"
      [showPreserveOnLayoutChange]="readingMode() !== 'refresh'"
    />
    <div class="demo-accessible-banner" role="region" aria-label="Accessibility quick actions">
      <span>Accessible jump actions (with focus):</span>
      <button class="demo-focus-jump-btn" (click)="jumpWithFocus('kapitel-3')">
        Jump to Chapter 3
      </button>
      <button class="demo-focus-jump-btn" (click)="jumpWithFocus('anhang-detail')">
        Jump to Appendix
      </button>
    </div>
    <p role="status" aria-label="Scroll result">{{ result() }}</p>
    <nav aria-label="Sections">
      @for (id of navSections; track id) {
        <button (click)="jump(id)">{{ id }}</button>
      }
    </nav>
    <p>
      Active anchor: <output>{{ scroll.activeAnchor() }}</output>
    </p>
    <section aria-labelledby="reading-history-title">
      <h2 id="reading-history-title">Reading position on Back and Forward</h2>
      <p class="reading-controls">
        <a
          routerLink="/document"
          [queryParams]="{ reading: 'on' }"
          fragment="kapitel-project"
          (click)="resetReading()"
          >Enable reading history</a
        >
        <a
          routerLink="/document"
          [queryParams]="{ reading: 'off' }"
          fragment="kapitel-project"
          (click)="resetReading()"
          >Compare with reading history off</a
        >
        <a
          routerLink="/document"
          [queryParams]="{ reading: 'missing' }"
          fragment="kapitel-3"
          (click)="resetReading()"
          >Try a missing project</a
        >
        <a
          routerLink="/document"
          [queryParams]="{ reading: 'refresh' }"
          fragment="kapitel-project"
          (click)="resetReading()"
          >Try a pending refresh</a
        >
        <app-param-help paramId="historyPosition" />
      </p>
      @if (readingMode()) {
        <ol>
          <li>Choose <strong>Read Budget assumptions</strong> and open its details link.</li>
          @if (readingMode() === 'refresh') {
            <li>Choose <strong>Start refresh</strong> in the details and use browser Back.</li>
            <li>
              Choose <strong>Apply updated data</strong> to insert a notice above the project and
              resume reading.
            </li>
          } @else {
            <li>
              From the details page, start a second visit. Read <strong>Delivery risks</strong> and
              open its details link.
            </li>
            <li>
              Use your browser’s Back and Forward buttons or keyboard shortcuts to revisit both
              places.
            </li>
          }
        </ol>
        <p role="status" aria-label="Reading history result">
          @if (readingMode() === 'off') {
            Reading history is off. Back returns to the project heading, not the paragraph.
          } @else if (readingMode() === 'refresh') {
            @if (readingSession() === 'refreshing') {
              Cached project visible. Automatic restoration is waiting for updated data.
            } @else if (readingSession() === 'updated') {
              Updated data applied. The project moved down the page.
            } @else {
              Layout corrections are off. The saved position waits for the application’s data.
            }
          } @else if (readingMode() === 'missing') {
            @if (projectAbsent()) {
              Project unavailable. Back falls back to the Chapter 3 fragment.
            } @else {
              Read a paragraph, open its details and choose Remove project from this view. The
              public fragment stays at Chapter 3.
            }
          } @else {
            Reading history is on. Back and Forward restore each visit’s paragraph without moving
            focus.
          }
        </p>
        <p class="reading-controls">
          @if (readingMode() === 'refresh' && readingSession() === 'refreshing') {
            <button type="button" (click)="readingSession.set('updated')">
              Apply updated data
            </button>
          }
          @if (!projectAbsent()) {
            <button type="button" (click)="readParagraph(viewport, 'budget')">
              Read Budget assumptions
            </button>
            <button type="button" (click)="readParagraph(viewport, 'risks')">
              Read Delivery risks
            </button>
          }
          <a
            [routerLink]="['/document']"
            [queryParams]="{ reading: 'on' }"
            fragment="kapitel-project"
            target="_blank"
            rel="noopener"
            >Open public project link in a new tab</a
          >
          <a routerLink="/document" (click)="resetReading()">Reset reading demo</a>
        </p>
      }
    </section>
    <div class="viewport" #viewport>
      @if (showOverlay()) {
        <app-active-zone-overlay
          [target]="viewport"
          [headerOffset]="offset()"
          [bottomOffset]="bottomOffset()"
          [activationThreshold]="activationThreshold()"
        />
      }
      <div
        magicScroll
        #scroll="magicScroll"
        [scrollOptions]="options()"
        [scrollSource]="readingMode() === 'refresh' ? readingSource : sections"
      >
        @for (id of sections; track id) {
          <section [id]="id">
            <h2>{{ id }}</h2>
            <h3 [id]="'zwischen-' + id">Intermediate heading</h3>
            <p>A vertically scrollable document with stable section anchors.</p>
            @if (id === 'kapitel-3' && readingMode() && !projectAbsent()) {
              @if (readingMode() === 'refresh' && readingSession() === 'updated') {
                <p class="demo-note">
                  Update from the project team. The riverside survey is complete.
                </p>
              }
              <article class="reading-project" [scrollAnchor]="'kapitel-project'">
                <h3>Project: Riverside renewal</h3>
                <p>Read the two paragraphs below. Both belong to this one public project anchor.</p>
                <div class="reading-paragraph" data-reading-paragraph="budget">
                  <h4 class="reading-marker">Budget assumptions</h4>
                  <p>The estimate assumes crews can reuse the existing footpath foundations.</p>
                  <a routerLink="/document/detail/budget" queryParamsHandling="preserve"
                    >Open budget details</a
                  >
                </div>
                <div class="reading-paragraph" data-reading-paragraph="risks">
                  <h4 class="reading-marker">Delivery risks</h4>
                  <p>
                    Spring floods could delay access to the eastern bank and move the opening date.
                  </p>
                  <a routerLink="/document/detail/risks" queryParamsHandling="preserve"
                    >Open delivery details</a
                  >
                </div>
              </article>
            }
            @if (id === 'kapitel-1') {
              <div [scrollAnchor]="'spezial-notiz'" class="demo-note">
                <p><strong>Explicit scrollAnchor:</strong> Eligible in explicit and all modes.</p>
              </div>
              <details class="demo-accordion">
                <summary>Toggle asynchronous layout reflow (Accordion)</summary>
                <div class="details-content">
                  <p>
                    Expanding or collapsing this panel alters content dimensions within the region
                    without emitting new data through <code>scrollSource</code>.
                  </p>
                  <p>
                    With <code>preserveOnLayoutChange</code> enabled, active reading positions below
                    this accordion remain locked smoothly without disorienting jumps.
                  </p>
                </div>
              </details>
            }
            @if (id === 'kapitel-2') {
              <div id="anhang-detail" class="demo-appendix">
                <p>
                  <strong>Appendix anchor (anhang-):</strong> Eligible in multi-prefix and all
                  modes.
                </p>
              </div>
              <form class="demo-material-form" (submit)="$event.preventDefault()">
                <mat-form-field appearance="outline">
                  <mat-label>Feedback note</mat-label>
                  <input matInput placeholder="Material input with generated ID" />
                </mat-form-field>
              </form>
            }
          </section>
        }
      </div>
    </div>`,
})
export class DocumentExample {
  private readonly route = inject(ActivatedRoute);
  readonly readingSession = inject(DOCUMENT_READING_SESSION);
  readonly readingSource: ScrollDataSource = {
    data: () => this.sections,
    isLoading: () => this.readingSession() === 'refreshing',
  };
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  readonly readingMode = computed(() => this.query().get('reading'));
  readonly projectAbsent = computed(
    () => this.readingMode() === 'missing' && this.readingSession() === 'removed',
  );
  private readonly isReadingAnchorAbsent = (anchor: string) =>
    anchor === 'kapitel-project' && this.projectAbsent();
  readonly sections = ['kapitel-1', 'kapitel-2', 'kapitel-3', 'kapitel-4', 'kapitel-5'];
  readonly navSections = [
    'kapitel-1',
    'kapitel-2',
    'kapitel-3',
    'kapitel-4',
    'kapitel-5',
    'anhang-detail',
    'spezial-notiz',
  ];
  readonly behavior = signal<ScrollBehavior>('instant');
  readonly offset = signal(0);
  readonly bottomOffset = signal(0);
  readonly activationThreshold = signal(0);
  readonly showOverlay = signal(false);
  readonly visibility = signal<VisibilityMode>('none');
  readonly debounceTime = signal(500);
  readonly onlyPrefixed = signal(true);
  readonly strategy = signal<AnchorStrategyOption>('prefix');
  readonly focusTransfer = signal(false);
  readonly preserveOnLayoutChange = signal(false);
  readonly result = signal('Choose a target or scroll within the document.');
  private readonly scroll = viewChild.required(MagicScrollDirective);
  readonly options = computed<MagicScrollOptions>(() => {
    const strat = this.strategy();
    let selectionConfig: MagicScrollOptions;
    if (strat === 'multi-prefix') {
      selectionConfig = { anchorPrefixes: ['kapitel-', 'anhang-'] };
    } else if (strat === 'explicit') {
      selectionConfig = { anchorSelection: 'explicit' };
    } else if (strat === 'all') {
      selectionConfig = { anchorPrefixes: [''] };
    } else {
      selectionConfig = { anchorPrefixes: ['kapitel-'] };
    }

    return {
      behavior: { interaction: this.behavior() },
      headerOffset: this.offset(),
      bottomOffset: this.bottomOffset(),
      activationThreshold: this.activationThreshold(),
      ignoreWhenInView: this.visibility(),
      debounceTime: this.debounceTime(),
      preserveOnLayoutChange: this.readingMode() !== 'refresh' && this.preserveOnLayoutChange(),
      preserveOnResize: this.readingMode() !== 'refresh',
      restoreOnDataChange: false,
      historyPosition:
        this.readingMode() === 'on' ||
        this.readingMode() === 'missing' ||
        this.readingMode() === 'refresh'
          ? { regionKey: 'document-reading-demo', isAnchorAbsent: this.isReadingAnchorAbsent }
          : false,
      ...selectionConfig,
    };
  });
  constructor() {
    afterRenderEffect((onCleanup) => {
      if (this.readingMode() === 'missing') onCleanup(this.scroll().suspendPublication());
    });
  }

  resetReading(): void {
    this.readingSession.set('initial');
  }

  readParagraph(viewport: HTMLElement, paragraph: 'budget' | 'risks'): void {
    const marker = viewport.querySelector(`[data-reading-paragraph="${paragraph}"]`);
    if (!marker) return;
    viewport.scrollBy({
      top:
        marker.getBoundingClientRect().top -
        viewport.getBoundingClientRect().top -
        viewport.clientTop -
        this.scroll().offset(),
      behavior: 'instant',
    });
  }
  jump(id: string) {
    const executed = this.scroll().scrollTo(id, {
      focus: this.focusTransfer(),
      behavior: this.behavior(),
      ignoreWhenInView: this.visibility(),
    });
    this.result.set(
      executed
        ? this.focusTransfer()
          ? 'Scrolling initiated; focus transfer requested.'
          : 'Scrolling initiated.'
        : this.focusTransfer()
          ? 'Scrolling was not initiated; focus transfer was requested if the target is eligible.'
          : 'Scrolling skipped: the target is not eligible or already visible.',
    );
  }
  jumpWithFocus(id: string) {
    const executed = this.scroll().scrollTo(id, { focus: true, behavior: this.behavior() });
    this.result.set(
      executed
        ? 'Scrolling initiated; focus transfer requested.'
        : 'Scrolling was not initiated; focus transfer was requested if the target is eligible.',
    );
  }
}

interface PublicationNavigationEvent {
  readonly id: number;
  readonly url: string;
  readonly isPublication: boolean;
}

interface PendingExplicitLinkAction {
  readonly fragment: string;
  readonly navigationId?: number;
}

@Component({
  imports: [
    RouterLink,
    ScrollOptionsPanel,
    ActiveZoneOverlay,
    MagicScrollDirective,
    ParamHelpButton,
    ScrollAnchorDirective,
  ],
  providers: [provideMagicScroll({ anchorPrefixes: ['eintrag-'] })],
  styles: [
    '.publication-demo { margin-block: 1rem; padding: 1rem; border: 1px solid #ccd5df; background: white; }',
    '.publication-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }',
    '.publication-actions button:focus-visible, .publication-actions a:focus-visible { outline: 3px solid #005fb8; outline-offset: 3px; }',
    '.publication-result { margin-block: 1em; }',
    '.publication-closed-section { min-block-size: 18rem; padding: 1rem; border-block-start: 1px solid #ccd5df; }',
    '.publication-closed-section summary { cursor: pointer; padding: 0.75rem; background: #f0f7ff; }',
    '.publication-local-target { display: inline-block; margin-inline-start: 0.5rem; padding: 0.2rem 0.4rem; border: 1px solid #607d8b; border-radius: 0.25rem; }',
  ],
  template: `<h1>Navigation · Restore position</h1>
    <p>
      Open a detail page and use the browser to go back. The list loads asynchronously again and
      restores the anchor.
    </p>
    <section class="publication-demo" aria-labelledby="publication-demo-title">
      <h2 id="publication-demo-title">Classify fragment navigation</h2>
      <p>
        This observer starts only while this example is open. Reset to Entry start before each
        comparison so every action navigates to a different fragment.
      </p>
      <ol>
        <li>Scroll past the closed section to observe a passive publication.</li>
        <li>Reset, then choose either scroll action to publish the closed section's public ID.</li>
        <li>Reset, then use the app link to visit that same public fragment deliberately.</li>
      </ol>
      <div class="publication-actions" aria-label="Publication comparison actions">
        <button type="button" (click)="resetPublicationComparison()">Reset comparison</button>
        <button type="button" (click)="scrollToPublicationTarget('eintrag-closed')">
          Scroll to closed public section
        </button>
        <button type="button" (click)="scrollToPublicationTarget('eintrag-closed-local')">
          Scroll to local target's public section
        </button>
        <a
          [routerLink]="['/navigation']"
          fragment="eintrag-closed"
          queryParamsHandling="preserve"
          (click)="trackExplicitLinkAction($event)"
          >Visit the closed section through an app link</a
        >
      </div>
      <div
        class="publication-result"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-label="Publication classification"
      >
        @if (lastPublication(); as event) {
          Navigation {{ event.id }} to {{ event.url }} was
          {{
            event.isPublication
              ? 'classified as a Magic Scroll publication'
              : 'not classified as a Magic Scroll publication'
          }}.
        } @else {
          No navigation start recorded since reset.
        }
      </div>
      <p>
        Successful deliberate app-link actions:
        <output
          aria-label="Completed deliberate app actions"
          aria-live="polite"
          aria-atomic="true"
          >{{ deliberateActionCount() }}</output
        >
      </p>
      <ol aria-label="Navigation start event history">
        @for (event of publicationEvents(); track event.id) {
          <li>
            Navigation {{ event.id }} to {{ event.url }}:
            {{ event.isPublication ? 'Magic Scroll publication' : 'other navigation' }}
          </li>
        }
      </ol>
    </section>
    <app-scroll-options
      [behavior]="behavior()"
      [offset]="offset()"
      [(bottomOffset)]="bottomOffset"
      [(activationThreshold)]="activationThreshold"
      [(overlay)]="showOverlay"
      (behaviorChange)="setOptions($event, offset())"
      (offsetChange)="setOptions(behavior(), $event)"
    />
    <p>Selected options remain in the URL across detail navigation and reload.</p>
    <details>
      <summary>Navigation behavior</summary>
      <label
        >Leave delay (ms)<input
          type="number"
          min="0"
          max="5000"
          [value]="leaveDelay()"
          (input)="setLeaveDelayFromInput($event)"
      /></label>
      <app-param-help paramId="leaveDelay" />
    </details>
    <details>
      <summary>Loading behavior</summary>
      <label
        >Loading delay (ms)<input
          type="number"
          min="0"
          max="5000"
          [value]="loadDelay()"
          (input)="loadDelay.set(+$any($event.target).value)"
      /></label>
      <label
        >Loading result<select
          [value]="loadResult()"
          (change)="loadResult.set($any($event.target).value)"
        >
          <option value="data">Entries</option>
          <option value="empty">Empty list</option>
          <option value="error">Loading error</option>
        </select></label
      >
      <button (click)="resource.reload()">Reload list</button>
    </details>
    <div class="viewport" #viewport>
      @if (showOverlay()) {
        <app-active-zone-overlay
          [target]="viewport"
          [headerOffset]="offset()"
          [bottomOffset]="bottomOffset()"
          [activationThreshold]="activationThreshold()"
        />
      }
      <div magicScroll [scrollSource]="resource" [scrollOptions]="options()">
        @if (resource.isLoading()) {
          <p role="status">Loading…</p>
        }
        @if (resource.error()) {
          <p role="alert">The list could not be loaded. Please try again.</p>
        }
        @if (resource.hasValue() && resource.value().length === 0) {
          <p role="status">No entries.</p>
        }
        @for (id of entries(); track id) {
          <section [id]="'eintrag-' + id">
            <h2>Entry {{ id }}</h2>
            <a [routerLink]="['/navigation/detail', id]" queryParamsHandling="preserve"
              >Details for {{ id }}</a
            >
          </section>
          @if (id === 4) {
            <details
              id="eintrag-closed"
              class="publication-closed-section"
              [open]="publicationSectionOpen()"
              (toggle)="syncPublicationSection($event)"
            >
              <summary>
                Closed section remains a public, measurable destination
                <span
                  id="eintrag-closed-local"
                  class="publication-local-target"
                  scrollAnchor
                  scrollAnchorVisibility="local"
                  >Rendered local target</span
                >
              </summary>
              <p>Opening this section is independent of fragment publication.</p>
            </details>
          }
        }
      </div>
    </div>`,
})
export class NavigationExample {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pendingExplicitLink = signal<PendingExplicitLinkAction | null>(null);
  readonly scroll = viewChild.required(MagicScrollDirective);
  readonly publicationEvents = signal<readonly PublicationNavigationEvent[]>([]);
  readonly lastPublication = signal<PublicationNavigationEvent | null>(null);
  readonly publicationSectionOpen = signal(false);
  readonly deliberateActionCount = signal(0);

  constructor() {
    this.router.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((event) => {
      if (event instanceof NavigationStart) {
        const observation = {
          id: event.id,
          url: event.url,
          isPublication: isMagicScrollPublication(this.router.currentNavigation()),
        } satisfies PublicationNavigationEvent;
        this.lastPublication.set(observation);
        this.publicationEvents.update((events) => [...events, observation].slice(-8));

        const pending = this.pendingExplicitLink();
        if (!pending) return;
        if (
          pending.navigationId === undefined &&
          this.router.parseUrl(event.url).fragment === pending.fragment
        ) {
          this.pendingExplicitLink.set({ ...pending, navigationId: event.id });
        } else if (pending.navigationId !== event.id) {
          this.pendingExplicitLink.set(null);
        }
        return;
      }

      const pending = this.pendingExplicitLink();
      if (!pending) return;
      if (event instanceof NavigationEnd && pending.navigationId === event.id) {
        if (this.router.parseUrl(event.urlAfterRedirects).fragment === pending.fragment) {
          this.deliberateActionCount.update((count) => count + 1);
        }
        this.pendingExplicitLink.set(null);
      } else if (
        (event instanceof NavigationCancel || event instanceof NavigationError) &&
        pending.navigationId === event.id
      ) {
        this.pendingExplicitLink.set(null);
      } else if (
        event instanceof NavigationSkipped &&
        (pending.navigationId === event.id ||
          (pending.navigationId === undefined &&
            this.router.parseUrl(event.url).fragment === pending.fragment))
      ) {
        this.pendingExplicitLink.set(null);
      }
    });
  }

  trackExplicitLinkAction(event: MouseEvent): void {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    const navigation = this.router.currentNavigation();
    this.pendingExplicitLink.set({
      fragment: 'eintrag-closed',
      ...(navigation?.extractedUrl.fragment === 'eintrag-closed'
        ? { navigationId: navigation.id }
        : {}),
    });
  }

  scrollToPublicationTarget(target: string): void {
    this.scroll().scrollTo(target, { behavior: this.behavior() });
  }

  syncPublicationSection(event: Event): void {
    if (event.target instanceof HTMLDetailsElement) {
      this.publicationSectionOpen.set(event.target.open);
    }
  }

  resetPublicationComparison(): void {
    this.pendingExplicitLink.set(null);
    this.publicationSectionOpen.set(false);
    this.deliberateActionCount.set(0);
    void this.router
      .navigate([], {
        relativeTo: this.route,
        fragment: 'eintrag-1',
        queryParamsHandling: 'preserve',
        replaceUrl: true,
      })
      .then(() => {
        this.publicationEvents.set([]);
        this.lastPublication.set(null);
      });
  }

  readonly behavior = signal<ScrollBehavior>(
    this.route.snapshot.queryParamMap.get('scroll') === 'smooth'
      ? 'smooth'
      : this.route.snapshot.queryParamMap.get('scroll') === 'auto'
        ? 'auto'
        : 'instant',
  );
  readonly offset = signal(Number(this.route.snapshot.queryParamMap.get('offset')) || 0);
  readonly bottomOffset = signal(0);
  readonly activationThreshold = signal(0);
  readonly showOverlay = signal(false);
  readonly leaveDelay = signal(
    Math.max(0, Math.min(5000, Number(this.route.snapshot.queryParamMap.get('leaveDelay')) || 0)),
  );
  setLeaveDelayFromInput(event: Event) {
    const input = event.target as HTMLInputElement | null;
    if (!input) return;
    const delay = Math.max(0, Math.min(5000, Number(input.value) || 0));
    this.leaveDelay.set(delay);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { leaveDelay: delay },
      queryParamsHandling: 'merge',
      preserveFragment: true,
      replaceUrl: true,
    });
  }
  setOptions(behavior: ScrollBehavior, offset: number) {
    this.behavior.set(behavior);
    this.offset.set(offset);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { scroll: behavior, offset },
      queryParamsHandling: 'merge',
      preserveFragment: true,
      replaceUrl: true,
    });
  }
  readonly loadDelay = signal(
    Math.max(0, Math.min(5000, Number(this.route.snapshot.queryParamMap.get('delay')) || 150)),
  );
  readonly loadResult = signal(this.route.snapshot.queryParamMap.get('result') ?? 'data');
  readonly resource = rxResource({
    stream: () => {
      const result = this.loadResult();
      return timer(this.loadDelay()).pipe(
        map(() => {
          if (result === 'error') throw new Error('Demo loading error');
          return result === 'empty' ? [] : [1, 2, 3, 4, 5, 6, 7, 8];
        }),
      );
    },
  });
  readonly entries = () => (this.resource.hasValue() ? this.resource.value() : []);
  readonly options = computed(() => ({
    behavior: { restoration: this.behavior(), interaction: this.behavior() },
    headerOffset: this.offset(),
    bottomOffset: this.bottomOffset(),
    activationThreshold: this.activationThreshold(),
  }));
}

@Component({
  imports: [RouterLink],
  template: `<h1>Details for {{ id }}</h1>
    <p>The list position is stored in the fragment of the previous history entry.</p>
    <a [routerLink]="listPath" [fragment]="prefix + id" queryParamsHandling="preserve"
      >Back to list</a
    >`,
})
export class DetailExample {
  private readonly route = inject(ActivatedRoute);
  readonly id = this.route.snapshot.paramMap.get('id');
  readonly listPath = this.route.snapshot.routeConfig?.path?.startsWith('drawer')
    ? '/drawer'
    : '/navigation';
  readonly prefix = this.listPath === '/drawer' ? 'antrag-card-' : 'eintrag-';
}

/** Demonstrates drawer navigation, restoration, and waiting for a separately rendered anchor. */
@Component({
  imports: [
    MatSidenavModule,
    RouterLink,
    ScrollOptionsPanel,
    ActiveZoneOverlay,
    MagicScrollDirective,
    ParamHelpButton,
  ],
  providers: [provideMagicScroll({ anchorPrefixes: ['antrag-card-'] })],
  styles: [
    'mat-drawer-content { overflow-anchor: none; }',
    '.wait-for-anchor-slot { min-block-size: max(15rem, 100vh); }',
  ],
  template: `<h1>Application overview · Material Drawer</h1>
    <p>
      Inspired by AntraegeUebersichtContainer: asynchronous cards, pagination and detail navigation.
    </p>
    <p>
      The applications are loaded by <code>rxResource</code>; the reserved delayed anchor below is
      rendered only after you independently release it.
    </p>
    <button
      id="delayed-anchor-toggle"
      type="button"
      [attr.aria-pressed]="delayedAnchorVisible()"
      (click)="toggleDelayedAnchor()"
    >
      {{ delayedAnchorVisible() ? 'Hide delayed anchor' : 'Render delayed anchor' }}
    </button>
    <div class="wait-for-anchor-controls">
      <label>
        <input
          type="checkbox"
          [checked]="cancelOnUserInteraction()"
          (change)="cancelOnUserInteraction.set(!cancelOnUserInteraction())"
        />
        Cancel waiting when I scroll
      </label>
      <button id="wait-for-anchor-action" type="button" (click)="waitForDelayedAnchor()">
        Wait for delayed anchor
      </button>
      <button type="button" [disabled]="!waitingForAnchor()" (click)="cancelWaitForAnchor()">
        Cancel wait
      </button>
      <button type="button" [disabled]="!anchorReady()" (click)="scrollToReadyAnchor()">
        Scroll to ready anchor
      </button>
      <button type="button" (click)="resetWaitForAnchorDemo()">Reset wait demo</button>
    </div>
    <p class="wait-for-anchor-status" role="status" aria-live="polite" aria-atomic="true">
      {{ waitStatus() }}
    </p>
    <ol aria-label="Wait for anchor activity">
      @for (event of waitEvents(); track $index) {
        <li>{{ event }}</li>
      }
    </ol>
    <app-scroll-options
      [(behavior)]="behavior"
      [(offset)]="offset"
      [(bottomOffset)]="bottomOffset"
      [(activationThreshold)]="activationThreshold"
      [(overlay)]="showOverlay"
      [(focus)]="focusTransfer"
      [showFocusToggle]="true"
    />
    <div class="option-item checkbox-item" style="margin-block: 12px">
      <label for="drawer-restore-changes" class="checkbox-label"
        ><input
          id="drawer-restore-changes"
          type="checkbox"
          [checked]="restoreChanges()"
          (change)="restoreChanges.set(!restoreChanges())"
        />Preserve anchor on data changes</label
      >
      <app-param-help paramId="restoreOnDataChange" />
    </div>
    <button (click)="prepend.update(addThree)">Insert three applications at the top</button>
    <button (click)="drawer.toggle()">Toggle navigation</button>
    <button (click)="loadMore()">Load more applications</button>
    <button (click)="resource.reload()">Reload data</button>
    <mat-drawer-container class="drawer-shell">
      <mat-drawer #drawer mode="side" opened
        ><nav aria-label="Applications">
          @for (id of resource.value(); track id) {
            <button (click)="jump(id)">Application {{ id }}</button>
          }
        </nav></mat-drawer
      >
      <mat-drawer-content #drawerContent>
        @if (showOverlay()) {
          <app-active-zone-overlay
            [target]="drawerContentElement()"
            [headerOffset]="offset()"
            [bottomOffset]="bottomOffset()"
            [activationThreshold]="activationThreshold()"
          />
        }
        <div magicScroll [scrollSource]="resource" [scrollOptions]="options()">
          @if (resource.isLoading()) {
            <p role="status">Loading applications…</p>
          }
          @for (id of resource.value(); track id) {
            <section [id]="'antrag-card-' + id">
              <h2>Application {{ id }}</h2>
              <p>Utility connection · Pending processing · Reference #{{ id }}</p>
              <details>
                <summary>View extended specifications and timeline</summary>
                <div class="details-content">
                  <p>
                    Technical review in progress for electrical grid integration, meter
                    installation, and low-voltage distribution feeder connection.
                  </p>
                  <p>
                    Documents submitted: Grid layout schematics, certified contractor documentation,
                    compliance inspection certificates, and structural clearance notes.
                  </p>
                  <p>
                    Phase 1 (Completed): Initial site survey and connection capacity calculation.
                  </p>
                  <p>
                    Phase 2 (In Review): Cable route planning, sub-distribution panel sizing, and
                    safety disconnect coordination.
                  </p>
                  <p>
                    Phase 3 (Scheduled): Field technician inspection, smart meter commissioning, and
                    formal grid activation.
                  </p>
                  <p>
                    <em>Reading Position Note:</em> When scrolling halfway through this card,
                    automatic reflows (such as inserting applications at the top) preserve your
                    relative reading offset without jumping back to the heading.
                  </p>
                </div>
              </details>
              <a [routerLink]="['/drawer/detail', id]" queryParamsHandling="preserve"
                >Open application {{ id }}</a
              >
            </section>
          }
          <div class="wait-for-anchor-slot">
            @if (delayedAnchorVisible()) {
              <section id="antrag-card-delayed">
                <h2>Delayed anchor target</h2>
                <p>This reserved target is rendered independently of application loading.</p>
              </section>
            }
          </div>
        </div></mat-drawer-content
      >
    </mat-drawer-container>`,
})
export class DrawerExample {
  readonly behavior = signal<ScrollBehavior>('instant');
  readonly offset = signal(0);
  readonly bottomOffset = signal(0);
  readonly activationThreshold = signal(0);
  readonly showOverlay = signal(false);
  /** Whether the delayed target is rendered; this is independent of the loaded drawer data. */
  readonly delayedAnchorVisible = signal(false);
  /** Whether a wait request is currently pending. */
  readonly waitingForAnchor = signal(false);
  /** Whether the most recent wait completed with a ready target. */
  readonly anchorReady = signal(false);
  /** Whether qualifying user scroll input should cancel the current wait. */
  readonly cancelOnUserInteraction = signal(false);
  /** Latest visible status message for the wait-and-scroll demonstration. */
  readonly waitStatus = signal(
    'Waiting has not started. The delayed target is independent of data loading.',
  );
  /** Recent wait lifecycle messages displayed in the drawer demo. */
  readonly waitEvents = signal<string[]>([]);
  readonly restoreChanges = signal(true);
  readonly focusTransfer = signal(false);
  readonly prepend = signal(0);
  readonly addThree = (count: number) => count + 3;
  private waitGeneration = 0;
  private waitController?: AbortController;
  private readonly destroyRef = inject(DestroyRef);

  /** Creates the demo and aborts its pending wait when the component is destroyed. */
  constructor() {
    this.destroyRef.onDestroy(() => {
      this.waitGeneration += 1;
      this.waitController?.abort();
    });
  }

  /** Toggles rendering of the delayed target without changing the loaded application data. */
  toggleDelayedAnchor() {
    this.delayedAnchorVisible.update((visible) => !visible);
  }

  /** Starts a new wait for the delayed target and records its result if the request is still current. */
  waitForDelayedAnchor() {
    const generation = ++this.waitGeneration;
    this.waitController?.abort();
    const controller = new AbortController();
    this.waitController = controller;
    this.anchorReady.set(false);
    this.waitingForAnchor.set(true);
    this.recordWaitEvent(
      'Waiting for the delayed anchor; no scrolling or navigation has occurred.',
    );

    void this.scroll()
      .waitForAnchor('antrag-card-delayed', {
        signal: controller.signal,
        cancelOnUserInteraction: this.cancelOnUserInteraction(),
      })
      .then((result) => {
        if (generation !== this.waitGeneration || this.waitController !== controller) return;
        this.waitController = undefined;
        this.waitingForAnchor.set(false);
        if (result.status === 'ready') {
          this.anchorReady.set(true);
          this.recordWaitEvent('Anchor is ready. Nothing has scrolled yet.');
        } else if (result.status === 'superseded') {
          this.anchorReady.set(false);
          this.recordWaitEvent('This wait was replaced by a newer request.');
        } else {
          this.anchorReady.set(false);
          this.recordWaitEvent('Waiting was cancelled. You can start another wait.');
        }
      });
  }

  /** Aborts the current wait without scrolling or changing the route. */
  cancelWaitForAnchor() {
    if (!this.waitController) return;
    this.waitGeneration += 1;
    this.waitController.abort();
    this.waitController = undefined;
    this.waitingForAnchor.set(false);
    this.anchorReady.set(false);
    this.recordWaitEvent('Wait cancelled. No scroll or URL change was made.');
  }

  /** Explicitly scrolls to the delayed target after the current wait has reported readiness. */
  scrollToReadyAnchor() {
    if (!this.anchorReady()) return;
    const didScroll = this.scroll().scrollTo('antrag-card-delayed');
    this.anchorReady.set(didScroll);
    this.recordWaitEvent(
      didScroll
        ? 'Explicit scroll initiated.'
        : 'The target is no longer available; start a new wait before scrolling.',
    );
  }

  /** Aborts the current request and resets the delayed-anchor controls and event log. */
  resetWaitForAnchorDemo() {
    this.waitGeneration += 1;
    this.waitController?.abort();
    this.waitController = undefined;
    this.waitingForAnchor.set(false);
    this.anchorReady.set(false);
    this.delayedAnchorVisible.set(false);
    this.cancelOnUserInteraction.set(false);
    this.waitEvents.set([]);
    this.recordWaitEvent(
      'Wait demo reset. Loaded application data and scroll position are unchanged.',
    );
  }
  private recordWaitEvent(message: string) {
    this.waitStatus.set(message);
    this.waitEvents.update((events) => [...events.slice(-4), message]);
  }
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly count = signal(
    Math.max(8, Math.min(100, Number(this.route.snapshot.queryParamMap.get('count')) || 8)),
  );
  loadMore() {
    this.count.update((count) => Math.min(100, count + 4));
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { count: this.count() },
      queryParamsHandling: 'merge',
      preserveFragment: true,
      replaceUrl: true,
    });
  }
  readonly resource = rxResource({
    params: () => ({ count: this.count(), prepend: this.prepend() }),
    stream: ({ params }) =>
      of([
        ...Array.from({ length: params.prepend }, (_, i) => i - params.prepend),
        ...Array.from({ length: params.count }, (_, i) => i + 1),
      ]).pipe(delay(150)),
  });
  private readonly scroll = viewChild.required(MagicScrollDirective);
  private readonly drawerContent = viewChild(MatDrawerContent, { read: ElementRef });
  readonly drawerContentElement = computed<HTMLElement | null>(
    () => this.drawerContent()?.nativeElement ?? null,
  );
  readonly options = computed(() => ({
    behavior: { restoration: this.behavior(), interaction: this.behavior() },
    headerOffset: this.offset(),
    bottomOffset: this.bottomOffset(),
    activationThreshold: this.activationThreshold(),
    restoreOnDataChange: this.restoreChanges(),
  }));
  jump(id: number) {
    this.scroll().scrollTo('antrag-card-' + id, { focus: this.focusTransfer() });
  }
}
