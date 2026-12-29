# Behavior contracts for ngx-magic-scroll

## Scope

This initial baseline reconstructs selected behavior at [5a53a30](https://github.com/devZWO/ngx-magic-scroll/tree/5a53a304c2f068ce69b8b2f22b0f3d1f05368bd9) for review. Review each requirement against public documentation and the linked evidence before adopting the baseline. The initial import records no historical approval dates. Acceptance of an architecture record is a separate decision.

The baseline includes current development behavior. In particular, identity lookup, abortable waits and explicit position capture and restore are listed under [Unreleased](../CHANGELOG.md#unreleased). The proposed classification API, application preparation, return selection, visit storage and a separate focus recipient remain outside these requirements.

| Capability                                                 | IDs              | Scope                                                    |
| ---------------------------------------------------------- | ---------------- | -------------------------------------------------------- |
| [anchor-navigation](specs/anchor-navigation/spec.md)       | NAV-01 to NAV-05 | Explicit movement, restoration, local identity and focus |
| [fragment-publication](specs/fragment-publication/spec.md) | PUB-01 to PUB-03 | Measurement, delayed writes and Router coordination      |
| [reading-position](specs/reading-position/spec.md)         | POS-01 to POS-04 | Capture, explicit restore, cancellation and reflow       |
| [regional-lifecycle](specs/regional-lifecycle/spec.md)     | REG-01 to REG-04 | Readiness, region ownership, teardown and resets         |

## When a change is required

Start an OpenSpec change for any public API addition or modification, changed observable guarantee or default, new interaction between capabilities, change in responsibility, or new automatic or asynchronous side effect. A TypeScript-compatible change can still break existing behavior.

Pure refactoring, tests, editorial corrections and fixes restoring an already specified guarantee need no separate change. Link the existing requirement for a restoration. An undocumented or contradictory case needs investigation before it can be classified as a fix.

For example, publishing a fragment during an otherwise neutral reveal changes NAV-03. Restoring neutrality after an accidental publication is a regression fix.

## Working with a change

1. **Find the contract.** Read the relevant specifications and active changes. Keep IDs stable. If coverage is missing, compare the released documentation, issues, code and tests. Label differences and identify the revision. Do not invent historical decisions.
2. **Describe the delta.** Create a named change under `openspec/changes/` using the spec-driven schema. Record intent, affected capabilities and impact in the proposal. Put added, modified or removed requirements and concrete scenarios in the corresponding delta specs. Preserve unaffected scenarios when replacing a requirement. Use design notes for significant choices and tasks for verification and delivery.
3. **Resolve conflicts.** Record the user goal, existing guarantee, affected callers, costs and a recommended simpler or narrower alternative in the issue or PR. Keep disputed work open for the product owner's decision. Continue independent work. Never change expectations just to turn a failing check green.
4. **Verify and reconcile.** Follow the [feature checklist](../.agents/skills/implement-github-feature/references/workflow-checklist.md). Link the relevant tests and actual results. Keep the approved baseline intact during proposal review. Once implemented, reviewed and authorized for archival, integrate the approved deltas into the baseline, archive the change, review the resulting diff and validate again.

Use the [design principles](../docs/engineering/design-principles.md) to check boundaries first, then validity, competing effects and priority. The [matrices](../docs/engineering/navigation-behavior.md) locate evidence and risks. Review [architecture records](../docs/engineering/adr/README.md) for significant decisions.

Accepted requirements describe behavior. Existing public guarantees still apply in uncovered areas. Evidence links document observations, and a passing test alone cannot create a new contract. Keep application-specific examples and dependencies outside this repository.

## Validation

After installing the locked development dependencies, run `pnpm run contracts:check` from the repository root. It uses the pinned local OpenSpec CLI and checks the capability inventory and repository references. Use the local CLI for `openspec list --specs` and `openspec new change <name>` for an agreed change. See [contract checks in the contributor guide](../CONTRIBUTING.md#contract-checks) for failure recovery and limitations. Report behavioral checks separately.
