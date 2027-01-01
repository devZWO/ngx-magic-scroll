# ADR-0007 · Coordinate fragment replacement with the Angular Router

- Status — Accepted
- Date — 2026-12-29
- Related principles — DP-03, DP-06, DP-09, DP-11

## Context

A reader scrolls while a route guard is asking whether to leave. A debounced fragment write that starts another navigation can supersede the guard or overwrite the destination after a redirect.

## Decision

Fragment publication is subordinate to an active application navigation. It must not supersede that navigation or its redirects. Deferred publication must be revalidated against the current navigation context before execution. URL equality alone does not establish that two visits are identical.

After the Router settles, check the latest deferred value against the active route and history entry. Respect the destination selected by history traversal even if the fragment repeats. When replacing the current fragment, preserve unrelated entry state and query parameters.

## Alternatives and evidence

[Issue #17](https://github.com/devZWO/ngx-magic-scroll/issues/17) records interference with guards and resolvers. [Issue #3](https://github.com/devZWO/ngx-magic-scroll/issues/3) describes subsequent Router navigation. [Router tests](../../../projects/ngx-magic-scroll/src/lib/navigation/navigation.spec.ts) cover cancellation, redirects and repeated fragments.

Writing immediately risks cancelling user navigation. Dropping every deferred value leaves a stale fragment when the guard cancels departure. Comparing URL strings alone cannot distinguish two visits.

## Consequences

The writer must track obsolete work through Router settlement and teardown. A cancelled departure may still allow publication on the old route. A different activated destination must remain intact.

## Scope and non-decisions

This covers replacement of the current entry. The public classifier in [#45](https://github.com/devZWO/ngx-magic-scroll/issues/45) remains a separate, proposed contract in the [OpenSpec change](../../../openspec/changes/identify-magic-scroll-publications/proposal.md). The policy for new entries and return selection also remain separate work.

## Related material

[PUB-01](../../../openspec/specs/fragment-publication/spec.md#requirement-pub-01-observation-and-publication), [PUB-03](../../../openspec/specs/fragment-publication/spec.md#requirement-pub-03-router-coordination), [NAV-05](../../../openspec/specs/anchor-navigation/spec.md#requirement-nav-05-incoming-fragment-restoration). See [matrix rows EFF-08, INT-19, INT-21](../navigation-behavior.md), the [design principles](../design-principles.md) and the [ADR index](README.md).
