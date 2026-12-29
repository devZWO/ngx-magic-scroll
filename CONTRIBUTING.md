# Contributing

Use Node.js 24 and pnpm 12.4.2. Run `pnpm install --frozen-lockfile`, then `pnpm e2e:install` for browser tests. System dependencies may require `pnpm e2e:install:deps`.

Run `pnpm start` for the demo at `http://127.0.0.1:4210`. It uses the library source directly. Use `pnpm docs:dev` for the docs and `pnpm lib:watch` for the publishable package. See the [workspace layout](README.md#workspace) and [development commands](README.md#development).

Keep public library code in `projects/ngx-magic-scroll/src/lib` and explicitly export the intended API through `src/public-api.ts`. Document exported symbols with TSDoc so the API reference remains current. Keep application-specific behavior in the demo.

Use strict TypeScript, standalone Angular components, signals, native control flow, and `inject()`. Unit tests use Angular's Vitest builder. Navigation and scroll behavior must be verified through the real demo with Playwright.

Use `pnpm lint`, `pnpm test:ci` and `pnpm e2e:all` to check lint, unit tests and browser behavior. The browser suite exercises `projects/demo/e2e` in Chromium, Firefox and WebKit.

Before opening a pull request, run `pnpm release:check`. Format changed files with Prettier. Include meaningful tests for behavior changes and update docs when the API changes.

Be respectful in issues and reviews. Contributions are submitted under this repository's MIT license. Only submit material you have the right to contribute.

## Recipe examples

Run `pnpm recipes:check` after changing recipes. It builds the public package and compiles the complete TypeScript examples marked with `<!-- recipe-check: filename.ts -->` in the Markdown source, including strict Angular template checks. Use unique filenames and matching relative imports for examples spanning multiple files. Small context-dependent override snippets are not standalone compilation units.

Data-source integration tests use real Angular resources, NgRx Signal Store and TanStack Query with controlled Observables and Promises. No backend is required. Keep NgRx and TanStack as development dependencies only. Browser layout and actual scrolling remain covered by the demo's Playwright tests.

## Behavior and architecture

Start with the [behavior contracts](openspec/README.md) and [design rules](docs/engineering/design-principles.md), [behavior matrices](docs/engineering/navigation-behavior.md) and [ADR index](docs/engineering/adr/README.md). OpenSpec describes observable behavior, while an ADR explains a durable architectural choice. Use the [selection rules](openspec/README.md#when-a-change-is-required) to decide whether a separate change is needed. Include the affected IDs and evidence in the PR. Keep unresolved proposals out of consumer usage instructions.

## Contract checks

Run `pnpm run contracts:check` after installing the locked dependencies on Node 24. This uses the pinned local OpenSpec CLI (no on-demand downloads) and checks baseline and active-change discovery separately, the linked capability inventory, repository Markdown links and heading fragments, skill metadata, contract IDs and applicable ADR metadata. The same command runs in the CI lint job, including release-validation calls that skip site builds, and once in `pnpm run release:check`.

If it fails, follow the reported path, ID or OpenSpec diagnostic. Repair the source link, inventory, definition or delta rather than weakening the checks. Run `pnpm run contracts:test` to exercise isolated positive and negative tooling fixtures. Archived changes, external URLs and fenced/indented code examples are outside this structural check; it checks local Markdown links rather than rendered HTML/MDX or generated API pages. Open evidence questions and proposed decisions remain reviewable. The check cannot establish behavior, sufficiency of evidence or owner approval.

## Documentation responsibilities

Choose the destination by the reader's question. Review both READMEs for public changes. Update each only when its answer changes. Link to the detailed source instead of duplicating it.

- **Who is responsible?** `docs/src/content/docs/maintainers.md` introduces the project, its maintainers, contact and contribution channels, issue reporting and license. Edit it only when these facts change. Keep feature descriptions, API examples, implementation decisions, setup commands, tests, release steps and version history off this page.
- **What does this project offer?** The root `README.md` helps GitHub visitors assess the library, find the demo and docs, and start local development. Keep the overview selective. Avoid exhaustive API lists, detailed tutorials and release logs.
- **How do I use the installed package?** `projects/ngx-magic-scroll/README.md` covers installation, supported peers, public imports, common usage, defaults, limitations and links that work from npm. Exclude repository setup, internal APIs, CI instructions and unpublished APIs presented as available.
- **What changed for consumers?** Root `CHANGELOG.md` records user-visible changes, compatibility impact and migration links. Add pending changes under `## Unreleased` and move them into the matching version at release. Exclude plans, implementation diaries, raw commit lists, test reports and tutorials.
- **How does a feature work?** Explain behavior in concepts, show complete use cases in recipes and document the public contract in TSDoc. Keep upgrade steps in migration guidance. Regenerate TypeDoc pages from source.
- **How should an AI client integrate it?** Put selection rules, version checks, fallbacks and checked public examples in `docs/src/content/docs/ai/usage.md`. Maintain task guidance and public links in `docs/src/pages/llms.txt.ts`. Keep repository automation instructions in `AGENTS.md` and the skills.
- **How do contributors work on the project?** Keep recurring setup, checks and contribution procedures in `CONTRIBUTING.md`. Document publishing and hosting in [RELEASING.md](RELEASING.md). Avoid per-feature development logs. Explain implementation constraints next to the code, capture regressions in tests and report execution results in the issue or pull request.

When a ticket requests “maintainer guidance” or “developer documentation”, identify the information it needs. Route it by purpose using the rules above. The wording alone never requires a change to the Maintainers page.

For example, explain how to choose a shareable anchor in the local anchors recipe. Test that resolving it leaves the URL and focus unchanged. Leave the Maintainers page untouched.
