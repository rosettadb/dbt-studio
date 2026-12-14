/**
 * Whether a SQL statement changes something, by its first verb. Both
 * processes ask: the agents' tools before they run a statement, and the
 * chat before it runs one for the user. No Electron, no React.
 */

export function getFirstSqlVerb(sql: string): string {
  // 1. Strip comments
  const withoutComments = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--.*$/gm, ' ')
    .trim();

  // 2. Strip leading WITH clauses (CTEs) to find the actual verb
  let searchSql = withoutComments;
  if (withoutComments.toUpperCase().startsWith('WITH')) {
    let depth = 0;
    let i = 0;
    const upper = withoutComments.toUpperCase();

    // Skip WITH [RECURSIVE]
    if (upper.startsWith('WITH RECURSIVE')) i = 14;
    else i = 4;

    while (i < withoutComments.length) {
      // Skip whitespace
      while (i < withoutComments.length && /\s/.test(withoutComments[i]))
        i += 1;
      // Expect CTE name
      while (
        i < withoutComments.length &&
        /[A-Za-z0-9_]/.test(withoutComments[i])
      )
        i += 1;
      // Skip whitespace
      while (i < withoutComments.length && /\s/.test(withoutComments[i]))
        i += 1;
      // Expect AS
      if (withoutComments.substring(i, i + 2).toUpperCase() === 'AS') i += 2;
      // Skip whitespace
      while (i < withoutComments.length && /\s/.test(withoutComments[i]))
        i += 1;
      // Expect ( ... )
      if (withoutComments[i] === '(') {
        i += 1;
        depth = 1;
        while (i < withoutComments.length && depth > 0) {
          if (withoutComments[i] === '(') depth += 1;
          else if (withoutComments[i] === ')') depth -= 1;
          i += 1;
        }
      }
      // Skip whitespace
      while (i < withoutComments.length && /\s/.test(withoutComments[i]))
        i += 1;
      // If comma, there's another CTE
      if (withoutComments[i] === ',') i += 1;
      else break;
    }
    searchSql = withoutComments.substring(i).trim();
  }

  const match = searchSql.match(/^([A-Za-z]+)/);
  return match?.[1]?.toUpperCase() ?? '';
}

export function isMutationSql(sql: string): boolean {
  const verb = getFirstSqlVerb(sql);
  return [
    'INSERT',
    'UPDATE',
    'DELETE',
    'MERGE',
    'TRUNCATE',
    'CREATE',
    'ALTER',
    'DROP',
    'REPLACE',
    'GRANT',
    'REVOKE',
  ].includes(verb);
}
