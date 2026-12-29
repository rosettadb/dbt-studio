/**
 * Small edits of a page's frontmatter, used by the Pages sidebar.
 */

/** Text that can sit inside a double-quoted YAML value on one line. */
export const escapeYaml = (text: string) =>
  text.replace(/"/g, '\\"').replace(/\n/g, ' ');

/** The page's Markdown with its frontmatter title set to `title`. */
export function withFrontmatterTitle(markdown: string, title: string): string {
  const line = `title: "${escapeYaml(title)}"`;
  if (markdown.startsWith('---')) {
    const end = markdown.indexOf('\n---', 3);
    if (end > 0) {
      const frontmatter = markdown.substring(0, end);
      const rest = markdown.substring(end);
      // A function, so `$&` and the like in a title stay as typed.
      return /\ntitle:/.test(frontmatter)
        ? frontmatter.replace(/\ntitle:[^\n]*/, () => `\n${line}`) + rest
        : `${frontmatter}\n${line}${rest}`;
    }
  }
  return `---\n${line}\n---\n\n${markdown}`;
}
