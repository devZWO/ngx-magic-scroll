# Navigation behavior

**Required review index · evidence baseline [5a53a30](https://github.com/devZWO/ngx-magic-scroll/tree/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9).** Use this index with the [design principles](design-principles.md). It grants no new guarantees. The [navigation guide](../src/content/docs/concepts/url-state-and-navigation.md), [position guide](../src/content/docs/concepts/position-preservation.md) and public TSDoc describe consumer behavior.

Each row has a stable ID. **Guide** links describe documented behavior. **Code** and **Test** links identify implementation or regression evidence at the baseline. They do not prove every combination or turn incidental behavior into a promise. Rows marked **Proposal** and the open boundaries below remain unsettled. Link accepted requirements here when available.

## Review a feature or improvement

Use these matrices during ticket drafting and implementation. An accepted OpenSpec requirement defines the intended behavior. Until it covers a case, check existing public guarantees. Use the rows to find interactions and evidence. A row alone cannot veto a feature or authorize a change to the contract.

1. Trace the intended effect, competing operations and target selection. Cite the affected IDs in the ticket or PR. If no row applies, briefly explain why. Consider delayed effects and the behavior consumers already rely on.
2. Add a stable ID for a material new interaction, such as a late focus transfer after interruption. Update affected rows and link the relevant requirements and tests where available. Flag gaps. Keep the index focused on plausible risks and avoid enumerating every combination.
3. Distinguish stale evidence from a real conflict. If the agreed behavior is clear and a row is outdated, correct it with a source. If an implementation violates an unchanged guarantee, treat it as a regression.

### When a product decision is needed

If preserving an interaction would undermine the feature, force unnecessary complexity or require a change in scope, raise the trade-off with the product owner (PO) in the ticket or PR. Include the affected IDs and guarantee, the desired outcome, who would notice a difference, and a recommendation. Compare the cost of preserving the behavior with a simpler alternative or narrower scope. State what each option leaves unsupported.

Continue independent work. Leave the disputed behavior open until the PO decides. Keep existing expectations visible and report failing tests. Never silently narrow the feature, add a workaround just to satisfy a row, or weaken a check to hide a conflict.

Record the decision and rationale. Reflect the agreed scope in acceptance criteria, affected rows, tests and documentation. Update OpenSpec for contract changes. Changing a [binding boundary](design-principles.md#how-to-apply-the-principles) still requires an explicit [architecture decision](adr/README.md).

**Illustrative decision request (EFF-01, INT-04).** A feature needs to scroll to a section and focus a child control. Should it also wait for a control rendered later? Limiting focus to a control present when scrolling finishes avoids another wait, but leaves late controls unfocused. Supporting late controls requires a defined wait and cancellation policy. Either way, an interrupted request must never move focus later. This example leaves the scope of [#49](https://github.com/devZWO/ngx-magic-scroll/issues/49) open.

## Regression evidence

For every relevant behavior change, assess all four dimensions in the ticket or implementation plan. Recheck them against the final change. Link existing automated tests that exercise the relevant conditions and assertions. Add or extend tests for the highest-risk interactions that lack coverage. One test can cover several dimensions.

| Dimension | What to verify |
| --- | --- |
| Intended behavior | The public operation produces the agreed result under the stated conditions. |
| Forbidden effects | The operation leaves protected state alone. Observe writes and events that could be undone before the final assertion. |
| Interactions | A competing operation, user action or layout change preserves the guarantees of the other features involved. |
| Over time | Pending callbacks and delayed events settle without reviving stale work. A later independent action still works. |

Prioritize by likely user impact and exposure to regressions. Use Vitest for controlled ordering and Playwright for real browser effects. In the PR, connect each material risk to a test and its actual result. Distinguish missing coverage from checks that could not run. Briefly explain inapplicable dimensions. Exhaustive combinations and four separate tests per change are unnecessary.

If an intended change conflicts with an existing regression expectation, [ask the PO to resolve the conflict](#when-a-product-decision-is-needed) before changing that expectation. Preserve checks for unaffected guarantees.

## Reading the matrices

- A request names a destination. A held destination can retain precedence over geometry while eligible. The live anchor can be local. The published fragment can lag behind it or refer to its public ancestor.
- A reading position contains a public identity and signed displacement. A return selection would express a choice for a particular visit. Neither can be inferred from URL equality.
- Count delayed effects caused by the operation, including queued browser events and debounced writes. A later independent scroll starts a separate chain. Check both suppression and recovery (DP-06, DP-11).
- Compare competing work in the same region and navigation context. Revalidate ownership across container changes. Coordinate shared URL, history and focus even when geometry is independent (DP-07, DP-12).

## A. Observable effects

A dash (—) means no change attributable to this operation in that dimension. **Replace** applies only when a fragment write actually occurs. **Merge** describes passing through existing state with library metadata. Preserve unrelated application and region data. Router bookkeeping can still change. Check unrelated state separately from URL and history length.

| ID | Operation | Viewport | Live anchor | Fragment | Entry | State | Focus | Basis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EFF-01 | `scrollTo` on success | Align | Requested | Eligible public ID | Replace | Merge | Opt-in | [Code][scroll] |
| EFF-02 | `reveal` | If needed | May remeasure | — | — | — | — | [Test][reveal] |
| EFF-03 | `waitForAnchor` | — | — | — | — | — | — | [Test][wait] |
| EFF-04 | `resolvePublicAnchor` | — | — | — | — | — | — | [Test][resolve] |
| EFF-05 | `capturePosition` | — | — | — | — | — | — | [Test][capture] |
| EFF-06 | `restorePosition` | Restore or clamp | Hold or rebase | — | — | — | — | [Guide][position] |
| EFF-07 | Passive measurement | — | Recompute | — | — | — | — | [Code][measure] |
| EFF-08 | Spy publication | — | — | Eligible public ID | Replace | Merge | — | [Code][write] |
| EFF-09 | Incoming restoration | Resolve and align | Resolved | Preserve or redirect local | Replace on redirect | Merge on redirect | — | [Test][redirect] |
| EFF-10 | Layout preservation | Correct | Hold or remeasure | Spy possible | Via spy | Via spy | — | [Code][layout] |
| EFF-11 | `resetToStartAfter` | Start after commit | Reassess | Spy possible | Via spy | Via spy | — | [Code][reset] |
| EFF-12 | Discard or suspend spy writes | — | — | — | — | — | — | [Test][suspend] |

EFF-09 excludes the initiating Router navigation. For a recognized local fragment with no eligible public ancestor, [restoration ends without scrolling][orphan]. EFF-11 excludes the application's update callback. Its promise tracks the update, not the eventual movement. A rejected or uncommitted update skips the reset. A layout correction can re-enter measurement, so EFF-10 has a weaker publication guarantee than EFF-06.

### Outcomes that look like no change

- **EFF-01.** A missing target can return `false` after cancelling position restoration, queued focus and pending spy work. An eligible target skipped by `ignoreWhenInView` can still [receive focus][skip]. Existing `focus: true` targets the anchor. A distinct recipient is a [proposal in #49](https://github.com/devZWO/ngx-magic-scroll/issues/49).
- **EFF-02.** A rejected target exits early. A valid visible target can also return `false` while [ending smooth navigation and discarding work][noop]. Public restoration status and a pending explicit position restore have separate lifetimes.
- **EFF-03 and EFF-12.** Coordination can change without visible movement. A new wait can supersede an earlier wait. Suspending publication discards old spy work while live measurement and explicit navigation remain available.

## B. Competing operations

Check for the forbidden follow-up even after the immediate outcome. Evidence links cover the indicated paths. Treat the full delayed sequence as a review target until exercised.

| ID | Active work and event | Expected result | Forbidden follow-up | Basis |
| --- | --- | --- | --- | --- |
| INT-01 | Initial restore + relevant gesture | Cancel attempt | Late jump on data arrival | [Test][initial] |
| INT-02 | Pending destination + new navigation | New request takes over | Old completion | [Test][newroute] |
| INT-03 | Smooth navigation + new destination | Retire old focus | Focus on old target | [Test][newfocus] |
| INT-04 | Smooth navigation + user interruption | Yield | Stale completion moves focus | [Test][interrupt] |
| INT-05 | Position restore + regional interruption | Cancel and rebase if moved | Rollback or fallback | [Code][rebase], [Test][regional] |
| INT-06 | Position restore + admitted replacement | Cancel earlier restore | Earlier result wins | [Test][regional] |
| INT-07 | Waiting restore + malformed or pre-aborted request | Reject newcomer | Valid wait displaced | [Test][invalid] |
| INT-08 | Target lost during alignment | Report unavailable | Substitute navigation | [Test][lost] |
| INT-09 | Target lost after successful restore | Remeasure silently | Publish before independent movement | [Test][removed] |
| INT-10 | Wait + admitted wait in region | Old wait superseded | Stale callback resolves ready | [Test][supersede] |
| INT-11 | Wait + pre-aborted wait | Keep original | Cancel original | [Test][preabort] |
| INT-12 | Wait + work in separate region | Remain independent | Cross-region cancellation | [Test][regions] |
| INT-13 | Wait + user input | Cancel on relevant input only if enabled | Editable or foreign input cancels wait | [Test][editable] |
| INT-14 | Spy debounce + explicit destination | Drop stale write | Old fragment replaces destination | [Test][discard] |
| INT-15 | Nested suspension + resume | Release one hold | Replay stale value on resume | [Test][suspend] |
| INT-16 | Smooth navigation + layout shift | Defer preservation | Competing correction mid-flight | [Test][smooth] |
| INT-17 | Queued correction + scroll gesture | Retire correction | Jump back after reflow | [Test][gesture] |
| INT-18 | Region teardown + queued work | Release owned resources | Old focus, wait or restore acts | [Test][destroy], [Test][regional], [Test][cleanup] |
| INT-19 | Deferred spy + same-fragment traversal | Respect activated entry | Deferred write replaces it | [Test][traversal] |
| INT-20 | Reset + failed or superseded update | Skip obsolete reset | Late reset on another visit | [Test][overlap] |
| INT-21 | External navigation awaiting a guard or resolver + background fragment write | Defer and recheck after settlement | Supersede the navigation or its redirect, or publish on the wrong route | [Test][guard], [Test][redirect-guard], [Test][path-change] |

Admission matters. A [position restore][admit] can return `cancelled` while a destination or reset is pending. A malformed snapshot that reaches validation returns `unavailable`. Neither displaces a current restore. A well-formed snapshot with a missing target may instead enter a wait.

## C. Destination selection

Determine the reason for an action before selecting its target (DP-02 to DP-05). A higher-priority action cannot publish a private field ID.

| ID | Situation | Source to use | Guard against | Basis |
| --- | --- | --- | --- | --- |
| DST-01 | Fresh public link | Requested fragment | Replaying unrelated progress | [Guide][url] |
| DST-02 | Explicit scroll | Requested eligible target | Stale live anchor | [Code][scroll] |
| DST-03 | Explicit position restore | Supplied public snapshot | URL winning over displacement | [Guide][position] |
| DST-04 | Valid held card in a shared row | Deliberate identity | First card replacing it | [Test][grid] |
| DST-05 | Passive movement after hold ends | Current reading geometry | Stale request | [Guide][url] |
| DST-06 | Reflow | Valid reading context | Stale published URL | [Guide][position] |
| DST-07 | Local field requested in the region | Field for movement | Scrolling to ancestor instead | [Test][local] |
| DST-08 | Publication or snapshot of local target | Eligible public ancestor, its geometry for capture | Leaking local ID or using field offset | [Test][capture], [Test][local] |
| DST-09 | Incoming local fragment | Eligible public ancestor if available | Opening a transient editor | [Test][redirect] |
| DST-10 | Traversal with a valid return choice | Choice for that return | Older passive snapshot | Proposal [#29][return] |
| DST-11 | Traversal without a choice, persistence enabled | Matching entry snapshot | Ordinary fragment replay | Proposal [#27][history] |
| DST-12 | Traversal without usable metadata | Normal restoration policy once | Retrying after cancellation | Proposal [#27][history] |
| DST-13 | Target missing or filtered | Application determines availability | Inferring deletion from DOM absence | Proposal [#28][prepare] |

## Open contract boundaries

- **[Publication classification #45](https://github.com/devZWO/ngx-magic-scroll/issues/45).** Passive writes, explicit scrolls and local-fragment redirects have different causes. [Separate internal write paths][origins] reach [one Router marker][write]. The [current classifier][classify] accepts transient information and excludes `popstate` from the state fallback. The marker alone cannot identify passive writes exclusively. Distinguish classification of the cause from deciding whether a publication should trigger another navigation. Keep the public meaning open. Characterize each cause, deferred writes, external links, native hash changes and traversal with old state.
- **EFF-10 and EFF-11.** Characterize what the spy publishes after correction or reset before promising neutrality. Observe Router events, replacement writes and unrelated state as well as the final URL.
- **DST-10 to DST-13.** Check two visits with identical URLs, failed departure, a late preparation result and loss of a chosen target. Keep fallback for unavailability distinct from cancellation.

## Consumer integration scenarios to verify

Derive regression cases from observable behavior. Keep the fixture independent of any particular application, checkout or data model.

- **Publication and navigation (EFF-01, EFF-08, INT-14, INT-21).** Use two collapsible sections. Scroll past one and let publication settle. Check that it stays closed and focus remains in place. Navigate deliberately, then receive the library's own fragment update. Check that the consumer does not repeat the movement. Follow an external link to the same fragment and check that it can still be handled. Exercise both acceptance and cancellation of a pending leave guard. A deferred write can still be valid on the original route after a [guard cancellation][guard-cancel].
- **Entry ownership (EFF-08, INT-19).** Put unrelated metadata on an entry. Verify that a fragment replacement preserves it. Separately create a new visit with the same URL, then traverse both entries. Check that stale publication metadata cannot turn a fresh visit or traversal into a passive write. Observe the actual Router events and stored state. The [state preservation test][state] covers the replacement payload only. The public integration mechanism for new visits remains open.
- **Late content (EFF-03, INT-10, DST-13).** Let the application decide which section to open. Delay rendering, supersede the request, then render the original target. Check for no stale disclosure, scrolling or focus. Repeat with a target that never appears and an explicit application cancellation. Missing DOM alone conveys no domain decision.

## Regression scenario to verify

**INT-05 · Partial restoration, interruption and recovery.** The [regional cancellation test][regional] covers cancellation while waiting for a missing target. The following sequence also exercises actual movement and recovery. Treat it as a test plan until verified.

1. With fragment publication enabled, start restoring from A toward B. Observe partial movement before interrupting the restore with a user gesture in the same region. Assert a cancelled result and record the reading position after the gesture.
2. Trigger a layout change. Let queued frames, scroll events and publication debounce settle. Assert that the cancelled request neither rolls back to A nor resumes alignment to B. It must cause no focus transfer, fragment publication or history write. Track events as well as final values, separating the gesture's own effects from the cancelled work.
3. Scroll independently to a different eligible public anchor C. Verify that publication resumes and the URL reflects C. This catches implementations that suppress publication permanently.

Use the [browser scenarios][grid] and [state preservation test][state] as starting points. Record evidence for each phase separately.

[scroll]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/magic-scroll.directive.ts#L1291-L1340
[measure]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/magic-scroll.directive.ts#L2329-L2339
[layout]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/magic-scroll.directive.ts#L1790-L1797
[reset]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/magic-scroll.directive.ts#L914-L939
[noop]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/magic-scroll.directive.ts#L971-L1007
[rebase]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/magic-scroll.directive.ts#L1215-L1226
[admit]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/magic-scroll.directive.ts#L1157-L1175
[write]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/navigation/linked-route-fragment.ts#L189-L215
[origins]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/navigation/linked-route-fragment.ts#L274-L278
[classify]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/navigation/linked-route-fragment.ts#L45-L56
[reveal]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L3685
[resolve]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1391
[capture]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L528
[suspend]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L7545
[skip]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L6339
[initial]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L5117
[newroute]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L5889
[newfocus]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L6397
[interrupt]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L6357
[regional]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1247
[invalid]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1097
[lost]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1209
[removed]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L795
[supersede]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1752
[preabort]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1784
[regions]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1150
[editable]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L2044
[discard]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L7509
[smooth]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L7088
[gesture]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L6927
[destroy]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L1808
[cleanup]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L6687
[overlap]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L2776
[redirect]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts#L2185
[traversal]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/navigation/navigation.spec.ts#L1568
[state]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/navigation/navigation.spec.ts#L1713
[grid]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/demo/e2e/responsive-grid.spec.ts
[local]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/demo/e2e/local-anchors.spec.ts
[wait]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/demo/e2e/wait-for-anchor.spec.ts
[url]: ../src/content/docs/concepts/url-state-and-navigation.md
[position]: ../src/content/docs/concepts/position-preservation.md
[history]: https://github.com/devZWO/ngx-magic-scroll/issues/27
[prepare]: https://github.com/devZWO/ngx-magic-scroll/issues/28
[return]: https://github.com/devZWO/ngx-magic-scroll/issues/29
[orphan]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/facade/magic-scroll.directive.ts#L1347-L1373
[guard]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/navigation/navigation.spec.ts#L1094-L1120
[guard-cancel]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/navigation/navigation.spec.ts#L1122-L1150
[redirect-guard]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/navigation/navigation.spec.ts#L1152
[path-change]: https://github.com/devZWO/ngx-magic-scroll/blob/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9/projects/ngx-magic-scroll/src/lib/navigation/navigation.spec.ts#L1520
