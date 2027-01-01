## ADDED Requirements

### Requirement: PUB-04 Public publication classification

The library SHALL expose a side-effect-free predicate for a supplied Angular Router navigation. It returns `true` only for an `imperative` navigation with `replaceUrl === true`, `skipLocationChange !== true`, and matching internal markers in both `extras.info` and `extras.state`. Check the trigger first. The result classifies only the attempt at start, not its cause or success. `false` alone MUST NOT open, scroll or focus.

#### Scenario: Library publication starts

- **WHEN** a fragment write from passive tracking, explicit `scrollTo()` or publication of a local target's eligible public ancestor starts its qualifying imperative replacement
- **THEN** the predicate returns `true` for that navigation
- **AND** repeated checks do not cause another Router or history write

#### Scenario: Guard rejects a publication attempt

- **WHEN** a qualifying publication attempt is observed at navigation start and a guard later rejects it
- **THEN** the predicate returns `true` at the start
- **AND** the classification does not report or imply successful navigation

#### Scenario: App navigation copies publication state

- **WHEN** an application push or replacement copies state from a prior publication
- **THEN** the predicate returns `false` when the push lacks `replaceUrl === true` or the replacement has only the copied state marker

#### Scenario: Incomplete or foreign markers

- **WHEN** either marker is missing or does not match the internal publication marker
- **THEN** the predicate returns `false`

#### Scenario: Redirect inherits transient information

- **WHEN** a guard redirect inherits transient publication information without a matching state marker
- **THEN** the predicate returns `false`

#### Scenario: Traversal or native hash change

- **WHEN** a navigation is caused by `popstate` or `hashchange`, even if its extras contain old publication markers
- **THEN** the predicate returns `false`

#### Scenario: Missing navigation or disallowed options

- **WHEN** no navigation is supplied, the trigger is not imperative, `replaceUrl` is not `true`, or `skipLocationChange` is enabled
- **THEN** the predicate returns `false` regardless of marker values

#### Scenario: Negative classification has no application effect

- **WHEN** the predicate returns `false`
- **THEN** the predicate itself does not subscribe, mutate navigation data or access the browser
