/** The longest text that is spoken in one go (the limit of `api.ai.speech`). */
export const MAX_SPOKEN_CHARS = 4000;

/**
 * An answer as it should be spoken: without the code (nobody wants a query
 * read out character by character), the tables and the Markdown marks.
 */
export const speechTextOf = (markdown: string): string => {
  const text = markdown
    // Fenced code is skipped, with a word that says so.
    .replace(/```[\s\S]*?(?:```|$)/g, ' (code omitted) ')
    // Table rows and their rulers.
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    // Images go, links keep their text.
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Headings, quotes and list marks at the start of a line.
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    // Emphasis and inline code marks.
    .replace(/[*_~`]+/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
  if (text.length <= MAX_SPOKEN_CHARS) return text;
  // Up to the last sentence that fits.
  const cut = text.slice(0, MAX_SPOKEN_CHARS);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n'));
  return (end > MAX_SPOKEN_CHARS / 2 ? cut.slice(0, end + 1) : cut).trim();
};
