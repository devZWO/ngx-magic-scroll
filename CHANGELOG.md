# Changelog

## Unreleased

### Features

- Expose `isMagicScrollPublication(navigation)` to classify a Magic Scroll fragment-publication attempt synchronously at `NavigationStart`. It does not report the cause or outcome; `false` is not an instruction to open, scroll or focus. The [Navigation demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/navigation) compares publication and app-link flows.
- Opt in to per-entry reading-position restoration on browser Back/Forward with `MagicScrollOptions.historyPosition` ([#27](https://github.com/devZWO/ngx-magic-scroll/issues/27)). Restoration waits for the application’s `scrollSource` and a measurable anchor. Duplicate URLs can resume different positions without changing public links, focus, or unrelated history state. See the [Document demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/document) and [integration recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/history-reading-position/).

- Add `MagicScrollDirective.resolvePublicAnchor(id)` to query the current public ID for a public or local target without scrolling, focusing, writing URL/history, or waiting for rendering. Applications remain responsible for creating and displaying the share link.
- Add `MagicScrollDirective.waitForAnchor()` with a required `AbortSignal`, per-region latest-wins behavior, opt-in user-interaction cancellation, and `ready` / `cancelled` / `superseded` results. Waiting does not navigate, scroll, focus, load data, or alter restoration state.
- Add a typed [wait-for-anchor recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/wait-for-anchor/) and a delayed-render Material Drawer demo flow.
- Add `capturePosition()` and abortable `restorePosition()` for JSON reading-position snapshots in the same region across app-controlled layout changes. Restore preserves the signed public-anchor distance or clamps to the nearest scroll limit without moving focus or writing URL/history. The [layout-switch recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/reading-position/) and Responsive Grid demo cover the workflow (#48).

### Integrating reading history (#27)

No migration is required when `historyPosition` is off. When enabling it, assign one owner per scrollport, bind `scrollSource` to usable data and retire any competing Back/Forward scroll handler for that region. A new visit keeps its own position even when the application copies history state. If a guard rejects a fragment update on the same entry, enabled regions keep tracking without replaying the fragment. Disabling the last region stops progress writes, including pending saves and rollback repairs. Angular still controls history rollback. Review the [integration and migration notes](https://devzwo.github.io/ngx-magic-scroll/recipes/history-reading-position/#integrating-with-the-router) for overlapping restoration, guard cancellation and browser defaults.

## Release v1.6.0 (2026-12-23)

### Features

- Add opt-in local anchors with `scrollAnchorVisibility="local"` and the exported `ScrollAnchorVisibility` type. Local fields remain eligible reading and layout-preservation targets, while the default remains `public`.
- Expose the read-only `MagicScrollDirective.liveAnchor()` signal for the measured reading target; `activeAnchor()` continues to represent the fragment-related anchor.
- Add a [local anchors recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/local-anchors/) and an [interactive demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/local-anchors) showing the live field position separately from the shareable URL fragment.

### Behavioral Changes

- Publish and restore local targets through the nearest eligible public ancestor in the same scroll region. A recognized incoming local fragment is replaced with that public section; if no eligible public ancestor exists, the URL is left unchanged and the incoming local target does not scroll.
- `scrollTo()` keeps a local field as its position target and focuses it only when requested. Layout preservation tracks the actual target, while `reveal()` remains URL-, focus-, and restoration-status-neutral.

### Upgrading from 1.5.4

No code changes are required. Existing anchors remain public by default. Opt into local behavior with `scrollAnchorVisibility="local"`; use `liveAnchor()` for the current measured reading target and `activeAnchor()` for fragment-related state. A local target needs a rendered, eligible public ancestor in its region to produce a shareable fragment.

## Release v1.5.4 (2026-12-06)

### Bug Fixes & Behavioral Changes

- Align the requested section below the sticky header when native same-document smooth scrolling finishes, even if content above the destination changes during the animation.
- Cancel the in-progress scroll animation as soon as the user scrolls with the mouse wheel or starts a newer fragment navigation, so the old destination no longer pulls the viewport back.
- Keep the requested section fragment when the layout shifts just after native smooth scrolling without moving the scroll container ([#38](https://github.com/devZWO/ngx-magic-scroll/issues/38)). This does not add a scroll correction when `preserveOnLayoutChange` is disabled.

## Release v1.5.3 (2026-12-06)

### Bug Fixes & Behavioral Changes

- Prevent unwanted scroll jumps from late layout changes after a passive sort, even when `preserveOnLayoutChange` has been re-enabled ([#35](https://github.com/devZWO/ngx-magic-scroll/issues/35)). The sort leaves focus unchanged, and layout preservation resumes for subsequent unrelated changes once the layout settles.

## Release v1.5.2 (2026-12-06)

### Bug Fixes & Behavioral Changes

- Preserve the requested section fragment, query parameters, and history entry during native same-document smooth scrolling ([#34](https://github.com/devZWO/ngx-magic-scroll/issues/34)). The animation aligns the section below the sticky header without letting the scroll spy replace its fragment with a nested anchor. Newer navigation and subsequent user scrolling still update the fragment normally.

## Release v1.5.1 (2026-12-05)

### Bug Fixes & Behavioral Changes

- Prevent delayed scroll-spy updates after `MagicScrollDirective.reveal()` from replacing the current URL fragment and history entry. Subsequent user scrolling and navigation continue to update the fragment normally.
- Update the URL fragment after a thumb drag or a track click clearly outside the thumb on a classic scrollbar while `reveal()` is still settling. Holding the thumb without moving it does not trigger a fragment update.

## Release v1.5.0 (2026-12-05)

### Features

- Add `MagicScrollDirective.reveal(target)` to synchronously expose an already rendered target in its owning region without changing the URL fragment, history entry, focus, or restoration status. It accepts eligible anchor strings and descendant `HTMLElement` targets, including ID-less controls.
- Add a [fallback reveal recipe](recipes/scroll-to-anchor.md#reveal-an-application-selected-fallback) and an [interactive reveal demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/reveal) for asynchronous missing-target and return flows.

### Upgrading from 1.4.0

No code changes are required. The new API is available from `1.5.0`; existing `scrollTo()` calls retain their behavior. `reveal()` does not wait for data or rendering, move focus, update the URL, or change restoration status. Recheck the relevant destination and restoration revision after rendering asynchronous fallbacks, and validate the history-entry identity and restored revision before a return-to-control flow. See the [reveal recipe](recipes/scroll-to-anchor.md#reveal-an-application-selected-fallback) for type-checked examples.

## Release v1.4.0 (2026-12-04)

### Features

- Expose `MagicScrollDirective.restorationStatus` as a read-only signal ([#24](https://github.com/devZWO/ngx-magic-scroll/issues/24)). Applications can distinguish pending, completed, and user-cancelled restoration and use the target and revision to identify stale asynchronous loading results.

## Release v1.3.0 (2026-12-02)

### Features

- Support responsive row-based grids ([#21](https://github.com/devZWO/ngx-magic-scroll/issues/21)): ordinary scrolling chooses the first eligible card in the relevant row in DOM order, while window, scroll viewport and header resizes retain the active card ID and its achievable distance from the reading line.
- Add `MagicScrollDirective.resetToStartAfter()` for explicitly resetting only the owning scroll container after a successful content update and a ready render, without moving focus.
- Add a [responsive grid demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/responsive-grid), a static [content-update comparison](https://devzwo.github.io/ngx-magic-scroll/concepts/responsive-reading-position/#choose-a-behavior-for-content-updates) and a [type-checked recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/responsive-grid/) covering both sorting contexts. Masonry and visual ordering that diverges from DOM order are not supported.

### Bug Fixes & Behavioral Changes

- Restore Back/Forward destinations after the source and DOM are ready even if the fragment is unchanged, and prevent older scroll-spy writes from replacing the restored history entry.
- With data and content-layout preservation disabled on a sortable region, a same-route query-only change remeasures after render without scrolling or moving focus. Spy updates preserve query parameters and replace, rather than add, a history entry.

### Upgrading from 1.2.0

No code changes are required. Existing options, defaults, and peer dependencies are unchanged. If you use responsive grids, check which card becomes active during ordinary scrolling and that the same card stays active when the column count changes. If you work around history restoration yourself, test Back/Forward between entries with the same fragment and different query state before removing the workaround. The [responsive grid recipe](https://devzwo.github.io/ngx-magic-scroll/recipes/responsive-grid/) shows how to opt into the new list reset.

## Release v1.2.0 (2026-11-11)

### Features

- Add `MagicScrollDirective.discardPendingPublication()` to drop a debounced scroll-spy URL update that has not been committed yet.
- Add `MagicScrollDirective.suspendPublication()` to pause scroll-spy URL publication during application-orchestrated navigation; it returns an idempotent resume function, and suspensions nest.
- Add the **Destinations** demo (`#/destinations`) showing kept destinations at the end of the document and with nested anchors, pausing and discarding publication, and an overlay flow with and without `suspendPublication()`; covered by cross-browser E2E tests.

### Bug Fixes & Behavioral Changes

- Fix #19: keep the destination of a deliberate navigation (`scrollTo()`, restored entry fragment, router fragment navigation) active while it overlaps the reading area. The scroll spy no longer replaces it with an earlier anchor at the end of the document, with a fully contained nested anchor, or after a repeated activation that would otherwise add a history entry. User scroll intent, any other scroll that moves the settled destination (for example a scrollbar drag), or leaving the reading area releases the destination.
- Discard a scheduled scroll-spy publication when a deliberate navigation starts, so stale scroll events cannot overwrite the new destination.

### Deprecations

- None.

### Breaking Changes

- None. Applications that relied on the scroll spy selecting an earlier anchor right after a deliberate navigation now keep the requested fragment until the user scrolls.

## Release v1.1.2 (2026-11-09)

### Bug Fixes & Behavioral Changes

- Fix #17: defer scroll-spy and `scrollTo()` fragment updates while a user Router navigation is in flight, preserving the latest reading position without canceling guards, resolvers or lazy route loading.

## Release v1.1.1 (2026-10-18)

### Features

- Bundle offline Markdown documentation (`ai/usage.md`, `getting-started.md`, concepts, recipes, migrations, changelog) directly in the npm distribution package.
- Provide machine-readable AI Agent Guide (`ai/usage.md`) and dynamic `llms.txt` ecosystem index for AI coding assistants.
- Add version-specific migration guides covering `v0.0.1-rc.1 -> v0.0.1-rc.2`, `v0.0.1-rc.2 -> v1.0.0`, and `v1.0.x -> v1.1.0` with verified Angular 22 before/after code transformations.
- Export raw Markdown documentation endpoints (`.md`) across all documentation routes.
- Add automated validation scripts for package archive structure, Markdown link resolution, version consistency, and Angular `ngc` recipe/migration snippet compilation.

### Bug Fixes & Behavioral Changes

- Fix duplicate H1 headings rendered on documentation pages in Starlight.

### Deprecations

- None.

### Breaking Changes

- None.

## Release v1.1.0 (2026-10-18)

### Features

- Add opt-in `preserveOnLayoutChange` configuration option to maintain section-relative scroll positions during asynchronous layout reflows (e.g., accordions, lazy images, form expansions).
- Preserve section-relative pixel displacement (`displacement`) across automatic layout corrections and data updates to keep the reader's exact reading position intact.
- Add accessible focus management (`focus: true`) to `scrollTo()` with temporary `tabindex="-1"` handling and completion coordination for smooth scrolling.
- Optimize layout reflow tracking using region-scoped `ResizeObserver` and `requestAnimationFrame` coalescing to prevent layout thrashing.
- Guard against scroll interruptions by deferring layout preservation during active smooth scrolling and skipping redundant sub-pixel (`< 1px`) scroll adjustments.
- Update demo application with layout preservation controls, accordion examples, accessible navigation toggles, and refreshed architecture documentation.

### Bug Fixes & Behavioral Changes

- None.

### Deprecations

- None.

### Breaking Changes

- None.

### Migration Guide

- See [Migration Guide: v1.0 to v1.1](docs/src/content/docs/migrations/v1.0-to-v1.1.md) for upgrade instructions and before/after code examples.

## Release v1.0.0

### Features

- Handle subsequent Angular router fragment navigations automatically after initial page load without requiring consumer coordination.
- Queue pending scroll targets and retry navigation via `MutationObserver` until asynchronous data and matching DOM elements are rendered.
- Tag scroll-spy navigation origins to distinguish internal fragment updates from external navigation and prevent navigation loops.
- Support browser history navigation (back/forward popstate) with scroll position restoration while preserving custom router history state.
- Support multiple anchor prefixes via `anchorPrefixes` array configuration.
- Add strict explicit anchor selection mode (`explicitOnly`) to restrict anchor resolution exclusively to `[scrollAnchor]` directives.
- Add parameter help tooltips and interactive anchor strategy toggles to the demo application.
- Integrate Mermaid architecture and lifecycle flow diagrams into the documentation.
- Add mascot branding in demo header and update favicons across docs and demo app.
- Expand test matrix and Playwright configuration with dedicated per-browser test suites.

### Bug Fixes & Behavioral Changes

- None.

### Deprecations

- None.

### Breaking Changes

- None.

### Migration Guide

- See [Migration Guide: v0.0.1-rc.2 to v1.0.0](docs/src/content/docs/migrations/v0.0.1-rc.2-to-1.0.0.md) for upgrade instructions and before/after code examples.

## Pre-Release v0.0.1-rc.2

### Features

- Track visible live sections in real time so position preservation during asynchronous data updates or resizing targets the current reading position.
- Keep the currently read section active in the scroll-spy until the next section begins, prioritizing fully contained sections within the reading area.
- Add `bottomOffset` and `activationThreshold` configuration options for granular control over active reading boundaries and trigger lines.
- Add active zone overlay in demo application to visualize active boundaries and exclusion zones.

### Bug Fixes & Behavioral Changes

- Cancel pending initial scroll restoration on user interaction (wheel, touch, navigation keys) prior to data readiness, while ignoring inputs in editable elements.
- Ensure programmatic `scrollTo()` continues to work as expected after user interruption.
- Improve server-side rendering (SSR) resilience when `ResizeObserver` or `defaultView` is not available.

### Deprecations

- None.

### Breaking Changes

- None.

### Migration Guide

- See [Migration Guide: v0.0.1-rc.1 to v0.0.1-rc.2](docs/src/content/docs/migrations/v0.0.1-rc.1-to-0.0.1-rc.2.md) for upgrade instructions and before/after code examples.

## Pre-Release v0.0.1-rc.1

The first public release preview. The public API is under review.

### Features

- Anchor scrolling through `magicScroll`, with automatic scroll-container detection, configurable offsets and header measurement.
- URL synchronization and initial scroll-position restoration.
- Scroll-position preservation when data or container dimensions change.
- Inheritable defaults through `provideMagicScroll`, with overrides per region or action and separate behavior for restoration and user interaction.
- Support for signals, plain input data, Angular resources and provider-neutral data sources.
- Optional anchor markers, explicit IDs through `scrollAnchor` and independent scoping for nested scroll regions.

### Bug Fixes & Behavioral Changes

- None.

### Deprecations

- None.

### Breaking Changes

- None.
