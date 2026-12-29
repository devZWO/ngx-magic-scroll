# Regional lifecycle

## Purpose

Give asynchronous waits and content updates explicit owners, with cancellation and cleanup confined to their region.

## Requirements

### Requirement: REG-01 Readiness without navigation

`waitForAnchor()` SHALL take an abort signal and report a measurement moment in the owning region. Waiting alone MUST NOT load data, navigate, scroll, focus or change restoration state.

#### Scenario: Target becomes measurable

- **WHEN** the awaited anchor becomes eligible in its region
- **THEN** report ready without reserving the element or initiating navigation

#### Scenario: User input

- **WHEN** a wait receives a scrolling gesture
- **THEN** cancel on relevant regional input only if interaction cancellation is enabled
- **AND** editable or foreign-region input does not cancel the wait

### Requirement: REG-02 Independent wait slots

An admitted wait SHALL supersede an earlier wait in its own region only. Pre-aborted requests MUST leave existing waits intact.

#### Scenario: Same ID twice

- **WHEN** a second valid wait starts even for the same ID
- **THEN** the first resolves as superseded and a stale observer cannot resolve it as ready

#### Scenario: Pre-aborted signal

- **WHEN** a new wait arrives with an aborted signal
- **THEN** it resolves as cancelled while the active wait remains eligible

#### Scenario: Other region

- **WHEN** another region starts its own wait
- **THEN** both regions retain their respective requests

### Requirement: REG-03 Region lifetime

Pending work SHALL remain scoped to its logical host. Destruction MUST release pending waits, restoration and queued focus. A scrollport change MUST allow independent tracking on the new port.

#### Scenario: Region removed

- **WHEN** a host is destroyed before its target appears
- **THEN** pending waits and restores resolve as cancelled and queued focus cannot move

#### Scenario: Rebound container

- **WHEN** a layout change replaces the scrollport after a completed restore
- **THEN** the first independent scroll on the new port can update live tracking and publication

### Requirement: REG-04 Reset after commit

`resetToStartAfter()` SHALL reset only after the current update commits and its rendered content is ready. The returned promise tracks the update. A reset MUST NOT transfer focus.

#### Scenario: Committed update

- **WHEN** the update returns true before the new content is ready
- **THEN** wait for readiness and rendering before moving the owning container to the start

#### Scenario: Uncommitted update

- **WHEN** the update returns false or rejects
- **THEN** skip the reset and propagate any rejection

#### Scenario: Obsolete update

- **WHEN** a later reset, destination, user scroll gesture or destruction supersedes the pending work
- **THEN** the earlier callback cannot reset the new view

## Evidence

See [directive contracts](../../../projects/ngx-magic-scroll/src/lib/facade/magic-scroll.directive.ts), [regional cases](../../../projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts) and the [browser wait scenarios](../../../projects/demo/e2e/wait-for-anchor.spec.ts). A missing element alone cannot determine why content is absent.
