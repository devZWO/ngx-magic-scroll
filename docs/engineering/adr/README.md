# Architecture decision records

**The selection criteria and review process are agreed. No individual ADR has been accepted.** This index maps decisions worth investigating. The numbers are stable discussion references, independent of order or priority. Only linked records have an ADR status. Each linked record still requires an individual decision.

The [principles](../design-principles.md) guide choices. An ADR explains why a durable choice is worth its costs. The [behavior matrices](../navigation-behavior.md) locate interactions and supporting tests. Keep detailed behavior in the applicable requirements and public contracts. Where sources conflict, identify the discrepancy for review.

## When to write an architecture decision record

Write an ADR when an architectural choice meets at least one of these criteria.

- It changes a fundamental boundary or assigns responsibility to a different owner.
- It affects several otherwise independent features.
- Reversing it would be costly or pose a substantial compatibility risk.
- It resolves a significant trade-off that future contributors need to understand.
- It changes one of the seven [binding design boundaries](../design-principles.md#how-to-apply-the-principles).

Use the [template](template.md) to explain one decision, its alternatives and consequences. Individual methods, pixel tolerances, routine browser workarounds and small refactorings usually belong in the contract, tests or code. Apply the criteria to the underlying decision even when the change itself is small.

## Reconstructed decisions

Review 0001–0008 individually. Each affects independent capabilities, ownership or compatibility. Defer 0009 until the requirements for #27 and #29 are clear.

The alternatives and costs below are retrospective assessments unless a linked source explicitly discusses them. Issue links identify problems and scope. A closed issue alone does not establish approval of an ADR.

| ID                                                | Responsibility and rationale to examine                                                                                                                                              | Boundary                                                                                                          | Evidence and related rows                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [0001](0001-operation-causes.md)                  | **Reconstructed.** Separate observing, publishing, navigating and restoring. Treating every fragment change as an instruction risks a feedback loop.                                 | Correcting reflow preserves an existing context. The meaning of a public classifier remains open in [#45].        | [#17], [#31], [#34] · DP-03, DP-11 · EFF-07, EFF-08, INT-14                |
| [0002](0002-public-and-local-anchors.md)          | **Reconstructed.** Distinguish precise local positioning from public content identity. Excluding local fields loses precision. Publishing them makes links depend on temporary UI.   | Publication policy grants no access rights. Focus and storage have separate owners.                               | [#41], [#47] · DP-04, DP-05 · DST-07, DST-08, DST-09                       |
| [0003](0003-anchor-relative-reading-positions.md) | **Reconstructed.** Combine public identity with signed displacement so reflow can preserve progress inside long sections.                                                            | Representation leaves persistence, return selection and fallback open.                                            | [#5], [#7], [#21], [#48], [PR #52] · DP-02, DP-13 · EFF-05, EFF-06, DST-03 |
| [0004](0004-readiness-and-application-policy.md)  | **Reconstructed.** Separate technical readiness from application policy. A missing element cannot distinguish delayed rendering, filtering and deletion.                             | The application owns data, permissions, visibility and domain fallback. Preparation in [#28] remains a proposal.  | [#26], [#46] · DP-05, DP-08 · EFF-03, DST-13                               |
| [0005](0005-request-lifetime.md)                  | **Reconstructed.** Limit how long each request can act. A global latest-wins rule could cancel unrelated work, while queued callbacks can outlive an otherwise correct cancellation. | The principle leaves the choice of signals, revisions and tokens to implementation.                               | [#2], [#35], [#38], [#46] · DP-01, DP-12 · INT-05, INT-10, INT-18          |
| [0006](0006-focus-and-movement.md)                | **Reconstructed.** Coordinate movement and focus independently. A visible control may need focus without movement, and reading progress can be restored without focus transfer.      | Existing anchor focus and the separate recipient proposed in [#49] need distinct treatment.                       | [#6], [#26] · DP-10 · EFF-01, EFF-02, INT-04                               |
| [0007](0007-router-coordination.md)               | **Reconstructed.** Coordinate public fragment publication with Angular Router. A background replacement can compete with navigation already in progress.                             | URL synchronization does not select a storage mechanism for entry metadata. Classification in [#45] remains open. | [#3], [#17], [#21] · DP-06, DP-09 · EFF-08, INT-19                         |
| [0008](0008-region-ownership.md)                  | **Reconstructed.** Scope state to a logical region. The physical scrollport can change, so listeners and suppression of self-generated events need rebinding.                        | Regions share the URL, history and document focus. Persistent region identity remains open.                       | [Rebinding test], [Region isolation test] · DP-07, DP-14 · INT-12, INT-18  |

**Reserved topic 0009 · Reading progress and explicit return selection.** [#27] and [#29] have independent scopes. Compare the public fragment, measured progress and an explicitly chosen return target for the same visit. Include identical URLs across visits, failed departure and interrupted restoration. Keep explicit capture and restore usable independently of automatic storage. No storage, activation or precedence decision is recorded here. DST-10 through DST-12 are proposals.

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
[PR #52]: https://github.com/devZWO/ngx-magic-scroll/pull/52
[Rebinding test]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L926
[Region isolation test]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1150
