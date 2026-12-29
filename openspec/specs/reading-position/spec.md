# Reading position

## Purpose

Keep the same public content and reading offset across layout changes, while allowing the user to interrupt pending corrections.

## Requirements

### Requirement: POS-01 Snapshot identity

`capturePosition()` SHALL measure a public anchor and the signed distance from the reading line to its top in CSS pixels. Capture MUST leave scroll position, focus and history unchanged.

#### Scenario: Local winner

- **WHEN** a local field wins measurement below a public heading
- **THEN** use the public heading ID and measure that same heading, including fractional and negative distances

#### Scenario: Two cards share a row

- **WHEN** the explicitly held second card still overlaps the reading area within the hold tolerance
- **THEN** retain its identity even when another card has the same top coordinate

#### Scenario: Hold ends

- **WHEN** independent scrolling invalidates the hold
- **THEN** choose using current geometry and return null if no public target can be measured

### Requirement: POS-02 Exact position restore

`restorePosition()` SHALL wait for the exact public target in the same region and apply the supplied displacement against the current reading line. It MUST leave focus, URL, history and public restoration status unchanged.

#### Scenario: Header size changes

- **WHEN** the same anchor is measurable after a layout change with a different header height
- **THEN** measure against the new reading line and report completed within one CSS pixel of an attainable target

#### Scenario: Reduced motion

- **WHEN** an explicit restore requests smooth motion and the user prefers reduced motion
- **THEN** apply the displacement instantly without changing the cancellation rules

#### Scenario: Scroll limit

- **WHEN** the browser cannot reach the requested offset
- **THEN** stop at the available boundary and report clamped without an endless correction loop

#### Scenario: Anchor replaced

- **WHEN** the element being aligned is replaced after movement starts
- **THEN** report unavailable without navigating to a substitute

#### Scenario: Anchor removed later

- **WHEN** the restored anchor disappears after successful completion and the region refreshes
- **THEN** remeasure without publishing stale progress
- **AND** a later independent scroll can publish again

### Requirement: POS-03 Restore lifetime

Only an admitted replacement SHALL displace the current regional position restore. Cancelled work MUST lose the ability to align or trigger a fallback.

#### Scenario: Invalid input during a wait

- **WHEN** a malformed snapshot or already aborted call arrives while a valid restore waits
- **THEN** reject the malformed snapshot as unavailable or the aborted call as cancelled and keep the original wait

#### Scenario: New valid restore

- **WHEN** another eligible restore starts in the same region
- **THEN** the first result is cancelled and later callbacks cannot take over

#### Scenario: User interruption

- **WHEN** a qualifying regional gesture cancels an active restore
- **THEN** stop alignment and do not roll back to the earlier destination
- **AND** after partial movement, use the actual position for subsequent preservation

### Requirement: POS-04 Layout preservation

When enabled, layout correction SHALL preserve the current reading context using the remaining displacement after layout. It MUST yield to relevant user input and ongoing smooth navigation.

#### Scenario: Native compensation

- **WHEN** content expands above the reader and the browser has already preserved the target offset
- **THEN** no duplicate adjustment is applied

#### Scenario: Smooth motion

- **WHEN** the layout changes during a smooth navigation
- **THEN** defer correction so it cannot compete with the movement

#### Scenario: Queued frame

- **WHEN** a user scroll gesture occurs before the scheduled correction
- **THEN** discard the stale correction and use the new reading context for future reflow

## Evidence

See [position preservation](../../../docs/src/content/docs/concepts/position-preservation.md), [facade tests](../../../projects/ngx-magic-scroll/src/lib/facade/facade.spec.ts) and [grid scenarios](../../../projects/demo/e2e/responsive-grid.spec.ts). The [partial interruption sequence](../../../docs/engineering/navigation-behavior.md#regression-scenario-to-verify) needs an end-to-end coverage review. Applications own snapshot storage and visit selection.
