---
title: Local reading targets
description: Keep an editor field as the reading position while sharing its public article section.
---

## Goal

Let a reader work in an opened editor without making generated field IDs part of copied URLs. The field remains the live reading position; the article section remains the public destination.

## Complete example

This standalone component opens two local text fields on demand. The controls remain outside the scroll region, so scrolling a field does not move the controls or transfer focus.

<!-- recipe-check: local-anchors-example.ts -->

```ts
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  MagicScrollDirective,
  ScrollAnchorDirective,
  provideMagicScroll,
} from '@devzwo/ngx-magic-scroll';

@Component({
  selector: 'app-local-notes',
  imports: [MagicScrollDirective, ScrollAnchorDirective],
  providers: [provideMagicScroll({ preserveOnLayoutChange: true })],
  template: `
    <div class="controls" aria-label="Reading controls">
      <button type="button" (click)="toggleEditor()">
        {{ editorOpen() ? 'Close editor' : 'Open editor' }}
      </button>
      <button type="button" [disabled]="!editorOpen()" (click)="scrollToNote('note-one')">
        Scroll to first note
      </button>
      <button type="button" [disabled]="!editorOpen()" (click)="scrollToNote('note-two')">
        Scroll to second note
      </button>
      <button type="button" [disabled]="!canInsertText()" (click)="insertTextAboveCurrent()">
        Add text above the current field
      </button>
    </div>

    <dl aria-label="Reading and URL state">
      <div>
        <dt>Live position target</dt>
        <dd>
          <output>{{ liveAnchor() || 'None' }}</output>
        </dd>
      </div>
      <div>
        <dt>URL fragment</dt>
        <dd>
          <output>{{ routeFragment() || 'None' }}</output>
        </dd>
      </div>
    </dl>

    <div class="reader" magicScroll role="region" aria-label="Article reading region" tabindex="0">
      <section id="article" scrollAnchor aria-labelledby="article-heading">
        <h2 id="article-heading">Article</h2>
        <p>This public section is the stable destination for links to the article.</p>

        @if (editorOpen()) {
          <div class="editor">
            @if (liveAnchor() === 'note-one') {
              @for (paragraph of textAboveFirst(); track paragraph) {
                <p>{{ paragraph }}</p>
              }
            }
            <label for="note-one">First reading note</label>
            <textarea id="note-one" scrollAnchor scrollAnchorVisibility="local" rows="3"></textarea>

            @if (liveAnchor() === 'note-two') {
              @for (paragraph of textAboveSecond(); track paragraph) {
                <p>{{ paragraph }}</p>
              }
            }
            <label for="note-two">Second reading note</label>
            <textarea id="note-two" scrollAnchor scrollAnchorVisibility="local" rows="3"></textarea>
          </div>
        }
      </section>

      <section id="next-section" scrollAnchor aria-labelledby="next-heading">
        <h2 id="next-heading">Next section</h2>
        <p>This section has its own public fragment.</p>
      </section>
    </div>
  `,
  styles: `
    .controls,
    dl {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .reader {
      block-size: 60vh;
      min-block-size: 20rem;
      overflow-y: auto;
    }
    .reader > section {
      min-block-size: 20rem;
    }
    .editor {
      display: grid;
      gap: 0.75rem;
    }
    textarea {
      font: inherit;
      inline-size: 100%;
      resize: vertical;
    }
  `,
})
export class LocalNotesComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly scroll = viewChild(MagicScrollDirective);

  readonly editorOpen = signal(false);
  readonly textAboveFirst = signal<string[]>([]);
  readonly textAboveSecond = signal<string[]>([]);
  readonly routeFragment = toSignal(this.route.fragment, {
    initialValue: this.route.snapshot.fragment,
  });
  readonly liveAnchor = computed(() => this.scroll()?.liveAnchor() ?? null);
  readonly canInsertText = computed(
    () => this.liveAnchor() === 'note-one' || this.liveAnchor() === 'note-two',
  );

  toggleEditor(): void {
    this.editorOpen.update((open) => !open);
  }

  scrollToNote(id: 'note-one' | 'note-two'): void {
    this.scroll()?.scrollTo(id);
  }

  insertTextAboveCurrent(): void {
    if (this.liveAnchor() === 'note-one') {
      this.textAboveFirst.update((paragraphs) => [
        ...paragraphs,
        `Inserted text ${paragraphs.length + 1} above the first field.`,
      ]);
    } else if (this.liveAnchor() === 'note-two') {
      this.textAboveSecond.update((paragraphs) => [
        ...paragraphs,
        `Inserted text ${paragraphs.length + 1} above the second field.`,
      ]);
    }
  }
}
```

`scrollAnchorVisibility` defaults to `public`. A `local` field still participates in scroll-spy measurement, `scrollTo()` and layout preservation; it is not the same as excluding an ID. The field does not take focus unless `scrollTo(id, { focus: true })` is requested.

For a local target, the library walks its DOM ancestors in the owning region and selects the nearest eligible public anchor. Local and excluded ancestors are skipped. A sibling, nearby heading or anchor in an outer region is never a fallback. With no public ancestor, the URL is unchanged; an incoming fragment to that recognized local field ends without scrolling. If the field is not rendered, its ID cannot yet be identified as local and follows the ordinary bounded retry for unknown targets.

`reveal('note-one')` is a separate operation: it can reveal the rendered field without changing focus, the fragment or restoration status. Use it when the application—not the requested destination—chooses what to expose.

```mermaid
flowchart LR
  subgraph region["Owning magicScroll region"]
    subgraph article["Public article section"]
      Public["Public anchor: article"]
      subgraph editor["Nested local editor"]
        Field["Local field: note-one"]
      end
    end
  end
  Field --> Resolve["resolvePublicAnchor('note-one')"]
  Resolve -->|nearest eligible public ancestor| ID["article (without #)"]
  Resolve -->|none in this region| Null["null"]
```

## Build a share link for a local field

`resolvePublicAnchor()` returns only an ID; the application remains responsible for creating a `UrlTree` and deciding whether to show a link. Query after the conditional editor has rendered. A `null` result is not retried or replaced by a sibling or outer-region anchor.

<!-- recipe-check: resolve-public-anchor.ts -->

```ts
import { afterRenderEffect, Component, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  MagicScrollDirective,
  ScrollAnchorDirective,
  provideMagicScroll,
} from '@devzwo/ngx-magic-scroll';

@Component({
  selector: 'app-public-anchor-link',
  imports: [MagicScrollDirective, ScrollAnchorDirective, RouterLink],
  providers: [provideMagicScroll()],
  template: `
    <button type="button" (click)="toggleEditor()">
      {{ editorOpen() ? 'Close editor' : 'Open editor' }}
    </button>

    <div magicScroll role="region" aria-label="Article reading region">
      <section id="article" scrollAnchor aria-labelledby="article-heading">
        <h2 id="article-heading">Article</h2>
        @if (editorOpen()) {
          <label for="note-one">Reading note</label>
          <textarea id="note-one" scrollAnchor scrollAnchorVisibility="local" rows="3"></textarea>
        }
      </section>
    </div>

    @if (sectionUrl(); as url) {
      <a [routerLink]="url">Open the public article section</a>
    } @else {
      <p role="status">No public section link is available for this field.</p>
    }
  `,
})
export class PublicAnchorLinkComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly scroll = viewChild(MagicScrollDirective);

  readonly editorOpen = signal(true);
  readonly publicAnchorId = signal<string | null>(null);
  readonly routeQueryParams = toSignal(this.route.queryParams, {
    initialValue: this.route.snapshot.queryParams,
  });
  readonly sectionUrl = computed(() => {
    this.routeQueryParams();
    const fragment = this.publicAnchorId();
    return fragment
      ? this.router.createUrlTree([], {
          relativeTo: this.route,
          fragment,
          queryParamsHandling: 'preserve',
        })
      : null;
  });

  constructor() {
    afterRenderEffect(() => {
      const targetId = this.editorOpen() ? 'note-one' : null;
      this.publicAnchorId.set(
        targetId ? (this.scroll()?.resolvePublicAnchor(targetId) ?? null) : null,
      );
    });
  }

  toggleEditor(): void {
    this.editorOpen.update((open) => !open);
  }
}
```

This example uses the public `MagicScrollDirective` import, creates the URL relative to the current route, preserves existing query parameters, and renders an actual `RouterLink` only when an ID is available. If an application must create a link before the local field renders, it should choose a known public destination from its own data; otherwise, omit the link. See the [`resolvePublicAnchor()` API reference](../../api/classes/magicscrolldirective/#resolvepublicanchor), the [anchor concept](../../concepts/anchors/) and the [interactive local anchors demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/local-anchors).

The demo compares the live field position with the URL fragment and verifies layout preservation after content changes.
