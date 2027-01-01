# ngx-magic-scroll

[![Angular](https://img.shields.io/badge/Angular-22+-DD0031?style=flat-square&logo=angular)](https://angular.dev)
[![CI](https://img.shields.io/github/actions/workflow/status/devZWO/ngx-magic-scroll/ci.yml?style=flat-square)](https://github.com/devZWO/ngx-magic-scroll/actions/workflows/main.yml)
[![codecov](https://img.shields.io/codecov/c/github/devzwo/ngx-magic-scroll?style=flat-square)](https://codecov.io/github/devZWO/ngx-magic-scroll)
[![NPM Version](https://img.shields.io/npm/v/@devzwo/ngx-magic-scroll?style=flat-square)](https://npmjs.org/package/@devzwo/ngx-magic-scroll)
[![License](https://img.shields.io/npm/l/%40devzwo%2Fngx-magic-scroll?style=flat-square)](https://github.com/devZWO/ngx-magic-scroll/blob/main/LICENSE)

Anchor scrolling, URL synchronization and position restoration for Angular.

## Simplified API

Import `MagicScrollDirective` and use `<div magicScroll>` for static or resolver-loaded content.
Pass `[scrollSource]="projects"` for a signal or Angular resource; no resource adapter is needed.
All descendant IDs are anchors by default; `scrollAnchor` is optional.
`provideMagicScroll()` registers inheritable defaults for prefixes, measured headers and separate
restoration/interaction behavior. Region and per-call options can override them.

See the [library README](projects/ngx-magic-scroll/README.md) for examples and the migration guide.
Low-level scrolling and reactive helpers are internal. Playwright checks navigation and
restoration in Chromium, Firefox and WebKit.

Scroll-spy fragment writes yield to in-flight Router navigations, so scrolling cannot supersede a pending guard, resolver or lazy route load.

## Classify fragment publications

`isMagicScrollPublication(router.currentNavigation())` lets an application identify a Magic Scroll
fragment-publication attempt synchronously at `NavigationStart`. It is unreleased in this change, so
check the installed package declarations first. A `false` result is not an instruction to open,
scroll or focus, and older installations should handle only explicit application actions. Compare
the passive, explicit, local-target and app-link flows in the [Navigation demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/navigation); see the
[event contract](docs/src/content/docs/concepts/url-state-and-navigation.md#classify-a-fragment-publication)
and [complete recipe](docs/src/content/docs/recipes/scroll-to-anchor.md#classify-fragment-publication).

## Local reading targets

Mark an editor field with `scrollAnchorVisibility="local"` to keep it eligible as the live reading
position without publishing its ID. `liveAnchor()` exposes that measured target; `activeAnchor()` and
the URL continue to identify its nearest public ancestor in the same region. An external link to a
rendered local field is redirected to that public section; without one, restoration ends without a
scroll or URL change. See the [local anchors recipe](docs/src/content/docs/recipes/local-anchors.md)
and try the [local anchors demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/local-anchors).

`scroll.resolvePublicAnchor(id)` returns the current public ID without `#`, or `null` when the target
is unavailable or has no eligible public ancestor in its region. It is a read-only lookup: it does
not scroll, focus, write URL/history, or wait for rendering. Use it to build an application-owned
`RouterLink` only after the local target renders. Check the installed package declarations before
using it; releases without this method should use an application-known public target or omit the
link. See the [API reference](https://devzwo.github.io/ngx-magic-scroll/api/classes/magicscrolldirective/#resolvepublicanchor).

## Synchronous reveal

Available since `1.5.0`.

`scrollTo()` remains the API for deliberate fragment-synchronized anchor navigation. Use
`MagicScrollDirective.reveal()` when the application needs to make an already rendered fallback or
ID-less control visible without replacing the requested fragment, query parameters, history entry or
restoration status. The operation uses the owning region's measured header and offsets and never
takes focus; see the [anchor navigation recipe](docs/src/content/docs/recipes/scroll-to-anchor.md).
Try the [Reveal demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/reveal) to compare the
unavailable-project fallback with visible and header-hidden inspector returns.

In responsive row-based grids, resizing keeps the same card and its achievable distance from the reading line. Sorting can leave a continuous document in place or explicitly reset only an independent list with `resetToStartAfter()`. See the [responsive grid recipe](docs/src/content/docs/recipes/responsive-grid.md) or [try both layouts](https://devzwo.github.io/ngx-magic-scroll/demo/#/responsive-grid).

## Wait for a rendered anchor

Use `MagicScrollDirective.waitForAnchor()` when data is ready but a conditional target is not yet
rendered or measurable. It reports `ready`, `cancelled`, or `superseded` without scrolling,
focusing, fetching data, changing URL/history, or changing restoration state. Each wait requires an
`AbortSignal`; the latest request wins within its region. After `ready`, check your request identity
and signal, then call `scrollTo()` if navigation is still wanted—the target may have changed.

This method is available only in package releases whose declarations expose it; older installed
versions cannot use it. See the [wait-for-anchor recipe](docs/src/content/docs/recipes/wait-for-anchor.md)
and [Drawer demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/drawer).

## Restore reading position after a layout change

Call `capturePosition()` before switching layouts, then `restorePosition(snapshot, { signal })`
with an `AbortSignal`. The JSON snapshot stores the public anchor and its signed distance to the
reading line. Restoration waits for that anchor in the same region, aligns within one CSS pixel
or clamps to a scroll limit, and does not move focus or write URL/history. It does not persist
snapshots or guarantee the same text after arbitrary wrapping. Check that your installed
declarations expose both methods; `scrollTo()` is not a displacement-preserving alternative.

See the [layout-switch recipe](docs/src/content/docs/recipes/reading-position.md) and try the
[Responsive Grid demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/responsive-grid).

To resume different reading positions on browser Back and Forward even for the same URL, opt in
with `MagicScrollOptions.historyPosition` when the installed declarations expose it. See the
[history reading position recipe](docs/src/content/docs/recipes/history-reading-position.md) and
try **Enable reading history** or **Try a pending refresh** in the [Document demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/document).

## Workspace

- `projects/ngx-magic-scroll`: publishable `@devzwo/ngx-magic-scroll` library (the Angular project retains its original local name).
- `projects/demo`: routed examples for document sync, navigation restoration, Material drawers, sticky master–detail, deliberate destinations and responsive grids.
- `projects/demo/e2e`: Playwright tests.
- `docs`: Astro/Starlight documentation with API pages generated from TypeScript comments.
- `.github/workflows`: validation, GitHub Pages deployment, and npm release.

## Development

Requires Node.js 24 and pnpm 12.4.2.

```sh
pnpm install --frozen-lockfile
pnpm start
```

| Command                 | Purpose                                                 |
| ----------------------- | ------------------------------------------------------- |
| `pnpm build`            | Build library, demo, and documentation                  |
| `pnpm lib:watch`        | Rebuild the publishable library package                 |
| `pnpm lint`             | Lint TypeScript and Angular templates                   |
| `pnpm test:ci`          | Run Vitest tests with coverage                          |
| `pnpm e2e:install`      | Download Playwright browsers                            |
| `pnpm e2e:install:deps` | Install browser system dependencies if needed           |
| `pnpm e2e`              | Run tests against the demo in Chromium (default)        |
| `pnpm e2e:all`          | Run tests against the demo in Chromium, Firefox, WebKit |
| `pnpm recipes:check`    | Compile recipe TypeScript and Angular templates         |
| `pnpm docs:dev`         | Start the documentation site                            |
| `pnpm package:check`    | Build and inspect the publishable package               |
| `pnpm release:check`    | Run the complete local release validation               |
| `pnpm format`           | Format workspace files                                  |

The local demo runs at `http://127.0.0.1:4210`. Playwright reuses it locally if it is already running and starts it automatically otherwise. The scenarios check fragment synchronization, query parameter preservation, asynchronous restoration, browser back, reload, resize, drawer toggling and pagination. Library coverage is enforced at 100% per file for statements, branches, functions and lines.

## Publishing

The intended repository is `devZWO/ngx-magic-scroll`, the intended npm package is `@devzwo/ngx-magic-scroll`. See [RELEASING.md](RELEASING.md) for GitHub Pages, npm trusted publishing, version tags, and the first release.

Only `dist/ngx-magic-scroll` is published to npm; the workspace root is private. The build includes the library README and MIT license.

## Documentation

- [Online Documentation](https://devzwo.github.io/ngx-magic-scroll/)
- [AI Agent Guide](docs/src/content/docs/ai/usage.md)
- [Machine-readable Index (`llms.txt`)](https://devzwo.github.io/ngx-magic-scroll/llms.txt)
- [Changelog](CHANGELOG.md)
- [Migration Guides](docs/src/content/docs/migrations/v1.0-to-v1.1.md)

`pnpm docs:build` generates the documentation and API reference in `docs/dist`. GitHub Pages deploys the docs at `/ngx-magic-scroll/` and the demo at `/ngx-magic-scroll/demo/`.

The demo uses hash routing so direct links and refreshes work on static hosting, for example `/ngx-magic-scroll/demo/#/navigation?keep=yes#eintrag-4`. Angular Router manages the scroll anchor after the route's hash prefix.

## License

MIT, copyright 2026 devZWO GmbH. See [LICENSE](LICENSE).

## Maintainer

This project is developed and maintained by the **devZWO GmbH**.

https://devzwo.com
