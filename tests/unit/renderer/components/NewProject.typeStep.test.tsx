import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  NewProject,
  type NewProjectStart,
} from '../../../../src/renderer/components/newProject';
import { newProjectSources } from '../../../../src/extensionHost/renderer/contributions.renderer';
import { hubRenderer } from '../../../../src/extensions/hub/renderer';
import type { ProjectType } from '../../../../src/types/projectTypes';

jest.mock('../../../../assets', () => ({
  icons: {},
}));

const invoke = jest.fn();
const setInclude = jest.fn();
const setSelectedConnection = jest.fn();
const handleAddProject = jest.fn();

// The Hub card reaches the wizard the way the Hub extension adds it.
beforeAll(() => {
  hubRenderer.activate({
    ipc: { invoke, on: jest.fn() },
    newProject: { addSource: newProjectSources.add },
  } as any);
});

const Wizard: React.FC<{ startFrom?: NewProjectStart }> = ({ startFrom }) => {
  const [projectType, setProjectType] = React.useState<ProjectType>('dbt');
  return (
    <NewProject
      startFrom={startFrom}
      defaultProjectPath="/projects"
      setDefaultProjectPath={jest.fn()}
      newProject={{ name: '', createTemplateFolders: true }}
      setNewProject={jest.fn()}
      projectType={projectType}
      setProjectType={setProjectType}
      include={[]}
      setInclude={setInclude}
      validateName={() => ({ isValid: false, message: 'Name is missing' })}
      selectedConnection=""
      setSelectedConnection={setSelectedConnection}
      connectionType="standard"
      setConnectionType={jest.fn()}
      isLoadingConnections={false}
      connections={[]}
      datalakeInstances={[]}
      isLoadingDatalakes={false}
      navigate={jest.fn()}
      getFiles={jest.fn()}
      handleAddProject={handleAddProject}
      setIsAddingProject={jest.fn()}
      renderConnectionIcon={() => null}
    />
  );
};

const card = (name: RegExp) => screen.getByRole('button', { name });

describe('NewProject type step', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows the cards without a selected type or a Next button', () => {
    render(<Wizard />);

    expect(
      screen.getByRole('group', { name: 'Project type' }).children,
    ).toHaveLength(3);
    expect(
      screen.getByRole('heading', { name: 'New Project' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  it.each([
    [/dbt Project/, 'New dbt Project'],
    [/Analytics Project/, 'New Analytics Project'],
  ])('goes to the details with one click on %s', (name, title) => {
    render(<Wizard />);

    fireEvent.click(card(name));

    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByTestId('project-name-input')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
  });

  it('resets the choices only when the type changes', () => {
    render(<Wizard />);

    fireEvent.click(card(/dbt Project/));
    expect(setInclude).not.toHaveBeenCalled();
    expect(setSelectedConnection).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(card(/Analytics Project/));
    expect(setInclude).toHaveBeenCalledTimes(1);
    expect(setSelectedConnection).toHaveBeenCalledWith('');
  });

  it('opens the details without the name error from before', () => {
    render(<Wizard />);

    fireEvent.click(card(/dbt Project/));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Name is missing')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(card(/Analytics Project/));
    expect(screen.queryByText('Name is missing')).toBeNull();
  });

  it('opens the Hub in the browser and stays on the cards', () => {
    const open = jest.spyOn(window, 'open').mockReturnValue(null);
    render(<Wizard />);

    fireEvent.click(card(/From the Hub/));

    expect(open).toHaveBeenCalledWith(
      'https://cloud.rosettadb.io/products',
      '_blank',
    );
    expect(screen.getByTestId('project-type-step')).toBeInTheDocument();
    open.mockRestore();
  });
});

describe('NewProject opened by a link from the Hub', () => {
  const titanic = { id: 'phihung-titanic', type: 'dataset', name: 'titanic' };
  const startFrom = { sourceId: 'hub', selected: titanic };

  beforeEach(() => jest.clearAllMocks());

  it('starts on the details of the product, with Create as the last step', () => {
    render(<Wizard startFrom={startFrom} />);

    expect(screen.getByTestId('project-start-from')).toHaveTextContent(
      'From the Hub: titanic',
    );
    expect(screen.getByTestId('project-name-input')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  it('has the Hub create the project and blocks the buttons meanwhile', async () => {
    let finish = () => {};
    handleAddProject.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    render(<Wizard startFrom={startFrom} />);

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(screen.getByRole('button', { name: 'Creating...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();

    const [createFromSource] = handleAddProject.mock.calls[0];
    await createFromSource({ projectPath: '/projects/trip', name: 'trip' });
    expect(invoke).toHaveBeenCalledWith('hub:create-project', {
      productId: 'phihung-titanic',
      projectPath: '/projects/trip',
      connectionId: undefined,
    });

    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled();
  });

  it('shows the details last, also when the catalog step has the same name', () => {
    const source = newProjectSources.add({
      ...newProjectSources.get('hub')!,
      id: 'other',
      stepLabel: 'Details',
    });
    render(<Wizard startFrom={{ ...startFrom, sourceId: 'other' }} />);

    expect(screen.getByTestId('project-name-input')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument();
    source.dispose();
  });

  it('goes back to the cards, where a blank project no longer uses the product', () => {
    render(<Wizard startFrom={startFrom} />);

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByTestId('project-type-step')).toBeInTheDocument();

    fireEvent.click(card(/dbt Project/));
    expect(screen.queryByTestId('project-start-from')).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
  });
});
