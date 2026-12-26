---
title: Wait for a rendered anchor
description: Wait for a target to be measurable without navigating or scrolling it into view.
---

## Goal

Wait for an anchor that is rendered later than its data, then let the application decide whether to navigate. `waitForAnchor()` only reports readiness; it does not fetch data, reveal a view, scroll, focus, update the URL, or change restoration status.

Use this method only when the installed package's declarations expose `waitForAnchor()`. Releases without the method cannot use this recipe; no minimum release version is assigned until the API's release mapping is known.

## Complete example

The example reserves the target's layout space before rendering it. Starting a newer wait supersedes the older request in this region; cancellation uses the request's own `AbortController`.

<!-- recipe-check: wait-for-anchor.ts -->

```ts
import { Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import {
  MagicScrollDirective,
  type MagicScrollWaitForAnchorOptions,
  type MagicScrollWaitForAnchorResult,
} from '@devzwo/ngx-magic-scroll';

/** Demonstrates waiting for an asynchronously rendered anchor before explicit navigation. */
@Component({
  selector: 'app-wait-for-anchor',
  imports: [MagicScrollDirective],
  template: `
    <button type="button" [attr.aria-pressed]="targetVisible()" (click)="toggleTarget()">
      {{ targetVisible() ? 'Hide target' : 'Render target' }}
    </button>
    <button type="button" (click)="waitForTarget()">Wait for target</button>
    <button type="button" [disabled]="!waiting()" (click)="cancelWait()">Cancel wait</button>
    <button type="button" [disabled]="!ready()" (click)="scrollWhenReady()">
      Scroll when ready
    </button>
    <p role="status" aria-live="polite">{{ status() }}</p>
    <ul aria-label="Wait results">
      @for (event of events(); track $index) {
        <li>{{ event }}</li>
      }
    </ul>

    <main magicScroll #scroll="magicScroll" [scrollOptions]="{ anchorPrefixes: ['project-'] }">
      <div class="reserved-target-space">
        @if (targetVisible()) {
          <section id="project-later">
            <h2>Late project</h2>
          </section>
        }
      </div>
    </main>
  `,
  styles: `
    .reserved-target-space {
      min-block-size: max(15rem, 100vh);
    }
  `,
})
export class WaitForAnchorExample {
  /** Controls whether the target anchor exists in the DOM. */
  readonly targetVisible = signal(false);
  /** Indicates that a wait request is still pending. */
  readonly waiting = signal(false);
  /** Indicates that the current target was reported ready and may be explicitly scrolled to. */
  readonly ready = signal(false);
  /** Current wait lifecycle message exposed through the live status region. */
  readonly status = signal('The target is not rendered yet.');
  /** Recent lifecycle messages shown in the example's event list. */
  readonly events = signal<string[]>([]);
  private readonly scroll = viewChild.required(MagicScrollDirective);
  private readonly destroyRef = inject(DestroyRef);
  private requestId = 0;
  private controller?: AbortController;

  /** Aborts the pending request when the example component is destroyed. */
  constructor() {
    this.destroyRef.onDestroy(() => {
      this.requestId += 1;
      this.controller?.abort();
    });
  }

  /** Adds or removes the target without coupling it to data loading. */
  toggleTarget() {
    this.targetVisible.update((visible) => !visible);
  }

  /** Starts a new wait request and ignores completions from requests that are no longer current. */
  waitForTarget() {
    const requestId = ++this.requestId;
    const controller = new AbortController();
    this.controller = controller;
    this.waiting.set(true);
    this.ready.set(false);
    this.status.set('Waiting for the target; no scroll or navigation has occurred.');
    const options: MagicScrollWaitForAnchorOptions = {
      signal: controller.signal,
      cancelOnUserInteraction: true,
    };

    void this.scroll()
      .waitForAnchor('project-later', options)
      .then((result: MagicScrollWaitForAnchorResult) => {
        if (result.status === 'superseded' && requestId !== this.requestId) {
          this.recordEvent('An older wait was superseded.');
          return;
        }
        if (requestId !== this.requestId || this.controller !== controller) return;
        this.controller = undefined;
        this.waiting.set(false);
        if (result.status === 'ready') {
          this.ready.set(true);
          this.status.set('The target is ready; nothing has scrolled yet.');
        } else if (result.status === 'superseded') {
          this.ready.set(false);
          this.status.set('This wait was superseded. Start another wait if needed.');
        } else {
          this.ready.set(false);
          this.status.set('The wait was cancelled.');
        }
        this.recordEvent(this.status());
      });
  }

  /** Aborts the current request without navigating or scrolling. */
  cancelWait() {
    if (!this.controller) return;
    this.requestId += 1;
    this.controller.abort();
    this.controller = undefined;
    this.waiting.set(false);
    this.ready.set(false);
    this.status.set('Wait cancelled; no scroll or navigation was made.');
    this.recordEvent(this.status());
  }

  /** Re-resolves and scrolls to the target only after a wait reported it ready. */
  scrollWhenReady() {
    if (!this.ready()) return;
    const didScroll = this.scroll().scrollTo('project-later');
    this.ready.set(false);
    this.status.set(
      didScroll ? 'Explicit scroll initiated.' : 'The target is no longer available; wait again.',
    );
    this.recordEvent(this.status());
  }

  /** Cancels any pending request and resets the target and visible wait state. */
  reset() {
    this.requestId += 1;
    this.controller?.abort();
    this.controller = undefined;
    this.waiting.set(false);
    this.ready.set(false);
    this.targetVisible.set(false);
    this.status.set('Reset complete. The page was not scrolled.');
    this.recordEvent(this.status());
  }

  private recordEvent(message: string) {
    this.events.update((events) => [...events.slice(-4), message]);
  }
}
```

### Request lifecycle

- `ready` confirms one measurement moment. The target may be removed or replaced before the next action, so check the request identity and signal after awaiting; `scrollTo()` resolves the current anchor again and can return `false`.
- A newer wait in the same directive region resolves the previous request as `superseded`, even when both use the same ID. Other regions are independent.
- An `AbortSignal` is required. Abort the current request when the application no longer needs it; the signal does not load data or render the target.
- `cancelOnUserInteraction` is opt-in. When enabled, qualifying scroll input in the owning context cancels the wait; editable controls and foreign scroll regions do not.
- Missing targets remain pending. Abort when the application knows the target will not be rendered.

For `rxResource`, bind `[scrollSource]` to the resource for initial restoration, but keep the wait request separate: data readiness does not guarantee that a conditional view has rendered a measurable target.

## Try the demo

The [Material Drawer demo](/ngx-magic-scroll/demo/#/drawer) has a delayed target with independent render, wait, cancel, retry, scroll, and reset controls. Its status log distinguishes readiness from navigation.

See the [readiness and restoration concept](../../concepts/data-readiness-and-restoration/), the [`waitForAnchor()` API contract](https://devzwo.github.io/ngx-magic-scroll/api/classes/magicscrolldirective/#waitforanchor), and the [navigation recipe](../scroll-to-anchor/) for adjacent guidance.
