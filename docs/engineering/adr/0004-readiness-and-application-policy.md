# ADR-0004 · Leave content policy with the application

- Status — Reconstructed
- Related principles — DP-05, DP-08, DP-12

## Context

A destination is absent. Its data may still be loading, an accordion may be closed, a filter may hide it, or access may have been withdrawn. Each case can produce the same DOM.

## Decision under review

The application decides whether it may fetch, expand or reveal content and when to stop. The library can wait for an eligible measurable element in the region. A ready result describes one moment. Before moving, recheck the application request and resolve the target again.

## Alternatives and evidence

**Evidence.** [Issue #46](https://github.com/devZWO/ngx-magic-scroll/issues/46) distinguishes readiness of a data source from readiness of an element. [Issue #26](https://github.com/devZWO/ngx-magic-scroll/issues/26) describes application-selected recovery after a missing destination.

**Retrospective assessment.** A fixed delay fails on slower renders and waits unnecessarily on fast ones. Automatically opening every matching ancestor would impose domain policy and could undo a deliberate user action.

## Consequences

Callers manage cancellation, deadlines and fallback. They can abandon an obsolete wait without an unexpected focus or URL change. The task may remain pending until an appropriate signal arrives.

## Scope and non-decisions

This leaves [target preparation](https://github.com/devZWO/ngx-magic-scroll/issues/28) open. It adds no requirement to load data, relax filters or infer deletion from a timeout.

## Related material

[REG-01](../../../openspec/specs/regional-lifecycle/spec.md#requirement-reg-01-readiness-without-navigation), [REG-02](../../../openspec/specs/regional-lifecycle/spec.md#requirement-reg-02-independent-wait-slots), [NAV-03](../../../openspec/specs/anchor-navigation/spec.md#requirement-nav-03-reveal-in-place). See [matrix rows EFF-02, EFF-03, INT-13](../navigation-behavior.md), the [design principles](../design-principles.md) and the [ADR index](README.md).
