# ADR-0003 · Represent reading positions with a public anchor and signed displacement

- Status — Reconstructed
- Related principles — DP-02, DP-04, DP-13, DP-14

This record awaits explicit project owner confirmation. The capture and restore operations already exist in [PR #52](https://github.com/devZWO/ngx-magic-scroll/pull/52).

## Context

A reader is partway through a long section when the application changes from a grid to a list. Earlier items now occupy more space. The same document offset can show another section. Returning to the heading of the correct section also loses the reader's progress.

[Issue #5](https://github.com/devZWO/ngx-magic-scroll/issues/5) describes the long-section problem during automatic layout correction. [Issue #48](https://github.com/devZWO/ngx-magic-scroll/issues/48) extends that reasoning to explicit layout switches before a debounced fragment update has caught up.

## Decision under review

Retain a portable reading position composed of a public content identity and a signed distance in CSS pixels. Measure the selected public anchor's top relative to the current reading line. When the measured target is local, resolve its eligible public ancestor and measure that ancestor. Pairing the ancestor's ID with the field's geometry would shift the destination on restore.

For example, `{ anchor: 'article-42', displacement: -420.5 }` places the anchor's top 420.5 CSS pixels above the reading line. After a header resize, calculate the new reading line before applying the saved displacement. Limit the resulting scroll position to what the browser can reach. Keep the original value useful for a later layout.

## Alternatives and evidence

**Documented at the time.** Issue #48 identifies the shortcomings of absolute offsets and heading-only alignment. It also assigns ownership of the snapshot and geometry to capture and restore, leaving visit management to separate work. The merged change records the resulting representation.

**Retrospective assessment.** Storing a percentage of the document would tie progress to unrelated content above and below the reader. A percentage within the section would still shift if the section grew below the reading line. These comparisons are present-day analysis. The linked sources do not establish that either alternative was formally rejected.

## Consequences

The application can preserve location across a layout change without a Router transition. Identity distinguishes adjacent cards that share a top edge. This requires stable content IDs, fresh geometry and an association with the correct document and logical region. The caller supplies that association. A pixel distance cannot promise the same sentence after arbitrary edits or text reflow.

## Scope and non-decisions

This decision leaves storage, visit identity and automatic replay to [#27](https://github.com/devZWO/ngx-magic-scroll/issues/27). Explicit return selection belongs to [#29](https://github.com/devZWO/ngx-magic-scroll/issues/29). The snapshot grants no permission to fetch data, change filters, choose a fallback or transfer focus.

## Related material

[POS-01](../../../openspec/specs/reading-position/spec.md#requirement-pos-01-snapshot-identity), [POS-02](../../../openspec/specs/reading-position/spec.md#requirement-pos-02-exact-position-restore). See the [index](README.md), [design principles](../design-principles.md), [matrix rows EFF-05, EFF-06, DST-03, DST-04 and DST-08](../navigation-behavior.md) and [position guide](../../src/content/docs/concepts/position-preservation.md). Regression examples cover [signed fractions and card identity][card], [public ancestor geometry][ancestor] and [fractional scroll limits][limit].

[card]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L397
[ancestor]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L528
[limit]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1050
