## Context

The fragment writer already identifies its own Router navigations. Exposing a second heuristic would let the public result diverge from the classifier used by the directive, fragment writer and history coordinator. The API should therefore expose the same classification, without doing work beyond inspecting the supplied `Navigation`.

## Proposed classification

- Require an `imperative` Router trigger, `replaceUrl === true` and no `skipLocationChange`.
- Require the internal publication marker to match in both `extras.info` and `extras.state`. Either field on its own is insufficient: state can be copied to another entry, and transient information can be inherited by a redirect.
- Return `true` at navigation start for a qualifying write, even if a guard later rejects that same attempt.
- Return `false` for missing navigation, other triggers (including `popstate` and `hashchange`), app-created pushes or replacements with copied state, redirects, incomplete markers and other navigation options.

The trigger is checked before marker fields. A positive result says only that the current navigation has the library's publication shape; it does not identify whether the writer was passive tracking, `scrollTo()` or publication of a local target's public ancestor, and it does not say whether navigation will succeed. A negative result is not an instruction to open, scroll or focus. The predicate is not an authorization or security check.

## Boundaries and verification

Keep the existing classifier as the single implementation and rename it to `isMagicScrollPublication`; do not add an alias or a second classifier. The predicate must not inject services, read a URL, subscribe, mutate navigation data, or access the browser. Existing callers continue to use the same check, and the public entry point adds only the named function.

Test each publication origin at `NavigationStart`, a guard-rejected publication, redirects, app navigation with copied state, traversal and native hash changes. Verify trigger precedence and that repeated predicate calls do not add Router or history writes. Existing navigation protection remains unchanged. If real traversal cannot be distinguished or satisfying this contract would require changing that protection, stop before changing behavior and raise the conflict for a product-owner decision.
