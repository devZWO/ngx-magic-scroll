# ADR-0009 · Choose one return destination per visit and region

- Status — Accepted
- Date — 2026-12-30
- Related principles — DP-01 through DP-09, DP-11, DP-12, DP-14

## Context

A reader follows a link to section A, reads halfway through B and opens visible item D. The URL, measured progress and selected item can all be valid. Replaying all three causes jumps. A rejected departure presents a different problem. The reader is still editing the original page and any automatic repositioning can disrupt their work.

## Decision

### Separate application intent from technical restoration

The application owns the presentation, filters, disclosure, drafts, data access and any explicit return choice. The Router owns navigation and rollback. The library associates public anchor positions with visits, waits for eligible targets and coordinates movement and cancellation. The application does not have to implement a Router listener to resume reading.

> The application decides when its content is ready to be used. The library decides when that content is technically ready to be positioned. Both conditions must hold before automatic restoration moves the viewport.

Use the application's existing `scrollSource` declaration. Usable cached data can be sufficient during a refresh. Recheck readiness and resolve the current element before moving. A completed restoration stays complete. Explicit `restorePosition()` retains its existing contract.

### Select one destination on a genuine return

A fresh link or reload follows normal fragment policy. On Back or Forward, first identify the visit. For the example above, these are the independent outcomes when the listed targets are usable.

| Enabled behavior                            | Return destination      |
| ------------------------------------------- | ----------------------- |
| Neither capability                          | Public fragment A       |
| Entry progress only ([#27][progress])       | B with its displacement |
| Explicit return only (future [#29][choice]) | D                       |
| Both                                        | D, even if B is visible |

Choice and alignment are separate decisions. The user's deliberate choice justifies aligning D. A future alignment strategy could preserve more of the visible area. A pending spy update cannot replace that choice. Without a usable choice, try matching enabled progress, then normal restoration once. A late element may still appear. Only the application can confirm domain absence. Cancellation ends the attempt without a fallback.

For #29, associate a choice with the source visit and intended departure. A newer choice replaces it. Arm it only on successful departure and consume it when the intended return starts, even if subsequently interrupted. Discard it on failed departure or loss of the source association. Replacing the fragment within the same visit preserves ownership. If the reader subsequently scrolls to F, a second Forward and Back can resume F without replaying D.

### Keep visit and region identity separate

Progress is opt-in and valid only within the running application instance. Use a distinct entry identity and a stable application-provided logical region key. Recreated regions may reclaim their position. Equal URLs, copied state and DOM order cannot establish identity. Store only public anchor identity and signed displacement as reading data. Keep private progress out of shared URLs.

Independent scrollports can restore concurrently. The application designates at most one automatic history owner per physical scrollport, including after a responsive layout change. A region key identifies a region and conveys no priority. Recheck the port before movement. If ownership becomes ambiguous, withhold competing history movements. Disabling progress leaves ordinary fragment behavior available, so the application also coordinates any other automatic movers. No global arbitration, last-interaction heuristic or priority option is required.

### Continue after a failed departure

A failed departure does not constitute a new arrival. Preserve the actual reading context. Resume capture without replaying a snapshot, fragment, focus transfer or cancelled work. A Router compensation can look like a genuine traversal. While rollback remains unresolved, defer writes and yield to newer intent.

1. For a confirmed source visit, retain the association and repair only library metadata. Prefer current measurements and preserve valid snapshots for temporarily unmeasurable regions.
2. For a settled visit that is safe to associate but lacks reliable continuity, start fresh without importing old progress.
3. When persistence is unsafe, keep ordinary operations available and reconsider eligibility on later visits.

If authority to move remains unclear after settlement, preserve the current view. An independent user action must still work. Never restore an entire copy of browser state or initiate another navigation to repair a failed departure.

## Alternatives and evidence

Fragment-only return loses progress in long sections. Permanent selection can overrule subsequent reading. Persisting across reloads adds data-version and identity questions. Inferring which region matters from timing or the last gesture couples layout to application policy. [ADR 0003](0003-anchor-relative-reading-positions.md) supplies the position model. [ADR 0007](0007-router-coordination.md) explains why even a same-URL replacement needs coordination.

## Consequences

The library must distinguish capture, restoration and continuation, including late events after interruption. The application can change layouts without implementing geometry or cancellation. If identity cannot be recovered, progress in an unmeasurable region can be lost. Tests must observe intermediate movement and verify the next independent action.

## Scope and non-decisions

[The change for #27](../../../openspec/changes/restore-reading-progress/proposal.md) covers automatic progress. #29 requires its own change for explicit recording, validation, departure and consumption. Application preparation and [general arbitration between regions sharing a scrollport](https://github.com/devZWO/ngx-magic-scroll/issues/62) remain outside #27. This decision adds no public selection API.

## Related material

[Decision review](https://github.com/devZWO/ngx-magic-scroll/issues/56) · [ADR index](README.md) · [Request lifetime](0005-request-lifetime.md) · [Region ownership](0008-region-ownership.md) · [Behavior matrix](../navigation-behavior.md) (DST-10 through DST-12, INT-22 through INT-25)

[progress]: https://github.com/devZWO/ngx-magic-scroll/issues/27
[choice]: https://github.com/devZWO/ngx-magic-scroll/issues/29
