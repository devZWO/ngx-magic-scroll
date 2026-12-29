# Public feature checklist

Apply the [documentation responsibilities](../../../../CONTRIBUTING.md#documentation-responsibilities) during ticket drafting, implementation and release review. For a new or improved public feature, deliver the following together even if the request mentions only code. For fixes and internal changes, document the actual impact and skip unrelated edits. An accurate existing page may stay unchanged when you can identify the passage that already covers the behavior.

## Check the behavior contract

- [ ] Link the [applicable requirements](../../../../openspec/README.md) and the approved scope. Explain any missing coverage or exemption. Check the [design principles](../../../../docs/engineering/design-principles.md) and [ADR criteria](../../../../docs/engineering/adr/README.md).
- [ ] For changed specifications, run `openspec validate --all --strict --no-interactive` and report the result separately from application checks. Preserve scope decisions and remaining gaps.

## Review the navigation contract

- [ ] **Ticket draft.** Use the [behavior matrices](../../../../docs/engineering/navigation-behavior.md#review-a-feature-or-improvement) to identify affected IDs, new interactions and guarantees at risk. Surface any product decision with a recommendation and the effects of simpler or narrower options.
- [ ] **Implementation.** Recheck the relevant rows against the actual change, including direct requests without a ticket. Follow the [PO decision process](../../../../docs/engineering/navigation-behavior.md#when-a-product-decision-is-needed) for unresolved conflicts. Update affected rows and evidence in the same change.

## Plan and verify regression coverage

- [ ] For each relevant behavior change, assess [intended behavior, forbidden effects, interactions and outcomes over time](../../../../docs/engineering/navigation-behavior.md#regression-evidence). Include recovery after interruption where relevant. Identify the highest-risk interactions in the ticket or plan.
- [ ] Automate those interactions. Reuse existing tests that exercise the risk, fill gaps and report test results against the affected matrix IDs where applicable. Explain missing evidence or inapplicable dimensions. Resolve any conflict with intended behavior through the PO decision process before changing a regression expectation.

## Make the feature observable

- [ ] Extend a matching example in `projects/demo/src/app/`. For options, check `scroll-options.ts` and `param-help.data.ts`. For new examples, check `examples.ts` and `app.routes.ts`. Give users a starting state, instructions, visible expected outcome and a reset or retry. Show the default and changed behavior plus a meaningful failure or boundary case. Use the same public imports a consumer would use.
- [ ] Add Playwright coverage in `projects/demo/e2e` for the real interaction. Assert observable state such as geometry, active element, fragment or history after settling. Avoid fixed sleeps. Verify keyboard operation, focus, accessible names, feedback and contrast. Verify WCAG AA and run AXE on the affected states separately. Record the tool and results.
- [ ] Test the public contract and regressions with typed Vitest fixtures. Keep 100% statements, branches, functions and lines. Do not mask gaps with ignored paths, new exclusions or reduced thresholds.

## Keep the developer experience consistent

- [ ] Document affected public symbols in TSDoc, including defaults, limits, side effects, errors and examples. Reuse an existing `@category` where possible. Check TypeDoc output and navigation in `docs/astro.config.mjs`. Preserve existing links. The sidebar also groups by symbol kind. Verify the actual generated method fragments.
- [ ] Update the relevant concept and practical recipe under `docs/src/content/docs/`. Link the concept, recipe, API and live demo. Explain migrations where needed. Document implementation constraints near the code and cover them in tests.
- [ ] Review the final diff. If the Maintainers page changed, identify which project or contact fact changed. Keep feature and maintenance details off `maintainers.md`.
- [ ] Review the root `README.md` for discovery and `projects/ngx-magic-scroll/README.md` for installed-package usage. Update only affected guidance and check links from each destination. Record the consumer impact in root `CHANGELOG.md` under `## Unreleased` (create the section if missing).

## Enable correct AI-assisted integration

- [ ] Update `docs/src/content/docs/ai/usage.md` with when to use the feature, when to choose an alternative, a minimal checked example importing from `@devzwo/ngx-magic-scroll`, limitations and a common mistake. Verify the installed declarations and peer range. Give the first supported version when verified. Mark new unpublished work as unreleased. For uncertain historical availability, require a declaration check. Give a safe alternative for older installs. Avoid private imports and invented fallbacks.
- [ ] Mark complete examples with a unique `<!-- recipe-check: feature-name.ts -->` immediately before a `ts` fence. Each Markdown recipe, migration and AI guide needs at least one complete example. Use a distinct filename per block. Keep context-only snippets unmarked. Confirm the new example is actually included by `scripts/check-recipes.mjs`.
- [ ] Update `docs/src/pages/llms.txt.ts` with task guidance and direct links to the relevant recipe and public API symbol. Verify the built `docs/dist/llms.txt`, follow changed links to generated Markdown and inspect the packaged `dist/ngx-magic-scroll/ai/usage.md` and offline recipe links. Check that the example works using only the installed package and the documented peers. Fix sources or generators, never patch build outputs or generated API pages by hand.

## Evidence

Use Node 24, the pinned pnpm version and `pnpm install --frozen-lockfile`. Install browser engines with `pnpm e2e:install` if needed. Run `pnpm run format:check` and `pnpm run release:check`. The latter runs lint, Vitest with coverage, builds, recipe compilation, Chromium/Firefox/WebKit and package validation. Report coverage by metric, browser results and separate accessibility checks. Flag unavailable checks explicitly.
