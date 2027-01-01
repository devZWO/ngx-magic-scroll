## 1. Review and scope

- [x] 1.1 Record owner acceptance of [ADR 0009](../../../docs/engineering/adr/0009-history-return.md) on 2026-12-30. Keep #29, #28 and #62 independently deliverable.
- [x] 1.2 Reconcile the implementation of #27 with NAV-05 and POS-05 through POS-08.
- [x] 1.3 Review the [PR feedback](https://github.com/devZWO/ngx-magic-scroll/pull/55#pullrequestreview-6534633727) against the current branch. Record existing coverage separately from new evidence.

## 2. Entry ownership and interruption

- [x] 2.1 Verify disabled and inherited options, blank and duplicate keys, separate scrollports, recreated regions and responsive rebinding. Account for simultaneous registrations without picking a winner by timing.
- [x] 2.2 Verify equal URLs with different offsets, copied state on a new visit, reload, malformed metadata, passive replacement, immediate Back and disabled publication. Preserve queries, history length and unrelated state.
- [x] 2.3 Cover destination opt-out on a reused directive, including ordinary restoration exactly once.
- [x] 2.3a Verify regional input and successful explicit scrolling between popstate and Router activation for NavigationEnd and same-URL skips. Preserve interruption across a trailing hashchange and allow the next traversal. Verify that a standalone hashchange leaves capture active.
- [x] 2.4 Reject malformed and pre-aborted replacements during an active history restore without displacing it. Admit a valid replacement. Distinguish cancellation from unavailable data. Check partial movement, interruption, queued frames and the next independent scroll.

## 3. Readiness regression cases

- [x] 3.1 With a real browser and automatic corrections disabled, expose a measurable stale target during loading. Observe the full movement trace. Assert no restoration movement before release, then restore at the new geometry after the target shifts.
- [x] 3.2 Replace the cached element with another of the same ID. Measure the replacement against the current header. Verify clamping succeeds without fallback.
- [x] 3.3 Test both orderings of data and DOM readiness. Withdraw data readiness during the DOM wait, render the target and verify no movement until both conditions hold again.
- [x] 3.4 Interrupt during loading with regional input, a new navigation and teardown in separate cases. Release old data and observe no late movement, fallback, focus or publication.
- [x] 3.5 Remove the cached target from the final data. Confirm absence explicitly and exercise a single normal fallback. Verify that empty data, partial results and errors alone never authorize it.
- [x] 3.6 Cover absent source, explicitly usable cache during refresh, subsequent refresh after completion and explicit restore while data is loading.

## 4. Continuation and rollback

- [x] 4.1 Exercise replace and computed cancellation with deferred and eager URL updates in targeted Router integration tests. Include actual loss of metadata, navigation error, repeated rejections, redirects, supersession, genuine traversal during recovery, unmatched hash change and skipped same-URL navigation.
- [x] 4.2 Run real guard journeys with PathLocationStrategy under replace/deferred and computed/deferred. Retain HashLocationStrategy coverage. Exercise both rejected Back and Forward. Inspect temporary and settled entries for independent positions and foreign state, including concurrent edits.
- [x] 4.3 Start within B. Reject an imperative departure with a pending spy update. Distinguish Router effects from library effects throughout. Verify no library jump, focus transfer, extra entry, stale publication or fragment replay. Scroll to C, leave successfully and return to C at the new displacement.
- [x] 4.4 Cover a temporarily unmeasurable region, safe reassociation, failed history writes and recovery on the next visit. Recheck stale debounce callbacks after teardown. Synchronize on events and readiness without fixed sleeps.
- [x] 4.5 Exercise first opt-in during fragment publication, including skip, failure, supersession and overlap with a paused traversal.
- [x] 4.6 Distinguish transient target loss after movement from confirmed absence. Cover rejected and already-visible scroll targets and scrollbar input before both activation paths.
- [x] 4.7 Publish a real fragment, then push an application entry with copied state. Check separate positions on Back and Forward. Cover a copied-state replacement, pending guard and redirect.
- [x] 4.8 Reject a fragment publication under both URL update strategies. Check in-place repair, concurrent edits, the original abort signal, a newer measurement during failure and a later successful return. Withhold repair during traversal or when ownership is uncertain.
- [x] 4.9 Opt out before a queued save, during a guard and before a rejected departure or fragment publication. Verify no progress writes without a registration, continued capture for a remaining peer and fresh capture after re-enabling on the same view.

## 5. Delivery

- [x] 5.1 Verify the interactive demo, reset, keyboard and accessibility checks. Review TSDoc, Astro guides, checked recipes, both READMEs, Unreleased notes, AI usage, Markdown index and bundled offline links against actual behavior.
- [x] 5.2 Link verified evidence from the matrix. Run strict OpenSpec validation, contracts:check, contracts:test, format:check and release:check. Preserve all coverage thresholds. Report results per engine and any unverified configurations. Archive only after approval.
