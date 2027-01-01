---
title: Resume a reading position on Back and Forward
description: Restore an anchor-relative position for each browser history entry without changing the public link.
---

Use [`MagicScrollOptions.historyPosition`](../../api/interfaces/magicscrolloptions/#historyposition) to resume reading _within_ a section after visiting another route. Keep `historyPosition` off to return to just the public anchor. To retain a position through an application-controlled layout switch instead, use the [explicit capture and restore methods](../reading-position/).

### Opt in per logical region

Give the region a nonblank, stable `regionKey` that is unique among simultaneously active regions. The same logical region can reuse the key when recreated after navigation. If two active regions share it, their registration is ambiguous; neither can use it until the conflict is resolved. Configuration inherited from `provideMagicScroll()` is replaced as a whole, and a region can opt out with `historyPosition: false`.

The example uses an input for the complete project set of the current view. With NgRx, [derive the absence check from the store](../ngrx-signal-store/#confirm-a-saved-project-is-absent). Supply an empty array for a successful, complete empty result. Pass `undefined` until the result for this view is successful and complete, including on error or partial results. Bind `scrollSource` to the content the application considers usable for positioning. `isAnchorAbsent` is optional; omit it if the application cannot distinguish a late target from an absent one.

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

### Decide when the content is usable

Automatic Back and Forward restoration waits for both the declared `scrollSource` and a measurable public anchor. With no source binding, only the DOM needs to be ready. If a refresh begins while the anchor is rendering, the library checks again before the first movement and measures the current element, header and scrollport.

For a store with cached content, expose the policy through the existing `ScrollDataSource` getters. The following store method names are illustrative.

| Application policy                        | `data`                   | `isLoading`                          |
| ----------------------------------------- | ------------------------ | ------------------------------------ |
| The cache is sufficient during refresh    | `() => store.projects()` | `() => !store.hasUsableData()`       |
| Require a successful update for this view | `() => store.projects()` | `() => !store.hasFreshDataForView()` |

A source with `null` or `undefined` data also waits. An empty array is ready but cannot establish that an individual target is absent. On error, keep the source unready until retry succeeds or explicitly allow a usable cache. No timeout overrides the application's decision. A relevant gesture, another navigation or region teardown cancels the wait.

Before the first movement, MagicScroll measures a replacement element with the same ID again. Once movement starts, replacing or temporarily hiding the target stops alignment at the current position. This avoids a second jump to the fragment. Use `isAnchorAbsent` only when the application can confirm the target is gone.

Pressing the regional scrollbar takes control immediately, even before the Router handles Back or Forward. A call to `scrollTo()` takes control when it resolves an eligible target in this region. A missing target leaves the return pending. An already visible target can take control without moving. Both calls can return `false`.

A later refresh does not replay a completed history request. Ordinary position preservation follows its own settings. An explicit `restorePosition()` can still position a measurable target while the source is loading.

### Integrating with the Router

Existing applications can leave `historyPosition` disabled. To migrate a region, assign one automatic owner per physical scrollport, including when a responsive layout makes two regions share one container. Remove any application callback that replays the same position on Back or Forward. Keep application state, data loading and guard decisions in the application. An opted-out region still follows ordinary fragment handling, including on a reused component.

For example, a list and a preview can each resume independently on a wide screen. If a narrow layout moves both into the document, keep `historyPosition` enabled only on the list if that is where the reader should resume. Decide this when binding the destination options. Coordinate ordinary fragment scrolling separately.

MagicScroll checks the current scrollport before applying a saved position. If multiple opted-in regions share it, none of their saved positions may move it. If the port changes during alignment, the old operation stops. Neither cancellation starts a fragment retry. A later layout change alone does not replay a cancelled request.

After scrolling publishes a fragment, a new application navigation can carry a copy of `history.state`. The new entry gets its own reading position. Pass only the application fields you need and let MagicScroll manage its private metadata.

Setting `historyPosition: false` discards that region’s queued measurement for the current visit. Other enabled regions keep tracking. Disabling the last region stops automatic saves and repairs without erasing positions already stored. Angular can still replace the entry during rollback. Re-enable the option to record new progress on the same view.

If a guard rejects just the fragment update while tracking is enabled, the reader stays in place. When Angular removes the metadata and the original entry can be confirmed, MagicScroll repairs its own progress and continues tracking. A later scroll can then set the position for the next Back.

Angular controls the result of a rejected departure. MagicScroll keeps the current view in place, resumes eligible measurement after settlement and does not issue a compensating navigation. It can repair its own metadata while a region remains registered and the source can be identified. It never restores a saved copy of the entire application state.

| Router cancellation policy | Integration consequence                                                                                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `replace`                  | Angular can replace the current entry and drop custom state. A rejected browser traversal can leave the source view in a different history slot. That slot starts with its own progress.     |
| `computed`                 | Angular can traverse back to the source asynchronously. Avoid writing state into the temporary destination. Returning to the source continues the view without replaying the saved position. |

Keep important application data outside history state if it must survive Router replacement. When storage is unavailable or ownership cannot be confirmed, do not rely on an earlier displacement. A later eligible visit can record progress again.

Test with your actual routing strategy and supported browsers. Native history traversal can reposition a nested scrollport or clear focus independently of JavaScript. MagicScroll leaves `history.scrollRestoration` unchanged. Check browser effects separately before changing an application-wide policy.

### What to expect

- Only browser Back/Forward replays the saved displacement. New navigations (even to the same URL), reloads and shared links use the public fragment. The library does not change the history length, query, other application state, or global scroll-restoration settings when saving.
- Current geometry determines the restored position. A saved distance is not a text bookmark after arbitrary edits or reflow. Physical clamping is a successful restore and does not start another scroll.
- A missing or invalid saved position falls back once to the public fragment. A waiting snapshot also falls back when the app definitively reports the target absent. A cancelled snapshot does not fall back or move focus.
- `suspendPublication()` pauses URL updates, not reading-position measurement. Release it after the work it protects. This option does not restore a detail link's focus, filters, data or other application state.

### Try it

Open the [Document demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/document). Enable reading history, select **Read Budget assumptions**, and open its details. Use **Start another visit to the same document link**, then read **Delivery risks** and open its details. Browser Back and Forward resume different paragraphs on the two visits to the same link. The public link in a new tab opens the project heading. Repeat with history off or use **Try a missing project** to see the normal fragment fallback.

Select **Try a pending refresh**, read **Budget assumptions**, open its details and choose **Start refresh**. Go Back. The cached project is already measurable. MagicScroll waits for the application to release it. The browser may independently restore a native scroll position. **Apply updated data** inserts a notice above the project and releases the saved position. The budget paragraph should now align with the top of the viewport. This comparison disables data, layout and resize corrections.
