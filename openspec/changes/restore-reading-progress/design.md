## Context

[ADR 0009](../../../docs/engineering/adr/0009-history-return.md) distinguishes capture, restoration and continuation. Use [the matrix](../../../docs/engineering/navigation-behavior.md) to review EFF-13 through EFF-15, INT-05, INT-07, INT-19, INT-21 through INT-25 and DST-10 through DST-12.

## Goals / Non-Goals

Support one automatic history owner per physical scrollport, including recreated regions. Keep the existing independent-region case. The application owns layout, disclosure, filters, drafts, content readiness and authorization. A layout switch within a view can use explicit capture and restore from #48. A fragment published by observation cannot instruct the application to open a panel.

Selection (#29), preparation (#28), automatic arbitration across competing regions ([#62](https://github.com/devZWO/ngx-magic-scroll/issues/62)) and progress across reloads are separate work. There is no migration for opted-out users.

## Decisions

### Resolve the visit before choosing a destination

The private coordinator owns entry identity, traversal correlation and bounded writes. Record the latest eligible measurement independently of publication. Coalesce writes. On imperative departure, capture and flush while the source still owns the entry. On browser traversal the entry may already have changed. Retain the last valid source information for recovery without copying the entire history state. Validate the version, lifetime, entry and key before use. Merge into current state only after rechecking ownership. Do not rely on URL equality, private Router fields or persisted publication markers.

The directive owns its current region, target and outstanding movement. Correlate interruptions from the browser event onward, including the gap before Router activation. Resolve destination options after rendering. A reused region that opts out must still receive its normal fragment. Validate a replacement before retiring a valid restore. Reuse POS-01 through POS-04 for identity, geometry and lifetime. Keep one shared definition of a usable position. Validate the storage envelope separately.

A fragment publication replaces the current entry. The writer tags both the transient navigation information and the state it writes. Check both on an imperative replacement. A subsequent application push can carry copied state, and a guard redirect can inherit the transient information and replacement flag. Neither alone proves that the writer owns a navigation.

Keep observing navigation between registrations so a recreated region can identify a traversal. On opt-out discard only that region's queued measurement for the current visit. Leave stored positions and measurements for other visits intact. Without a registered region, neither delayed capture nor rollback can write progress. If the Router drops the association during that interval, allow fresh storage on the next opt-in.

If a guard rejects the publication in place while tracking is enabled, the original visit remains active. When the current Router ID confirms the source and its namespace is missing, merge the owned progress into the latest state and flush pending measurements. Preserve the visit and its abort signal. A paused traversal or a redirect has its own settlement path.

### Gate only automatic progress on declared readiness

Use existing `scrollSource` semantics. A consumer may expose a usable cache or wait for a successful refresh. Recheck both the source and current target at movement time. A stale DOM node can already be visible. Avoid an eager first jump followed by correction. Respect `isAnchorAbsent` for definitive application knowledge. A consumer should keep unavailable data unready, expose failure in its own UI and allow retry or cancellation. No additional policy flag, timeout override or global scroll setting.

### Keep rollback with the Router

Observe real traversal events and Router settlement, including skipped same-URL navigations. A cancellation alone may precede a compensating traversal. Keep source writes paused until safe, distinguish a new user request and correlate recovery with the winning navigation. Avoid timing guesses. Continue a confirmed source, start fresh only when safe, otherwise degrade as described by POS-08. Revalidate deferred writes per PUB-03. Recovery itself never invokes the Router or browser history traversal.

## Risks / Trade-offs

- A permanently unready source can defer an attempt indefinitely. Keep the wait reactive and cancellable. Recheck authority before any delayed effect.
- If entry identity is lost, preserving uncertain metadata could corrupt another visit. Favor safe continuation over guessed history.
- A responsive layout can merge physical ports. The application chooses which region opts in. Opting out leaves ordinary fragment behavior intact. Document the single-owner constraint and avoid any implicit priority from registration order.
