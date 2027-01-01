---
title: AI Agent Integration Guide
description: Concise reference and integration rules for AI coding assistants using @devzwo/ngx-magic-scroll.
---

This guide provides compact, high-density reference instructions for AI agents and automated code generators integrating or upgrading `@devzwo/ngx-magic-scroll`.

## Package Metadata & Prerequisites

- **Package**: `@devzwo/ngx-magic-scroll`
- **Framework Support**: Angular `^22.2.0`, RxJS `^7.8.0`
- **Versioned APIs**: `MagicScrollDirective.reveal()` is available from `1.5.0`; local anchors, `ScrollAnchorVisibility`, and `MagicScrollDirective.liveAnchor()` are available from `1.6.0`. Verify the installed package version before using them.
- **Unreleased API**: `isMagicScrollPublication()` is unreleased in this change. Use it only when the installed package declarations export it; older versions should handle explicit application actions only, never infer origin from a URL or reproduce private markers.
- **Release mapping pending**: `MagicScrollDirective.resolvePublicAnchor(id)` has no minimum version assigned until its release is published. Check the installed declarations; if the method is absent, use an application-known public destination or omit the share link.
- **Prerequisites**: Angular Router enabled (`provideRouter(...)` in `app.config.ts`) for fragment synchronization and history restoration.
- **Conventions**: Angular standalone components (do not set `standalone: true` in `@Component`), signal inputs/outputs, and native control flow (`@if`, `@for`).

## Minimal Integration Example

<!-- recipe-check: ai-usage-minimal.ts -->

```ts
import { Component } from '@angular/core';
import {
  MagicScrollDirective,
  ScrollAnchorDirective,
  provideMagicScroll,
} from '@devzwo/ngx-magic-scroll';

@Component({
  selector: 'app-agent-doc-sample',
  imports: [MagicScrollDirective, ScrollAnchorDirective],
  providers: [provideMagicScroll()],
  template: `
    <nav aria-label="Page Sections">
      <button (click)="scroll.scrollTo('intro')">Intro</button>
      <button (click)="scroll.scrollTo('details', { focus: true })">Details</button>
    </nav>

    <main magicScroll #scroll="magicScroll">
      <section id="intro">
        <h2>Introduction</h2>
      </section>
      <section id="details" scrollAnchor>
        <h2>Details</h2>
      </section>
    </main>
  `,
})
export class AgentDocSampleComponent {}
```

## Recipe Decision Guide

Select the appropriate recipe and configuration based on application requirements:

| Requirement / Scenario                   | Recommended Recipe                                                                                                 | Key Configuration / API                                                                                    |
| :--------------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| **Static Navigation & Spy**              | [Anchor Navigation](../../recipes/scroll-to-anchor/)                                                               | `[magicScroll]`, `#scroll="magicScroll"`, `scroll.activeAnchor()`, `scroll.scrollTo(id, { focus: true })`  |
| **Async Data (Angular Resource)**        | [rxResource Integration](../../recipes/rx-resource/)                                                               | `[scrollSource]="resource"`, `[scrollAnchor]="item.id"`                                                    |
| **Async Data (Signal State)**            | [NgRx Signal Store](../../recipes/ngrx-signal-store/) / [TanStack Query](../../recipes/tanstack-query/)            | `[scrollSource]="store.items"` or `[scrollSource]="query.data"`                                            |
| **Appended / Paginated Lists**           | [Paginated Lists](../../recipes/paginated-lists/)                                                                  | `[scrollSource]="items()"`, automatic top-anchor retention during append                                   |
| **Cross-Route Return**                   | [Return to List](../../recipes/return-to-list/)                                                                    | Browser history popstate auto-restoration                                                                  |
| **Back/Forward Inside a Section**        | [History Reading Position](../../recipes/history-reading-position/)                                                | `historyPosition: { regionKey: 'project-document' }`                                                       |
| **Sticky Header / Layout Offset**        | [Sticky Master-Detail](../../recipes/sticky-master-detail/)                                                        | `[scrollOptions]="{ headerSelector: '.sticky-header' }"` or `headerOffset` for a fixed offset              |
| **Drawer / Nested Container**            | [Material Drawer](../../recipes/material-drawer/)                                                                  | `[magicScroll]` directly on the scrolling overflow container                                               |
| **Dynamic Reflow / Accordion**           | [Position Preservation](../../concepts/position-preservation/)                                                     | `provideMagicScroll({ preserveOnLayoutChange: true })`                                                     |
| **Continuous Document / Passive Sort**   | [Responsive Grid](../../recipes/responsive-grid/)                                                                  | Region options: `restoreOnDataChange: false`, `preserveOnLayoutChange: false`; do not call a scroll method |
| **Independent List / Sort Reset**        | [Responsive Grid](../../recipes/responsive-grid/)                                                                  | Since `1.3.0`: `scroll.resetToStartAfter(update)` only from the user action that requests the reset        |
| **Fallback / Return without Navigation** | [Reveal an application-selected fallback](../../recipes/scroll-to-anchor/#reveal-an-application-selected-fallback) | Since `1.5.0`: `scroll.reveal(target)` for rendered content; preserves URL, focus, and restoration         |
| **Local Reading Targets**                | [Local Anchors](../../recipes/local-anchors/)                                                                      | Since `1.6.0`: `scrollAnchorVisibility="local"`; use `liveAnchor()` for the measured target                |
| **Fragment Publication Origin**          | [Classify fragment publication](../../recipes/scroll-to-anchor/#classify-fragment-publication)                     | Unreleased: observe `NavigationStart` with `isMagicScrollPublication()`                                    |
| **Data-Ready, Unrendered Target**        | [Wait for a rendered anchor](../../recipes/wait-for-anchor/)                                                       | `scroll.waitForAnchor(id, { signal })` reports readiness without navigating or scrolling                   |
| **Explicit Layout Switch**               | [Restore Reading Position](../../recipes/reading-position/)                                                        | `scroll.capturePosition()` before changing layout, then `scroll.restorePosition(snapshot, { signal })`     |

## Core Integration Rules & Common Pitfalls

### Classify Router publication origin

Use the public predicate only when the installed package declarations expose it. Sample it at `NavigationStart` using the current navigation; do not infer origin from the URL or read private extras. This complete, checked observer has no application behavior for `false`:

<!-- recipe-check: magic-scroll-publication-ai.ts -->

```ts
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { isMagicScrollPublication } from '@devzwo/ngx-magic-scroll';

@Component({
  selector: 'app-publication-origin',
  template: `
    <p role="status" aria-live="polite" aria-atomic="true">
      @if (isPublication() === null) {
        No navigation has started in this view.
      } @else if (isPublication()) {
        Magic Scroll started a fragment publication.
      } @else {
        Another navigation started.
      }
    </p>
  `,
})
export class PublicationOriginComponent {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly isPublication = signal<boolean | null>(null);

  constructor() {
    this.router.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.isPublication.set(isMagicScrollPublication(this.router.currentNavigation()));
      }
    });
  }
}
```

- `true` identifies an attempt at start, including one later rejected by a guard; it does not identify scroll-spy versus `scrollTo()` or guarantee success.
- `false` is not an instruction to open, scroll, focus, or start another navigation. For an app link, bind a stable link-specific object to `RouterLink`’s `[info]` input. At `NavigationEnd`, match `router.lastSuccessfulNavigation()` by ID, object identity and final destination. A redirect can inherit `info`.
- A repeated link can emit `NavigationSkipped` without a start. Avoid keeping a click flag that a later query change with the same fragment could consume. See the [checked app-link example](../../recipes/scroll-to-anchor/#classify-fragment-publication).
- The predicate requires an imperative replacement and matching internal markers in both `extras.info` and `extras.state`. State is copyable and redirects can forward transient info. Never copy or imitate those private fields.
- Older installations without the declaration can safely handle only explicit application actions; do not use URL equality as a substitute.

### 1. `scrollSource` Reactivity

- **Rule**: Pass a signal or resource reference to `[scrollSource]` so the library can react to updates. For `ResourceRef` or `rxResource`, pass `[scrollSource]="resource"` to let the library observe readiness as well as the value.
- **Readiness**: `undefined` and `null` are unready; an empty array is ready. For asynchronous sorting, keep the source unready until the requested order is available.

### 2. Anchor Scoping & ID Uniqueness

- **Containment**: Every anchor element belongs strictly to its closest parent `[magicScroll]` region. A parent scroll instance cannot scroll to anchors inside a nested scroll region.
- **Stability**: Anchor `id` attributes must be globally unique across the document and remain stable between renders.
- **Selective Anchors**: Use `[scrollOptions]="{ anchorSelection: 'explicit' }"` with `[scrollAnchor]` to select only marked elements. To filter implicit IDs by prefix instead, set `anchorPrefixes` in `scrollOptions`.
- **Local Targets (`1.6.0+`)**: `scrollAnchorVisibility` applies to an explicit `[scrollAnchor]` and defaults to `"public"`. A `"local"` target still participates in reading-position measurement and layout preservation, but its ID is not published as a fragment. A fragment uses only the nearest eligible public DOM ancestor in the same region; local and excluded ancestors are skipped, with no sibling or outer-region fallback. Without such an ancestor, the URL is unchanged and a recognized incoming local fragment does not scroll. An unrendered field cannot yet be identified as local and follows the ordinary bounded retry for unknown targets.

### 3. Accessible Focus Transfer

- When triggering navigation from button clicks or shortcuts, pass `{ focus: true }` to `scrollTo(id, { focus: true })`.
- Non-focusable elements automatically receive temporary `tabindex="-1"`, cleaned up on blur or directive destruction.
- Smooth scrolling coordinates focus transfer on scroll completion (`scrollend`).

### 4. Layout Preservation During Reflows

- Enable `preserveOnLayoutChange: true` to prevent content jumps when accordions toggle, images load, or forms expand above the user's viewport.
- The library tracks section-relative displacement to preserve the exact reading position without layout thrashing.

### 5. Sorting, Resetting, and Restoring Destinations (`1.3.0+`)

For either sorting flow, set `restoreOnDataChange: false` and `preserveOnLayoutChange: false` on the sortable region so neither automatic correction competes with the sort. For a Router-driven sort, update the query on the same route with `queryParamsHandling: 'merge'` and `preserveFragment: true`.

- **Continuous document — no scroll correction:** Just update the sort; do not call a scroll method. Keep `preserveOnResize: true` (the default) to retain the same card when columns change. After the sort, the spy remeasures and replaces the fragment without adding a history entry. The browser can still adjust its own scroll position.
- **Independent list — reset only when requested:** In the sort handler, call `scroll.resetToStartAfter(update)` on the directive for the list. Pass a callback that returns `true` when the update commits or `false` to skip the reset; Angular Router's `navigate()` can supply the `Promise<boolean>`. The reset runs after the source is ready and the view renders, sets only the owning scroll container to offset zero, and does not move focus. The returned promise waits for the update callback, not for the scroll. Use this method only with `1.3.0` or later; `scrollTo()` aligns an anchor, not the actual start of the container.
- **Deep links and Back/Forward — restore the destination:** Keep `[scrollSource]` bound even when data correction is off. Back/Forward can restore a destination even if its fragment did not change. Do not call the reset from an effect that observes query changes or when replaying history.

See the [content-update guide](../../concepts/responsive-reading-position/) for the behavior of each option and the [type-checked responsive grid recipe](../../recipes/responsive-grid/) for both integrations.

### 6. Reveal an already rendered target (`1.5.0+`)

- **Choose the API**: Use `scrollTo()` for user-requested anchor navigation that should update the fragment. Use `reveal()` for an application-selected fallback or return target that must not replace the current destination.
- **Scope and timing**: A string uses the region's eligible anchors and may start with `#`; an `HTMLElement` may be an ID-less descendant, but its nearest `[magicScroll]` host must be the directive receiving the call. The target must already be rendered; `reveal()` does not wait for `scrollSource` readiness or rendering.
- **Result and side effects**: It scrolls instantly using the owning region's offsets and returns `true` only when the container moves. It returns `false` for a visible, scroll-limited, invalid, missing, detached, unrendered, or foreign-region target. It does not focus the target, update the URL/history, or change `restorationStatus()`; focus the control yourself with `focus({ preventScroll: true })` when needed.
- **Asynchronous safety**: For a missing deep-link target, capture its pending destination and revision and recheck both after the fallback renders. For a return flow, validate the original history-entry identity and matching `restored` destination/revision before focusing and revealing the control. See the [type-checked reveal recipe](../../recipes/scroll-to-anchor/#reveal-an-application-selected-fallback).

### 7. Local reading targets and public fragments (`1.6.0+`)

- Mark a field with `[scrollAnchor]` and `scrollAnchorVisibility="local"` to keep it as the live position target while sharing only its nearest eligible public ancestor's fragment. The default visibility remains `"public"`.
- Read `liveAnchor()` for the measured reading target; `activeAnchor()` remains the fragment-related state. `scrollTo()` does not focus a local field unless called with `{ focus: true }`.
- When declarations expose `resolvePublicAnchor(id)`, call it after the local target renders to get its own public ID or the nearest eligible public ancestor's ID; `null` means no link should be shown. It only reads the current DOM/options and does not scroll, focus, write URL/history, or wait. The application creates the `RouterLink`; use a known public app target or omit a link if resolution must happen before rendering.
- Use the [local anchors recipe](../../recipes/local-anchors/) for the complete example and incoming-link behavior. `reveal()` remains a separate URL-, focus-, and restoration-status-neutral operation.

### 8. Wait for a rendered anchor

- **Version check**: Use `waitForAnchor()` only when the installed package's declarations expose the method. Older releases do not include it; no minimum version is assigned until the release mapping is known.
- **Scope**: Call it when data is ready but a conditional target is not yet rendered or measurable. It searches only the directive's own region and does not fetch data, open a view, scroll, focus, update URL/history, or change `restorationStatus()`.
- **Lifecycle**: Supply a required `AbortSignal`. Results are `ready`, `cancelled`, and `superseded`; a newer request replaces the previous one in that region, while other regions stay independent. Missing targets do not time out—abort if the application knows they will not render.
- **After readiness**: `ready` is a measurement moment, not a reservation. Recheck request identity and the signal, then call `scrollTo()` if navigation is still wanted; it resolves the target again and may return `false`. User interaction cancellation is opt-in through `cancelOnUserInteraction`.
- Keep this API separate from `scrollSource` and data preparation. See the [type-checked wait recipe](../../recipes/wait-for-anchor/). The recipe and readiness concept link to the interactive Drawer demo.

### 9. Capture and restore an explicit reading position

- Check the installed package declarations first. Do not claim `scrollTo()` gives older packages the same displacement accuracy or leaves URL/history unchanged.
- Capture before changing the layout. The snapshot is the public ID without `#` and a signed, finite CSS-pixel displacement; a local winner maps to its public ancestor's geometry. Handle `null` without guessing a target.
- Restore in the same logical region with a caller-owned `AbortSignal`. The exact target may render later; abort if it never will. Handle `completed` (within one CSS pixel), `clamped` (scroll limit), `cancelled`, and `unavailable`. Instant is the default and overrides smooth when reduced motion is preferred.
- Keep persistence and navigation separate. Restore never takes focus, writes fragment/history, or updates `restorationStatus()`. An independent later scroll may publish normally. The snapshot does not identify an exact word after reflow.

### 10. Resume a position in browser history

- **Unreleased**: Verify that the installed `MagicScrollOptions` declaration contains `historyPosition` and that the installed Angular and RxJS versions satisfy the package's peers before emitting this integration. If the option is absent, keep the existing Router fragment and bind `scrollSource` for readiness. That alternative returns to the anchor, not to a pixel offset.
- Use a stable, unique key per logical active region. Do not key positions by the URL or put pixel offsets in the fragment. New visits, reloads and shared links follow the fragment. The option does not persist application data or transfer focus. For an explicit layout switch use the explicit snapshot methods when available, not this option.
- Pass only the application state needed by the destination. Copying history state does not transfer a visit’s reading position. If a guard rejects a fragment publication in place, let enabled regions continue tracking without issuing a compensating scroll or navigation. Disabling the last region stops progress writes and repairs. It does not erase stored positions.
- Declare cache usability through `scrollSource`. Automatic Back/Forward waits for both source readiness and a measurable anchor before the first movement. Keep the source unready on errors unless cached content is usable. Avoid timeout-based scrolling or a second Router listener. Explicit `restorePosition()` can run during refresh.
- Choose one automatic owner per physical scrollport at every breakpoint. Competing saved positions on a shared port are cancelled. Use `historyPosition: false` for the other regions and account for their ordinary fragment handling. On guard rejection let Angular settle the entry. Do not repair state with a saved application object, issue another navigation or replay the fragment. See [Router integration](../../recipes/history-reading-position/#integrating-with-the-router).
- Call `scrollTo()` with an eligible target in the region to supersede a pending return. A missing target leaves the return intact and creates no queued navigation. An already visible target can supersede the return even when the method returns `false`.
- `isAnchorAbsent` is optional. Do not treat loading, errors, pagination or the absence of a DOM node as proof that an anchor cannot appear. Confirm absence only from a complete, successful result for this view. Cancellation does not request a fragment fallback. See the [history reading position recipe](../../recipes/history-reading-position/) for a full example with conditional targets.

<!-- recipe-check: ai-usage-history-position.ts -->

```ts
import { Component } from '@angular/core';
import { MagicScrollDirective, type MagicScrollOptions } from '@devzwo/ngx-magic-scroll';

@Component({
  selector: 'app-portfolio-reader',
  imports: [MagicScrollDirective],
  template: `
    <main magicScroll [scrollOptions]="options">
      <section id="portfolio-overview"><h2>Portfolio overview</h2></section>
    </main>
  `,
})
export class PortfolioReader {
  readonly options: MagicScrollOptions = { historyPosition: { regionKey: 'portfolio-reader' } };
}
```

## Upgrade & Migration Workflow

When updating `@devzwo/ngx-magic-scroll` in an existing project:

1. **Verify Installed Version**: Check the resolved version of `@devzwo/ngx-magic-scroll` in the lockfile or installed package. Do not generate calls to APIs that version does not expose.
2. **Review Changelog**: Check the [Changelog](../../CHANGELOG.md) for version-specific notes. Upgrading from `1.5.4` to `1.6.0` requires no code changes; local targets are opt-in, and `liveAnchor()` and `ScrollAnchorVisibility` require `1.6.0` or later. Use `reveal()` only when the installed version is `1.5.0` or later.
3. **Check Older Migration Guides When Applicable**: For example, consult the [v1.0 to v1.1 guide](../../migrations/v1.0-to-v1.1.md) only when the upgrade crosses that version boundary.
4. **Run Project Validation**: Verify template compilation and unit tests with `ng build` / `pnpm test`.
