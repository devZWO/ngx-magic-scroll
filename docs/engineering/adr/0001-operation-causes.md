# ADR-0001 · Distinguish movement from publication

- Status — Accepted
- Date — 2026-12-29
- Related principles — DP-03, DP-06, DP-11

## Context

A reader reveals an offscreen control to recover from an unavailable link. The browser emits a scroll event. Publishing the control as a new destination could replace the very link that explains the unavailable state.

## Decision

For each operation, identify what triggered it, what it is meant to achieve and which effects it may cause, including delayed effects. Observing a position or publishing a fragment alone cannot initiate navigation. Further effects require an explicit command or a previously enabled policy.

A scroll event can arise in several contexts. The following examples illustrate the different intents.

- **Measurement** updates the live reading position.
- **Publication** records a public position in the URL when permitted.
- **Navigation** moves toward a requested destination.
- **Restoration** returns to an existing destination or reading position.
- **Layout correction** preserves the reading context as geometry changes.
- **Reveal** brings a control into view when needed. A scroll event caused by `reveal()` may prompt measurement, but the operation leaves focus, the URL, history and public restoration status unchanged.

## Alternatives and evidence

[Issue #31](https://github.com/devZWO/ngx-magic-scroll/issues/31) reports a fragment overwritten after reveal. [Issue #34](https://github.com/devZWO/ngx-magic-scroll/issues/34) records a nested anchor replacing a deliberate destination after smooth motion.

Deriving intent from the latest fragment loses the distinction between visiting a destination and reporting it. Muting all subsequent scroll events avoids a loop but also hides a later independent gesture.

## Consequences

Each operation needs an explicit set of effects and a point at which measurement or publication resumes. Consumers can reveal recovery UI without losing the link. Verify the first independent scroll as well as the absence of an immediate write.

## Extending this decision

The examples are open-ended. As new use cases arise, extend this record with additional causes, intents, operations, perspectives, strategies and consequences. For each addition, explain which effects the user expects and which would interfere with other operations. A new example does not by itself authorize a new effect.

Date clarifications in place. If a proposal changes the decision itself, follow the [ADR review process](README.md#adr-review-and-acceptance) and link the replacement decision in both directions.

## Scope and non-decisions

Router scheduling belongs to [ADR-0007](0007-router-coordination.md). This decision leaves both the internal representation and any public classification API open. The proposed public contract is tracked separately in the [#45 OpenSpec change](../../../openspec/changes/identify-magic-scroll-publications/proposal.md); it does not revise this accepted decision.

## Related material

[NAV-03](../../../openspec/specs/anchor-navigation/spec.md#requirement-nav-03-reveal-in-place), [PUB-01](../../../openspec/specs/fragment-publication/spec.md#requirement-pub-01-observation-and-publication), [PUB-02](../../../openspec/specs/fragment-publication/spec.md#requirement-pub-02-control-of-pending-writes). See [matrix rows EFF-02, EFF-07, EFF-08, INT-14, INT-15](../navigation-behavior.md), the [design principles](../design-principles.md) and the [ADR index](README.md).
