# ADR-0002 · Separate local movement from public identity

- Status — Reconstructed
- Related principles — DP-04, DP-05, DP-07

## Context

An editor contains a field far below its containing section. A reader needs the field in view now and a link that still works after the editor closes.

## Decision under review

Give an anchor a visibility policy. Keep the actual local element for deliberate movement and live tracking. Resolve the nearest eligible public ancestor in the same region for a public fragment or snapshot. For a snapshot, measure that ancestor too. A missing public ancestor supplies no public identity.

## Alternatives and evidence

**Evidence.** [Issue #41](https://github.com/devZWO/ngx-magic-scroll/issues/41) describes temporary editor fields. [Issue #47](https://github.com/devZWO/ngx-magic-scroll/issues/47) calls for consistent identity resolution when preparing a link without moving the viewport.

**Retrospective assessment.** Removing local fields from lookup loses positioning precision. Publishing every field makes links depend on temporary DOM. Resolving ancestors independently in every API lets sharing and capture disagree.

## Consequences

The active fragment and the live field may differ. Consumers must select the right signal and supply stable public anchors. A recognized incoming local target follows the ancestor rule without having to reconstruct the editor.

## Scope and non-decisions

Visibility does not grant access. Applications own permissions and links for content that has yet to render. [ADR-0003](0003-anchor-relative-reading-positions.md) covers geometry.

## Related material

[NAV-01](../../../openspec/specs/anchor-navigation/spec.md#requirement-nav-01-explicit-movement), [NAV-04](../../../openspec/specs/anchor-navigation/spec.md#requirement-nav-04-public-identity-lookup), [NAV-05](../../../openspec/specs/anchor-navigation/spec.md#requirement-nav-05-incoming-fragment-restoration), [POS-01](../../../openspec/specs/reading-position/spec.md#requirement-pos-01-snapshot-identity). See [matrix rows EFF-04, DST-07, DST-08, DST-09](../navigation-behavior.md), the [design principles](../design-principles.md) and the [ADR index](README.md).
