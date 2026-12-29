---
name: implement-github-feature
description: Implement a feature for ngx-magic-scroll, API enhancement or behavior fix from a GitHub issue, URL or direct request. Includes tests, interactive demo, consumer documentation, AI guidance and package verification. Excludes purely operational work.
---

# Implement a GitHub feature

Read [AGENTS.md](../../../AGENTS.md), [CONTRIBUTING.md](../../../CONTRIBUTING.md) and the [feature checklist](references/workflow-checklist.md) before planning. Follow the [documentation responsibilities](../../../CONTRIBUTING.md#documentation-responsibilities) even when a ticket uses “maintainer guidance” for technical details. Apply the checklist even when the issue omits documentation or demo work. Use [author-development-ticket](../author-development-ticket/SKILL.md) for issue writing and [prepare-release](../prepare-release/SKILL.md) for versioning.

## Establish the contract

1. Confirm the repository and current changes. Resolve issue numbers against `devZWO/ngx-magic-scroll`. Read the full issue, relevant comments and dependencies via GitHub or authenticated `gh`. For a direct request, use the supplied requirements. If evidence is missing, identify what remains uncertain. Ignore files under `proposal/` as required by the repository workflow.
2. Compare acceptance criteria with `projects/ngx-magic-scroll/src/public-api.ts`, affected implementation, tests, published behavior and examples. Separate approved decisions from suggested implementation details. Surface material contradictions before changing the contract.
3. Map each criterion to a regression test, a demo observation and the docs a consumer would use. Identify compatibility risks, unintended side effects and any migration. Keep unrelated work out of scope.
4. Apply the [OpenSpec selection rules](../../../openspec/README.md#when-a-change-is-required). Reconcile the ticket with the actual requirements and active change. For work requiring a change, prepare or update the proposal and deltas before altering behavior. Name affected principle and matrix IDs, region, trigger, allowed effects and what must remain unchanged after delayed events. Keep disputed scope pending a PO decision. Report the affected IDs, changed artifacts and actual validation results.

## Implement and demonstrate

- Write failing Vitest tests first or alongside the implementation. Exercise public behavior with strict types and complete fixtures, including failure, cleanup and repeated use where relevant. Preserve existing defaults and test unchanged callers. Review signal reactivity, SSR guards, router fragments, history, focus, restoration, scroll spy, dynamic layout and user cancellation where affected. See [quality standards](references/quality-standards.md).
- Keep the reusable behavior in the library. Export only the intended contract through the public entry point. Explain non-obvious invariants near the code. Use a Mermaid diagram when it clarifies a sequence or ownership boundary.
- Complete the linked checklist in the same change. A new or enhanced feature needs a working demo and updated consumer and AI guidance even when its TypeScript signature is unchanged. For a correction that restores an existing documented contract, reproduce it, add regression coverage and correct stale examples or guidance.

## Verify and report

Run focused checks during development and the checklist's final checks on the finished changes. Recheck affected outputs after fixes. Report each criterion with its evidence, the demo route and reproduction steps, changed docs and AI examples, actual checks, failures and gaps. Explain any inapplicable item. Keep the version unchanged and record user-visible changes under Unreleased. Use Conventional Commits when asked to commit. Leave publication and issue closure to explicit requests.
