---
name: prepare-release
description: Determine the next SemVer version for @devzwo/ngx-magic-scroll, review unreleased changes, prepare the changelog and package metadata, or validate a release candidate. Use for version advice, release preparation and authorized release execution.
---

# Prepare a library release

For version advice, inspect and report only. For preparation, edit and verify locally. Leave commits, pushes and tags to explicit requests. Publishing a GitHub release triggers npm and Pages. Require explicit authorization for that external action. Read [AGENTS.md](../../../AGENTS.md), [RELEASING.md](../../../RELEASING.md) and the current [publish workflow](../../../.github/workflows/publish.yml).

## Determine the baseline

- Check worktree, target commit, branch and available history. Separate local changes from the intended release. Read `projects/ngx-magic-scroll/package.json` and root `CHANGELOG.md`. The workspace is private.
- Compare reachable version tags, GitHub releases (including prereleases), and `npm view @devzwo/ngx-magic-scroll versions dist-tags --json`. Identify the last published stable version and its exact commit on the target line. For a maintenance branch, compare with that line and check whether publishing would move `latest` backwards.
- Inspect the full diff and log from that commit to the candidate, including public declarations, runtime behavior, exports, peers, package contents, docs and migrations. Reconcile with Unreleased and merged issues. Exclude open work and reverted changes. Investigate disagreements and missing history. State a provisional recommendation if evidence is unavailable. Resolve discrepancies before finalizing or publishing.
- Cross-check the [behavior contracts](../../../openspec/README.md) and relevant change records against the actual package diff. Check focus, URL and history effects, timing, interruption and defaults even when signatures match. Exclude proposals and purely retrospective documentation from the version bump. Flag unexplained differences and validate changed OpenSpec artifacts before finalizing. Preserve the existing release checks and publication authorization.

## Recommend the smallest compatible version

Use [SemVer](https://semver.org/) and the strongest actual consumer impact across the whole diff. Commit prefixes and issue labels are hints. Give the baseline, decisive change, compatibility evidence and candidate.

For a stable release such as `1.6.0`, apply these rules.

- **Major** (`2.0.0`) for an incompatible public contract, removed export, broken valid TypeScript call, dropped supported peer range or breaking default.
- **Minor** (`1.7.0`) for a compatible new capability, optional API or public deprecation.
- **Patch** (`1.6.1`) for a compatible fix restoring documented behavior.
- **No package release by default** for internal tooling or site changes with no package impact. 2.0.0 |
  | Compatible new capability, optional API or public deprecation | 1.7.0 |
  | Compatible fix restoring documented behavior | 1.6.1 |
  | Only internal tooling or site changes with no package impact | No package release by default |

Check real consumer impact for packaged documentation and ambiguous fixes. For 0.x follow explicit project policy and explain instability. For an experimental release, derive the target core version first, then choose the next unused prerelease identifier in the intended series. A stable promotion drops the suffix after rechecking the full stable-to-candidate diff. Check existing tags, releases and npm versions. For a new stable line reset lower components to zero. If already prepared, verify the existing candidate instead of incrementing twice. Never overwrite published versions or move existing tags.

## Prepare and validate

1. Set the version in the library manifest. Leave the private root version unchanged. Check `pnpm-lock.yaml` for affected references. Keep the existing pnpm version. Review the diff for unrelated dependency changes.
2. Move only shipped entries from `## Unreleased` into `## Release vX.Y.Z (YYYY-MM-DD)` using the actual release date. Keep the heading prefix required by `scripts/validate-docs-and-package.mjs`. Keep historical entries intact. Group changes by consumer impact. Include breaking changes, migration examples, deprecations, fixes and issue links where useful. Preserve unrelated pending work and avoid duplicate entries. Track prerelease changes through stable promotion.
3. Reconcile the [feature checklist](../implement-github-feature/references/workflow-checklist.md) against the full release. Follow the [documentation responsibilities](../../../CONTRIBUTING.md#documentation-responsibilities). Resolve pending minimum versions wherever the included APIs are documented in READMEs, guides, AI instructions and index sources. Keep release details off the Maintainers page. Preserve prior introductions and older-version fallbacks. Clearly distinguish candidate availability from published support.
4. Run `openspec validate --all --strict --no-interactive` from the repository root and confirm that all expected specifications were checked. Run `pnpm run release:check`. Verify the built `dist/ngx-magic-scroll/package.json` name and version, package files and offline links, generated Markdown, `llms.txt`, demo and migration path. Compare the intended tag with the exact built version. Recheck the diff after builds for unrelated generated changes. Report failures or unavailable checks as blockers to publication.
5. Return the proposed version and tag, rationale, changed files, release notes, validation evidence and any blockers. Preparation ends here.

## Only for an authorized publication

Ensure the reviewed commit contains exactly the validated changes and CI passed for it. Recheck that the intended version is still free on npm. Verify the tag targets that commit and matches the library version. Use `vX.Y.Z` including any prerelease suffix. Check this manually even if the workflow succeeds. Confirm the GitHub prerelease flag agrees with the version and desired npm channel. Publish the release with the reviewed notes only within the requested scope. Use `publish.yml` and its validated `npm-package` artifact from `ci.yml`. Do not run a separate local publish. Monitor that workflow and `pages.yml`, verify the registry version and dist-tag (`next` for prereleases, `latest` for stable), live docs, index and demo. On partial failure check actual publication state before any retry and report remaining work.
