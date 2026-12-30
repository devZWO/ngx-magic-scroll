# Navigation design principles

**Agreed design rules.** The boundaries, goals and conflict resolution order guide design reviews. They do not change the public API or certify current behavior. Review the [OpenSpec baseline](../../openspec/README.md), [ADR index](adr/README.md) and [behavior matrices](navigation-behavior.md) together. Use the [navigation guide](../src/content/docs/concepts/url-state-and-navigation.md), [position guide](../src/content/docs/concepts/position-preservation.md) and public TSDoc to check the contract. Cite tests separately as evidence. Surface any disagreement before changing behavior.

## How to apply the principles

The IDs are stable references. Their numbers carry no priority.

- **Binding boundaries** (DP-04, DP-05, DP-06, DP-07, DP-10, DP-11, DP-12) determine whether an action is allowed. Check all seven before comparing alternatives. Neither a higher priority nor a feature-specific exception can override a boundary. Changing one requires an explicit architecture decision and an updated specification wherever the contract changes.
- **Design goals** (DP-01, DP-02, DP-03, DP-08, DP-09, DP-13, DP-14) apply to every design. When goals compete, explain the trade-off among permitted actions. Existing public guarantees still apply.

For example, the policy for which gestures interrupt a pending restoration can depend on context (DP-01). Once the restoration is cancelled, the request loses permission to move or focus anything, even if its target appears later (DP-12).

## User control and reading context

- **DP-01 · Respect the latest relevant user intent.** A reader who takes over scrolling can invalidate an earlier destination. Input in an unrelated region need not interrupt it. Specify which actions matter to the operation.
- **DP-02 · Preserve reading context.** Keep the valid content identity first, then its signed distance from the current reading line. Approximate that distance within physical limits. Two cards can share a top edge and still be different destinations.
- **DP-03 · Distinguish operations by cause.** Identify what initiated the work. Measuring a position, publishing a fragment, following a link, restoring a visit and compensating for reflow serve different purposes. The same fragment can occur in each.
- **DP-10 · Preserve accessible interaction.** Respect keyboard control, meaningful focus and reduced motion throughout an operation, including interruption. A change of scroll position alone gives no reason to transfer focus. When focus is requested, recheck the recipient before applying it.
- **DP-11 · Observation alone cannot initiate navigation.** A measured or published anchor conveys information. Opening content, preparing a target, moving focus or scrolling requires a separate instruction or previously enabled policy. Prevent a publication from feeding back into a new command.

## Ownership and limits

- **DP-04 · Separate public and local identity.** Share public content destinations. Keep local controls scoped to their UI and reading progress scoped to its visit. A local field may be reached without putting its ID into a link or saved reading position.
- **DP-05 · Leave domain decisions to the application.** The application chooses content identity, data access, permissions, filters, visibility and domain fallbacks. The library measures and coordinates movement. A missing DOM node alone cannot distinguish loading, filtering and deletion.
- **DP-06 · Define permitted effects.** Account for immediate writes, queued work and effects caused indirectly by browser or Router events. Distinguish movement caused by an operation from later independent user movement.
- **DP-07 · Scope work to its region.** Associate targets, measurements, pending work and cancellation with a logical region. Recheck the physical scroll container after layout changes. Coordinate shared resources such as the URL, history entry and document focus explicitly.
- **DP-12 · Limit the lifetime of each request.** Before applying a delayed result, check the request, owner, context and target requirements for that phase. Cancellation, replacement or teardown ends the old request's ability to act. It may release its own resources and report its outcome. It cannot trigger a fallback or cancel newer work.

## Evolution and reliability

- **DP-08 · Keep the public API small and usable.** Demonstrate the need and try existing public operations first. If safe integration requires reading private state, consider exposing the smallest stable capability that removes that dependency.
- **DP-09 · Preserve existing defaults.** Assess compatibility through observable behavior as well as types. Make new ownership of focus, persistence or restoration opt-in. Document deliberate changes to existing guarantees and their migration path.
- **DP-13 · Make corrections converge.** Stop when the target is reached within the operation's tolerance or the browser cannot move further. Avoid feedback loops and repeated work without progress. An abortable wait for a relevant event can remain pending without actively retrying.
- **DP-14 · Give each decision one owner.** Reuse the same rules for resolving targets, measuring displacement and deciding whether work is current. Higher-level features compose those capabilities. Keep distinct responsibilities independently testable.

## Resolve a conflict

1. **Check validity before replacing work.** Check the incoming request against the seven boundaries and its own admission rules. Reject an invalid or already aborted request without displacing valid work. A new navigation or activated history entry can invalidate an older request. Recheck the owner, visit and request lifetime before each delayed effect.
2. **Identify the conflict.** Compare only actions competing for the same effect in the same context. Identify the affected region or shared resource, such as document focus or the active history entry. Independent observation and measurement may continue in parallel.
3. **Apply priority to eligible actions.** Relevant current user input takes precedence, followed by explicit navigation, then restoration, then automatic correction after a layout change. Priority cannot revive a cancelled request or authorize a new effect.

### Destination and verification

1. **Choose the destination separately.** A fresh link identifies a public target. Reflow preserves the current reading context. For history traversal, first identify the visit and the applicable return policy. URL equality alone cannot select a visit.
2. **Check the outcome after delayed events.** Exercise the conflict through the public API. Assert both the intended result and the absence of forbidden effects after queued tasks, scroll events and pending publication have settled.

### Review examples

- **An ambiguous return (DP-01, DP-12).** A rejected departure can lead to a compensating traversal. If authority for automatic movement remains unclear after settlement, preserve the current reading context. Verify that subsequent independent input still works. See the [proposed return policy](adr/0009-history-return.md).

- **Back while a link target is loading (DP-01, DP-12).** A link starts navigation to B. Back activates the previous visit and invalidates the pending navigation. When B appears, the old request must leave scroll position, focus and URL alone. The return policy for the active visit determines the destination. Compare [INT-02 and INT-19](navigation-behavior.md) for related cases. This combined scenario needs separate verification.
- **An invalid replacement arrives (DP-07, DP-12).** While a valid restore is waiting, submit a malformed snapshot or an already aborted request. The original restore must remain eligible to finish. See [INT-07 and INT-11](navigation-behavior.md) for restore and wait coverage.
- **A target appears after interruption (DP-01, DP-12).** An interrupted restoration to B must leave the reader at C when B renders. A separate readiness wait can still report readiness if its own cancellation policy allows it. That result cannot revive the old navigation.
- **Two cards share a row (DP-02, DP-13).** After restoring the second card, capture again. Check its identity and fresh signed displacement. At a fractional scroll limit, check that correction stops. See the [grid scenarios](../../projects/demo/e2e/responsive-grid.spec.ts) and [facade tests](../../projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts).
- **Publication follows movement (DP-06, DP-11).** After explicit position restoration, verify that delayed events from that movement leave the URL and history untouched. Then scroll independently and verify normal publication can resume.

For a trade-off between goals, record the affected IDs, the consumer impact, the competing goal and a test that would expose a regression. If no option respects all boundaries, revisit the design or propose a change to the boundary through the architecture decision process. Preserve existing IDs when refining the wording.
