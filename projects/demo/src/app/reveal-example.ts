import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import {
  MagicScrollDirective,
  provideMagicScroll,
  type MagicScrollRestorationStatus,
} from '@devzwo/ngx-magic-scroll';
import { revealReturnAttempt, type RevealReturnAttempt } from './reveal-attempt.store';

const RETURN_ENTRY_MARKER = '__ngxMagicScrollRevealEntry';
let returnEntrySequence = 0;

export interface MissingProjectAttempt {
  readonly destination: string;
  readonly revision: number;
  readonly consumed: boolean;
}

export type RevealJourney = 'overview' | 'missing' | 'return';

export interface RevealCorrectionMeasurement {
  readonly focused: boolean;
  readonly wasVisible: boolean;
  readonly visibleAfter: boolean;
  readonly regionMoved: boolean;
  readonly documentMoved: boolean;
  readonly revealStarted: boolean;
}

export function captureFirstReturnRestorationRevision(
  attempt: RevealReturnAttempt,
  revision: number,
): RevealReturnAttempt | null {
  if (revision <= attempt.revision) return attempt;
  if (attempt.restorationRevision === undefined) {
    return { ...attempt, restorationRevision: revision };
  }
  return attempt.restorationRevision === revision ? attempt : null;
}

export function isElementInViewport(
  target: HTMLElement,
  view: Pick<Window, 'innerWidth' | 'innerHeight'> | null,
): boolean {
  if (!view || target.getClientRects().length === 0) return false;
  const bounds = target.getBoundingClientRect();
  return (
    bounds.width > 0 &&
    bounds.height > 0 &&
    bounds.bottom > 0 &&
    bounds.right > 0 &&
    bounds.top < view.innerHeight &&
    bounds.left < view.innerWidth
  );
}

export function parseRevealJourney(value: string | null): RevealJourney {
  if (value === 'missing' || value === 'return') return value;
  return 'overview';
}

export function reconcileMissingProjectAttempt(
  journey: RevealJourney,
  status: MagicScrollRestorationStatus | null,
  currentAttempt: MissingProjectAttempt | null,
): MissingProjectAttempt | null {
  if (journey !== 'missing') return null;
  if (status?.state !== 'pending' || status.destination !== 'projekt-99') return null;
  if (
    currentAttempt?.destination === status.destination &&
    currentAttempt.revision === status.revision
  ) {
    return currentAttempt;
  }
  return { destination: status.destination, revision: status.revision, consumed: false };
}

export function describeRevealReturnResult(measurement: RevealCorrectionMeasurement): string {
  if (!measurement.focused) return 'The Skills button could not receive focus after returning.';
  if (
    measurement.wasVisible &&
    measurement.visibleAfter &&
    !measurement.regionMoved &&
    !measurement.documentMoved
  ) {
    return 'The Skills button regained focus, and the list stayed still because it was already visible.';
  }
  if (
    !measurement.wasVisible &&
    measurement.visibleAfter &&
    measurement.regionMoved &&
    !measurement.documentMoved &&
    measurement.revealStarted
  ) {
    return 'The Skills button regained focus and the list moved to reveal it below the header.';
  }
  return 'The Skills button regained focus, but the list could not confirm that it was fully visible.';
}

@Component({
  imports: [MagicScrollDirective, RouterLink],
  providers: [
    provideMagicScroll({
      anchorPrefixes: ['project-', 'projekt-', 'skills', 'other'],
      headerSelector: '.reveal-sticky-header',
      headerOffset: 12,
      behavior: { restoration: 'instant', interaction: 'instant' },
    }),
  ],
  template: `
    <h1>Reveal an element without changing the link</h1>
    @if (journey() === 'overview') {
      <h2>Core problem</h2>
      <p>
        Scrolling can be navigation or just a visual correction. An intentional anchor navigation
        with <code>scrollTo()</code> updates the URL fragment and restoration destination. But if a
        requested project is missing, or Browser Back returns from an inspector, the app still needs
        to show useful content or restore the original control without replacing that request.
      </p>
      <h2>Solution</h2>
      <p>
        After confirming the matching restoration attempt and rendering the target,
        <code>reveal(target)</code> brings it into view only when needed. It does not change the
        URL, browser-history state, or restoration status, and it does not set focus. On return, the
        app restores focus separately with
        <code>focus(&#123; preventScroll: true &#125;)</code> before revealing the control.
      </p>
      <h2>What the demo shows</h2>
      <ul>
        <li>
          A missing project keeps <code>#projekt-99</code> requested while Project Highlights are
          shown and restoration stays pending.
        </li>
        <li>
          Returning to an already visible Skills button restores focus without moving the list.
        </li>
        <li>
          Returning to a button hidden by the sticky header moves only the Skills list, not the
          document, to reveal it.
        </li>
      </ul>
      <section aria-labelledby="reviewer-walkthrough">
        <h2 id="reviewer-walkthrough">Reviewer walkthrough: compare inspector returns</h2>
        <ol>
          <li>From the home page, choose <strong>Reveal</strong>.</li>
          <li>
            Choose <strong>Return to a button that is already visible</strong>, then select
            <strong>Open Skills Inspector</strong>.
          </li>
          <li>
            Press your browser's Back button. The original Skills button should regain focus while
            the list stays still.
          </li>
          <li>Choose <strong>Choose a scenario</strong>.</li>
          <li>
            Choose <strong>Return to a button hidden by the header</strong>, then select
            <strong>Open Skills Inspector</strong>.
          </li>
          <li>
            Press your browser's Back button again. The same kind of button should regain focus;
            this time, only the Skills list moves to bring it below the sticky header.
          </li>
        </ol>
      </section>
      <nav aria-label="Reveal scenarios">
        <section>
          <h2>Open an unavailable project</h2>
          <p>
            Finish the simulated lookup and show Project Highlights while keeping
            <code>#projekt-99</code> and its pending restoration unchanged.
          </p>
          <a routerLink="/reveal" [queryParams]="{ journey: 'missing' }" fragment="projekt-99"
            >Open an unavailable project</a
          >
        </section>
        <section>
          <h2>Return to a button that is already visible</h2>
          <p>
            Use Browser Back from the Skills Inspector. Focus returns to the original button, and
            neither the list nor the document scrolls because it is already visible.
          </p>
          <a
            routerLink="/reveal"
            [queryParams]="{ journey: 'return', target: 'visible' }"
            fragment="skills"
            >Return to a button that is already visible</a
          >
        </section>
        <section>
          <h2>Return to a button hidden by the header</h2>
          <p>
            Use Browser Back and watch focus return while only the Skills list moves to bring the
            button below its sticky header.
          </p>
          <a
            routerLink="/reveal"
            [queryParams]="{ journey: 'return', target: 'header' }"
            fragment="skills"
            >Return to a button hidden by the header</a
          >
        </section>
      </nav>
    } @else {
      <nav aria-label="Reveal navigation">
        <a routerLink="/reveal">Choose a scenario</a>
      </nav>
      <p class="reveal-result" role="status" aria-label="Reveal result">{{ result() }}</p>
      <details>
        <summary>How it works</summary>
        <dl>
          <dt>Requested fragment</dt>
          <dd>
            <output aria-label="Requested fragment">{{
              requestedFragment() ? '#' + requestedFragment() : 'none'
            }}</output>
          </dd>
          <dt>Reveal target</dt>
          <dd>
            <output aria-label="Reveal target">{{ revealTarget() }}</output>
          </dd>
          <dt>Restoration status</dt>
          <dd>
            <output aria-label="Restoration state">{{ status()?.state ?? 'unavailable' }}</output>
          </dd>
          <dt>Restoration destination</dt>
          <dd>
            <output aria-label="Restoration destination">{{ restorationDestination() }}</output>
          </dd>
          <dt>Restoration revision</dt>
          <dd>
            <output aria-label="Restoration revision">{{ status()?.revision ?? 'none' }}</output>
          </dd>
          @if (journey() === 'missing') {
            <dt>Project data state</dt>
            <dd>
              <output aria-label="Project data state">{{ projectDataState() }}</output>
            </dd>
          }
        </dl>
        <pre><code>const status = scroll.restorationStatus();

if (status.state === 'restored') &#123;
  target.focus(&#123; preventScroll: true &#125;);
  scroll.reveal(target);
&#125;</code></pre>
      </details>
      <output data-testid="history-state-before-correction" aria-hidden="true" hidden>{{
        historyStateBeforeCorrection()
      }}</output>
      <output data-testid="return-correction-measurement" aria-hidden="true" hidden>{{
        returnCorrectionMeasurement()
      }}</output>

      @if (journey() === 'missing') {
        <p>
          Project 99 is not in the available project list. Finish the simulated lookup to show its
          highlights without replacing the requested address.
        </p>
        <button
          type="button"
          (keydown.space)="$event.stopPropagation()"
          (click)="resolveProjectAvailability()"
        >
          Finish project lookup
        </button>
        <div magicScroll #scroll="magicScroll" [scrollOptions]="documentOptions">
          <section class="missing-intro">
            <h2>Project search</h2>
            <p>Requested project: 99. Available projects: 1 and 2.</p>
          </section>
          <section id="project-highlights" class="project-highlights">
            <h2>Project Highlights</h2>
            <p>Project 99 was requested but not found. The address still points to #projekt-99.</p>
            <p>Scroll to an available project to update the address normally.</p>
          </section>
          @for (project of projects; track project) {
            <section [id]="'project-' + project">
              <h2>Project {{ project }}</h2>
              <p>Available project details.</p>
            </section>
          }
        </div>
      } @else {
        @if (targetPosition() === 'header') {
          <p>
            Open the Skills Inspector, then press your browser's Back button. The Skills button is
            restored behind the sticky header, receives focus, and only the Skills list moves to
            bring it back into view.
          </p>
        } @else {
          <p>
            Open the Skills Inspector, then press your browser's Back button. The original button
            receives focus, and the list stays still when the button is already visible.
          </p>
        }
        <div class="reveal-viewport" role="region" aria-label="Skills list" tabindex="0">
          <header class="reveal-sticky-header">Skills</header>
          <div
            magicScroll
            #scroll="magicScroll"
            class="return-content"
            [scrollOptions]="nestedOptions"
          >
            @if (inspector()) {
              <section id="other">
                <h2>Skills Inspector</h2>
                <p>Use your browser's Back button to return to the Skills list.</p>
                <button type="button" (click)="supersedeReturnAttempt()">
                  Open another Skills view
                </button>
              </section>
              <section id="skills" class="newer-skills-attempt">
                <h2>Skills restoration checkpoint</h2>
                <p>A newer restoration attempt for the same fragment.</p>
              </section>
            } @else {
              @if (targetPosition() === 'header') {
                <section class="trigger-anchor">
                  <h2>Inspector action</h2>
                  <button
                    #headerSkillTrigger
                    data-testid="skill-trigger"
                    type="button"
                    (click)="openInspector()"
                  >
                    Open Skills Inspector
                  </button>
                </section>
              }
              <section id="skills" class="skills-section">
                <h2>Skills</h2>
                <p>Return to this trigger after inspecting the selected skill.</p>
                @if (targetPosition() === 'visible') {
                  <button
                    #skillTrigger
                    data-testid="skill-trigger"
                    type="button"
                    (click)="openInspector()"
                  >
                    Open Skills Inspector
                  </button>
                }
              </section>
            }
          </div>
        </div>
      }
    }
  `,
  styles: `
    .missing-intro {
      min-height: 1000px;
    }
    .project-highlights {
      min-height: 320px;
      background: #e8f4fd;
    }
    .reveal-viewport {
      height: 390px;
      overflow-y: auto;
      border: 1px solid #ccd5df;
      background: white;
      scroll-behavior: auto;
    }
    .reveal-sticky-header {
      position: sticky;
      top: 0;
      z-index: 1;
      min-height: 64px;
      display: flex;
      align-items: center;
      padding-inline: 16px;
      color: white;
      background: #203047;
    }
    .return-content section {
      min-height: 1100px;
    }
    .return-content section.trigger-anchor {
      position: relative;
      min-height: 280px;
    }
    .trigger-anchor button {
      position: absolute;
      inset-block-end: 0;
    }
    .skills-section {
      min-height: 1100px;
    }
    .reveal-result {
      min-height: 1.5em;
    }
    :host button:focus {
      outline: 3px solid #005fcc;
      outline-offset: 3px;
    }
  `,
})
export class RevealExample {
  readonly projects = [1, 2];
  readonly projectDataState = signal('waiting for application decision');
  readonly result = signal('');
  readonly historyStateBeforeCorrection = signal('not captured');
  readonly returnCorrectionMeasurement = signal('not measured');
  private readonly document = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly journey = toSignal(
    this.route.queryParamMap.pipe(map((params) => parseRevealJourney(params.get('journey')))),
    {
      initialValue: parseRevealJourney(this.route.snapshot.queryParamMap.get('journey')),
    },
  );
  readonly requestedFragment = toSignal(this.route.fragment, {
    initialValue: this.route.snapshot.fragment,
  });
  readonly inspector = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('inspector') === 'skills')),
    {
      initialValue: this.route.snapshot.queryParamMap.get('inspector') === 'skills',
    },
  );
  readonly targetPosition = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => (params.get('target') === 'header' ? 'header' : 'visible')),
    ),
    {
      initialValue:
        this.route.snapshot.queryParamMap.get('target') === 'header' ? 'header' : 'visible',
    },
  );
  readonly documentOptions = { debounceTime: 500 };
  readonly nestedOptions = { debounceTime: 500 };
  private readonly scroll = viewChild(MagicScrollDirective);
  private readonly skillTrigger = viewChild<ElementRef<HTMLButtonElement>>('skillTrigger');
  private readonly headerSkillTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('headerSkillTrigger');
  readonly status = computed(() => this.scroll()?.restorationStatus() ?? null);
  private readonly returnAttempt = inject(revealReturnAttempt);
  private readonly headerEntryPrepared = signal(false);
  private readonly returnTarget = computed(
    () =>
      (this.targetPosition() === 'header' ? this.headerSkillTrigger() : this.skillTrigger())
        ?.nativeElement,
  );
  readonly restorationDestination = computed(() => {
    const status = this.status();
    return status && 'destination' in status ? status.destination : 'none';
  });
  readonly revealTarget = computed(() =>
    this.journey() === 'missing'
      ? 'Project Highlights'
      : this.journey() === 'return'
        ? 'Open Skills Inspector button'
        : 'none',
  );
  private readonly missingProjectAttempt = signal<MissingProjectAttempt | null>(null);

  constructor() {
    effect(() => {
      this.journey();
      this.result.set('');
    });

    effect(() => {
      const isHeaderJourney = this.journey() === 'return' && this.targetPosition() === 'header';
      if (!isHeaderJourney) {
        this.headerEntryPrepared.set(false);
        return;
      }
      if (this.inspector() || this.headerEntryPrepared()) return;

      const directive = this.scroll();
      const target = this.headerSkillTrigger()?.nativeElement;
      const status = this.status();
      if (
        !directive ||
        !target ||
        status?.state !== 'restored' ||
        status.destination !== 'skills'
      ) {
        return;
      }

      this.headerEntryPrepared.set(true);
      directive.reveal(target);
    });

    effect(() => {
      const journey = this.journey();
      const status = this.status();
      const attempt = this.missingProjectAttempt();
      const currentAttempt = reconcileMissingProjectAttempt(journey, status, attempt);
      if (currentAttempt !== attempt) {
        this.missingProjectAttempt.set(currentAttempt);
        if (currentAttempt) this.projectDataState.set('waiting for application decision');
      }
      if (journey !== 'missing') {
        this.projectDataState.set('waiting for application decision');
        if (journey === 'overview') this.returnAttempt.set(null);
        return;
      }
    });

    effect(() => {
      const attempt = this.returnAttempt();
      if (this.journey() !== 'return') {
        if (attempt) this.returnAttempt.set(null);
        return;
      }
      if (!attempt || this.inspector()) return;
      const currentHistoryState: unknown = this.document.defaultView?.history.state;
      const currentEntryToken =
        currentHistoryState && typeof currentHistoryState === 'object'
          ? (currentHistoryState as Record<string, unknown>)[RETURN_ENTRY_MARKER]
          : undefined;
      if (currentEntryToken !== attempt.historyEntryToken) {
        this.returnAttempt.set(null);
        this.result.set(
          'The page changed while the Inspector was open, so focus was left where it was.',
        );
        return;
      }

      const directive = this.scroll();
      const target = this.returnTarget();
      if (!directive || !target) return;

      const status = directive.restorationStatus();
      if (
        'destination' in status &&
        status.destination === attempt.destination &&
        status.revision <= attempt.revision
      ) {
        return;
      }

      if (status.state === 'pending' && status.destination === attempt.destination) {
        const matchingAttempt = captureFirstReturnRestorationRevision(attempt, status.revision);
        if (!matchingAttempt) {
          this.returnAttempt.set(null);
          this.result.set(
            'The Skills list changed while the Inspector was open, so focus was left where it was.',
          );
        } else if (matchingAttempt !== attempt) {
          this.returnAttempt.set(matchingAttempt);
        }
        return;
      }

      if (
        status.state !== 'restored' ||
        status.destination !== attempt.destination ||
        status.revision <= attempt.revision ||
        (attempt.restorationRevision !== undefined &&
          status.revision !== attempt.restorationRevision)
      ) {
        this.returnAttempt.set(null);
        this.result.set(
          'The Skills list changed while the Inspector was open, so focus was left where it was.',
        );
        return;
      }

      this.returnAttempt.set(null);
      this.captureHistoryState();
      const viewport = target.closest<HTMLElement>('.reveal-viewport');
      const stickyHeader = viewport?.querySelector<HTMLElement>('.reveal-sticky-header');
      const isVisible = () => {
        if (!viewport) return false;
        const targetBounds = target.getBoundingClientRect();
        const viewportBounds = viewport.getBoundingClientRect();
        const visibleTop =
          (stickyHeader?.getBoundingClientRect().bottom ?? viewportBounds.top) + 10;
        return targetBounds.top >= visibleTop && targetBounds.bottom <= viewportBounds.bottom;
      };
      const view = this.document.defaultView;
      const wasVisible = isVisible();
      const regionScrollBefore = viewport?.scrollTop ?? 0;
      const documentScrollBefore = view?.scrollY ?? 0;
      target.focus({ preventScroll: true });
      const revealStarted = directive.reveal(target);
      const focused = this.document.activeElement === target;
      const visibleAfter = isVisible();
      const regionScrollAfter = viewport?.scrollTop ?? 0;
      const documentScrollAfter = view?.scrollY ?? 0;
      const measurement: RevealCorrectionMeasurement = {
        focused,
        wasVisible,
        visibleAfter,
        regionMoved: regionScrollAfter !== regionScrollBefore,
        documentMoved: documentScrollAfter !== documentScrollBefore,
        revealStarted,
      };
      this.returnCorrectionMeasurement.set(
        JSON.stringify({
          ...measurement,
          regionScrollBefore,
          regionScrollAfter,
          documentScrollBefore,
          documentScrollAfter,
        }),
      );
      this.result.set(describeRevealReturnResult(measurement));
    });
  }

  resolveProjectAvailability() {
    const directive = this.scroll();
    const status = directive?.restorationStatus();
    const attempt = this.missingProjectAttempt();
    if (attempt?.consumed) return;
    if (
      this.journey() !== 'missing' ||
      !directive ||
      !attempt ||
      attempt.consumed ||
      status?.state !== 'pending' ||
      status.destination !== attempt.destination ||
      status.destination !== 'projekt-99' ||
      status.revision !== attempt.revision ||
      this.projects.some((project) => `projekt-${project}` === status.destination)
    ) {
      this.result.set(
        'Project Highlights were not shown because the requested page is no longer active.',
      );
      return;
    }

    const highlights = this.document.getElementById('project-highlights');
    if (!highlights) {
      this.result.set('Project Highlights could not be brought into view.');
      return;
    }
    directive.reveal(highlights);
    if (!isElementInViewport(highlights, this.document.defaultView)) {
      this.result.set('Project Highlights could not be brought into view.');
      return;
    }

    this.captureHistoryState();
    this.missingProjectAttempt.set({ ...attempt, consumed: true });
    this.projectDataState.set('fallback shown once');
    this.result.set(
      'Project 99 was not found. Project Highlights are shown while the original address remains unchanged.',
    );
  }

  openInspector() {
    const status = this.scroll()?.restorationStatus();
    if (status?.state !== 'restored' || status.destination !== 'skills') {
      this.result.set('The Skills list is not ready to open yet. Please try again.');
      return;
    }

    const view = this.document.defaultView;
    if (!view) return;
    const currentHistoryState: unknown = view.history.state;
    const historyState =
      currentHistoryState &&
      typeof currentHistoryState === 'object' &&
      !Array.isArray(currentHistoryState)
        ? (currentHistoryState as Record<string, unknown>)
        : {};
    const historyEntryToken = `skills-${status.revision}-${++returnEntrySequence}`;
    view.history.replaceState({ ...historyState, [RETURN_ENTRY_MARKER]: historyEntryToken }, '');
    this.returnAttempt.set({
      destination: 'skills',
      revision: status.revision,
      historyEntryToken,
    });
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { inspector: 'skills' },
      queryParamsHandling: 'merge',
      preserveFragment: true,
    });
  }

  async supersedeReturnAttempt() {
    this.returnAttempt.set(null);
    await this.router.navigate([], {
      relativeTo: this.route,
      fragment: 'other',
      queryParamsHandling: 'preserve',
      replaceUrl: true,
    });
    await this.router.navigate([], {
      relativeTo: this.route,
      fragment: 'skills',
      queryParamsHandling: 'preserve',
      replaceUrl: true,
    });
    this.result.set('The Skills list opened again. Back returns to the more recent view.');
  }

  private captureHistoryState() {
    const state: unknown = this.document.defaultView?.history.state;
    this.historyStateBeforeCorrection.set(JSON.stringify(state) ?? 'null');
  }
}
