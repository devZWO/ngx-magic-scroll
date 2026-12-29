# Fragment publication

## Purpose

Let readers share the visible public section without converting background measurement into a navigation command or displacing a pending route change.

## Requirements

### Requirement: PUB-01 Observation and publication

The live reading target and the fragment SHALL be distinct. Passive tracking MUST NOT cause a focus transfer or replay the publication as a new destination.

#### Scenario: Delayed publication

- **WHEN** the reader moves to a different eligible section before the debounce expires
- **THEN** live measurement can change before the fragment
- **AND** when publication is due and allowed, replace the current entry with the public fragment while preserving query parameters and unrelated state

#### Scenario: Explicit destination wins

- **WHEN** a new destination is requested while an older spy write is pending
- **THEN** the older write cannot replace the requested destination

### Requirement: PUB-02 Control of pending writes

Discarding a pending spy write SHALL drop it. Nested suspensions SHALL suppress spy writes until all distinct holds have been released.

#### Scenario: Two holds

- **WHEN** the first resume function is called twice while a second suspension remains active
- **THEN** spy publication stays suspended and live measurement remains available

#### Scenario: After the last release

- **WHEN** the last hold is released
- **THEN** resumption does not replay a queued value
- **AND** a later independent scroll can schedule publication again

#### Scenario: Discard once

- **WHEN** a pending write is discarded and a subsequent independent scroll selects another anchor
- **THEN** only the new value remains eligible for publication

### Requirement: PUB-03 Router coordination

A fragment update SHALL yield to a navigation already being resolved by the Router. A deferred update MUST be checked against the route and destination after settlement.

#### Scenario: Guard rejects departure

- **WHEN** several updates become due while a guard is pending and departure is cancelled
- **THEN** the guard is not superseded by publication
- **AND** only the latest still-eligible value can replace the fragment on the original route

#### Scenario: Changed route or traversal

- **WHEN** the Router activates a different path, a new destination or a history entry with the same fragment
- **THEN** discard the stale deferred write and preserve the activated entry

#### Scenario: Redirect

- **WHEN** a pending guard redirects to another route
- **THEN** publication cannot interrupt the redirect or apply the old value on the new path

## Evidence

See [URL state](../../../docs/src/content/docs/concepts/url-state-and-navigation.md), [Router tests](../../../projects/ngx-magic-scroll/src/lib/navigation/navigation.spec.ts) and [publication controls](../../../projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts). The [implementation](../../../projects/ngx-magic-scroll/src/lib/navigation/linked-route-fragment.ts) uses internal markers. This specification grants no public marker API or policy for copying state into a new visit.
