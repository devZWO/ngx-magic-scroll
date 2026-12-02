import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mdxToMarkdown } from './mdx-to-markdown.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const docsDistDir = resolve(root, 'docs/dist');
const docsSrcDir = resolve(root, 'docs/src/content/docs');

if (!existsSync(docsDistDir)) {
  mkdirSync(docsDistDir, { recursive: true });
}

console.log('Generating Markdown endpoints for @devzwo/ngx-magic-scroll...');

// Copy CHANGELOG.md to docs/dist/CHANGELOG.md
if (existsSync(resolve(root, 'CHANGELOG.md'))) {
  const changelog = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8');
  writeFileSync(resolve(docsDistDir, 'CHANGELOG.md'), changelog, 'utf8');
  console.log('  ✓ Exported CHANGELOG.md');
}

// Function to recursively scan directories
function scanDirectory(dir) {
  const results = [];
  if (!existsSync(dir)) return results;
  const list = readdirSync(dir);
  for (const file of list) {
    const fullPath = join(dir, file);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      results.push(...scanDirectory(fullPath));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

// Export all Markdown documents from docs/src/content/docs/
const allContentFiles = scanDirectory(docsSrcDir).filter((file) => /\.mdx?$/.test(file));
const markdownPaths = new Set(
  allContentFiles.map((file) => relative(docsSrcDir, file).replace(/\.mdx$/, '.md')),
);
if (existsSync(resolve(root, 'CHANGELOG.md'))) markdownPaths.add('CHANGELOG.md');

function rebaseLinks(content, markdownPath) {
  // Starlight resolves relative links from a directory route; a Markdown URL has one fewer level.
  const route = '/' + markdownPath.replace(/\.md$/, '').replace(/(^|\/)index$/, '');
  return content.replace(
    /(\[[^\]\n]+\]\()(\.\.?\/[^\s)#]+)(#[^\s)]*)?\)/g,
    (link, label, href, fragment = '') => {
      const path = posix.resolve(route, href).slice(1);
      const target = [
        path.replace(/\.mdx$/, '.md'),
        `${path}.md`,
        posix.join(path, 'index.md'),
      ].find((candidate) => markdownPaths.has(candidate));
      return target
        ? `${label}${posix.relative(posix.dirname(markdownPath), target)}${fragment})`
        : link;
    },
  );
}

let exportedCount = 0;

for (const filePath of allContentFiles) {
  const relPath = relative(docsSrcDir, filePath);
  if (filePath.endsWith('.md')) {
    const dest = resolve(docsDistDir, relPath);
    mkdirSync(dirname(dest), { recursive: true });
    const content = rebaseLinks(readFileSync(filePath, 'utf8'), relPath);
    writeFileSync(dest, content, 'utf8');
    exportedCount++;

    // If filename has uppercase characters, also create lowercase alias for URL routing compatibility
    const lowerRelPath = relPath.toLowerCase();
    if (lowerRelPath !== relPath) {
      const lowerDest = resolve(docsDistDir, lowerRelPath);
      mkdirSync(dirname(lowerDest), { recursive: true });
      writeFileSync(lowerDest, content, 'utf8');
      exportedCount++;
    }
  } else if (filePath.endsWith('.mdx')) {
    const destRel = relPath.replace(/\.mdx$/, '.md');
    const dest = resolve(docsDistDir, destRel);
    mkdirSync(dirname(dest), { recursive: true });
    const content = rebaseLinks(mdxToMarkdown(readFileSync(filePath, 'utf8')), destRel);
    writeFileSync(dest, content, 'utf8');
    exportedCount++;

    const lowerRelPath = destRel.toLowerCase();
    if (lowerRelPath !== destRel) {
      const lowerDest = resolve(docsDistDir, lowerRelPath);
      mkdirSync(dirname(lowerDest), { recursive: true });
      writeFileSync(lowerDest, content, 'utf8');
      exportedCount++;
    }
  }
}

console.log(`Markdown export complete (${exportedCount} markdown endpoints created).`);
