# ADR-0008 · Keep logical regions independent of physical scrollports

- Status — Accepted
- Date — 2026-12-29
- Related principles — DP-07, DP-12, DP-14

## Context

Responsive layout can move scrolling from a panel to the document. Two regions may share the same physical scrollport, and an old event can arrive after a rebind.

## Decision

Use the owning directive as the boundary for anchor lookup, measurement, waits and pending movement. Re-evaluate the physical container when the layout changes. Bind listeners and delayed-event suppression to the relevant port. Release resources when the region disappears.

Logical region ownership does not imply exclusive ownership of shared resources. Operations affecting a shared scrollport, document focus, URL or history entry must account for competing effects across regions. Independent regional work may continue concurrently where no such conflict exists.

## Alternatives and evidence

The [rebinding case](https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L926) verifies publication on the first independent scroll after rebinding. The same suite exercises [simultaneous waits in separate regions](https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1150).

Using a global registry keyed only by ID lets a nested region steal a target. Using only the scrollport as identity conflates independent regions and loses continuity during reflow.

## Consequences

Region isolation costs explicit ownership checks and listener cleanup. An event on a new port must not be suppressed because its coordinates match an older port.

## Scope and non-decisions

This decision leaves the strategy for resolving competing movements on a shared scrollport open. No persistent cross-visit region identifier is introduced. Applications associate stored snapshots with the correct document and logical region.

## Related material

[REG-02](../../../openspec/specs/regional-lifecycle/spec.md#requirement-reg-02-independent-wait-slots), [REG-03](../../../openspec/specs/regional-lifecycle/spec.md#requirement-reg-03-region-lifetime), [POS-01](../../../openspec/specs/reading-position/spec.md#requirement-pos-01-snapshot-identity). See [matrix rows INT-12, INT-13, INT-18](../navigation-behavior.md), the [design principles](../design-principles.md) and the [ADR index](README.md).
