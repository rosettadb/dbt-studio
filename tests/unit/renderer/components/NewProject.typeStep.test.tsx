import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import { NewProject } from '../../../../src/renderer/components/newProject';
import type { ProjectType } from '../../../../src/types/projectTypes';

jest.mock('../../../../assets', () => ({
  icons: {},
}));

const setInclude = jest.fn();
const setSelectedConnection = jest.fn();

const Wizard: React.FC = () => {
  const [projectType, setProjectType] = React.useState<ProjectType>('dbt');
  return (
    <NewProject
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
      handleAddProject={jest.fn()}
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
