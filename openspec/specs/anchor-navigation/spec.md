# Anchor navigation

## Purpose

Separate the element the reader wants to reach from the public destination that can safely be shared. Preserve control of focus and of the active region.

## Requirements

### Requirement: NAV-01 Explicit movement

`scrollTo()` SHALL use a rendered, eligible anchor in the requested region and report whether scrolling started. It MUST NOT queue a missing target for a later render.

#### Scenario: Local destination

- **WHEN** a caller scrolls to a local field inside a public section
- **THEN** movement targets the field, even when the previous live anchor differs
- **AND** any fragment update uses the nearest eligible public ancestor in this region

#### Scenario: Missing target

- **WHEN** the requested anchor is absent or belongs to another region
- **THEN** the call returns false and does not scroll to it when it appears later

#### Scenario: Local field without a public ancestor

- **WHEN** movement to an eligible local field starts without an eligible public ancestor
- **THEN** the field remains the target and the URL stays unchanged

### Requirement: NAV-02 Focus ownership

Focus transfer SHALL require an explicit request and a current target. Cancelling or superseding a smooth navigation MUST prevent delayed focus from the old navigation.

#### Scenario: Visible target

- **WHEN** the visibility policy skips movement to an eligible target with focus requested
- **THEN** the target can receive focus without a second scroll even though the call returns false
- **AND** the skipped movement does not publish a fragment

#### Scenario: Interrupted movement

- **WHEN** the user interrupts smooth scrolling or starts a newer navigation before focus settles
- **THEN** later completion of the old movement leaves focus alone

#### Scenario: Default navigation

- **WHEN** a destination is reached without a focus request
- **THEN** the library leaves focus unchanged

### Requirement: NAV-03 Reveal in place

`reveal()` SHALL expose rendered content within its owning region without taking over focus, changing public restoration status or publishing a fragment.

#### Scenario: An offscreen control

- **WHEN** a rendered button without an ID is revealed in its own region
- **THEN** the viewport moves instantly if needed and the result reflects actual movement
- **AND** the operation produces no focus, URL or history change

#### Scenario: A visible control

- **WHEN** the target is already visible
- **THEN** the result is false and the viewport stays put

### Requirement: NAV-04 Public identity lookup

`resolvePublicAnchor()` SHALL resolve current eligible public identity without waiting, scrolling, transferring focus, writing history or changing restoration state.

#### Scenario: Field inside a public section

- **WHEN** the caller queries a rendered local target with a public ancestor
- **THEN** the nearest eligible public ancestor in the same region supplies the ID

#### Scenario: No public identity

- **WHEN** a target is absent, excluded, foreign or local without an eligible public ancestor
- **THEN** the lookup returns null immediately

### Requirement: NAV-05 Incoming fragment restoration

A newly created region SHALL attempt restoration of its entry fragment when ready. A replacement destination or qualifying user interruption MUST retire the older attempt.

#### Scenario: New destination during loading

- **WHEN** a different external fragment replaces the pending one before rendering
- **THEN** the new destination takes precedence and late content cannot revive the old attempt

#### Scenario: User takes control

- **WHEN** a qualifying gesture cancels an initial restoration before data arrives
- **THEN** the later data event causes no jump to the cancelled target

#### Scenario: Recognized local fragment

- **WHEN** a link or history traversal identifies a rendered local target with an eligible public ancestor
- **THEN** restore the ancestor and replace the fragment without adding a history entry
- **AND** preserve query parameters and unrelated state

#### Scenario: Local orphan

- **WHEN** the recognized local target has no eligible public ancestor
- **THEN** finish without scrolling or rewriting the URL

#### Scenario: History traversal with the same fragment

- **WHEN** Back or Forward restores a different sort order with the same fragment
- **THEN** restore the destination once readiness and the target DOM allow it

#### Scenario: Passive sorting

- **WHEN** an imperative navigation changes only query parameters on the same route and keeps the fragment
- **THEN** the unchanged fragment does not trigger restoration

## Evidence

See the [navigation guide](../../../docs/src/content/docs/concepts/url-state-and-navigation.md), [facade tests](../../../projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts) and [local-anchor browser cases](../../../projects/demo/e2e/local-anchors.spec.ts). The [review index](../../../docs/engineering/navigation-behavior.md) links individual cases. A separate focus recipient and application-driven preparation remain open topics.
