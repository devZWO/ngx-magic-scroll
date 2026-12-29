# ADR-0005 · Limit authority to the lifetime of a request

- Status — Accepted
- Date — 2026-12-29
- Related principles — DP-01, DP-07, DP-12

## Context

A new destination can arrive while a scroll animation, observer or rendering callback for a previous one is still queued. A valid older restore can also be interrupted accidentally by a malformed replacement.

## Decision

A newer request supersedes existing work only when it is eligible to compete for the same effect within the relevant context and has precedence under the applicable policy. Independent operations may continue concurrently. Cancellation ends a request's authority to produce further effects without implicitly reversing effects that have already occurred.

Keep cancellation scoped to the operation and region. Recheck ownership before each delayed effect. Once cancelled or superseded, a request may report its outcome and release its own resources. Prevent its callbacks from moving, publishing, focusing or cancelling a successor.

## Alternatives and evidence

[Issue #2](https://github.com/devZWO/ngx-magic-scroll/issues/2) identifies late restoration after user movement. [Issue #46](https://github.com/devZWO/ngx-magic-scroll/issues/46) describes wait replacement. The [facade cases](../../../projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts) distinguish pre-aborted input from an admitted replacement.

Global last-call-wins cancels independent waits. Checking once at registration leaves a race after cancellation. A single global busy flag also hides interaction in other regions.

## Consequences

Each operation needs a clear owner, end condition and cleanup. After partial movement, future corrections must use the actual position. A ready result from an independent wait cannot revive a cancelled navigation.

## Scope and non-decisions

The record leaves token choice and scheduling details to implementation. The [design rules](../design-principles.md#resolve-a-conflict) govern priority among valid actions.

## Related material

[POS-03](../../../openspec/specs/reading-position/spec.md#requirement-pos-03-restore-lifetime), [REG-02](../../../openspec/specs/regional-lifecycle/spec.md#requirement-reg-02-independent-wait-slots), [REG-03](../../../openspec/specs/regional-lifecycle/spec.md#requirement-reg-03-region-lifetime). See [matrix rows INT-05, INT-06, INT-07, INT-10, INT-11, INT-18](../navigation-behavior.md), the [design principles](../design-principles.md) and the [ADR index](README.md).
