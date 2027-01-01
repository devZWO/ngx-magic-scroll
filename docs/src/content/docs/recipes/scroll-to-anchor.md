---
title: Anchor navigation
description: Scroll to sections, choose anchors and highlight your navigation.
---

## Goal

Build a small section navigation that scrolls on click and highlights the current section as the user scrolls.

## Solution

Start with an Angular application that provides Router, as described in [Getting started](../../getting-started/). This complete component uses static content:

<!-- recipe-check: scroll-to-anchor-0.ts -->

```ts
import { Component } from '@angular/core';
import {
  MagicScrollDirective,
  ScrollAnchorDirective,
  provideMagicScroll,
} from '@devzwo/ngx-magic-scroll';

@Component({
  selector: 'app-project-sections',
  imports: [MagicScrollDirective, ScrollAnchorDirective],
  providers: [provideMagicScroll({ anchorPrefixes: ['project-'] })],
  template: `
    <nav aria-label="Project sections">
      @for (id of sections; track id) {
        <button
          [attr.aria-current]="scroll.activeAnchor() === id ? 'location' : null"
          (click)="scroll.scrollTo(id)"
        >
          {{ id }}
        </button>
      }
    </nav>

    <div magicScroll #scroll="magicScroll">
      <section id="overview" scrollAnchor>
        <h2>Overview</h2>
      </section>
      <section id="project-planning">
        <h2>Planning</h2>
        <h3 id="planning-notes">Notes</h3>
      </section>
      <section [scrollAnchor]="'project-delivery'">
        <h2>Delivery</h2>
      </section>
    </div>
  `,
  styles: `
    section {
      min-height: 70vh;
    }
    button[aria-current='location'] {
      font-weight: bold;
    }
  `,
})
export class ProjectSectionsComponent {
  readonly sections = ['overview', 'project-planning', 'project-delivery'];
}
```

`anchorPrefixes` includes the project sections and excludes unrelated IDs such as `planning-notes`. The explicit `scrollAnchor` includes `overview` despite its different prefix; the bound form also assigns the element's ID. Without a prefix, all descendant IDs participate and the markers are optional.

`scrollTo()` scrolls smoothly by default and synchronizes the fragment. `activeAnchor()` exposes that fragment; scroll-spy updates use a 500 ms debounce by default. IDs must be unique in the document and remain stable across renders.

### Classify fragment publication

A closed section can have the same public fragment whether the user scrolls past it or follows a link. In the [Navigation demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/navigation), the status describes the most recent navigation start. The counter tracks only completed visits through the example link.

Use `isMagicScrollPublication` at `NavigationStart` to identify a library publication attempt. Give the app link its own object through Angular’s [RouterLink info input](https://angular.dev/api/router/RouterLink#info). At `NavigationEnd`, match the successful navigation ID, the object identity and the final fragment. This example assumes the component stays mounted on the same route with a public `chapter` anchor.

<!-- recipe-check: magic-scroll-publication.ts -->

```ts
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router, RouterLink } from '@angular/router';
import { isMagicScrollPublication } from '@devzwo/ngx-magic-scroll';

@Component({
  selector: 'app-fragment-publication-status',
  imports: [RouterLink],
  template: `
    <a
      [routerLink]="[]"
      [fragment]="chapterLink.fragment"
      [info]="chapterLink"
      queryParamsHandling="preserve"
      >Visit the chapter</a
    >
    <p role="status">
      @if (classification() === null) {
        No navigation observed yet.
      } @else if (classification()) {
        Magic Scroll started a publication.
      } @else {
        Another navigation started.
      }
    </p>
    <p>Completed chapter visits through this link: {{ visits() }}</p>
  `,
})
export class FragmentPublicationStatusComponent {
  private readonly router = inject(Router);
  readonly chapterLink = { fragment: 'chapter' } as const;
  readonly classification = signal<boolean | null>(null);
  readonly visits = signal(0);

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.classification.set(isMagicScrollPublication(this.router.currentNavigation()));
      } else if (event instanceof NavigationEnd) {
        const completed = this.router.lastSuccessfulNavigation();
        if (
          completed?.id === event.id &&
          completed.extras.info === this.chapterLink &&
          completed.finalUrl?.fragment === this.chapterLink.fragment
        ) {
          this.visits.update((count) => count + 1);
        }
      }
    });
  }
}
```

Try the link twice, then change a query parameter while preserving the fragment. With Angular’s default same-URL handling, the second click can emit `NavigationSkipped` without `NavigationStart`. The query change has no link object, so the count stays at one. A separate click flag could accidentally attribute that later navigation to the skipped click.

Keep the object local to this link. A redirect can inherit transient `info`, so check the final destination. If several routes share a fragment, also verify the route and any application context that identifies the destination. A cancelled or failed attempt cannot increment the counter on its own.

The API is unreleased in this change. Check that the installed package declarations export `isMagicScrollPublication` before using it. Older installations should react only to explicit application actions; do not infer publication origin from the URL or reproduce private marker fields.

### Reveal an application-selected fallback

Available since `1.5.0`.

Keep `scrollTo()` for user-requested anchor navigation. If application data shows that the requested
project is missing, `reveal()` can expose the already rendered Project Highlights section without
changing the requested URL. The consumer captures the pending destination/revision, waits for its
render, and checks them again immediately before the one-time correction:

Try the [Reveal demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/reveal) to run this fallback
and compare it with returning to visible and header-hidden controls.

```mermaid
flowchart LR
  Request[Request #projekt-99] --> Restore[Restore requested location]
  Restore --> Lookup[Finish project lookup]
  Lookup -->|project unavailable| Reveal[Show Project Highlights]
  Reveal --> Keep[Keep requested address and restoration state]
  Restore -->|return from Inspector| Focus[Focus original button]
  Focus --> Visible{Already visible?}
  Visible -->|yes| Still[Keep the list still]
  Visible -->|no| Local[Reveal it below the header]
```

<!-- recipe-check: scroll-to-anchor-reveal.ts -->

```ts
import { Component, ElementRef, effect, signal, viewChild } from '@angular/core';
import { MagicScrollDirective, provideMagicScroll } from '@devzwo/ngx-magic-scroll';

interface Project {
  readonly id: string;
}

interface RestorationAttempt {
  readonly destination: string;
  readonly revision: number;
}

@Component({
  selector: 'app-project-fallback',
  imports: [MagicScrollDirective],
  providers: [provideMagicScroll({ anchorPrefixes: ['project-'] })],
  template: `
    <button type="button" (click)="onProjectsLoaded([{ id: '1' }, { id: '2' }])">
      Resolve project availability
    </button>
    <p role="status">{{ result() }}</p>
    <div magicScroll #scroll="magicScroll">
      <section id="project-highlights" #projectHighlights>
        <h2>Project Highlights</h2>
      </section>
      @for (project of projects(); track project.id) {
        <section [id]="'project-' + project.id">
          <h2>Project {{ project.id }}</h2>
        </section>
      }
    </div>
  `,
})
export class ProjectFallbackComponent {
  readonly projects = signal<readonly Project[]>([]);
  readonly result = signal('Waiting for project availability.');
  readonly scroll = viewChild.required(MagicScrollDirective);
  private readonly projectHighlights =
    viewChild.required<ElementRef<HTMLElement>>('projectHighlights');
  private readonly attempt = signal<RestorationAttempt | null>(null);

  constructor() {
    effect(() => {
      const status = this.scroll().restorationStatus();
      if (this.attempt() || status.state !== 'pending' || status.destination !== 'project-404') {
        return;
      }
      this.attempt.set({ destination: status.destination, revision: status.revision });
    });
  }

  onProjectsLoaded(projects: readonly Project[]) {
    this.projects.set(projects);
    const attempt = this.attempt();
    const scroll = this.scroll();
    const status = scroll.restorationStatus();
    const target = this.projectHighlights().nativeElement;
    if (
      !attempt ||
      !target.isConnected ||
      status.state !== 'pending' ||
      status.destination !== attempt.destination ||
      status.revision !== attempt.revision ||
      projects.some((project) => `project-${project.id}` === attempt.destination)
    ) {
      return;
    }

    this.result.set('Project 404 is missing; showing highlights.');
    scroll.reveal(target);
  }
}
```

`reveal()` returns `true` only when the scroll position changes. A visible target, a scroll limit, or
an invalid/missing target returns `false`; it never focuses the target or marks either the fallback
or missing project as restored. If returning to an inspector instead, keep the history-entry identity
in the application, validate the matching `restored` revision, focus the ID-less trigger with
`focus({ preventScroll: true })`, then call `reveal(trigger)`.

### Override one interaction

For a particular button, pass per-call options:

```html
<button
  (click)="scroll.scrollTo('project-delivery', {
    behavior: 'instant',
    ignoreWhenInView: 'full'
  })"
>
  Show delivery if it is not fully visible
</button>
```

`scrollTo()` returns `false` when the target is unavailable, outside this region, excluded by anchor selection or skipped by the visibility rule. Each anchor belongs to its closest `magicScroll` region, so a parent cannot scroll to a nested region's anchors.

### Accessible focus transfer

When navigating via keyboard shortcuts, skip links, or error notifications, transferring DOM focus to the target element is critical for accessibility. Pass `{ focus: true }` to `scrollTo()` to transfer keyboard focus without secondary layout shifts:

```html
<button
  (click)="scroll.scrollTo('project-delivery', {
    behavior: 'smooth',
    focus: true
  })"
>
  Jump to delivery and shift focus
</button>
```

- **Safe Focus**: Invocations use `focus({ preventScroll: true })` so browser-native focus scrolling does not conflict with calculated header offsets.
- **Temporary Tabindex Management**: Naturally focusable elements (links, buttons, inputs) and elements with existing `tabindex` receive focus directly. Non-focusable container elements (e.g. `<section>`, `<div>`) receive a temporary `tabindex="-1"`, which is removed if focus fails, on `blur`, or when the directive is destroyed. Consumer changes to `tabindex` are preserved.
- **Smooth Scroll Coordination & Cancellation**: For effective smooth scrolling (including `behavior: 'auto'` when CSS `scroll-behavior` is smooth), focus is applied upon scroll completion (`scrollend`). No-movement requests focus immediately. A newer navigation, user scroll, Tab key, focus change, or pointer handoff cancels stale pending focus.
- **Target validation**: The target must still be connected and eligible in this region when focus is applied. Pending focus is canceled if scrolling does not complete within five seconds.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Trigger
    participant Directive as MagicScrollDirective
    participant Service as ScrollService
    participant Target as Anchor Element

    User->>Directive: scrollTo('section-id', { focus: true, behavior: 'smooth' })
    Directive->>Service: scroll('section-id', options)
    alt Target resolved, but scroll is skipped or has no movement
        Directive->>Directive: applyFocus(target)
    else Target missing or excluded
        Directive->>Directive: no focus transfer
    else Scrolling Initiated
        Service-->>Directive: returns true
        alt Effective behavior is smooth
            Directive->>Directive: scheduleFocus(target)
            Note over Directive: Cancelled on newer navigation or user handoff
            Directive->>Directive: on scrollend -> applyFocus(target)
        else Instant behavior
            Directive->>Directive: applyFocus(target)
        end
    end

    opt Non-focusable Target (no tabindex)
        Directive->>Target: setAttribute('tabindex', '-1')
        Directive->>Target: addEventListener('blur', removeTabindex, { once: true })
    end
    Directive->>Target: target.focus({ preventScroll: true })
    Directive-->>User: returns boolean
```

## Scope and related recipes

The target must already be rendered; this recipe does not load data or missing sections.

- [Return to a list](../return-to-list/) adds navigation between routed pages.
- [Angular rxResource](../rx-resource/) waits for asynchronously rendered anchors.
- [Sticky master–detail](../sticky-master-detail/) adds header offsets and sticky navigation.
- [Angular Material Drawer](../material-drawer/) moves scrolling into a nested container.
