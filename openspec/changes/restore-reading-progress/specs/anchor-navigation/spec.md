## MODIFIED Requirements

### Requirement: NAV-05 Incoming fragment restoration

A newly created region SHALL attempt restoration of its entry fragment when ready unless an eligible automatic history position owns this arrival. A failed departure that continues the current visit MUST NOT initiate an arrival. A replacement destination or qualifying user interruption MUST retire the older attempt.

#### Scenario: New destination during loading

- **WHEN** a different external fragment replaces the pending one before rendering
- **THEN** the new destination takes precedence and late content cannot revive the old attempt

#### Scenario: User takes control

- **WHEN** a qualifying gesture cancels an initial restoration before data arrives
- **THEN** the later data event causes no jump to the cancelled target

#### Scenario: Recognized local fragment

- **WHEN** the normal fragment path for a link or history traversal identifies a rendered local target with an eligible public ancestor
- **THEN** restore the ancestor and replace the fragment without adding a history entry
- **AND** preserve query parameters and unrelated state

#### Scenario: Local orphan

- **WHEN** the recognized local target has no eligible public ancestor
- **THEN** finish without scrolling or rewriting the URL

#### Scenario: History traversal with the same fragment

- **WHEN** Back or Forward restores a different sort order with the same fragment and the normal fragment path owns the destination
- **THEN** restore the destination once readiness and the target DOM allow it

#### Scenario: Passive sorting

- **WHEN** an imperative navigation changes only query parameters on the same route and keeps the fragment
- **THEN** the unchanged fragment does not trigger restoration

#### Scenario: History progress owns the arrival

- **WHEN** a reused or recreated region is waiting for its valid saved position on Back or Forward
- **THEN** the fragment does not scroll first or race the position
- **AND** if the application confirms that the saved target is unavailable, the region enters the normal fragment path once

#### Scenario: Destination opts out

- **WHEN** an opted-in region is reused and its destination disables history positions on traversal
- **THEN** apply the destination options and perform ordinary fragment handling once when ready
