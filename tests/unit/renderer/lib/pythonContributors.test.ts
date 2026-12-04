import {
  pythonCodeSnippets,
  pythonItemsAt,
  registerPythonCompletionContributor,
} from '../../../../src/renderer/lib/monaco/completions/pythonContributors';

const range = {
  startLineNumber: 1,
  endLineNumber: 1,
  startColumn: 1,
  endColumn: 1,
};
const item = (label: string) => ({ label, kind: 0, insertText: label, range });

describe('contributors to the Python autocomplete', () => {
  it('offers nothing of its own while there is no contributor', async () => {
    await expect(
      pythonItemsAt({ lineUpToCursor: "dbt.ref('", range }),
    ).resolves.toBeNull();
    expect(pythonCodeSnippets(range)).toEqual([]);
  });

  it('gives a position to the first contributor that owns it, and collects every snippet', async () => {
    const first = registerPythonCompletionContributor({
      id: 'first',
      itemsAt: ({ lineUpToCursor }) =>
        lineUpToCursor.endsWith("ref('") ? [item('orders')] : null,
      codeSnippets: () => [item('first snippet')],
    });
    const second = registerPythonCompletionContributor({
      id: 'second',
      itemsAt: async () => [item('from second')],
      codeSnippets: () => [item('second snippet')],
    });

    await expect(
      pythonItemsAt({ lineUpToCursor: "dbt.ref('", range }),
    ).resolves.toEqual([item('orders')]);
    await expect(
      pythonItemsAt({ lineUpToCursor: 'x = ', range }),
    ).resolves.toEqual([item('from second')]);
    expect(pythonCodeSnippets(range).map((entry) => entry.label)).toEqual([
      'first snippet',
      'second snippet',
    ]);

    first.dispose();
    second.dispose();
    await expect(
      pythonItemsAt({ lineUpToCursor: "dbt.ref('", range }),
    ).resolves.toBeNull();
    expect(pythonCodeSnippets(range)).toEqual([]);
  });
});
