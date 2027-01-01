import type { APIRoute } from 'astro';
import packageJson from '../../../projects/ngx-magic-scroll/package.json';

/**
 * Generates the plain-text documentation index and current public API links for language-model clients.
 *
 * @returns A `text/plain` response containing the package guide, recipes, and API reference entries.
 */
export const GET: APIRoute = () => {
  const content = `# @devzwo/ngx-magic-scroll (v${packageJson.version})

> Angular signal utilities for anchor scrolling, URL synchronization, and layout-preserving position restoration.

## Documentation Entry Points

- [Agent Guide](/ngx-magic-scroll/ai/usage.md): Concise integration rules, recipes decision guide, and upgrade instructions.
- [Getting Started](/ngx-magic-scroll/getting-started.md): Installation, quick start, and basic setup.
- [Changelog](/ngx-magic-scroll/CHANGELOG.md): Latest release is v${packageJson.version}; includes local reading targets, \`MagicScrollDirective.liveAnchor()\`, and upgrade guidance from 1.5.4.

## Local Reading Targets and Public Fragments (v1.6.0+)

- Mark an explicit target with \`scrollAnchorVisibility="local"\` to keep it eligible for reading-position measurement and layout preservation without exposing its ID in the URL. The default is \`public\`.
- Local targets publish and restore through the nearest eligible public DOM ancestor in the same scroll region. A recognized incoming local fragment without such an ancestor does not scroll or write a fragment.
- Use \`liveAnchor()\` for the measured reading target and \`activeAnchor()\` for fragment-related state.
- \`resolvePublicAnchor(id)\` returns the current public ID or \`null\` without scrolling, focusing, writing URL/history, or waiting. Use it only when installed declarations expose the method; no minimum release is assigned before publication. If unavailable, choose an application-known public destination or omit the link.
- [Local Anchors recipe](/ngx-magic-scroll/recipes/local-anchors.md): Complete typed example, routing behavior, and interactive demo.

## Classify Fragment Publications (Unreleased)

- Use \`isMagicScrollPublication(router.currentNavigation())\` only synchronously at \`NavigationStart\` and only when the installed package declarations export the function.
- \`true\` identifies a qualifying Magic Scroll fragment-publication attempt, including one a guard later rejects; it does not identify the cause or success.
- \`false\` is not an instruction to open, scroll, focus, or navigate. Do not infer publication origin from URL equality or reproduce private marker fields.
- Older installations should handle only explicit application actions. For an app link, use \`RouterLink\` with a link-specific \`[info]\` object. At \`NavigationEnd\` check the successful navigation ID, object identity and final destination. A skipped click must never claim a later query change.
- [URL and navigation concept](/ngx-magic-scroll/concepts/url-state-and-navigation.md): Event matrix and limits.
- [Fragment publication recipe](/ngx-magic-scroll/recipes/scroll-to-anchor.md#classify-fragment-publication): Complete typed Router observer.

## Reveal Rendered Content without Navigation (v1.5.0+)

- Use \`scroll.reveal(target)\` for an application-selected, already rendered target that must not replace the current fragment or history entry. It scrolls instantly inside the owning region and does not wait for data, move focus, or change restoration status.
- For an asynchronous missing-target fallback, recheck the pending destination and revision after render. For a return-to-control flow, validate the history-entry identity and matching restored destination/revision, then focus the control separately.
- [Reveal recipe section](/ngx-magic-scroll/recipes/scroll-to-anchor.md#reveal-an-application-selected-fallback): Type-checked fallback and return examples.

## Wait for a Rendered Anchor

- Use MagicScrollDirective.waitForAnchor() when data is ready but a conditional target is not yet rendered or measurable. It reports readiness without scrolling, focusing, loading data, changing URL/history, or changing restoration state.
- Each wait requires an AbortSignal; results are ready, cancelled, or superseded. The newest request wins per region, while missing targets remain pending without a timeout; abort when the application no longer needs to wait.
- Use this only when the installed package declarations expose the method. Older releases do not include it; no minimum version is assigned until the release mapping is known.
- [Wait for a rendered anchor recipe](/ngx-magic-scroll/recipes/wait-for-anchor.md): Typed lifecycle, cleanup, and a superseded request example.

## Sorting and Responsive Grids (v1.3.0+)

- [Responsive Grid recipe](/ngx-magic-scroll/recipes/responsive-grid.md): In a continuous document, use \`restoreOnDataChange: false\` and \`preserveOnLayoutChange: false\` on the sortable region and preserve the fragment on the query update. Keep \`scrollSource\` for deep links and Back/Forward.
- [Responsive Reading Position](/ngx-magic-scroll/concepts/responsive-reading-position.md): Keep the same card across breakpoints. For an independent list that should return to the top, call \`resetToStartAfter(update)\` from the user action, not on query changes or history replay. Only the list's scroll container resets; focus stays put.

## Explicit Reading Position

- Use \`capturePosition()\` before a layout switch and \`restorePosition(snapshot, { signal })\` in the same logical region. The JSON snapshot contains the public anchor ID and signed CSS-pixel displacement; capture can return null.
- Restore waits for the exact public anchor and returns completed, clamped, cancelled, or unavailable without moving focus or editing URL/history. It does not persist the snapshot or recover the same text after arbitrary reflow.
- Use these methods only if the installed declarations expose them. \`scrollTo()\` is not equivalent. See the [layout-switch recipe](/ngx-magic-scroll/recipes/reading-position.md).

## Resume Reading on Back and Forward (Unreleased)

- Enable \`historyPosition: { regionKey: 'document-reader' }\` only when the installed declarations expose the option. The same URL can represent different saved positions, one per entry; fresh links and reloads still use the public fragment.
- Enable one history owner per physical scrollport at each breakpoint. Automatic positioning waits for usable data from a bound \`scrollSource\` and a measurable anchor. Let the Router handle guard rollback.
- Use an optional signal-backed \`isAnchorAbsent\` only to confirm absence from complete, successful data. A cancelled restore never falls back. On older installs use normal fragment restoration, not manual history offsets.
- [History reading position recipe](/ngx-magic-scroll/recipes/history-reading-position.md) and [MagicScrollOptions.historyPosition](/ngx-magic-scroll/api/interfaces/magicscrolloptions.md#historyposition).

## Migration Guides

- [v1.0 to v1.1](/ngx-magic-scroll/migrations/v1.0-to-v1.1.md): Upgrade guide for v1.1.0 layout preservation and focus navigation.
- [v0.0.1-rc.2 to v1.0.0](/ngx-magic-scroll/migrations/v0.0.1-rc.2-to-1.0.0.md): Upgrade guide for v1.0.0 fragment routing and explicit anchors.
- [v0.0.1-rc.1 to v0.0.1-rc.2](/ngx-magic-scroll/migrations/v0.0.1-rc.1-to-0.0.1-rc.2.md): Upgrade guide for v0.0.1-rc.2 reading zones and interaction cancellation.

## Concepts

- [Anchors & Selection](/ngx-magic-scroll/concepts/anchors.md): Implicit ID scanning vs explicit [scrollAnchor].
- [Data Readiness & Restoration](/ngx-magic-scroll/concepts/data-readiness-and-restoration.md): Asynchronous data handling with signals and resources.
- [Position Preservation](/ngx-magic-scroll/concepts/position-preservation.md): Preserving scroll position during layout reflows and dynamic content.
- [URL State & Navigation](/ngx-magic-scroll/concepts/url-state-and-navigation.md): Fragment synchronization and browser history coordination.

## Recipes

- [Scroll to Anchor](/ngx-magic-scroll/recipes/scroll-to-anchor.md): Programmatic scrolling with focus management and a \`reveal()\` fallback example.
- [Local Anchors](/ngx-magic-scroll/recipes/local-anchors.md): Keep editor fields as reading targets while sharing their public section.
- [Return to List](/ngx-magic-scroll/recipes/return-to-list.md): Restoring scroll state when returning to paginated or dynamic views.
- [rxResource Integration](/ngx-magic-scroll/recipes/rx-resource.md): Binding Angular 22 experimental rxResource.
- [NgRx Signal Store](/ngx-magic-scroll/recipes/ngrx-signal-store.md): Integration with @ngrx/signals state.
- [TanStack Query](/ngx-magic-scroll/recipes/tanstack-query.md): Binding TanStack Angular Query experimental resources.
- [Sticky Master-Detail](/ngx-magic-scroll/recipes/sticky-master-detail.md): Dynamic header measurement and split scrolling.
- [Material Drawer](/ngx-magic-scroll/recipes/material-drawer.md): Integration with Angular Material drawer containers.
- [Paginated Lists](/ngx-magic-scroll/recipes/paginated-lists.md): Managing scroll restoration with appended pages.
- [Wait for a rendered anchor](/ngx-magic-scroll/recipes/wait-for-anchor.md): Wait without navigation, then scroll only when the application chooses.
- [Fragment publication classification](/ngx-magic-scroll/recipes/scroll-to-anchor.md#classify-fragment-publication): Observe a public publication attempt during \`NavigationStart\`.

## API Reference

- [isMagicScrollPublication](/ngx-magic-scroll/api/functions/ismagicscrollpublication.md): Classifies a current Router navigation as a fragment-publication attempt.
- [MagicScrollDirective](/ngx-magic-scroll/api/classes/magicscrolldirective.md): Main scroll directive facade, including \`scrollTo()\`, \`reveal()\`, \`liveAnchor()\`, and \`resolvePublicAnchor()\`.
- [MagicScrollDirective resolvePublicAnchor](/ngx-magic-scroll/api/classes/magicscrolldirective.md#resolvepublicanchor): Read-only lookup for a current public anchor ID.
- [MagicScrollDirective waitForAnchor](/ngx-magic-scroll/api/classes/magicscrolldirective.md#waitforanchor): Waits for an anchor without scrolling or navigating.
- [MagicScrollDirective capturePosition](/ngx-magic-scroll/api/classes/magicscrolldirective.md#captureposition): Measures a public anchor relative to the reading line.
- [MagicScrollDirective restorePosition](/ngx-magic-scroll/api/classes/magicscrolldirective.md#restoreposition): Abortable realignment after layout changes, without navigation.
- [MagicScrollPosition](/ngx-magic-scroll/api/interfaces/magicscrollposition.md): Snapshot contract.
- [MagicScrollRestorePositionOptions](/ngx-magic-scroll/api/interfaces/magicscrollrestorepositionoptions.md): Required signal and optional behavior.
- [MagicScrollRestorePositionResult](/ngx-magic-scroll/api/type-aliases/magicscrollrestorepositionresult.md): Explicit restore outcomes.
- [ScrollAnchorDirective](/ngx-magic-scroll/api/classes/scrollanchordirective.md): Explicit anchor directive.
- [ScrollAnchorVisibility](/ngx-magic-scroll/api/type-aliases/scrollanchorvisibility.md): Visibility type for public and local explicit anchors.
- [provideMagicScroll](/ngx-magic-scroll/api/functions/providemagicscroll.md): Root and region configuration provider.
- [MagicScrollOptions](/ngx-magic-scroll/api/interfaces/magicscrolloptions.md): Configuration options contract.
- [MagicScrollToOptions](/ngx-magic-scroll/api/type-aliases/magicscrolltooptions.md): Programmatic scroll options contract.
- [MagicScrollWaitForAnchorOptions](/ngx-magic-scroll/api/type-aliases/magicscrollwaitforanchoroptions.md): Abort signal and optional user-interaction cancellation.
- [MagicScrollWaitForAnchorResult](/ngx-magic-scroll/api/type-aliases/magicscrollwaitforanchorresult.md): Readiness, cancellation, and supersession outcomes.
- [ScrollSource](/ngx-magic-scroll/api/type-aliases/scrollsource.md): Bound data sources.
- [ScrollResource](/ngx-magic-scroll/api/interfaces/scrollresource.md): Resource contract.
- [ScrollDataSource](/ngx-magic-scroll/api/interfaces/scrolldatasource.md): State data source contract.
- [AnchorSelectionMode](/ngx-magic-scroll/api/type-aliases/anchorselectionmode.md): Selection mode enum.
- [Readme](/ngx-magic-scroll/api/readme.md): API reference readme.
`;

  return new Response(content, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
    },
  });
};
