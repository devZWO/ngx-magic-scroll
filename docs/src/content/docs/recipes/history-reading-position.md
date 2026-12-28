---
title: Resume a reading position on Back and Forward
description: Restore an anchor-relative position for each browser history entry without changing the public link.
---

Use [`MagicScrollOptions.historyPosition`](../../api/interfaces/magicscrolloptions/#historyposition) to resume reading _within_ a section after visiting another route. Keep `historyPosition` off to return to just the public anchor. To retain a position through an application-controlled layout switch instead, use the [explicit capture and restore methods](../reading-position/).

### Opt in per logical region

Give the region a nonblank, stable `regionKey` that is unique among simultaneously active regions. The same logical region can reuse the key when recreated after navigation. If two active regions share it, their registration is ambiguous; neither can use it until the conflict is resolved. Configuration inherited from `provideMagicScroll()` is replaced as a whole, and a region can opt out with `historyPosition: false`.

The example uses an input for the complete project set of the current view. In a zwoPRO-style integration, [derive the absence check from the portfolio Signal Store](../ngrx-signal-store/#confirm-a-saved-project-is-absent). Supply an empty array for a successful, complete empty result; pass `undefined` until the result for this view is successful and complete, including on error or partial results. Bind the independent `scrollSource` as usual for rendering and fragment readiness. `isAnchorAbsent` is optional; omit it if the application cannot distinguish a late target from an absent one.

<!-- recipe-check: history-reading-position.ts -->

```ts
import { Component, DestroyRef, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  MagicScrollDirective,
  type MagicScrollOptions,
  ScrollAnchorDirective,
} from '@devzwo/ngx-magic-scroll';

interface Project {
  readonly id: string;
  readonly title: string;
  readonly notes: string;
}

@Component({
  selector: 'app-project-document',
  imports: [MagicScrollDirective, ScrollAnchorDirective, RouterLink],
  template: `
    <article magicScroll #reader="magicScroll" [scrollOptions]="options" [scrollSource]="projects">
      @for (project of projects(); track project.id) {
        <section [scrollAnchor]="'project-' + project.id">
          <h2>{{ project.title }}</h2>
          <p>{{ project.notes }}</p>
          <a [routerLink]="['/projects', project.id]">Details for {{ project.title }}</a>
        </section>
      }
      <button type="button" (click)="pauseLinkUpdates(reader)">Pause link updates</button>
      <button type="button" (click)="resumeLinkUpdates()">Resume link updates</button>
    </article>
  `,
})
export class ProjectDocument {
  readonly projects = input<readonly Project[] | undefined>();
  readonly completeProjects = input<readonly Project[] | undefined>();
  readonly options: MagicScrollOptions = {
    anchorSelection: 'explicit',
    historyPosition: {
      regionKey: 'portfolio-document',
      isAnchorAbsent: (anchor) => {
        const complete = this.completeProjects();
        return (
          anchor.startsWith('project-') &&
          complete !== undefined &&
          !complete.some((project) => 'project-' + project.id === anchor)
        );
      },
    },
  };

  private resume?: () => void;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.resumeLinkUpdates());
  }

  pauseLinkUpdates(reader: MagicScrollDirective): void {
    this.resume ??= reader.suspendPublication();
  }

  resumeLinkUpdates(): void {
    this.resume?.();
    this.resume = undefined;
  }
}
```

### What to expect

- Only browser Back/Forward replays the saved displacement. New navigations (even to the same URL), reloads and shared links use the public fragment. The library does not change the history length, query, other application state, or global scroll-restoration settings when saving.
- Current geometry determines the restored position. A saved distance is not a text bookmark after arbitrary edits or reflow. Physical clamping is a successful restore and does not start another scroll.
- Missing or invalid data falls back once to the public fragment. A waiting snapshot also falls back when the app definitively reports the target absent. A cancelled snapshot does not fall back or move focus.
- `suspendPublication()` pauses URL updates, not reading-position measurement. Release it after the work it protects. This option does not restore a detail link's focus, filters, data or other application state.

### Try it

Open the [Document demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/document). Enable reading history, select **Read Budget assumptions**, and open its details. Use **Start another visit to the same document link**, then read **Delivery risks** and open its details. Browser Back and Forward resume different paragraphs on the two visits to the same link. The public link in a new tab opens the project heading. Repeat with history off or use **Try a missing project** to see the normal fragment fallback.
