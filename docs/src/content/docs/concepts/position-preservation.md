---
title: Position preservation and layout changes
description: Understand how later data updates, resizing and header changes preserve section-relative reading positions.
sidebar:
  order: 4
---

After initial restoration, content and layout can shift dynamically due to asynchronous data insertions, container resizing, or sticky header height changes. `ngx-magic-scroll` implements an **anchor-relative pixel displacement policy** that preserves the active section's pixel displacement, preventing disruptive jumps back to section headings during automatic reflows.

## Different causes have different policies

| Cause                                             | Target                       | Displacement policy                                      | Default behavior                                                              |
| ------------------------------------------------- | ---------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Initial ready render                              | Fragment from URL snapshot   | Aligned to heading (`displacement = 0`)                  | Restore once, instantly (unless user cancelled via interaction)               |
| Explicit `scrollTo()`                             | Requested anchor             | Aligned to heading (`displacement = 0`)                  | Scroll smoothly                                                               |
| External router fragment change                   | Route destination anchor     | Aligned to heading (`displacement = 0`)                  | Restore instantly                                                             |
| Later ready source change                         | Current live visible section | Preserves saved pixel displacement (`savedDisplacement`) | Correct instantly without resetting to section top                            |
| Window, scroll viewport or measured header resize | Current live anchor ID       | Preserves saved pixel displacement (`savedDisplacement`) | Coalesce resize events and keep the same anchor as far as scroll limits allow |
| Region content reflow (layout expansion/image)    | Current live visible section | Preserves saved pixel displacement (`savedDisplacement`) | Opt-in (`preserveOnLayoutChange: true`); coalesced via rAF                    |

The distinction between initial URL fragments, live visible sections, and intentional user navigation ensures seamless reading continuity. When reading halfway through a 1200px card, layout reflows preserve the section's relative pixel position rather than resetting to the card header.

## Preserve a position across an explicit layout change

For an application-controlled switch (such as grid to list), call [`capturePosition()`](https://devzwo.github.io/ngx-magic-scroll/api/classes/magicscrolldirective/#captureposition) **before** changing layout. It reads the current geometry instead of the URL or debounced scroll spy. The snapshot is `{ anchor, displacement }`: a public ID without `#` and a signed distance in CSS pixels. A local reading target contributes its nearest eligible public ancestor's ID **and geometry**. If no suitable public anchor is measurable, capture returns `null`.

Capture prefers an established navigation or restore target while it is measurable, overlaps the reading area, and stays within one CSS pixel of its settled displacement. That lets a restored card remain the reading anchor even when it is not first in its new row. If that hold is missing or no longer matches the current geometry, capture uses the usual geometric selection among measurable anchors. It measures the current displacement in either case and does not change the hold.

After requesting the new layout, pass the snapshot to [`restorePosition()`](https://devzwo.github.io/ngx-magic-scroll/api/classes/magicscrolldirective/#restoreposition) with an `AbortSignal`. It waits for that exact public ID in the same logical scroll region and uses the **current** header and scrollport. The reading line starts at viewport coordinate `0` for document scrolling; for nested scrolling it starts at the scrollport's border-box top plus `clientTop`. Add the effective header offset in either case. Negative displacement places the anchor top above this line; positive places it below.

The result is `completed` within one CSS pixel or `clamped` at the nearest physical scroll limit. `cancelled` means the signal, a newer request, a qualifying scroll gesture, explicit navigation, destruction, or a non-browser environment stopped the operation. `unavailable` indicates invalid data or an ineligible or lost target; a target that has not rendered or cannot yet be measured while waiting does not time out. Explicit restoration does not move focus, write the URL or history, or replace the Router's restoration state. A later independent scroll can still update the fragment through the normal spy.

This is separate from automatic resize and reflow compensation. A pixel distance cannot track the same text after arbitrary rewrapping. The library does not store snapshots or replay them on Back/Forward. See the [complete layout-switch recipe](../../recipes/reading-position/) and try the [Responsive Grid demo](/ngx-magic-scroll/demo/#/responsive-grid).

### Explicit restoration lifecycle

The directive owns one restore slot per region, separate from public `waitForAnchor()` calls and Router restoration. Lookup stays within the nearest `magicScroll` host and never substitutes a public ancestor at restore time. Readiness observers live only until the target becomes measurable or the task settles. The task revalidates the exact element and region before each movement; cancellation releases observers and queued frames, including an animation in progress.

```mermaid
sequenceDiagram
    participant App
    participant Region as MagicScrollDirective
    participant Task as Restore task
    participant DOM as Readiness and layout
    App->>Region: Capture current geometry
    App->>App: Request layout change
    App->>Region: Restore snapshot with signal
    Region->>Task: Start as current regional request
    Task->>DOM: Observe until exact public target is measurable
    alt Target ready and request current
        loop Until geometry settles
            Task->>DOM: Revalidate, measure and correct scrollport
        end
        Task-->>Region: Completed or clamped
        Region-->>App: Result without URL or focus changes
        alt Restored anchor is later removed
            DOM->>Region: Data or layout refresh
            Note over Region: Measure a replacement without scrolling or publishing
        else Delayed scroll on the same port at the suppressed coordinates
            DOM->>Region: Scroll notification
            Note over Region: Keep marker, no fragment publication
        else Port changes or subsequent scroll moves the port
            Region->>Region: Clear restore marker
            DOM->>Region: Independent scroll
            Note over Region: Update live anchor, debounce fragment publication
        end
    else Cancelled or unavailable before settling
        Task-->>Region: Release queued work
        Note over Region: Keep the baseline if stationary, otherwise remeasure or clear it
        Region-->>App: Cancelled or unavailable, without rollback
    end
```

Only the computed scroll offset is clamped, not the snapshot. Both ordinary and clamped alignment use a one-CSS-pixel movement tolerance and confirm stable geometry on a later frame. This lets a browser settle at a fractional physical limit even when rounded dimensions report a slightly different limit.

If an unfinished restore never moved the scrollport, it keeps the previous automatic-preservation baseline. If it did move, it measures the reached position or clears the baseline before handing ownership to a newer request. Losing the exact target during the task returns `unavailable` without navigating to a fallback. If the target disappears after a successful restore, an internal refresh can instead measure the current live anchor and save its displacement for future layout changes. This passive measurement does not scroll, move focus, write the URL or establish a new deliberate hold. A still-valid hold takes precedence over the geometric row leader.

The restore marker pairs the scroll event target with the element that supplies `scrollTop` and `scrollLeft`. For document scrolling these are `Document` and its `scrollingElement` (falling back to the root element). Rebinding discards the old marker; internal refreshes neither consume it nor schedule publication. A preservation correction made at the suppressed offset carries the marker forward to the corrected coordinates.

When testing this lifecycle in a browser, use independent DOM rectangles and scroll limits rather than `capturePosition()` for both measurements. Check delayed notifications separately from independent scrolls to catch both unexpected history writes and suppression that lasts too long.

## Live section tracking vs URL debouncing

While scrolling, the active visible section geometry and anchor-relative pixel displacement are captured in real time, whereas updates to the browser's URL router are debounced by `debounceTime` (default 500ms) to avoid cluttering browser history during continuous motion. When automatic realignment or data updates occur during this debounce interval, `ngx-magic-scroll` preserves the real-time visible section and displacement rather than falling back to a stale URL anchor.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Viewport as Scroll Container
    participant Directive as MagicScrollDirective
    participant Provider as NearestAnchorProvider
    participant Service as ScrollService

    Note over User,Directive: User scrolls into long section
    User->>Viewport: Scroll to midpoint of long card
    Viewport->>Directive: onScroll event
    Directive->>Provider: calculateNearestAnchor()
    Provider-->>Directive: liveAnchor ('card-1')
    Directive->>Directive: Capture savedDisplacement = anchorRect.top - topBoundary

    Note over Viewport,Directive: Automatic layout reflow occurs
    alt Data prepended / Container resize / Header resize
        Viewport->>Directive: Data update / ResizeObserver trigger
        Directive->>Directive: preserve() called
        Directive->>Directive: Compute delta = (currentAnchorRect.top - topBoundary) - savedDisplacement
        Directive->>Service: Adjust scrollable.scrollTop by delta (clamped to bounds)
        Service->>Viewport: scrollable.scrollTo(targetScrollTop, instant)
        Note over User,Viewport: Section displacement preserved!
    end
```

## Section-relative displacement mechanics

### 1. Displacement capture during user scrolling

As the user scrolls through the container, `onScroll` computes the reading boundary and measures the active section's top offset:

```text
topBoundary = containerTop + measuredHeaderHeight + headerOffset
savedDisplacement = activeAnchorElement.getBoundingClientRect().top - topBoundary
```

For example, when reading 400px deep into a card, `savedDisplacement` is `-400px`.

### 2. Delta calculation and native scroll anchoring compatibility

When automatic reflow occurs (e.g. items prepended above the section, or sticky header expanded):

```text
currentDisplacement = currentAnchorElement.getBoundingClientRect().top - topBoundary
delta = currentDisplacement - savedDisplacement
targetScrollTop = clamp(currentScrollTop + delta, 0, maxScrollTop)
```

- **Without browser scroll anchoring:** If content is inserted above the section, `currentDisplacement` changes by the height of the prepended items. `delta` equals the shift and `scrollTop` is adjusted instantly, keeping the section visually locked under the reader's view.
- **With native browser scroll anchoring (`overflow-anchor: auto`):** If the browser has already compensated `scrollTop` for inserted content, `currentDisplacement` remains equal to `savedDisplacement`. `delta` computes to `0`, inherently preventing double-compensation without browser-sniffing heuristics.
- **Intra-section limitation:** Anchor-relative displacement preserves the active section anchor's pixel offset relative to the reading boundary (`savedDisplacement`). It does not track intra-section elements or percentage progress through a section. Consequently, when text wraps or content changes _inside_ the active section itself, the exact paragraph or sentence being read may still move; retaining a specific paragraph across internal changes requires finer-grained child anchors.

### 3. Reset policy for deliberate navigation

Explicit programmatic calls (`scrollTo('card-2')`) and external router fragment navigations reset `savedDisplacement` to `0`. Intentional navigation always aligns the destination section's heading cleanly to the configured top offset.

### 4. Deterministic element removal handling

If the active section element is removed from the DOM during a data change or layout update, `preserve()` gracefully skips realignment and maintains the current viewport position without arbitrary jumps.

## Region content reflow with preserveOnLayoutChange

In dynamic web applications, presentation-level elements within a scroll region frequently change dimensions without any updates to the fetched data source (`scrollSource`). Common examples include:

- Expanding an accordion or detail disclosure panel above the reader's active section.
- Asynchronous image loads settling to their natural height without pre-set aspect ratios.
- Conditional validation messages or interactive preview cards appearing dynamically.

When `preserveOnLayoutChange: true` is enabled, `MagicScrollDirective` attaches a region-scoped `ResizeObserver` to the host element. Layout shifts are coalesced per animation frame (`requestAnimationFrame`) to eliminate layout thrashing and feedback loops.

```mermaid
graph TD
    A[Region Content Reflow / Image Loaded / Accordion Expanded] -->|ResizeObserver Callback| B{preserveOnLayoutChange Enabled?}
    B -->|No| C[Ignore Reflow]
    B -->|Yes| D{Initialized & Not Interrupted?}
    D -->|No / User Scrolling| E[Suppress Realignment]
    D -->|Yes| F{rAF Already Queued?}
    F -->|Yes| G[Coalesce into Existing Frame]
    F -->|No| H[Queue requestAnimationFrame]
    H --> I["Execute preserve()"]
    I --> J[Calculate Delta against liveAnchor & savedDisplacement]
    J --> K{Delta === 0 or Anchored by Browser?}
    K -->|Yes| L[No-op: Native overflow-anchor already compensated]
    K -->|No| M[Scrollable.scrollTo: Adjust scrollTop instantly]
```

### Supported scenarios vs unsupported modifications

- **Supported (Dimension Changes)**: Any internal DOM expansion or contraction that changes box dimensions (such as toggling accordions, inserting child cards, or loading images) alters the region's layout and triggers instant, seamless realignment.
- **Unsupported (Position-Only Shifts)**: Pure CSS coordinate changes (such as `transform: translateY(...)` or CSS `top` transitions) that do not alter the box geometry or layout dimensions of elements in the DOM cannot be observed by `ResizeObserver`.
- **User Gesture Priority**: If the reader is actively scrolling via touch gestures, wheel events, or navigation keys, automated layout realignments yield immediately to user navigation.

## Header measurement defines the top offset

The effective top offset boundary is:

```text
measured header height + headerOffset
```

With no configured or matching header, the measured height is zero and `headerOffset` supplies the entire offset. With a header, it adds a gap below that header. Use a `headerSelector` that uniquely identifies the intended element; its height is measured and observed automatically via `ResizeObserver`.

`offset()` exposes the sum, and `headerHeight()` exposes the measurement alone. A sticky companion panel can use the same sum for its CSS `top` so navigation and scroll alignment share one boundary.

A per-call `topOffset` replaces the entire effective offset for that action. It is not an additional gap. Viewport boundary clamping ensures scroll targets are bounded within `[0, scrollHeight - clientHeight]`.

## Choose a policy for your layout

Use `restoreOnDataChange: false` when data updates should let the viewport move naturally without anchor preservation. Use `preserveOnResize: false` when automatic realignment during resizing or header changes is unwanted. Disabling layout corrections still leaves the measured header height and effective offset available.

Initial restoration and explicit interactions have separate behavior defaults: `behavior.restoration` is `instant`, and `behavior.interaction` is `smooth`. Automatic data and layout corrections remain instant.

Provider defaults are inherited through Angular's injector hierarchy. Region `scrollOptions` override those defaults, and supported per-call options override the region for one `scrollTo()` action.

## Related documentation

- [Data readiness and restoration](../data-readiness-and-restoration/) explains initial restoration, user cancellation, and the event lifecycle diagram.
- [Sticky master–detail](../../recipes/sticky-master-detail/) shares the measured offset with a sticky sidebar.
- [Paginated lists](../../recipes/paginated-lists/) shows data updates and optional correction disabling.
- [Responsive reading-position restoration](../responsive-reading-position/) compares keeping the anchor, skipping content corrections and explicitly resetting an independent scroll container. Resize preservation is independent of these content-update choices.
- [MagicScrollOptions](../../api/interfaces/magicscrolloptions/) documents configuration defaults and visibility rules.
- [MagicScrollToOptions](../../api/type-aliases/magicscrolltooptions/) documents per-action overrides.
