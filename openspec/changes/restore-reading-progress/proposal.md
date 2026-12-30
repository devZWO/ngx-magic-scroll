## Why

A public fragment identifies a section. Two visits to that section may end at different paragraphs. Readers should be able to resume each visit without application code coordinating Router events, stale writes or rendering delays. A cancelled departure must leave the current reading session usable.

## What Changes

- Add opt-in `MagicScrollOptions.historyPosition` with a stable `regionKey` and optional `isAnchorAbsent` callback. Use existing data readiness and regional position operations.
- Select a matching saved position on traversal before the normal fragment path. Preserve the current view on failed departure.
- Support one automatic history owner per physical scrollport and distinct independent regions. Applications choose the owner. Defer general arbitration, explicit return selection and application-directed preparation.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `reading-position`: add entry ownership, automatic readiness, interruption and recovery after failed departure.
- `anchor-navigation`: qualify incoming fragment restoration when opted-in progress owns the destination.

## Impact

[Issue #27](https://github.com/devZWO/ngx-magic-scroll/issues/27) and [PR #55](https://github.com/devZWO/ngx-magic-scroll/pull/55) affect the directive, options, private history coordinator, interaction with fragment publication, demo and integration guidance. Existing consumers retain defaults. No migration, new dependency or Router configuration is required. Review [ADR 0009](../../../docs/engineering/adr/0009-history-return.md) and the [verification plan](tasks.md) before treating the proposal as implemented.
