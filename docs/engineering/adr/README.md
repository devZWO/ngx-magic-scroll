# Architecture decision records

The index tracks the status of each decision. Numbers are stable references independent of order or priority. Only linked records have an ADR status.

The [principles](../design-principles.md) guide choices. An ADR explains why a durable choice is worth its costs. The [behavior matrices](../navigation-behavior.md) locate interactions and supporting tests. Keep detailed behavior in the applicable requirements and public contracts. Where sources conflict, identify the discrepancy for review.

## When to write an architecture decision record

Write an ADR when an architectural choice meets at least one of these criteria.

- It changes a fundamental boundary or assigns responsibility to a different owner.
- It affects several otherwise independent features.
- Reversing it would be costly or pose a substantial compatibility risk.
- It resolves a significant trade-off that future contributors need to understand.
- It changes one of the seven [binding design boundaries](../design-principles.md#how-to-apply-the-principles).

Use the [template](template.md) to explain one decision, its alternatives and consequences. Individual methods, pixel tolerances, routine browser workarounds and small refactorings usually belong in the contract, tests or code. Apply the criteria to the underlying decision even when the change itself is small.

## Decision index

Review each record individually. A closed issue provides context for a decision. Only explicit project owner confirmation establishes acceptance.

| ID                                                | Decision and rationale                                                                                                                                                        | Boundary                                                                                                                                                                                                        | Evidence and related rows                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [0001](0001-operation-causes.md)                  | **Accepted.** Distinguish cause, intent and permitted effects. The examples can grow as new operations and strategies emerge.                                                 | Correcting reflow preserves an existing context. The public classifier remains open; see the [#45 proposal](../../../openspec/changes/identify-magic-scroll-publications/proposal.md).                          | [#17], [#31], [#34], [#45] · DP-03, DP-11 · EFF-07, EFF-08, INT-14         |
| [0002](0002-public-and-local-anchors.md)          | **Accepted.** Distinguish precise local positioning from public content identity. Excluding local fields loses precision. Publishing them makes links depend on temporary UI. | Publication policy grants no access rights. Focus and storage have separate owners.                                                                                                                             | [#41], [#47] · DP-04, DP-05 · DST-07, DST-08, DST-09                       |
| [0003](0003-anchor-relative-reading-positions.md) | **Accepted.** Combine public identity with signed displacement so reflow can preserve progress inside long sections.                                                          | [ADR 0009](0009-history-return.md) covers persistence, return selection and fallback.                                                                                                                           | [#5], [#7], [#21], [#48], [PR #52] · DP-02, DP-13 · EFF-05, EFF-06, DST-03 |
| [0004](0004-readiness-and-application-policy.md)  | **Accepted.** The library may coordinate application-provided preparation. A missing element alone cannot distinguish delayed rendering, filtering and deletion.              | The application owns data, permissions, visibility and domain fallback. Preparation in [#28] remains a proposal.                                                                                                | [#26], [#46] · DP-05, DP-08 · EFF-03, DST-13                               |
| [0005](0005-request-lifetime.md)                  | **Accepted.** Only an eligible request with precedence can supersede competing work. Cancellation ends future effects without automatically undoing earlier ones.             | The principle leaves the choice of signals, revisions and tokens to implementation.                                                                                                                             | [#2], [#35], [#38], [#46] · DP-01, DP-12 · INT-05, INT-10, INT-18          |
| [0006](0006-focus-and-movement.md)                | **Accepted.** Distinguish the scroll target, focus recipient and public identity. A visible anchor can receive requested focus without movement.                              | Existing anchor focus and the separate recipient proposed in [#49] need distinct treatment.                                                                                                                     | [#6], [#26] · DP-10 · EFF-01, EFF-02, INT-04                               |
| [0007](0007-router-coordination.md)               | **Accepted.** Defer fragment writes during application navigation and redirects. Recheck the active route and history entry before publishing.                                | URL synchronization does not select a storage mechanism for entry metadata. Classification in [#45] remains open; see its [proposal](../../../openspec/changes/identify-magic-scroll-publications/proposal.md). | [#3], [#17], [#21], [#45] · DP-06, DP-09 · EFF-08, INT-19                  |
| [0008](0008-region-ownership.md)                  | **Accepted.** Scope state to a logical region. The physical scrollport can change, so listeners and suppression of self-generated events need rebinding.                      | Regions may share a scrollport. See [ADR 0009](0009-history-return.md) for identity across visits.                                                                                                              | [Rebinding test], [Region isolation test] · DP-07, DP-14 · INT-12, INT-18  |
| [0009](0009-history-return.md)                    | **Accepted.** Choose one return destination per visit and region. Continue a failed departure without reapplying a destination.                                               | Progress and explicit return remain separate. One automatic owner per scrollport.                                                                                                                               | [#27], [#29], [#56] · DST-10, DST-11, DST-12                               |

## ADR review and acceptance

Agents may draft a new decision as `Proposed` or reconstruct an existing decision as `Reconstructed`. Both await review. While reconstructing a decision, cite the available evidence and distinguish later analysis from documented discussions. Do not infer past intent from code or a closed issue alone.

Only the project owner can explicitly accept an individual ADR. On confirmation, replace the draft status with `Accepted` and set `Date` to the confirmation date. Keep the decision, trade-offs and relevant sources. Remove temporary review labels and any unsupported claims about which alternatives were considered at the time. The commit history preserves the draft.

Use `Rejected` for a declined decision worth retaining, `Deprecated` for a retired decision and `Superseded` when a new accepted record replaces it.

- **History** stays readable. Correct links or factual errors in place. Date clarifications, preserve the original choice and link a material replacement in both directions. Update the index with a status change.
- **Review** starts with the relevant rows. Identify the existing boundary, whether a change preserves it and which evidence supports that assessment. Avoid turning a candidate or a retrospective comparison into a requirement.

[#2]: https://github.com/devZWO/ngx-magic-scroll/issues/2
[#3]: https://github.com/devZWO/ngx-magic-scroll/issues/3
[#5]: https://github.com/devZWO/ngx-magic-scroll/issues/5
[#6]: https://github.com/devZWO/ngx-magic-scroll/issues/6
[#7]: https://github.com/devZWO/ngx-magic-scroll/issues/7
[#17]: https://github.com/devZWO/ngx-magic-scroll/issues/17
[#21]: https://github.com/devZWO/ngx-magic-scroll/issues/21
[#26]: https://github.com/devZWO/ngx-magic-scroll/issues/26
[#27]: https://github.com/devZWO/ngx-magic-scroll/issues/27
[#28]: https://github.com/devZWO/ngx-magic-scroll/issues/28
[#29]: https://github.com/devZWO/ngx-magic-scroll/issues/29
[#31]: https://github.com/devZWO/ngx-magic-scroll/issues/31
[#34]: https://github.com/devZWO/ngx-magic-scroll/issues/34
[#35]: https://github.com/devZWO/ngx-magic-scroll/issues/35
[#38]: https://github.com/devZWO/ngx-magic-scroll/issues/38
[#41]: https://github.com/devZWO/ngx-magic-scroll/issues/41
[#42]: https://github.com/devZWO/ngx-magic-scroll/issues/42
[#45]: https://github.com/devZWO/ngx-magic-scroll/issues/45
[#46]: https://github.com/devZWO/ngx-magic-scroll/issues/46
[#47]: https://github.com/devZWO/ngx-magic-scroll/issues/47
[#48]: https://github.com/devZWO/ngx-magic-scroll/issues/48
[#49]: https://github.com/devZWO/ngx-magic-scroll/issues/49
[#56]: https://github.com/devZWO/ngx-magic-scroll/issues/56
[PR #52]: https://github.com/devZWO/ngx-magic-scroll/pull/52
[Rebinding test]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L926
[Region isolation test]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1150
