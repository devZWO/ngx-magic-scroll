## 1. Contract and evidence

- [x] 1.1 Review the proposed `PUB-04` contract against `PUB-01`, `PUB-03`, the affected principle IDs and navigation matrix rows.
- [x] 1.2 Validate this change strictly; keep the OpenSpec baseline and `restore-reading-progress` (#27) unchanged.

## 2. Shared public classifier

- [x] 2.1 Rename the existing classifier, document its trigger and dual-marker constraints, and use it for all current internal callers.
- [x] 2.2 Export only `isMagicScrollPublication` and add typed decision-table tests for missing, incomplete, foreign, copied and old markers, incorrect options, traversal and hash changes.
- [x] 2.3 Verify the predicate is side-effect-free and test real publication attempts at `NavigationStart`, including guard rejection and later independent publication.

## 3. Demo and integration evidence

- [x] 3.1 Add the local navigation demo, explicit-action attribution, closed-section and local-target cases, instructions and reset.
- [x] 3.2 Add Playwright coverage for the four comparison flows, keyboard operation, settled URL/history/scroll/focus state and separate AXE checks.
- [x] 3.3 Replace the history app's `extras.info` heuristic with the public predicate and record results per navigation; verify guards, redirects, copied state and traversal without changing existing rollback behavior.
- [x] 3.4 Repeat a real app link, then change a query parameter with the same fragment. Verify a single successful action, guard rejection, resolver error and a redirect with inherited information.
- [x] 3.5 Keep scroll and focus probes active through the compensating skip on rejected Back and Forward with computed rollback.

## 4. Consumer documentation and delivery

- [x] 4.1 Update the concept, checked recipe, AI guidance, Markdown index, READMEs and `Unreleased` notes; verify only public imports are shown.
- [x] 4.2 Verify public declarations, generated API navigation, recipe compilation, `llms.txt` and packaged offline guidance.
- [x] 4.3 Run strict OpenSpec validation, format and release checks, and report coverage, browser and accessibility results with any gaps.
