import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  MagicScrollDirective,
  ScrollAnchorDirective,
  provideMagicScroll,
} from '@devzwo/ngx-magic-scroll';

type LocalAnchorId = 'note-one' | 'note-two' | 'orphan-note';
type ShareLinkStatus = 'idle' | 'pending' | 'ready' | 'missing';

@Component({
  selector: 'app-local-anchors-example',
  imports: [MagicScrollDirective, ScrollAnchorDirective, RouterLink],
  providers: [
    provideMagicScroll({
      anchorPrefixes: ['section-'],
      preserveOnLayoutChange: true,
      debounceTime: 150,
      behavior: { restoration: 'instant', interaction: 'instant' },
    }),
  ],
  template: `
    <div class="local-anchors">
      <h1>Read locally, share publicly</h1>
      <p>
        Open the editor, scroll to a note, then add text above it. The field stays at the reading
        line while links continue to identify the public article section.
      </p>

      <section class="controls" aria-label="Local anchor controls">
        <button type="button" [attr.aria-pressed]="editorOpen()" (click)="toggleEditor()">
          {{ editorOpen() ? 'Close editor' : 'Open editor' }}
        </button>
        <button type="button" [disabled]="!editorOpen()" (click)="scrollToNote('note-one')">
          Scroll to first note
        </button>
        <button type="button" [disabled]="!editorOpen()" (click)="scrollToNote('note-two')">
          Scroll to second note
        </button>
        <button type="button" [disabled]="!editorOpen()" (click)="scrollToNote('orphan-note')">
          Scroll to unattached note
        </button>
        <button
          type="button"
          [disabled]="!canInsertAboveCurrentTarget()"
          (click)="insertTextAboveCurrentTarget()"
        >
          Add text above the current field
        </button>
        <button type="button" (click)="scrollToArticle('next-section')">
          Scroll to the next public section
        </button>
        <button type="button" (click)="resetDemo()">Reset demo</button>
        @if (editorOpen()) {
          <div class="share-preview">
            <label for="share-target">Choose a field for its section link</label>
            <select
              id="share-target"
              [value]="selectedShareTarget() ?? ''"
              (change)="selectShareTarget($event)"
            >
              <option value="">Select a field</option>
              <option value="note-one">First note</option>
              <option value="note-two">Second note</option>
              <option value="orphan-note">Unattached note (no public section)</option>
            </select>
            @if (selectedShareTarget()) {
              @if (shareLinkStatus() === 'pending') {
                <p role="status">Checking this field’s public section…</p>
              } @else if (shareLinkStatus() === 'ready') {
                <p>Use the link context menu to copy it, or open it normally.</p>
                <a
                  #shareableLink
                  [routerLink]="[]"
                  [fragment]="shareableAnchor() ?? undefined"
                  queryParamsHandling="preserve"
                >
                  Copy section link
                </a>
                @if (shareableHref()) {
                  <output aria-label="Shareable section link URL">{{ shareableHref() }}</output>
                }
              } @else if (shareLinkStatus() === 'missing') {
                <p role="status">No shareable section link is available for this field.</p>
              }
            } @else {
              <p>Selecting a field does not scroll it; use the separate scroll buttons above.</p>
            }
          </div>
        }
      </section>

      <dl class="state" aria-label="Current reading and URL state">
        <div>
          <dt>Live position target</dt>
          <dd>
            <output aria-label="Live position target">{{ liveAnchor() || 'None' }}</output>
          </dd>
        </div>
        <div>
          <dt>URL fragment</dt>
          <dd>
            <output aria-label="URL fragment">{{ routeFragment() || 'None' }}</output>
          </dd>
        </div>
      </dl>

      <p class="instructions" role="status" aria-live="polite">{{ instruction() }}</p>

      <div
        class="reader"
        magicScroll
        role="region"
        aria-label="Article reading region"
        tabindex="0"
      >
        <section id="article" scrollAnchor aria-labelledby="article-heading">
          <h2 id="article-heading">Article: reading notes</h2>
          <p>
            This public section is the stable destination for shared links. The editor fields below
            are useful reading positions, but they are not published as URL fragments.
          </p>

          @if (editorOpen()) {
            <div class="editor">
              <h3>Private reading notes</h3>
              @if (liveAnchor() === 'note-one') {
                @for (paragraph of insertedBeforeFirst(); track paragraph) {
                  <p class="inserted-content">{{ paragraph }}</p>
                }
              }
              <label for="note-one">First note</label>
              <textarea
                id="note-one"
                scrollAnchor
                scrollAnchorVisibility="local"
                rows="3"
              ></textarea>

              @if (liveAnchor() === 'note-two') {
                @for (paragraph of insertedBeforeSecond(); track paragraph) {
                  <p class="inserted-content">{{ paragraph }}</p>
                }
              }
              <label for="note-two">Second note</label>
              <textarea
                id="note-two"
                scrollAnchor
                scrollAnchorVisibility="local"
                rows="3"
              ></textarea>
            </div>
          }
        </section>

        @if (editorOpen()) {
          <section class="orphaned-note" aria-labelledby="orphan-note-heading">
            <h2 id="orphan-note-heading">A local note outside public sections</h2>
            <label for="orphan-note">Unattached note</label>
            <textarea
              id="orphan-note"
              scrollAnchor
              scrollAnchorVisibility="local"
              rows="3"
            ></textarea>
          </section>
        }

        <section id="next-section" scrollAnchor aria-labelledby="next-section-heading">
          <h2 id="next-section-heading">Another public section</h2>
          <p>
            Public sections remain independently addressable. Local notes never become a substitute
            for a sibling section or for a region outside this article.
          </p>
        </section>
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
      color: #17243b;
      font:
        1rem/1.55 system-ui,
        sans-serif;
    }

    .local-anchors {
      display: grid;
      gap: 1rem;
      margin-inline: auto;
      max-inline-size: 72rem;
      padding: 1rem;
    }

    h1,
    h2,
    h3,
    p {
      margin-block: 0 0.75rem;
    }

    .controls,
    .state,
    .share-preview {
      align-items: center;
      background: #f3f7fa;
      border: 1px solid #53677a;
      border-radius: 0.5rem;
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin: 0;
      padding: 0.75rem;
    }

    button,
    a,
    select {
      border-radius: 0.25rem;
      font: inherit;
      min-block-size: 2.75rem;
      padding: 0.5rem 0.75rem;
    }

    button {
      background: #174b68;
      border: 2px solid #174b68;
      color: #fff;
      cursor: pointer;
    }

    button:disabled {
      background: #e2e8ee;
      border-color: #53677a;
      color: #33465b;
      cursor: not-allowed;
    }

    a {
      align-content: center;
      color: #064e8b;
      font-weight: 650;
    }

    button:focus-visible,
    a:focus-visible,
    select:focus-visible,
    textarea:focus-visible,
    .reader:focus-visible {
      outline: 3px solid #005fcc;
      outline-offset: 3px;
    }

    .state > div {
      min-inline-size: 12rem;
    }

    .share-preview {
      align-items: flex-start;
      flex-direction: column;
      min-inline-size: min(100%, 24rem);
    }

    dt {
      font-size: 0.875rem;
      font-weight: 700;
    }

    dd {
      margin: 0;
    }

    output {
      background: #e3f1f8;
      border: 1px solid #526b7a;
      border-radius: 0.25rem;
      color: #123b50;
      display: inline-block;
      font-weight: 700;
      min-inline-size: 7rem;
      padding: 0.25rem 0.5rem;
    }

    .instructions {
      min-block-size: 1.55em;
    }

    .reader {
      block-size: min(58vh, 38rem);
      border: 2px solid #53677a;
      border-radius: 0.5rem;
      min-block-size: 20rem;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 1rem;
      scroll-behavior: auto;
    }

    .reader > section {
      min-block-size: 18rem;
      padding-block: 0.5rem 2rem;
    }

    .editor {
      display: grid;
      gap: 0.5rem;
      margin-block: 1.5rem;
      max-inline-size: 42rem;
    }

    textarea {
      background: #fff;
      border: 2px solid #40566d;
      border-radius: 0.25rem;
      color: #17243b;
      font: inherit;
      inline-size: 100%;
      padding: 0.75rem;
      resize: vertical;
    }

    .orphaned-note {
      display: grid;
      gap: 0.5rem;
      margin-block: 1.5rem;
      max-inline-size: 42rem;
    }

    .inserted-content {
      background: #fff5d6;
      border-inline-start: 4px solid #8a4b08;
      margin: 0;
      padding: 0.75rem;
    }

    @media (max-width: 40rem) {
      .reader {
        block-size: 55vh;
      }
    }
  `,
})
export class LocalAnchorsExample {
  private readonly route = inject(ActivatedRoute);
  private readonly scroll = viewChild(MagicScrollDirective);
  private readonly shareableLink = viewChild<ElementRef<HTMLAnchorElement>>('shareableLink');

  readonly editorOpen = signal(false);
  readonly selectedShareTarget = signal<LocalAnchorId | null>(null);
  readonly shareableAnchor = signal<string | null>(null);
  readonly shareableHref = signal<string | null>(null);
  readonly shareLinkStatus = signal<ShareLinkStatus>('idle');
  readonly insertedBeforeFirst = signal<string[]>([]);
  readonly insertedBeforeSecond = signal<string[]>([]);
  readonly instruction = signal(
    'Open the editor, scroll to a note, and add text above the current field.',
  );
  readonly routeFragment = toSignal(this.route.fragment, {
    initialValue: this.route.snapshot.fragment,
  });
  readonly routeQueryParams = toSignal(this.route.queryParams, {
    initialValue: this.route.snapshot.queryParams,
  });
  readonly liveAnchor = computed(() => this.scroll()?.liveAnchor() ?? null);
  readonly canInsertAboveCurrentTarget = computed(
    () => this.liveAnchor() === 'note-one' || this.liveAnchor() === 'note-two',
  );

  constructor() {
    afterRenderEffect(() => {
      const target = this.selectedShareTarget();
      if (!this.editorOpen() || !target) {
        this.shareableAnchor.set(null);
        this.shareLinkStatus.set('idle');
        return;
      }

      const anchor = this.scroll()?.resolvePublicAnchor(target) ?? null;
      this.shareableAnchor.set(anchor);
      this.shareLinkStatus.set(anchor ? 'ready' : 'missing');
    });

    afterRenderEffect(() => {
      this.routeQueryParams();
      this.shareableHref.set(this.shareableLink()?.nativeElement.getAttribute('href') ?? null);
    });
  }

  toggleEditor(): void {
    const open = !this.editorOpen();
    this.editorOpen.set(open);
    if (!open) this.clearSharePreview();
    this.instruction.set(
      open
        ? 'The editor is open. Choose a note to make it the live reading position.'
        : 'The editor is closed. Public section links remain available.',
    );
  }

  selectShareTarget(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const target =
      value === 'note-one' || value === 'note-two' || value === 'orphan-note' ? value : null;
    this.selectedShareTarget.set(target);
    this.shareableAnchor.set(null);
    this.shareableHref.set(null);
    this.shareLinkStatus.set(target ? 'pending' : 'idle');
  }

  scrollToNote(id: LocalAnchorId): void {
    const moved = this.scroll()?.scrollTo(id) ?? false;
    this.instruction.set(
      moved
        ? `The live target is ${id}; focus stays on this button and the URL uses its public section.`
        : `The ${id} field is not available. Open the editor first.`,
    );
  }

  scrollToArticle(id: 'next-section'): void {
    this.scroll()?.scrollTo(id, { ignoreWhenInView: 'none' });
    this.instruction.set('The next public section is now the reading destination.');
  }

  resetDemo(): void {
    this.editorOpen.set(false);
    this.clearSharePreview();
    this.insertedBeforeFirst.set([]);
    this.insertedBeforeSecond.set([]);
    this.instruction.set('The demo is reset. Open the editor to choose a local field.');
  }

  private clearSharePreview(): void {
    this.selectedShareTarget.set(null);
    this.shareableAnchor.set(null);
    this.shareableHref.set(null);
    this.shareLinkStatus.set('idle');
  }

  insertTextAboveCurrentTarget(): void {
    const target = this.liveAnchor();
    if (target === 'note-one') {
      this.insertedBeforeFirst.update((paragraphs) => [
        ...paragraphs,
        `Inserted text ${paragraphs.length + 1} above this field changes its layout without changing its identity.`,
      ]);
      this.instruction.set(
        'Text was inserted above the first note; its reading offset is preserved.',
      );
    } else if (target === 'note-two') {
      this.insertedBeforeSecond.update((paragraphs) => [
        ...paragraphs,
        `Inserted text ${paragraphs.length + 1} above this field changes its layout without changing its identity.`,
      ]);
      this.instruction.set(
        'Text was inserted above the second note; its reading offset is preserved.',
      );
    }
  }
}
