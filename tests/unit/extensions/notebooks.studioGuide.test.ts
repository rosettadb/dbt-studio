import {
  DATA_ACCESS,
  NOTEBOOK_MODEL,
  studioNotebooksGuide,
} from '../../../src/extensions/notebooks/main/notebooksAgent.prompts';

jest.mock('../../../src/extensionApi/studioMain/connectionsRegistry', () => ({
  agentHintFor: jest.fn(() => ''),
}));
jest.mock(
  '../../../src/extensions/notebooks/shared/notebookAgentSummary',
  () => ({
    buildAgentNotebookState: jest.fn(),
  }),
);

// The Studio agent's guide for notebooks: the rules the Notebooks agent
// has in its prompt, from the same text.
describe('the Notebooks guide of the Studio agent', () => {
  it('shares the notebook model and the data access rules', () => {
    expect(studioNotebooksGuide).toContain(NOTEBOOK_MODEL);
    expect(studioNotebooksGuide).toContain(DATA_ACCESS);
  });

  it('names the parameters the model got wrong', () => {
    expect(studioNotebooksGuide).toContain('`cellType`');
    expect(studioNotebooksGuide).toContain('`source`');
    expect(studioNotebooksGuide).toContain('["pandas"]');
  });

  it('forbids pip in cells', () => {
    expect(studioNotebooksGuide).toContain('Never use `!pip`');
  });
});
