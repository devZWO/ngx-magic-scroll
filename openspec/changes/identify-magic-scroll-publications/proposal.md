## Why

Applications need to distinguish a fragment published by Magic Scroll from a visit to the same fragment for an unrelated reason. Without a public signal, a consumer reacting to a fragment navigation can reopen a closed section or move keyboard focus during passive scrolling. The existing [PUB-01](../../specs/fragment-publication/spec.md#requirement-pub-01-observation-and-publication) and [PUB-03](../../specs/fragment-publication/spec.md#requirement-pub-03-router-coordination) requirements describe publication and Router coordination, but do not define a public way to classify a navigation at `NavigationStart`.

## What Changes

- Propose `isMagicScrollPublication(navigation)` as a public, side-effect-free classification of the current Angular Router navigation.
- Add `PUB-04` to the `fragment-publication` capability without changing the existing `PUB-01` or `PUB-03` requirements.
- Specify that the result classifies a publication attempt at navigation start, not its original cause or eventual success.
- Add a local demo and consumer guidance for using the result without treating `false` as an instruction to navigate, open, scroll or focus.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `fragment-publication`: add public classification of Magic Scroll fragment publication attempts.

## Impact

This proposal affects the navigation classifier and its internal callers, the public package entry point, Router tests, the navigation demo and consumer documentation. It must not change existing Router coordination, focus behavior, visit data or defaults. No migration, dependency or version change is proposed. The baseline and the separate `restore-reading-progress` change for #27 remain unchanged. The proposal is not an accepted guarantee until reviewed and approved.
