# ADR-0001 · Distinguish movement from publication

- Status — Reconstructed
- Related principles — DP-03, DP-06, DP-11

## Context

A reader reveals an offscreen control to recover from an unavailable link. The browser emits a scroll event. Publishing the control as a new destination could replace the very link that explains the unavailable state.

## Decision under review

Classify work by what initiated it. Measurement can update a live anchor. A permitted publication records a position. A link can request movement. Restoration consumes an existing destination. Layout correction preserves reading context. Only an enabled policy or an explicit command may start another effect.

## Alternatives and evidence

**Evidence.** [Issue #31](https://github.com/devZWO/ngx-magic-scroll/issues/31) reports a fragment overwritten after reveal. [Issue #34](https://github.com/devZWO/ngx-magic-scroll/issues/34) records a nested anchor replacing a deliberate destination after smooth motion.

**Retrospective assessment.** Deriving intent from the latest fragment loses the distinction between visiting a destination and reporting it. Muting all subsequent scroll events avoids a loop but also hides a later independent gesture.

## Consequences

Each operation needs an explicit set of effects and a point at which measurement or publication resumes. Consumers can reveal recovery UI without losing the link. Verify the first independent scroll as well as the absence of an immediate write.

## Scope and non-decisions

Router scheduling belongs to [ADR-0007](0007-router-coordination.md). No public classification API is selected here.

## Related material

[NAV-03](../../../openspec/specs/anchor-navigation/spec.md#requirement-nav-03-reveal-in-place), [PUB-01](../../../openspec/specs/fragment-publication/spec.md#requirement-pub-01-observation-and-publication), [PUB-02](../../../openspec/specs/fragment-publication/spec.md#requirement-pub-02-control-of-pending-writes). See [matrix rows EFF-02, EFF-07, EFF-08, INT-14, INT-15](../navigation-behavior.md), the [design principles](../design-principles.md) and the [ADR index](README.md).
