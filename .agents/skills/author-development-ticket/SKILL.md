---
name: author-development-ticket
description: Draft, split, create or substantially revise development tickets and GitHub issues for ngx-magic-scroll. Use for feature requests, improvements, regressions and technical prerequisites, including acceptance criteria and verification planning.
---

# Author a development ticket

Read [AGENTS.md](../../../AGENTS.md) and the [feature checklist](../implement-github-feature/references/workflow-checklist.md). Use the requested language or follow the issue being revised. For new issues prefer English, consistent with the recent feature tickets.

## Establish the outcome

- Confirm the repository. Read the full issue, relevant comments, linked decisions, related open and closed issues, existing public exports, examples and tests. Check for duplicate work. Preserve accepted decisions and completed items when revising.
- Identify the consumer, the failing or missing behavior, and the smallest useful result. For a regression include reproduction, actual vs expected result and relevant versions. Check whether a supported Angular or library API already solves it. Explain any gap before proposing new public surface.
- Keep one coherent outcome per ticket. Split independently useful increments. Use a short parent for a capability, with acceptance and verification in each child. Name the concrete missing result for each blocker. Keep sequencing preferences separate from dependencies and check for redundant edges and cycles.
- Consult the [behavior contracts](../../../openspec/README.md). Cite affected IDs and classify the work as a change, restoration of an existing guarantee, or internal work. Link an active change when available. Name affected principle and matrix IDs, region, trigger, allowed effects and what must remain unchanged after delayed events. If requirements conflict, describe the trade-off and recommendation for the PO. A ticket draft alone does not authorize creating change files.

## Draft the issue

Use the repository template if present. Adapt these sections to the risk and omit empty ones.

1. **Problem and outcome** — describe a concrete application scenario and observable improvement.
2. **Scope and delivery order** — state exclusions, ownership, prerequisites and independently verifiable milestones where useful.
3. **Proposed contract and developer notes** — distinguish agreed behavior from API sketches and open decisions. Include a short public-import example when helpful. Record alternatives, compatibility, defaults and failure behavior. Link supporting evidence.
4. **Acceptance and verification** — write checkboxes with setup, action and expected result, including one boundary case and a behavior that must remain unchanged. Pair each with a specific test or observation. For example, after resolving a local target, assert the public ID and unchanged focus, scroll position and URL.
5. **Demo, documentation and release** — for every new or improved public feature, turn the shared checklist into concrete issue criteria. Name the demo interaction, expected visible result and reset, affected guides and recipe, API category, relevant README changes and Unreleased entry. Apply the [documentation responsibilities](../../../CONTRIBUTING.md#documentation-responsibilities). Assign internal constraints to code comments or tests. Never require a Maintainers page update as a feature deliverable. Specify what an AI client should choose, how to check availability and what to do on older installs. Include the index, offline docs and final checks. Link the [checklist on GitHub](https://github.com/devZWO/ngx-magic-scroll/blob/main/.agents/skills/implement-github-feature/references/workflow-checklist.md) for routine details when available on the target branch. Avoid pasting generic rules. Scale internal tasks to their real impact.
6. **Agent Execution** — recommend `implement-github-feature` for product changes, plus planning and implementation effort, risk rationale and a measurable reason to escalate. Recommend a model or Eco setting only if available and verified. Keep these advisory. For other tasks name only workflows that apply.

## Review and hand off

Check that every requirement can be verified, paths and commands exist, proposed APIs are clearly identified and unresolved decisions are visible. A ticket draft ends here. When asked to create or edit an issue, apply only the requested changes. Use native GitHub fields for authorized labels, estimates, parent and dependency relationships. Read back the issue and links, verify direction and report its URL and any missing fields. A body mention alone does not establish a dependency.
