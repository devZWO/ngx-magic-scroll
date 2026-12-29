import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { parse as parseYaml } from 'yaml';
import { dirname, join } from 'node:path';
import {
  checkRepository,
  inventory,
  validateReport,
  validateWorkspace,
} from './check-contracts.mjs';

let root;
function write(path, content) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}
const spec =
  '# Field presence\n\n## Purpose\n\nDescribe how the library recognizes present field values for all callers.\n\n## Requirements\n\n### Requirement: VAL-01 Presence\n\nThe library SHALL recognize present values.\n\n#### Scenario: Present value\n\n- **WHEN** a value is present\n- **THEN** validation succeeds\n';
const change = 'openspec/changes/extend-presence';
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'contracts-'));
  write('openspec/config.yaml', 'schema: spec-driven\n');
  write(
    'openspec/README.md',
    '# Contracts\n\n| Capability | Scope |\n| --- | --- |\n| [field-presence](specs/field-presence/spec.md) | VAL-01 |\n',
  );
  write('openspec/specs/field-presence/spec.md', spec);
  write(
    'AGENTS.md',
    '[Skill](.agents/skills/check/SKILL.md)\n\n[Requirement][presence]\n\n[presence]: openspec/specs/field-presence/spec.md#requirement-val-01-presence\n',
  );
  write(
    '.agents/skills/check/SKILL.md',
    '---\nname: check\ndescription: Check things\n---\n# Skill\n',
  );
});
afterEach(() => rmSync(root, { force: true, recursive: true }));

describe('OpenSpec discovery and validation', () => {
  it('validates a baseline with no changes and ignores archive', () => {
    write('openspec/changes/archive/old/proposal.md', 'Historical content');
    expect(inventory(root)).toEqual({ specs: ['field-presence'], changes: [] });
    expect(validateWorkspace(root)).toEqual([]);
  });
  it('validates an active delta independently of its baseline', () => {
    write(
      change + '/proposal.md',
      '## Why\n\nExtend presence.\n\n## What Changes\n\nAdd another rule.\n\n## Impact\n\nField presence.\n',
    );
    write(
      change + '/specs/field-presence/spec.md',
      '## ADDED Requirements\n\n### Requirement: VAL-02 Additional presence\n\nThe library SHALL accept another value.\n\n#### Scenario: Another value\n\n- **WHEN** a value is present\n- **THEN** validation succeeds\n',
    );
    expect(inventory(root).changes).toEqual(['extend-presence']);
    expect(validateWorkspace(root)).toEqual([]);
  });
  it('fails with malformed OpenSpec requirements', () => {
    write('openspec/specs/field-presence/spec.md', '# Invalid\n');
    expect(validateWorkspace(root).join('\n')).toMatch(
      /OpenSpec command failed|failed validation item/,
    );
  });
  it('rejects incomplete or empty discovery and invalid output', () => {
    const expected = { specs: ['a', 'b'], changes: ['c'] };
    expect(validateReport({}, expected)).not.toEqual([]);
    expect(validateReport({ items: [] }, expected)).toHaveLength(3);
    expect(validateReport({ items: [{ id: 'a', type: 'spec', valid: true }] }, expected)).toEqual([
      'OpenSpec spec discovery: missing b',
      'OpenSpec change discovery: missing c',
    ]);
    expect(validateReport({ items: [] }, { specs: [], changes: [] })).toContain(
      'OpenSpec: no baseline specs discovered on disk',
    );
  });
  it('rejects failed items and duplicated discovery IDs', () => {
    const item = { id: 'a', type: 'spec', valid: true };
    const expected = { specs: ['a'], changes: [] };
    expect(validateReport({ items: [item, item] }, expected)).toContain(
      'OpenSpec spec discovery: duplicate IDs',
    );
    expect(validateReport({ items: [{ ...item, valid: false }] }, expected).join('\n')).toContain(
      'failed validation item',
    );
  });
  it('requires the capability index to match disk', () => {
    write('openspec/README.md', '# Empty index');
    expect(checkRepository(root)).toContain('OpenSpec capability index: missing field-presence');
  });
});

describe('repository references', () => {
  it('rejects duplicate requirement IDs and unknown references', () => {
    write('openspec/specs/field-presence/spec.md', spec + '\n### Requirement: VAL-01 Duplicate\n');
    write('docs/engineering/validator-contracts.md', 'Unknown VAL-99.');
    const errors = checkRepository(root).join('\n');
    expect(errors).toContain('duplicate definition VAL-01');
    expect(errors).toContain('undefined contract ID VAL-99');
  });
  it('checks local links including reference links and heading fragments', () => {
    write('AGENTS.md', '[missing](missing.md)\n\n[bad][id]\n\n[id]: openspec/README.md#absent\n');
    const errors = checkRepository(root).join('\n');
    expect(errors).toContain('missing.md: missing target');
    expect(errors).toContain('openspec/README.md#absent: missing heading fragment');
  });
  it('ignores external URLs and code examples, accepts repeated GitHub headings', () => {
    write(
      'AGENTS.md',
      '[external](https://example.com/nope)\n\n[heading](#one-1)\n\n## One\n\n## One\n\n```md\n[missing](missing.md) VAL-99\n```\n',
    );
    expect(checkRepository(root)).toEqual([]);
  });
  it('rejects a missing skill link or invalid skill metadata', () => {
    write('AGENTS.md', '[Skill](.agents/skills/missing/SKILL.md)');
    write('.agents/skills/check/SKILL.md', '---\nname: wrong\n---\n');
    const errors = checkRepository(root).join('\n');
    expect(errors).toContain('missing/SKILL.md: missing target');
    expect(errors).toContain('name must match skill directory');
  });
  it('checks matrix and design IDs but ignores definitions in fenced examples', () => {
    write(
      'docs/engineering/design-principles.md',
      '- **DP-01 · Rule.**\n\n```md\n- **DP-01 · Example.**\n```\n',
    );
    write(
      'docs/engineering/navigation-behavior.md',
      '| ID | Rule |\n| --- | --- |\n| DST-10 | Proposal DP-01 |\n',
    );
    expect(checkRepository(root)).toEqual([]);
    write(
      'docs/engineering/navigation-behavior.md',
      '| ID | Rule |\n| --- | --- |\n| DST-10 | Proposal DP-01 |\n| DST-10 | Duplicate DP-77 |\n',
    );
    expect(checkRepository(root).join('\n')).toMatch(/duplicate definition DST-10/);
    expect(checkRepository(root).join('\n')).toMatch(/undefined contract ID DP-77/);
  });
  it('checks accepted ADR dates and index status without requiring reserved topics', () => {
    write(
      'docs/engineering/adr/0001-example.md',
      '# ADR-0001 · Example\n\n- Status — Accepted\n- Date — 2026-02-28\n',
    );
    write(
      'docs/engineering/adr/README.md',
      '| ADR | Decision |\n| --- | --- |\n| [0001](0001-example.md) | **Accepted.** Decision |\n\n**Reserved topic 0009 · Future.**\n',
    );
    expect(checkRepository(root)).toEqual([]);
    write(
      'docs/engineering/adr/0001-example.md',
      '# ADR-0001 · Example\n\n- Status — Accepted\n- Date — 2026-02-30\n',
    );
    write(
      'docs/engineering/adr/README.md',
      '| ADR | Decision |\n| --- | --- |\n| [0001](0001-example.md) | **Proposed.** Decision |\n',
    );
    const errors = checkRepository(root).join('\n');
    expect(errors).toContain('valid confirmation date');
    expect(errors).toContain('target or status mismatch');
  });
});

describe('CI integration', () => {
  it('keeps the check unconditional in the reusable lint job and calls it once locally', () => {
    const ci = parseYaml(
      readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'),
    );
    const publish = parseYaml(
      readFileSync(new URL('../.github/workflows/publish.yml', import.meta.url), 'utf8'),
    );
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(ci.on.workflow_call).toBeDefined();
    expect(ci.on.pull_request).not.toBeUndefined();
    expect(ci.on.push.branches).toContain('main');
    expect(ci.jobs.lint.if).toBeUndefined();
    const steps = ci.jobs.lint.steps.filter((step) => step.run === 'pnpm run contracts:check');
    expect(steps).toHaveLength(1);
    expect(steps[0].if).toBeUndefined();
    expect(publish.jobs.validate.uses).toBe('./.github/workflows/ci.yml');
    expect(publish.jobs.validate.with['skip-site-builds']).toBe(true);
    expect(publish.jobs.publish.needs).toBe('validate');
    expect(
      manifest.scripts['release:check']
        .split(' && ')
        .filter((command) => command === 'pnpm run contracts:check'),
    ).toHaveLength(1);
  });
});
