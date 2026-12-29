# ADR-0006 · Coordinate keyboard focus independently of movement

- Status — Accepted
- Date — 2026-12-29
- Related principles — DP-01, DP-06, DP-10

## Context

After activation from a keyboard-accessible control, the destination may already be visible. Conversely, repositioning after reflow should not take focus away from an active input.

## Decision

Make focus transfer an explicit option for deliberate anchor navigation. Resolve it separately from the decision to scroll. Verify the request and target before delayed transfer. Temporary focusability belongs to the operation and must be cleaned up.

The scroll target, focus recipient and public content identity represent separate responsibilities. They may refer to the same element or to different elements where supported by the applicable contract. Focus transfer must respect the current request, accessibility requirements and subsequent user interaction.

## Alternatives and evidence

[Issue #6](https://github.com/devZWO/ngx-magic-scroll/issues/6) requests opt-in focus, including visible targets. [Issue #26](https://github.com/devZWO/ngx-magic-scroll/issues/26) motivates moving the viewport while leaving focus under application control.

Focusing after every movement disrupts typing and restoration. Tying focus to a true movement result misses already visible targets. Requiring every consumer to coordinate focus duplicates animation and interruption handling.

## Consequences

A false movement result alone cannot tell callers whether focus moved. Review keyboard navigation and interruption with and without motion. An old completion must never steal focus from a newer action.

## Scope and non-decisions

The current recipient is the anchor. A [separate recipient](https://github.com/devZWO/ngx-magic-scroll/issues/49) needs its own contract. This decision grants no implicit focus on passive tracking or restoring a reading position.

## Related material

[NAV-02](../../../openspec/specs/anchor-navigation/spec.md#requirement-nav-02-focus-ownership), [NAV-03](../../../openspec/specs/anchor-navigation/spec.md#requirement-nav-03-reveal-in-place), [POS-02](../../../openspec/specs/reading-position/spec.md#requirement-pos-02-exact-position-restore). See [matrix rows EFF-01, EFF-02, INT-03, INT-04](../navigation-behavior.md), the [design principles](../design-principles.md) and the [ADR index](README.md).
