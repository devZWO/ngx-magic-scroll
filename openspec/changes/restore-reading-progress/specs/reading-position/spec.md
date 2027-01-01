## ADDED Requirements

### Requirement: POS-05 Entry-local reading progress

Automatic reading progress SHALL default to disabled. When enabled, the library SHALL associate a public anchor and signed displacement with one browser entry, application lifetime and stable logical region key. It MUST preserve unrelated state, query, URL and entry count when saving.

#### Scenario: Progress disabled

- **WHEN** the option is omitted or disabled, including a local opt-out of an inherited setting
- **THEN** the feature adds no history writes or snapshot replay and leaves ordinary fragment behavior unchanged

#### Scenario: Opt-out with queued measurements

- **WHEN** a region opts out on the current visit before a queued measurement is saved
- **THEN** discard that measurement without deleting stored progress or suppressing other registered regions
- **AND** while no region is registered, even a delayed callback or a traversal with pending measurements cannot write progress

#### Scenario: Two visits to one URL

- **WHEN** two entries share a URL and anchor but hold different positions
- **THEN** Back and Forward resume the respective displacement, even on a recreated region or a same-URL traversal skipped by the Router
- **AND** a fresh visit with copied navigation extras cannot inherit the prior association

#### Scenario: Departure before publication

- **WHEN** the user leaves before debounce expires, with publication suspended or immediately via browser traversal
- **THEN** keep the latest eligible measurement with the source entry without writing it into the destination
- **AND** a passive replacement of the same entry retains progress without creating another entry

#### Scenario: Application navigation after publication

- **WHEN** an application pushes a new entry with state copied from a library fragment replacement
- **THEN** assign the new visit its own identity and keep each entry's progress independent on Back and Forward
- **AND** neither a persisted marker nor replacement options inherited by a Router redirect establish an internal fragment update

#### Scenario: First opt-in during fragment publication

- **WHEN** the first region opts in during a library fragment replacement
- **THEN** start normal tracking once the Router settles, including a skip or failure without a successor
- **AND** keep any existing visit intact and any pending traversal paused until its own settlement

#### Scenario: Independent ownership

- **WHEN** two uniquely keyed regions use separate scrollports
- **THEN** each can resume its own position without overwriting the other
- **AND** a blank or ambiguous key cannot authorize a snapshot write or replay

#### Scenario: Physical container changes

- **WHEN** a layout change rebinds a regional scrollport while restoration is pending
- **THEN** recheck ownership before moving and retire obsolete movement on the former port
- **AND** only the application-designated owner may automatically restore progress on a shared port
- **AND** if two opted-in regions share the port, withhold competing saved positions without selecting a winner or triggering a fragment retry
- **AND** changing the port during alignment cancels the obsolete operation without a fallback

### Requirement: POS-06 Automatic destination and readiness

On genuine traversal the library SHALL prefer valid matching progress to ordinary fragment replay. It SHALL respect the application's declared data readiness and current target measurability together before its first automatic movement. Explicit position restoration MUST retain its existing admission and readiness contract.

#### Scenario: Ready cache or static content

- **WHEN** no data source is configured or the application permits cached data during refresh
- **THEN** positioning may proceed as soon as the current public anchor is eligible and measurable

#### Scenario: Readiness withdrawn

- **WHEN** a source becomes ready, then becomes unready before the anchor appears
- **THEN** even a visible cached anchor causes no automatic movement until readiness returns
- **AND** resolve the current element and geometry again, including a replacement with the same ID and a changed header

#### Scenario: Waiting for content

- **WHEN** the source remains unready or the target has yet to render
- **THEN** wait reactively without polling or a timeout that authorizes movement
- **AND** an empty result, loading error or missing element alone cannot confirm absence

#### Scenario: Target changes during alignment

- **WHEN** the saved element is replaced or temporarily loses its layout box after the first automatic movement but before settlement
- **THEN** cancel alignment and use the actual position for subsequent preservation without replaying the fragment
- **AND** definitive absence still permits the single fallback and explicit restoration retains its unavailable result on target loss

#### Scenario: Single fallback

- **WHEN** progress is missing, invalid or unusable, or the application definitively confirms absence
- **THEN** enter normal fragment handling at most once and respect its readiness rules
- **AND** successful clamping, cancellation and supersession do not cause fallback

#### Scenario: Independent lifecycle

- **WHEN** automatic restoration completes and another refresh arrives
- **THEN** do not replay history again, even if layout preservation is enabled
- **AND** automatic restoration also works with layout corrections disabled

#### Scenario: Shared link, reload or explicit restore

- **WHEN** the user opens a new link or reloads the document
- **THEN** ordinary fragment policy applies without replaying progress from a prior visit or application lifetime
- **AND** a caller can still issue an explicit position restore during a refresh

### Requirement: POS-07 Authority during traversal

Automatic progress restoration MUST yield to relevant user input, an admitted conflicting action, a newer navigation or region teardown. It MUST NOT move focus, initiate publication or revive a cancelled request.

#### Scenario: Interruption before Router activation

- **WHEN** the reader scrolls in the region, presses its scrollbar or requests an eligible regional target after the browser switches entries but before a Router navigation ID exists
- **THEN** late activation, data readiness and queued work cannot cause old alignment, fallback, focus transfer or a stale write
- **AND** this holds even before a scrollbar drag moves and when the Router skips a same-URL traversal

#### Scenario: Regional target admission

- **WHEN** `scrollTo()` cannot resolve an eligible regional target before activation or during a history wait
- **THEN** keep the return pending without queuing a future scroll to the missing target
- **AND** an eligible target supersedes the return even if already visible and no scroll is executed

#### Scenario: Rejected replacement

- **WHEN** an invalid snapshot or pre-aborted explicit restore arrives during a valid history wait
- **THEN** reject that call without displacing the waiting restore

#### Scenario: Cancellation while loading

- **WHEN** qualifying input, newer navigation or teardown cancels a wait and content subsequently renders
- **THEN** the old request produces no delayed effects and the next eligible independent scroll can be tracked

### Requirement: POS-08 Continue after a failed departure

If the original view remains active, the library SHALL preserve the current reading context and resume eligible tracking. Repair of progress metadata MUST require an active registration at the time of the write. Recovery MUST NOT initiate a navigation, scroll, transfer focus, reapply a fragment or replay a snapshot. The Router retains ownership of rollback.

#### Scenario: Rejection after the last region opts out

- **WHEN** the Router drops progress metadata while rejecting a departure or a fragment publication with no region registered
- **THEN** leave the Router's settled state untouched
- **AND** a later opt-in on the same view can record fresh progress without replaying the rejected request

#### Scenario: Guard rejection or navigation error

- **WHEN** a region remains registered and the Router replaces state but the source visit is reliably identified
- **THEN** resume that association, prefer current measurements and retain valid snapshots for temporarily unmeasurable regions
- **AND** merge only owned metadata into the latest state without recreating lost foreign data

#### Scenario: Fragment publication rejected in place

- **WHEN** a region remains registered, a guard rejects a library fragment replacement and the Router drops progress metadata on the confirmed current entry
- **THEN** restore only the owned metadata in the latest state and retain the visit, its abort signal and any newer measurements
- **AND** a later independent scroll can be saved and resumed on Back without replaying the rejected fragment
- **AND** do not repair a different entry, an unresolved traversal or a navigation awaiting its successor

#### Scenario: Compensating traversal

- **WHEN** a rejected Back or Forward causes asynchronous Router compensation
- **THEN** keep source metadata and pending publication out of the temporary destination
- **AND** treat a confirmed return to the source as continuation without replaying progress or racing the Router

#### Scenario: Uncertain continuity

- **WHEN** history ownership is uncertain after settlement
- **THEN** preserve the view if movement authority is ambiguous and create a fresh association only for a safe settled visit without importing uncertain positions
- **AND** if persistence is unavailable, keep independent operations functional and reconsider capture on later visits

#### Scenario: Replacement navigation or independent action

- **WHEN** a redirect, superseding navigation or genuine user traversal arrives during recovery
- **THEN** honor the winning navigation and do not swallow an independent action as rollback
- **AND** revalidate any deferred publication against the settled context before writing

#### Scenario: Unmatched browser event

- **WHEN** a hash change has no corresponding Router traversal
- **THEN** it cannot leave tracking or ordinary fragment handling paused
