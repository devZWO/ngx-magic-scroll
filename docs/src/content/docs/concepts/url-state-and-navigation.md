---
title: URL state and navigation
description: Understand how scrolling, explicit navigation and restoration use the route fragment.
sidebar:
  order: 2
---

The route fragment is the shared anchor identifier used by scroll tracking, explicit navigation and restoration. These operations use it at different times: scrolling records an anchor, `scrollTo()` requests movement, and a newly created region captures the fragment for initial restoration.

## The history entry can remember more than the link

By default, Back and Forward restore the public fragment, not the distance scrolled inside its section. With [`historyPosition`](../../api/interfaces/magicscrolloptions/#historyposition) enabled, the region records its public anchor and a signed pixel displacement in the current browser history entry. Two visits to the same URL can then resume at different places. Tracking is independent of the scroll-spy debounce and continues while publication is suspended, without adding entries or changing the URL.

On browser traversal a valid saved position takes precedence over the fragment. Before moving, the library checks that the application permits use of the current data through `scrollSource` (if bound) and that the target is measurable. It uses the current header offset and clamps at physical scroll limits. If there is no usable snapshot or the target is confirmed unavailable, the region tries the normal fragment path once. User scroll intent or a newer scroll or navigation cancels the attempt without falling back. Neither path requests focus transfer. New visits, reloads and shared links continue to follow the fragment, and global scroll restoration settings are not changed.

See the [history reading position recipe](../../recipes/history-reading-position/) to opt in and the [explicit reading position recipe](../../recipes/reading-position/) for application-driven layout changes.

## Scrolling records an anchor

After scrolling settles, the region determines which section the user is currently reading based on an evaluated visible reading area and a hybrid evaluation model:

- **Top boundary (`topBoundary`)**: `containerTop + headerHeight + headerOffset`
  - For document scrolling, `containerTop` is `0`.
  - For nested scrollable containers (`overflow: auto | scroll`), `containerTop` is the container's top edge (`getBoundingClientRect().top`).
  - With `headerSelector`, sticky header height is measured and added dynamically.
  - With `headerOffset`, custom pixel padding or trigger line offsets are included.
- **Bottom boundary (`bottomBoundary`)**: `(isDocument ? window.innerHeight : containerBottom) - bottomOffset`
  - With `bottomOffset`, bottom margins or space occupied by sticky footers and bottom floating bars are excluded from the active evaluation window.
- **Trigger line (`triggerLine`)**: `topBoundary + (bottomBoundary - topBoundary) * activationThreshold`
  - With `activationThreshold` (`0.0` to `1.0`, default `0.0`), developers can position the active trigger focal line anywhere across the visible reading band (e.g. `0.3` for upper-third reading focus, `0.5` for center trigger).

### Evaluation Priority

A destination of a deliberate navigation takes precedence over this geometry while it remains visible; see [Deliberate destinations stay active while visible](#deliberate-destinations-stay-active-while-visible).

1. **Fully Contained Sections (Full Containment Elevation)**: If an upcoming section is 100% visible within the reading area (`top >= topBoundary - 1` and `bottom <= bottomBoundary + 1`), it becomes active immediately—even if a small tail of the previous section is still visible at the top. If multiple sections are fully visible, the topmost fully contained section is selected.
2. **Tall Section Reading Retention (Reading Line Fallback)**: For sections that are taller than the viewport (or long multi-paragraph articles), the section remains active while scrolling through its body (`top <= triggerLine + 1`) until a subsequent section crosses the trigger line or becomes fully visible.
3. **Top of Page Fallback**: When scrolled above all anchors, the first anchor is selected.

In a [responsive grid](../responsive-reading-position/), these priorities select the relevant row. The first visibly overlapping card in that row in DOM order wins.

```mermaid
flowchart TD
    ScrollEvent[User scrolls in viewport/container] --> Debounce[Wait for debounceTime ms<br/><i>default: 500ms</i>]
    Debounce --> ReadLayout[Measure Layout & Active Configuration]

    subgraph BoundaryCalculation [Boundary & Trigger Line Calculation]
        ReadLayout --> TopB["topBoundary = containerTop<br/>+ headerHeight(headerSelector)<br/>+ headerOffset"]
        ReadLayout --> BotB["bottomBoundary = containerBottom<br/>- bottomOffset"]
        TopB & BotB --> TrigLine["triggerLine = topBoundary +<br/>(bottomBoundary - topBoundary) * activationThreshold"]
    end

    TrigLine --> CheckContainment{"Any section fully contained in reading band?<br/><i>top >= topBoundary - 1 && bottom <= bottomBoundary + 1</i>"}

    CheckContainment -- Yes --> SelectContained[Select topmost fully contained section]
    CheckContainment -- No --> CheckTrigger{"Any section top <= triggerLine + 1?"}

    CheckTrigger -- Yes --> SelectTriggered[Select most recently crossed section<br/><i>max top <= triggerLine</i>]
    CheckTrigger -- No --> SelectFirst[Select first anchor in document]

    SelectContained --> StateUpdate[Update liveAnchor() position target]
    SelectTriggered --> StateUpdate
    SelectFirst --> StateUpdate

    StateUpdate --> PublicTarget{"Selected target is public?"}
    PublicTarget -- Yes --> PublicAnchor[Use selected public anchor]
    PublicTarget -- Local --> ResolveParent[Find nearest eligible public ancestor in this region]
    PublicTarget -- No eligible ancestor --> Noop[Preserve current URL fragment]
    ResolveParent --> ChangedCheck{"Public anchor == activeAnchor()?"}
    PublicAnchor --> ChangedCheck
    ChangedCheck -- No --> SyncFragment["Update activeAnchor() signal<br/>& update URL fragment (replaceUrl)"]
    ChangedCheck -- Yes --> Noop
```

Scroll-spy updates are debounced by 500 ms by default (`debounceTime`). During continuous movement, the fragment can therefore lag behind the viewport until scrolling pauses. If there are no eligible candidates, the existing fragment remains unchanged.

`liveAnchor()` is the read-only, real-time position target used for measurement and layout preservation. `activeAnchor()` exposes fragment state for navigation UI. They normally identify the same public section, but differ when the live target is local: `liveAnchor()` can be `note` while `activeAnchor()` and the URL remain `article`.

## Classify a fragment publication

When a consumer must distinguish a library fragment write from a visit to the same fragment, call the public `isMagicScrollPublication(router.currentNavigation())` predicate synchronously from `NavigationStart`. It classifies the navigation being started; it does not identify which library action caused the write or predict whether a guard will accept it.

| Navigation observed at `NavigationStart`                                                         | Classification  | Meaning                                                             |
| ------------------------------------------------------------------------------------------------ | --------------- | ------------------------------------------------------------------- |
| Scroll-spy write, `scrollTo()`, or a local target resolving to its public ancestor               | `true`          | A qualifying Magic Scroll fragment-publication attempt is starting. |
| The same publication attempt is later rejected by a guard                                        | `true` at start | Classification does not report success.                             |
| External Router link to that fragment; app push or replacement with copied state; guard redirect | `false`         | The current navigation is not classified as a library publication.  |
| `popstate`, native `hashchange`, missing navigation, other trigger or incomplete markers         | `false`         | Old or unrelated marker values do not override the trigger.         |
| Measurement, a scroll request, or a queued write before Router start                             | No event        | There is no navigation to classify yet.                             |

The predicate is side-effect-free and checks an imperative navigation with `replaceUrl === true`, `skipLocationChange` disabled and matching internal markers in both `extras.info` and `extras.state`. State can be copied and a redirect can inherit transient information, so neither field alone is enough. A positive result does not promise navigation success; a negative result is not an instruction to open a section, scroll, transfer focus or start another navigation. It is not a security check.

For a deliberate app link, supply a link-specific object through `RouterLink`’s `[info]` input. Match that object, the navigation ID and the final destination at `NavigationEnd`. A skipped repeat click may have no start event. A later filter change can preserve the fragment without repeating the action. See the [complete observer recipe](../../recipes/scroll-to-anchor/#classify-fragment-publication) and compare the four flows in the [Navigation demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/navigation).

## Explicit navigation requests movement

For a user action within an existing region, call `scrollTo()` on that region:

```html
<button (click)="scroll.scrollTo('project-12')">Show project 12</button>
<div magicScroll #scroll="magicScroll">
  <section id="project-12">Project 12...</section>
</div>
```

The target must already be rendered and selected by the region. By default, the call initiates smooth scrolling and updates the fragment. For a `scrollAnchorVisibility="local"` target, the field remains the position target while the fragment resolves to its nearest eligible public ancestor in the same region. Its boolean return value reports whether scrolling was initiated, not whether the animation has finished.

Focus is not transferred by default. Optionally, passing `{ focus: true }` transfers DOM focus safely to the target anchor without secondary scroll jumps, managing temporary `tabindex="-1"` for non-focusable landmark containers with automatic cleanup on blur or directive destruction.

When a local target has no eligible public ancestor, `scrollTo()` still scrolls the field but leaves the URL unchanged. `reveal()` remains URL- and status-neutral regardless of anchor visibility; it does not resolve a public ancestor.

A call returns `false` when the target is missing, excluded, owned by another region or skipped by the configured visibility rule. A skipped call does not itself update the fragment. Data readiness does not queue explicit calls for later execution.

## Reveal without fragment navigation

Available since `1.5.0`.

`scrollTo()` is for an intentional anchor navigation: it updates the active fragment and restoration
destination. `reveal()` is for an application decision that must preserve the current URL and
restoration attempt—for example, showing a fallback after the requested project is found to be
missing, or returning focus to an ID-less button after Browser Back.

The target must already be rendered. A string uses the same eligible anchors as `scrollTo()` and may
start with `#`; an `HTMLElement` can be any rendered descendant, including a button without an ID,
provided its nearest `[magicScroll]` host is the directive receiving the call. The method uses that
region's scroll container, measured header, `headerOffset` and `bottomOffset`, and scrolls instantly.
It returns `true` only if the container actually moved. Already visible, missing, unrendered,
detached, foreign-region and scroll-limited targets return `false`. It does not focus the element,
change the URL, add a history entry or change `restorationStatus()`.

The application owns the decision and must check the attempt immediately before acting. For a missing
target, compare the requested destination and saved revision with a still-`pending` status after the
fallback has rendered. For a return flow, validate the original history-entry marker and the current
`restored` destination/revision, then focus the button itself with
`focus({ preventScroll: true })` before revealing it:

```ts
const status = scroll.restorationStatus();
if (
  isOriginalHistoryEntry(attempt.historyEntryToken) &&
  status.state === 'restored' &&
  status.destination === attempt.destination &&
  status.revision === attempt.restorationRevision
) {
  trigger.focus({ preventScroll: true });
  scroll.reveal(trigger);
}
```

The comparison uses both destination and revision: two attempts with the same fragment are not the
same restoration. `reveal()` itself never marks a missing target or its fallback as restored.

```mermaid
sequenceDiagram
    participant App as Consumer application
    participant Directive as MagicScrollDirective
    participant Service as Internal ScrollService
    participant Region as Scroll container
    participant Writer as linkedRouteFragment
    participant Router as Angular Router

    App->>App: Check destination, revision and pending/restored state
    App->>Directive: reveal(rendered target)
    Directive->>Writer: Discard unhanded scroll-spy write
    Directive->>Service: Resolve region geometry and offsets
    Service->>Region: scrollTo(reached position, instant)
    Service-->>Directive: Actual position and movement
    Region-->>Directive: Native scroll event may arrive later
    alt Current position equals measured correction
        Directive->>Directive: Ignore correction event
    else Position differs (new user scroll)
        Directive->>Writer: Debounce normal scroll-spy publication
        Writer->>Router: Replace fragment, preserving query and history entry
    end
```

## Initial restoration reads the entry fragment

When a region is created, it captures the route's current fragment. Once its content is ready and rendered, it attempts to restore that anchor once. This supports opening a section link, reloading it or returning to a routed list whose region is recreated.

See [Data readiness and restoration](../data-readiness-and-restoration/) for the timing and missing-target behavior.

When a rendered local target is recognized, initial restoration, later Router navigation and Back/Forward use the same rule: scroll to its nearest eligible public ancestor in the owning region, set the restoration destination and live position target to that section, and replace the local fragment without adding a history entry. Query parameters and unrelated history state are preserved. If the recognized local target has no public ancestor, restoration finishes without scrolling or writing a fragment. A field that has not rendered cannot be identified as local; its fragment follows the existing bounded retry for unknown IDs. See the [local anchors recipe](../../recipes/local-anchors/) and [interactive demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/local-anchors).

## Subsequent router fragment navigation

For query-backed sorting, let the application choose between no correction and an explicit `resetToStartAfter()` call on the owning region. Call the reset only from the sort action, never from replayed query state; see [responsive reading-position restoration](../responsive-reading-position/#sorting-and-history-are-different-actions).

After a successful external fragment navigation, `MagicScrollDirective` restores the target using `behavior.restoration`. Back/Forward also restores a target when the fragment is unchanged, for example when returning to a different sort order. Imperative query-only changes on the same route do not restore the fragment; see the [responsive grid recipe](../../recipes/responsive-grid/) for passive sorting.

When a same-document fragment change targets an element natively and the scroll container uses CSS `scroll-behavior: smooth`, the directive redirects that animation to the reading line instead of interrupting it with an instant jump. A newer fragment destination can redirect the same animation. Outside an active native animation, ordinary router links continue to use `behavior.restoration`.

MagicScroll recognizes its own fragment replacements to avoid a second scroll. A new application navigation may copy the previous entry’s state and still request a different destination. A guard may also redirect a fragment update to another page. Both destinations follow ordinary navigation rules.

```mermaid
graph TD
    RouterLink[RouterLink / History / router.navigate] -->|External Navigation| Router[Angular Router]
    Router -->|NavigationEnd and trigger| Directive[MagicScrollDirective]
    ScrollEvent[Scroll Event] -->|Debounced Scroll Spy| linkedRoute[linkedRouteFragment]
    linkedRoute -->|Internal Navigation with Origin Tag| Router
    Directive -->|Filter out Internal Origin| DestinationQueue[Pending Destination Handler]
    DestinationQueue -->|Wait for Source Ready & DOM| ScrollExec[ScrollService.scroll]
```

## Deliberate destinations stay active while visible

The destination of a deliberate navigation — a successful `scrollTo()`, the restored entry fragment, or a subsequent router fragment navigation — stays the active anchor while it overlaps the visible reading area (between `topBoundary` and `bottomBoundary`). Scroll-spy publication, `liveAnchor`-based preservation and the end of a smooth navigation use this destination instead of the geometric evaluation above.

This matters whenever a requested target cannot reach the reading line:

- **End of the document**: the last section is shorter than the remaining viewport, so the container stops at its maximum scroll position. Without this rule, an earlier, fully contained anchor would replace the requested fragment after `debounceTime`.
- **Nested anchors**: a section contains an anchor near its top. If the section settles slightly above the reading line, its fully contained child would otherwise win.
- **Repeated activation**: activating the same destination again does not create another history entry because the fragment is still the destination.

While a smooth navigation is still moving, the destination is kept even if it is not visible yet. Once the navigation has settled, its displacement from the top boundary is recorded. The destination is released by user scroll intent (`wheel`, `touchstart`, `touchmove` or scroll keys outside editable controls), by any other scroll that moves it more than one pixel relative to that recorded position (for example dragging the scrollbar or setting `scrollTop` programmatically), once it no longer overlaps the reading area, or when the fragment is cleared. Layout preservation restores the recorded displacement and therefore keeps the destination. A released destination does not become active again merely by scrolling back into view; the regular evaluation applies until the next deliberate navigation.

A deliberate navigation also discards a scroll-spy publication that was scheduled by earlier scroll events and has not been committed yet.

Try it in the [Destinations demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/destinations): open the last section or the tall section with its nested anchor and watch the URL fragment stay on the destination until you scroll.

## Pausing or discarding scroll-spy publication

Applications that orchestrate a navigation over several steps, for example closing a dialog before routing to a target, can control the debounced publication explicitly:

- `discardPendingPublication()` drops a publication that is scheduled but not yet committed. Later scroll events schedule publications again.
- `suspendPublication()` stops the scroll spy from writing the fragment until the returned resume function is called. Suspensions nest, the resume function is idempotent, and resuming does not publish immediately; the next scroll event schedules a regular debounced publication. `scrollTo()` and position preservation keep working while publication is suspended.

```ts
const resume = scroll.suspendPublication();
try {
  await firstValueFrom(dialogRef.afterClosed());
  await router.navigate([], { fragment: 'project-12', queryParamsHandling: 'preserve' });
} finally {
  resume();
}
```

The Destinations demo also contains a simulated overlay flow: uncheck “Protect with `suspendPublication()`”, run it and press Back to see the scroll spy replace the source history entry; with protection, Back returns to the section you started from.

## URL updates yield to in-flight navigations

A scroll-spy update or `scrollTo()` can become due while the Router is still resolving a user navigation. The fragment writer does not start a competing navigation in that case: it retains the latest requested fragment and lets the user's navigation finish without `SupersededByNewNavigation`.

```mermaid
sequenceDiagram
    participant User
    participant Router
    participant Guard as Async guard / resolver / lazy loader
    participant Writer as linkedRouteFragment
    participant View as Scroll region

    User->>Router: Navigate to another URL
    Router->>Guard: Start pending route work
    Guard-->>Router: Wait for decision or loading
    View->>Writer: Write the latest visible anchor
    Writer->>Writer: Defer fragment and remember route path
    Note over Writer,Router: No competing navigateByUrl is started
    alt Navigation is canceled, errors or is skipped
        Router-->>Writer: NavigationCancel / Error / Skipped
        Writer->>Router: Publish latest fragment with replaceUrl
    else Navigation ends on the same path without a new fragment
        Router-->>Writer: NavigationEnd (query may differ)
        Writer->>Router: Publish latest fragment with replaceUrl
    else Different path, explicit history target, new fragment or destroyed region
        Router-->>Writer: NavigationEnd or region destruction
        Writer->>Writer: Discard deferred fragment
    end
```

On `NavigationCancel`, `NavigationError` or `NavigationSkipped`, the last deferred value is published once if it still differs from the URL fragment. After `NavigationEnd`, it is published only when the path (compared without query parameters and fragment) is unchanged; a route change discards it. An explicit fragment or history target wins, and a destroyed region never publishes later. The queued write still uses `replaceUrl`, and `scrollTo()` performs its scroll immediately while only its URL update is deferred. Deferred local writes are not treated as external fragment navigations.

If a test Router mock omits `currentNavigation()` or `events`, the library keeps its previous immediate-write behavior and emits one `console.warn` per `linkedRouteFragment` instance to make the missing in-flight protection visible.

## URL updates preserve the current history entry

Library fragment updates preserve query parameters and use Angular Router's `replaceUrl`. Scrolling through sections therefore updates the current history entry instead of creating a new entry for every anchor.

For a list-to-detail round trip, these roles are complementary:

1. The list's fragment records the item to return to.
2. Navigation to the detail page creates the next history entry.
3. Browser Back returns to the list URL, and the recreated region restores its fragment.

If clicking an item should define the return target, record that item's fragment before leaving and await the URL update. The debounced scroll spy may still name another item at click time. Query parameters can separately preserve filters or the loaded data range; the fragment identifies the section within that restored state.

## Related documentation

- [Return to a list](../../recipes/return-to-list/) implements the history sequence and an explicit return link.
- [Anchor navigation](../../recipes/scroll-to-anchor/) builds navigation highlighting and per-action overrides.
- [Scroll regions and anchor identity](../anchors/) explains eligible targets and shared fragment state.
- [MagicScrollDirective](../../api/classes/magicscrolldirective/) documents `activeAnchor()`, `scrollTo()`, `reveal()`, `restorationStatus()`, `discardPendingPublication()` and `suspendPublication()`.
