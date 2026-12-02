/** Remove site-only markup while keeping the surrounding standalone explanation. */
export function mdxToMarkdown(content) {
  return content
    .replace(/import\s+[^;]+;\s*\n/g, '')
    .replace(/^<ContentUpdateScenarios\s*\/>\s*$/gm, '')
    .replace(/<CardGrid[^>]*>/g, '')
    .replace(/<\/CardGrid>/g, '')
    .replace(/<Card\s+title="([^"]+)"[^>]*>/g, '### $1\n')
    .replace(/<\/Card>/g, '');
}
