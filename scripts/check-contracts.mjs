import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import GithubSlugger from 'github-slugger';
import { parse as parseYaml } from 'yaml';

const markdown = new MarkdownIt({ html: true });
const idPattern = /\b(?:DP|EFF|INT|DST|NAV|PUB|POS|REG|CMP|VAL|UNQ)-\d{2,}\b/g;
const statuses = ['Accepted', 'Proposed', 'Reconstructed', 'Rejected', 'Deprecated', 'Superseded'];

function directories(path) {
  return existsSync(path)
    ? readdirSync(path, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];
}

function documents(path) {
  if (!existsSync(path)) return [];
  return readdirSync(path, { withFileTypes: true })
    .flatMap((entry) => {
      const file = join(path, entry.name);
      if (entry.isDirectory()) return entry.name === 'archive' ? [] : documents(file);
      return /\.mdx?$/.test(entry.name) ? [file] : [];
    })
    .sort();
}

function inlineText(token) {
  return (token.children ?? [])
    .map((child) =>
      ['text', 'code_inline', 'image'].includes(child.type)
        ? child.content
        : child.type === 'softbreak'
          ? ' '
          : '',
    )
    .join('');
}

function inspect(file) {
  const text = readFileSync(file, 'utf8');
  const tokens = markdown.parse(text, {});
  const slugger = new GithubSlugger();
  const anchors = new Set();
  const headings = [];
  const links = [];
  const codeLines = new Set(
    tokens
      .filter((token) => ['fence', 'code_block'].includes(token.type))
      .flatMap((token) =>
        Array.from({ length: token.map[1] - token.map[0] }, (_, index) => token.map[0] + index),
      ),
  );
  const prose = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'heading_open') {
      const title = inlineText(tokens[i + 1]);
      anchors.add(slugger.slug(title));
      headings.push({ title, level: token.tag, line: token.map[0] + 1 });
    }
    if (token.type === 'inline') {
      const line = (token.map?.[0] ?? 0) + 1;
      prose.push({ text: inlineText(token), line });
      for (const child of token.children ?? []) {
        const target =
          child.type === 'link_open'
            ? child.attrGet('href')
            : child.type === 'image'
              ? child.attrGet('src')
              : null;
        if (target) links.push({ target, line });
      }
    }
  }
  return { text, headings, links, anchors, prose, codeLines };
}

export function inventory(root) {
  const specs = directories(join(root, 'openspec/specs')).filter((id) =>
    existsSync(join(root, 'openspec/specs', id, 'spec.md')),
  );
  const changes = directories(join(root, 'openspec/changes')).filter(
    (id) => id !== 'archive' && !id.startsWith('.'),
  );
  return { specs, changes };
}

function compareSet(label, expected, actual, errors) {
  for (const id of expected) if (!actual.includes(id)) errors.push(`${label}: missing ${id}`);
  for (const id of actual) if (!expected.includes(id)) errors.push(`${label}: unexpected ${id}`);
  if (new Set(actual).size !== actual.length) errors.push(`${label}: duplicate IDs`);
}

export function validateReport(report, expected) {
  const errors = [];
  if (!report || !Array.isArray(report.items))
    return ['OpenSpec: invalid JSON report (missing items)'];
  if (!expected.specs.length) errors.push('OpenSpec: no baseline specs discovered on disk');
  for (const item of report.items) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !['spec', 'change'].includes(item.type) ||
      item.valid !== true
    ) {
      errors.push(`OpenSpec: invalid or failed validation item: ${JSON.stringify(item)}`);
    }
  }
  for (const [type, ids] of [
    ['spec', expected.specs],
    ['change', expected.changes],
  ]) {
    compareSet(
      `OpenSpec ${type} discovery`,
      ids,
      report.items.filter((item) => item?.type === type).map((item) => item.id),
      errors,
    );
  }
  return errors;
}

function checkLinks(root, file, doc, getDocument, errors) {
  for (const { target, line } of doc.links) {
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) continue;
    try {
      const separator = target.indexOf('#');
      const path = separator < 0 ? target : target.slice(0, separator);
      const fragment = separator < 0 ? undefined : target.slice(separator + 1);
      const decoded = decodeURIComponent(path.split('?')[0]);
      const dest = decoded ? resolve(dirname(file), decoded) : file;
      if (dest !== root && !dest.startsWith(root + sep))
        throw new Error('target outside repository');
      if (!existsSync(dest)) throw new Error('missing target');
      if (fragment && /\.mdx?$/.test(dest) && statSync(dest).isFile()) {
        const anchor = decodeURIComponent(fragment);
        if (!getDocument(dest).anchors.has(anchor)) throw new Error('missing heading fragment');
      }
    } catch (error) {
      errors.push(`${relative(root, file)}:${line}: ${target}: ${error.message}`);
    }
  }
}

function define(definitions, id, location, errors) {
  if (definitions.has(id))
    errors.push(`${location}: duplicate definition ${id} (first: ${definitions.get(id)})`);
  else definitions.set(id, location);
}

function checkSkills(root, getDocument, errors) {
  for (const name of directories(join(root, '.agents/skills'))) {
    const file = join(root, '.agents/skills', name, 'SKILL.md');
    try {
      const frontmatter = getDocument(file).text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
      if (!frontmatter) throw new Error('missing YAML frontmatter');
      const metadata = parseYaml(frontmatter[1]);
      if (
        metadata?.name !== name ||
        typeof metadata.description !== 'string' ||
        !metadata.description.trim()
      ) {
        throw new Error('name must match skill directory and description must be nonempty');
      }
    } catch (error) {
      errors.push(`${relative(root, file)}: ${error.message}`);
    }
  }
}

function checkAdrs(root, getDocument, errors) {
  const folder = join(root, 'docs/engineering/adr');
  if (!existsSync(folder)) return;
  const indexFile = join(folder, 'README.md');
  const records = new Map();
  for (const file of documents(folder).filter((file) => /^\d{4}-/.test(file.split(sep).at(-1)))) {
    const doc = getDocument(file);
    const number = file.split(sep).at(-1).slice(0, 4);
    const location = relative(root, file);
    const status = doc.text.match(/^- Status\s+—\s+(\w+)\s*$/m)?.[1];
    const date = doc.text.match(/^- Date\s+—\s+(\S+)\s*$/m)?.[1];
    if (
      !doc.headings.some(
        ({ title, level }) => level === 'h1' && title.startsWith(`ADR-${number} ·`),
      )
    )
      errors.push(`${location}: ADR heading does not match number ${number}`);
    if (!statuses.includes(status)) errors.push(`${location}: invalid ADR status ${status}`);
    if (
      status === 'Accepted' &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ||
        Number.isNaN(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date)
    ) {
      errors.push(`${location}: accepted ADR requires a valid confirmation date`);
    }
    if (records.has(number)) errors.push(`${location}: duplicate ADR number ${number}`);
    records.set(number, { status, file });
  }
  if (!existsSync(indexFile)) {
    if (existsSync(join(root, 'docs/engineering/navigation-behavior.md')))
      errors.push('docs/engineering/adr/README.md: missing ADR index');
    return;
  }
  const indexed = [];
  const index = getDocument(indexFile);
  for (const [lineNumber, line] of index.text.split(/\r?\n/).entries()) {
    if (index.codeLines.has(lineNumber)) continue;
    const match = line.match(/^\|\s*\[(\d{4})\]\(([^)]+)\)\s*\|\s*\*\*(\w+)\./);
    if (!match) continue;
    const [, number, target, status] = match;
    indexed.push(number);
    const record = records.get(number);
    if (!record || record.file !== resolve(folder, target) || record.status !== status)
      errors.push(`docs/engineering/adr/README.md: ADR ${number} target or status mismatch`);
  }
  compareSet('ADR index', [...records.keys()], indexed, errors);
}

export function checkRepository(root) {
  const errors = [];
  const cache = new Map();
  const getDocument = (file) => {
    if (!cache.has(file)) cache.set(file, inspect(file));
    return cache.get(file);
  };
  const expected = inventory(root);
  const indexFile = join(root, 'openspec/README.md');
  const definitions = new Map();
  const files = [
    ...documents(join(root, 'openspec')),
    ...documents(join(root, 'docs/engineering')),
    ...documents(join(root, '.agents')),
    ...documents(join(root, '.github')),
    ...['AGENTS.md', 'CONTRIBUTING.md', 'RELEASING.md']
      .map((name) => join(root, name))
      .filter(existsSync),
  ];
  if (!existsSync(indexFile)) errors.push('openspec/README.md: missing capability index');
  else {
    const indexed = getDocument(indexFile)
      .links.map(({ target }) => target.match(/^specs\/([^/]+)\/spec\.md$/)?.[1])
      .filter(Boolean);
    compareSet('OpenSpec capability index', expected.specs, indexed, errors);
  }
  for (const file of files) {
    const doc = getDocument(file);
    checkLinks(root, file, doc, getDocument, errors);
    const path = relative(root, file);
    if (/^openspec\/specs\/[^/]+\/spec\.md$/.test(path)) {
      for (const { title, line } of doc.headings) {
        const id = title.match(/^Requirement: ([A-Z]+-\d{2,})\b/)?.[1];
        if (id) define(definitions, id, `${path}:${line}`, errors);
      }
    }
    if (
      path === 'docs/engineering/design-principles.md' ||
      path === 'docs/engineering/navigation-behavior.md'
    ) {
      for (const [index, line] of doc.text.split(/\r?\n/).entries()) {
        if (doc.codeLines.has(index)) continue;
        const id = line.match(/^(?:- \*\*(DP-\d+) ·|\|\s*((?:EFF|INT|DST)-\d+)\s*\|)/);
        if (id) define(definitions, id[1] ?? id[2], `${path}:${index + 1}`, errors);
      }
    }
  }
  // Deltas may legitimately repeat a baseline requirement ID. Resolve each change
  // against the baseline plus its own definitions, never against sibling proposals.
  const deltaDefinitions = new Map();
  for (const file of files) {
    const path = relative(root, file);
    const change = path.match(/^openspec\/changes\/([^/]+)\/specs\/[^/]+\/spec\.md$/)?.[1];
    if (!change) continue;
    if (!deltaDefinitions.has(change)) deltaDefinitions.set(change, new Map());
    for (const { title, line } of getDocument(file).headings) {
      const id = title.match(/^Requirement: ([A-Z]+-\d{2,})\b/)?.[1];
      if (id) define(deltaDefinitions.get(change), id, `${path}:${line}`, errors);
    }
  }
  for (const file of files) {
    const path = relative(root, file);
    const change = path.match(/^openspec\/changes\/([^/]+)\//)?.[1];
    for (const { text, line } of getDocument(file).prose) {
      for (const id of new Set(text.match(idPattern) ?? [])) {
        if (!definitions.has(id) && !deltaDefinitions.get(change)?.has(id))
          errors.push(`${path}:${line}: undefined contract ID ${id}`);
      }
    }
  }
  checkSkills(root, getDocument, errors);
  checkAdrs(root, getDocument, errors);
  return errors;
}

export function validateWorkspace(root) {
  const expected = inventory(root);
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(
        new URL('../node_modules/@fission-ai/openspec/bin/openspec.js', import.meta.url),
      ),
      'validate',
      '--all',
      '--strict',
      '--no-interactive',
      '--json',
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, OPENSPEC_TELEMETRY: '0' },
    },
  );
  const errors = checkRepository(root);
  if (result.error || result.status !== 0)
    errors.push(
      `OpenSpec command failed (status ${result.status}): ${result.error ?? result.stderr}`,
    );
  try {
    errors.push(...validateReport(JSON.parse(result.stdout), expected));
  } catch (error) {
    errors.push(`OpenSpec: invalid JSON output: ${error.message}`);
  }
  return errors;
}

function main(root) {
  const expected = inventory(root);
  const errors = validateWorkspace(root);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  } else
    console.log(
      `Contracts validated: ${expected.specs.length} baseline specs, ${expected.changes.length} active changes, repository references.`,
    );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
}
