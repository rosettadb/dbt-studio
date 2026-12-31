import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  AppContext,
  AppProvider,
} from '../../../../src/renderer/context/AppProvider';

// Studio loads the tables of the project that is open. A project without a
// connection has none to load: asking for them only makes an error.

let mockSelectedProject: { id: string; connectionId?: string } | undefined;
const mockExtractSchema = jest.fn();

jest.mock('../../../../src/renderer/components', () => ({
  Splash: () => null,
}));
jest.mock('../../../../src/renderer/controllers', () => ({
  useGetProjects: () => ({ data: [] }),
  useGetSelectedProject: () => ({ data: mockSelectedProject }),
  useGetSettings: () => ({}),
  useRefreshOnProjectsChanged: () => undefined,
  useProfile: () => ({}),
}));
jest.mock(
  '../../../../src/renderer/controllers/aiProviders.controller',
  () => ({ useGetActiveAIProvider: () => ({}) }),
);
jest.mock('../../../../src/renderer/services', () => ({
  projectsServices: {
    extractSchema: (project: unknown) => mockExtractSchema(project),
  },
}));

const Tables = () => {
  const { schema, fetchSchema } = React.useContext(AppContext);
  return (
    <button type="button" onClick={() => fetchSchema()}>
      {(schema ?? []).map(({ name }) => name).join() || 'no tables'}
    </button>
  );
};
const studio = () => (
  <AppProvider>
    <Tables />
  </AppProvider>
);

beforeEach(() => {
  mockExtractSchema.mockReset().mockResolvedValue([{ name: 'orders' }]);
});

it('loads the tables of a project with a connection', async () => {
  mockSelectedProject = { id: 'a', connectionId: 'c' };
  render(studio());
  expect(await screen.findByText('orders')).toBeInTheDocument();
  expect(mockExtractSchema).toHaveBeenCalledTimes(1);
});

it('asks for no tables without a connection, and drops the old ones', async () => {
  mockSelectedProject = { id: 'a', connectionId: 'c' };
  const { rerender } = render(studio());
  await screen.findByText('orders');
  mockSelectedProject = { id: 'b' };
  rerender(studio());
  const button = await screen.findByText('no tables');
  await act(async () => {
    fireEvent.click(button);
  });
  expect(mockExtractSchema).toHaveBeenCalledTimes(1);
});
