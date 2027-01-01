# @devzwo/ngx-magic-scroll

[![Angular](https://img.shields.io/badge/Angular-22+-DD0031?style=flat-square&logo=angular)](https://angular.dev)
[![CI](https://img.shields.io/github/actions/workflow/status/devZWO/ngx-magic-scroll/ci.yml?style=flat-square)](https://github.com/devZWO/ngx-signal-schema/actions/workflows/ci.yml)
[![codecov](https://img.shields.io/codecov/c/github/devzwo/ngx-magic-scroll?style=flat-square)](https://codecov.io/github/devZWO/ngx-magic-scroll)
[![NPM Version](https://img.shields.io/npm/v/@devzwo/ngx-magic-scroll?style=flat-square)](https://npmjs.org/package/@devzwo/ngx-magic-scroll)
[![License](https://img.shields.io/npm/l/%40devzwo%2Fngx-magic-scroll?style=flat-square)](https://github.com/devZWO/ngx-magic-scroll/blob/main/LICENSE)

Anchor scrolling, URL synchronization and position restoration for Angular.

Requires Angular 22.2 and RxJS 7.8. See `package.json` for precise ranges.

## Minimal usage

Import `MagicScrollDirective` in your standalone component. Angular Router must be provided by the application.

```html
<div magicScroll>
  <section id="project-1">...</section>
  <section id="project-2">...</section>
</div>
```

All descendant IDs participate by default. The directive finds the scroll container automatically, including a scrollable host or the document. It synchronizes the URL fragment while scrolling and restores an initial fragment once after rendering. This is enough for static content or data already loaded by a router resolver.

For asynchronous content, pass the source directly:

```ts
readonly projects = rxResource({ stream: () => this.api.loadProjects() });
```

```html
<div magicScroll [scrollSource]="projects">
  @for (project of projects.value(); track project.id) {
  <section [id]="'project-' + project.id">...</section>
  }
</div>
```

The application renders its loading/error states; when a resource can fail, guard `value()` with `hasValue()` in the template. The facade handles this guard internally for scroll readiness.

## Defaults and overrides

Register defaults in `app.config.ts` or a component's providers:

```ts
provideMagicScroll({
  anchorPrefixes: ['project-', 'milestone-'],
  anchorSelection: 'all',
  headerSelector: '.app-header',
  headerOffset: 16,
  behavior: { restoration: 'instant', interaction: 'smooth' },
});
```

The header's height is measured and observed automatically. `headerOffset` is an additional gap below it, or the full offset without a header. Defaults are a single empty prefix in a list (`['']`, matching all descendant IDs), an empty header selector, zero offset, a 500 ms scroll-spy debounce, instant restoration and smooth interaction.

Child providers inherit unspecified settings. Override an individual region with `[scrollOptions]="options"`; unspecified fields still inherit. Explicit `0`, `false`, `anchorPrefixes: ['']` (matches all descendant IDs), and `anchorPrefixes: []` (matches no prefix) override inherited values.

```html
<div
  magicScroll
  #scroll="magicScroll"
  [scrollSource]="projects"
  [scrollOptions]="{ headerOffset: 24, anchorSelection: 'explicit' }"
>
  ...
</div>
<button (click)="scroll.scrollTo('project-2')">Project 2</button>
```

`scrollTo()` is a deliberate user action and returns whether scrolling was executed. Per-call `behavior`, `topOffset` (the full offset) and `ignoreWhenInView` override the region defaults. `scroll.activeAnchor()` exposes the current fragment for navigation highlighting; `scroll.headerHeight()` and `scroll.offset()` can position a sticky companion panel.

Navigation, reload and the first successful asynchronous load use `behavior.restoration`. Later data changes and resize/header corrections adjust instantly to stabilize the layout. `restoreOnDataChange: false` and `preserveOnResize: false` opt out of data corrections and resize/header corrections respectively. Visibility rules are: `none`, `top`, `full` and `always` (at least one edge visible).

Scroll-spy and `scrollTo()` URL updates wait while a user Router navigation is in flight, preventing the fragment write from canceling pending guards, resolvers or lazy loading. If that navigation is canceled, the latest deferred fragment can be written. After a successful navigation, it is written only when the route path stays the same and no explicit fragment or history destination takes precedence.

The destination of a deliberate navigation (`scrollTo()`, deep link or router fragment) stays active while it overlaps the reading area, even when it cannot reach the reading line (for example the last section at the end of the document or a section with a nested anchor near its top). User scroll intent, any other scroll that moves the settled destination (for example a scrollbar drag), or leaving the reading area releases it. `scroll.discardPendingPublication()` drops a scheduled scroll-spy URL update, and `scroll.suspendPublication()` pauses URL publication until the returned resume function is called.

## Anchor selection and explicit anchors

By default (`anchorSelection: 'all'`), all descendant IDs participate unless constrained by `anchorPrefixes`.

You can also configure strict explicit selection or multiple prefixes:

- **Multiple prefixes**: Pass `anchorPrefixes: ['item-', 'card-']` to include elements starting with any configured prefix.
- **Strict explicit mode**: Set `anchorSelection: 'explicit'` to ignore all prefixes and admit only elements bearing the `[scrollAnchor]` or `scrollAnchor` marker. Generated component IDs (such as Angular Material input and form-field IDs) are completely excluded.

```html
<section id="overview" scrollAnchor>...</section>
<section [scrollAnchor]="'project-' + project.id">...</section>
```

The second form sets the ID as well. Targets are restricted to their own `magicScroll` region; nested regions own their own anchors. IDs must be unique in the document.

## Local anchors and shareable links

Mark a rendered editor field with `scrollAnchorVisibility="local"` to keep it as the live reading
target without publishing its ID. `scroll.resolvePublicAnchor(id)` returns the current public ID
without `#`, or `null` when the target is missing, excluded, disconnected, or has no eligible public
ancestor in the same region. The lookup reads current DOM and options and never scrolls, focuses,
writes URL/history, or waits for rendering; create the `RouterLink` in the application only when an
ID is returned. Check the installed declarations before using this method; if they do not expose
it, use an application-known public destination or omit the link. See the
[typed local anchors recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/local-anchors/) and
[API reference](https://devzwo.github.io/ngx-magic-scroll/api/classes/magicscrolldirective/#resolvepublicanchor).

For responsive row-based grids, ordinary scrolling selects the first eligible card in the relevant row in DOM order. Resizing keeps the same card ID, even when its column changes. The [responsive grid recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/responsive-grid/) shows passive query sorting in a continuous document and `resetToStartAfter()` for a deliberate sort in an independent list. The reset waits for committed, ready content, scrolls only its own container, and leaves focus alone. Both layouts still restore on Back/Forward, including entries with the same fragment.

## Explicit reading-position snapshots

Before changing the layout, capture the current public reading anchor and its signed distance from
the reading line. Apply the new layout and restore the snapshot in the same logical region:

```ts
const position = scroll.capturePosition();
if (position) {
  expanded.set(true);
  const result = await scroll.restorePosition(position, { signal: controller.signal });
  // completed, clamped, cancelled, or unavailable
}
```

Use a caller-owned `AbortController`. Restore waits for the exact public anchor, never takes focus,
and does not write URL/history. It defaults to instant movement and respects reduced motion if
smooth movement was requested. One CSS pixel is the tolerance for reachable targets; otherwise the
scroll offset is clamped. Explicit capture and restore leave storage to the caller. Reflow can change which text appears at a given offset.
Use this only if the installed package exposes both methods; `scrollTo()` does not restore the
captured distance. See the [layout-switch recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/reading-position/).

## Reading position on Back and Forward

When the installed `MagicScrollOptions` exposes `historyPosition`, opt in for the region via
`[scrollOptions]="{ historyPosition: { regionKey: 'portfolio-document' } }"`. Default: `false`.
Use a stable key unique among active regions. Enable one region per scrollport, including when
a responsive layout moves multiple panels into the same scrolling document. Each
history entry can resume its own position without putting the offset in the URL or moving focus.
Automatic restoration waits for usable data from a bound `scrollSource` and a measurable anchor.
The source decides whether cached content is usable. Explicit `restorePosition()` can run during a refresh.
New navigations, reloads and shared links still follow the fragment. An optional `isAnchorAbsent`
callback confirms when a waiting target will not appear; if so, the library tries the normal fragment
path once. See the [history reading position recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/history-reading-position/).

## Supported data sources

`scrollSource` accepts signals (including computed, writable, input and model signals), Angular `resource`/`rxResource`, a signal containing a resource, and plain input values. For signal forms, pass the field's value signal, such as `form().value`; no Angular Forms dependency is needed.

A supplied source waits while it is loading or its data is `null`/`undefined`. Empty arrays, `0`, `false` and empty strings are ready values. Omitting the input means static content; explicitly binding an initially undefined value waits for data. Once the first ready render has been handled, a missing target is not retried as a second initial restoration.

The neutral `ScrollDataSource` contract remains available:

```ts
readonly source = { data: this.items, isLoading: this.loading };
```

Reactive getters must read signals. TanStack query results can satisfy this contract without a package dependency. Supabase responses can be stored in data/loading signals and exposed with the same contract. Fetching, errors, pagination and caching stay with the application; a bare Supabase client or Promise is not a loading-state adapter.

## Restoration status

`#scroll="magicScroll"` exposes `scroll.restorationStatus()` as a read-only signal. Its discriminated status is `idle` when there is no route destination, `pending` while that destination awaits a rendered anchor, `restored` when scrolling to it succeeds, or `cancelled` when user scroll intent cancels the pending restore. The `cancelled` state carries the interrupted destination and its revision.

Each new or superseding route destination receives a new revision. Consumers coordinating asynchronous fallback work should retain both the destination and revision and ignore a completion when either no longer matches. Wheel and touch events in the active scroll context cancel a pending restore. Recognized scroll-navigation keys also cancel it unless the event targets an editable control. An explicit successful `scrollTo()` publishes a new restored destination.

## Wait for a rendered anchor

`MagicScrollDirective.waitForAnchor(id, { signal })` waits for a connected, visible, measurable
anchor in the directive's own region. It does not scroll, focus, load data, update URL/history, or
change `restorationStatus()`. A required `AbortSignal` cancels a wait; an optional
`cancelOnUserInteraction: true` also cancels it for qualifying scroll input. The newest wait wins
per region, including repeated calls for the same ID, and other regions remain independent. Missing
anchors remain pending without a timeout.

`ready` is a measurement moment, not a reservation: the element may disappear before the next action.
Check your request identity and signal after awaiting, then call `scrollTo()` if navigation is still
wanted; it resolves the current target again. SSR, destruction, explicit abort and an external route
destination return `cancelled`; a newer wait returns `superseded`. Releases whose declarations do not
expose this method cannot use it. See the [typed wait recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/wait-for-anchor/)
and [Drawer demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/drawer).

## Reveal already rendered content

Available since `1.5.0`.

Use `scroll.reveal(target)` when the application has selected a fallback or return target that is
already rendered, but should not become a new route fragment. A string target uses the region's
normal anchor selection and accepts an optional leading `#`. An `HTMLElement` may be an ID-less
descendant; its nearest `[magicScroll]` host must be this region. Both forms use this region's
scroll container, measured header and `headerOffset`/`bottomOffset`, and move instantly.

```ts
const status = scroll.restorationStatus();
if (
  status.state === 'pending' &&
  status.destination === attempt.destination &&
  status.revision === attempt.revision &&
  !projectIsAvailable
) {
  scroll.reveal(projectHighlights);
}
```

Check destination, revision and state after the consumer has rendered its fallback and immediately
before calling `reveal()`. Its boolean is `true` only when the scroll position actually changed;
`false` includes already visible or scroll-limited targets as well as missing, detached, unrendered
or foreign targets. It never focuses the target, synchronizes the fragment or advances restoration
status. For a return-to-control flow, the consumer validates its original history-entry identity and
the matching `restored` revision, then calls `button.focus({ preventScroll: true })` itself before
`reveal(button)`. Use `scrollTo()` instead when the user requested anchor navigation and the fragment
should change.

## Classify fragment publications

When a consumer must distinguish a library fragment write from a visit to the same fragment, import
`isMagicScrollPublication` from `@devzwo/ngx-magic-scroll` and call it with
`router.currentNavigation()` at `NavigationStart`. It returns `true` for the library's qualifying
imperative replacement, including an attempt later rejected by a guard; it does not report the
original cause or navigation success. A `false` result is not an instruction to open, scroll, focus,
or navigate. Do not copy private marker fields or infer origin from a matching URL. This API is
unreleased in this change: check installed declarations first, and on older versions handle only
explicit application actions. See the [event matrix](../../docs/src/content/docs/concepts/url-state-and-navigation.md#classify-a-fragment-publication),
[observer recipe](../../docs/src/content/docs/recipes/scroll-to-anchor.md#classify-fragment-publication),
and [Navigation demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/navigation).

## Public API and migration

The package exports `MagicScrollDirective`, `ScrollAnchorDirective`, `provideMagicScroll` and
`isMagicScrollPublication`,
plus the consumer-facing types `MagicScrollOptions`, `MagicScrollToOptions`,
`MagicScrollRestorationStatus`, `MagicScrollWaitForAnchorOptions`,
`MagicScrollWaitForAnchorResult`, `ScrollSource`, `ScrollResource` and `ScrollDataSource`. Low-level
services, automatic directives, configuration internals and reactive helpers are implementation
details and cannot be imported from the package.

Replace the former combination of scroll-spy, first-data, data-change and resize directives with
`magicScroll`. Pass the resource instead of a resource adapter, move options to
`provideMagicScroll`/`scrollOptions`, and use `scroll.scrollTo()` instead of locating a scroll
container manually. The existing scroll implementation remains internal to the facade.

## Demo and verification

Routed examples demonstrate document synchronization, asynchronous navigation restoration, Material `mat-drawer-container` with pagination, master–detail document scrolling with a measured sticky header, and delayed lazy loading. Options are presented inside these demos.

`pnpm test:ci` enforces 100% statements, branches, functions and lines per library implementation file. E2E scenarios cover fragment synchronization, in-flight navigation protection, query parameter preservation, asynchronous restoration, browser history, reload, resize, drawer toggling, pagination and responsive grids.

[Documentation and API](https://devzwo.github.io/ngx-magic-scroll/) · [AI Agent Guide](ai/usage.md) · [llms.txt Index](https://devzwo.github.io/ngx-magic-scroll/llms.txt) · [Changelog](CHANGELOG.md) · [Source and issues](https://github.com/devZWO/ngx-magic-scroll)

MIT, copyright 2026 devZWO GmbH.

Two internal helpers are adapted from ngxtension 7.3.1 under the MIT license. See [THIRD_PARTY_NOTICES.txt](./THIRD_PARTY_NOTICES.txt) for their origin, local changes and original license.

Production builds retain the original MIT notice in the JavaScript bundle for license extraction. Applications redistributing this code must retain its copyright and license notices, including when minifying or rebundling it.
