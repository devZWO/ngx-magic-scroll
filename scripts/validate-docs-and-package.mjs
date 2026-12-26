import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const distPkgDir = resolve(root, 'dist/ngx-magic-scroll');
const docsDistDir = resolve(root, 'docs/dist');
const libPkgJsonPath = resolve(root, 'projects/ngx-magic-scroll/package.json');

console.log('Running documentation and package validation checks...');

// 1. Verify build directories exist
assert.ok(existsSync(distPkgDir), `Package dist directory does not exist: ${distPkgDir}`);
assert.ok(existsSync(docsDistDir), `Docs dist directory does not exist: ${docsDistDir}`);

const libPkgJson = JSON.parse(readFileSync(libPkgJsonPath, 'utf8'));
const version = libPkgJson.version;
console.log(`Validating package @devzwo/ngx-magic-scroll version v${version}...`);

// 2. Verify version consistency
const distPkgJson = JSON.parse(readFileSync(resolve(distPkgDir, 'package.json'), 'utf8'));
assert.equal(
  distPkgJson.version,
  version,
  `dist package.json version ${distPkgJson.version} != source ${version}`,
);

// Check llms.txt in docs/dist
const llmsPath = resolve(docsDistDir, 'llms.txt');
assert.ok(existsSync(llmsPath), `llms.txt is missing in ${docsDistDir}`);
const llmsContent = readFileSync(llmsPath, 'utf8');
assert.ok(
  llmsContent.includes(`@devzwo/ngx-magic-scroll (v${version})`),
  `llms.txt does not contain package version v${version}`,
);
assert.ok(
  llmsContent.includes('/ngx-magic-scroll/recipes/wait-for-anchor.md'),
  'llms.txt does not link to the wait-for-anchor recipe',
);
assert.ok(
  llmsContent.includes('/ngx-magic-scroll/api/classes/magicscrolldirective.md#waitforanchor'),
  'llms.txt does not link directly to the waitForAnchor API method',
);

// Check CHANGELOG.md version
const changelogPath = resolve(root, 'CHANGELOG.md');
assert.ok(existsSync(changelogPath), 'Root CHANGELOG.md is missing');
const changelogContent = readFileSync(changelogPath, 'utf8');
assert.ok(
  changelogContent.includes(`## Release v${version}`),
  `CHANGELOG.md does not contain section for ## Release v${version}`,
);

// 3. Verify npm package contents
const expectedPackageFiles = [
  'ai/usage.md',
  'docs/getting-started.md',
  'docs/concepts/anchors.md',
  'docs/concepts/data-readiness-and-restoration.md',
  'docs/concepts/position-preservation.md',
  'docs/concepts/responsive-reading-position.md',
  'docs/concepts/url-state-and-navigation.md',
  'docs/recipes/material-drawer.md',
  'docs/recipes/ngrx-signal-store.md',
  'docs/recipes/paginated-lists.md',
  'docs/recipes/responsive-grid.md',
  'docs/recipes/return-to-list.md',
  'docs/recipes/rx-resource.md',
  'docs/recipes/scroll-to-anchor.md',
  'docs/recipes/wait-for-anchor.md',
  'docs/recipes/sticky-master-detail.md',
  'docs/recipes/tanstack-query.md',
  'docs/migrations/v0.0.1-rc.1-to-0.0.1-rc.2.md',
  'docs/migrations/v0.0.1-rc.2-to-1.0.0.md',
  'docs/migrations/v1.0-to-v1.1.md',
  'CHANGELOG.md',
  'README.md',
  'LICENSE',
  'THIRD_PARTY_NOTICES.txt',
  'package.json',
  'fesm2022/devzwo-ngx-magic-scroll.mjs',
  'types/devzwo-ngx-magic-scroll.d.ts',
];

for (const relPath of expectedPackageFiles) {
  const filePath = resolve(distPkgDir, relPath);
  assert.ok(existsSync(filePath), `Expected package file missing: ${relPath}`);
}
const waitRecipe = readFileSync(resolve(distPkgDir, 'docs/recipes/wait-for-anchor.md'), 'utf8');
assert.match(waitRecipe, /recipe-check: wait-for-anchor\.ts/);
assert.match(waitRecipe, /MagicScrollWaitForAnchorOptions/);
assert.match(waitRecipe, /superseded/);
const declarations = readFileSync(
  resolve(distPkgDir, 'types/devzwo-ngx-magic-scroll.d.ts'),
  'utf8',
);
assert.match(declarations, /MagicScrollWaitForAnchorOptions/);
assert.match(declarations, /MagicScrollWaitForAnchorResult/);

// Disallowed maintainer/internal docs in package
const disallowedPackageFiles = ['maintainers.md', 'docs/maintainers.md', '404.md', 'docs/404.md'];

for (const relPath of disallowedPackageFiles) {
  const filePath = resolve(distPkgDir, relPath);
  assert.ok(!existsSync(filePath), `Disallowed maintainer file bundled in package: ${relPath}`);
}
console.log(
  `  ✓ Package file bundle verified (${expectedPackageFiles.length} files present, maintainer docs excluded).`,
);

const responsiveConcept = 'concepts/responsive-reading-position';
const siteConcept = readFileSync(resolve(docsDistDir, responsiveConcept, 'index.html'), 'utf8');
assert.match(siteConcept, /Independent scroll region/);
assert.match(siteConcept, /Continuous document/);
for (const exportPath of [
  resolve(docsDistDir, `${responsiveConcept}.md`),
  resolve(distPkgDir, `docs/${responsiveConcept}.md`),
]) {
  const markdown = readFileSync(exportPath, 'utf8');
  assert.match(markdown, /reset the list without moving the surrounding document/i);
  assert.match(markdown, /reorder the items without initiating a scroll correction/i);
  assert.doesNotMatch(markdown, /ContentUpdateScenarios/);
}

// The same Agent Guide is served from a directory route and as a Markdown file.
const docsBase = new URL('https://devzwo.github.io/ngx-magic-scroll/');
const agentHtml = readFileSync(resolve(docsDistDir, 'ai/usage/index.html'), 'utf8');
const agentBody = agentHtml.split('class="sl-markdown-content">')[1]?.split('<footer')[0];
assert.ok(agentBody, 'Agent Guide HTML content is missing');
const agentMarkdown = readFileSync(resolve(docsDistDir, 'ai/usage.md'), 'utf8');
for (const [route, links] of [
  ['ai/usage/', agentBody.matchAll(/href="([^"]+)"/g)],
  ['ai/usage.md', agentMarkdown.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)],
]) {
  let checked = 0;
  for (const [, href] of links) {
    if (href.startsWith('#')) continue;
    const target = new URL(href, new URL(route, docsBase));
    if (target.origin !== docsBase.origin) continue;
    assert.ok(
      target.pathname.startsWith(docsBase.pathname),
      `Link escapes docs in ${route}: ${href}`,
    );
    const targetPath = target.pathname.slice(docsBase.pathname.length);
    const file = targetPath.endsWith('/') ? `${targetPath}index.html` : targetPath;
    assert.ok(
      existsSync(resolve(docsDistDir, file)),
      `Broken Agent Guide link in ${route}: ${href}`,
    );
    checked++;
  }
  assert.ok(checked > 0, `No local Agent Guide links found in ${route}`);
  console.log(`  ✓ Agent Guide links in ${route} verified (${checked} links).`);
}

const waitRecipeRoute = 'recipes/wait-for-anchor/';
const waitRecipeHtml = readFileSync(resolve(docsDistDir, waitRecipeRoute, 'index.html'), 'utf8');
const waitRecipeBody = waitRecipeHtml.split('class="sl-markdown-content">')[1]?.split('<footer')[0];
assert.ok(waitRecipeBody, 'Wait-for-anchor recipe HTML content is missing');
const waitRecipeLinks = [...waitRecipeBody.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
for (const { label, route, fragment } of [
  {
    label: 'readiness and restoration concept',
    route: 'concepts/data-readiness-and-restoration/',
  },
  {
    label: 'waitForAnchor() API contract',
    route: 'api/classes/magicscrolldirective/',
    fragment: 'waitforanchor',
  },
  { label: 'navigation recipe', route: 'recipes/scroll-to-anchor/' },
]) {
  const link = waitRecipeLinks.find(([, , text]) =>
    text
      .replace(/<[^>]+>/g, '')
      .trim()
      .includes(label),
  );
  assert.ok(link, `Wait-for-anchor recipe is missing its ${label} link`);
  const [, href] = link;
  const target = new URL(href, new URL(waitRecipeRoute, docsBase));
  const expectedTarget = new URL(route, docsBase);
  assert.equal(target.pathname, expectedTarget.pathname, `Incorrect ${label} link: ${href}`);
  if (fragment)
    assert.equal(target.hash, `#${fragment}`, `Missing ${label} method anchor: ${href}`);

  const targetPath = target.pathname.slice(docsBase.pathname.length);
  const targetFile = resolve(
    docsDistDir,
    targetPath.endsWith('/') ? `${targetPath}index.html` : targetPath,
  );
  assert.ok(existsSync(targetFile), `Missing ${label} page: ${targetFile}`);
  if (fragment) {
    const targetHtml = readFileSync(targetFile, 'utf8');
    assert.ok(targetHtml.includes(`id="${fragment}"`), `Missing ${label} anchor #${fragment}`);
  }
}
console.log('  ✓ Wait-for-anchor recipe links and API method anchor verified.');

const waitRecipeMarkdownRoute = 'recipes/wait-for-anchor.md';
const waitRecipeMarkdown = readFileSync(resolve(docsDistDir, waitRecipeMarkdownRoute), 'utf8');
const waitRecipeMarkdownLinks = [...waitRecipeMarkdown.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)];
for (const { label, route, fragment } of [
  {
    label: 'readiness and restoration concept',
    route: 'concepts/data-readiness-and-restoration.md',
  },
  {
    label: 'waitForAnchor() API contract',
    route: 'api/classes/magicscrolldirective/',
    fragment: 'waitforanchor',
  },
  { label: 'navigation recipe', route: 'recipes/scroll-to-anchor.md' },
]) {
  const link = waitRecipeMarkdownLinks.find(([text]) => text.replace(/`/g, '').includes(label));
  assert.ok(link, `Generated wait-for-anchor Markdown is missing its ${label} link`);
  const [, , href] = link;
  const target = new URL(href, new URL(waitRecipeMarkdownRoute, docsBase));
  const expectedTarget = new URL(route, docsBase);
  assert.equal(
    target.pathname,
    expectedTarget.pathname,
    `Incorrect Markdown ${label} link: ${href}`,
  );

  const targetPath = target.pathname.slice(docsBase.pathname.length);
  const targetFile = resolve(
    docsDistDir,
    targetPath.endsWith('/') ? `${targetPath}index.html` : targetPath,
  );
  assert.ok(existsSync(targetFile), `Missing Markdown ${label} target: ${targetFile}`);
  if (fragment) {
    assert.equal(target.hash, `#${fragment}`, `Missing Markdown ${label} method anchor: ${href}`);
    const targetHtml = readFileSync(targetFile, 'utf8');
    assert.ok(targetHtml.includes(`id="${fragment}"`), `Missing Markdown API anchor #${fragment}`);
  }
}
console.log('  ✓ Generated wait-for-anchor Markdown links and method anchor verified.');

// 4. Verify local relative markdown links in dist/ngx-magic-scroll
function scanFiles(dir, filter) {
  const results = [];
  if (!existsSync(dir)) return results;
  for (const item of readdirSync(dir)) {
    const full = join(dir, item);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...scanFiles(full, filter));
    } else if (!filter || filter(full)) {
      results.push(full);
    }
  }
  return results;
}

const bundledMdFiles = scanFiles(distPkgDir, (f) => f.endsWith('.md'));
let checkedLinksCount = 0;

for (const mdFile of bundledMdFiles) {
  const content = readFileSync(mdFile, 'utf8');
  const links = [...content.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)];
  for (const [, , href] of links) {
    if (/^(https?:|mailto:|#)/.test(href)) {
      continue;
    }
    const cleanHref = href.split('#')[0].trim();
    if (!cleanHref) continue;

    const targetFile = resolve(dirname(mdFile), cleanHref);
    assert.ok(
      existsSync(targetFile),
      `Broken local relative link in ${relative(distPkgDir, mdFile)}: "${href}" (resolved to: ${targetFile})`,
    );
    checkedLinksCount++;
  }
}
console.log(
  `  ✓ Bundled local relative links verified (${checkedLinksCount} links resolved successfully).`,
);

// 5. Verify llms.txt target endpoints in docs/dist
const llmsLinks = [...llmsContent.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)];
let checkedLlmsLinksCount = 0;

for (const [, text, href] of llmsLinks) {
  assert.ok(
    href.startsWith('/ngx-magic-scroll/'),
    `Link in llms.txt must start with /ngx-magic-scroll/: "${href}" (${text})`,
  );
  const route = href.replace(/^\/ngx-magic-scroll\//, '').split('#')[0];
  const targetDistPath = resolve(docsDistDir, route);
  assert.ok(
    existsSync(targetDistPath),
    `Link in llms.txt targets non-existent file: "${href}" -> ${targetDistPath}`,
  );
  checkedLlmsLinksCount++;
}
console.log(
  `  ✓ llms.txt endpoints verified (${checkedLlmsLinksCount} endpoints exist in docs/dist).`,
);

console.log('All documentation and package validation checks passed successfully.');
