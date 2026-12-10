import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { projectDataSection } from '../../../src/extensions/sql/renderer/fileView/data/ProjectDataSection';
import { bindDbtApi } from '../../../src/extensions/sql/renderer/fileView/runsAsWritten';
import { isDbtSqlFile } from '../../../src/extensions/dbt/renderer/run/sqlFileKind';

// --- what the section uses from Studio ------------------------------------

type Connection = {
  id: string;
  connection: { type: string; name: string; instanceId?: string };
};
let mockConnections: Connection[];
let mockActiveFilePath: string | undefined;
let mockTreeProps: Record<string, any> | undefined;
let mockTreeMounts = 0;
const mockSchemaFor = jest.fn();
const mockRefetch = jest.fn();
const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));
jest.mock('../../../src/extensionApi/studio/controllers', () => ({
  useGetConnections: () => ({ data: mockConnections }),
}));
jest.mock('../../../src/extensionApi/studio/tabs', () => ({
  useTabs: () => ({ activeFilePath: mockActiveFilePath }),
}));
jest.mock('../../../src/extensionApi/studio/hooks', () => ({
  // The real one: state saved to localStorage
  useLocalStorage: jest.requireActual(
    '../../../src/renderer/hooks/useLocalStorage',
  ).default,
  useSchemaForConnection: (id: string | undefined) => {
    mockSchemaFor(id);
    return {
      data: { tables: [{ name: 'orders', schema: 'public' }] },
      isLoading: false,
      refetch: mockRefetch,
    };
  },
}));
jest.mock('../../../src/extensionApi/studio/components', () => ({
  buildConnectionDropdownItems: (connections: Connection[]) =>
    connections.map((c) => ({ value: c.id, label: c.connection.name })),
  PanelHeaderDropdown: ({ items, value, onSelect }: any) => (
    <select
      data-testid="connection-select"
      value={value}
      onChange={(event) => onSelect(event.target.value)}
    >
      {items.map((item: { value: string; label: string }) => (
        <option key={item.value} value={item.value}>
          {item.label}
        </option>
      ))}
    </select>
  ),
}));
jest.mock('../../../src/extensionApi/studio/schemaTreeViewer', () => {
  const ReactActual = jest.requireActual('react');
  return {
    SchemaTreeViewerWithSchema: (props: Record<string, any>) => {
      mockTreeProps = props;
      ReactActual.useEffect(() => {
        mockTreeMounts += 1;
      }, []);
      return <div data-testid="schema-tree" />;
    },
  };
});

// Which files are dbt SQL is asked from the dbt extension, as when both run.
bindDbtApi({
  extensions: { getExports: () => ({ isDbtSqlFile }) },
} as any);

const project = {
  id: 'p1',
  name: 'shop',
  path: '/shop',
  type: 'dbt',
  connectionId: 'project-conn',
} as any;

const Section = projectDataSection.Component;
const renderSection = (props = { project }) =>
  render(<Section project={props.project} />);
const toggle = () => screen.getByTestId('project-data-section-toggle');
const isOpen = () => toggle().getAttribute('aria-expanded') === 'true';

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockTreeProps = undefined;
  mockTreeMounts = 0;
  mockActiveFilePath = undefined;
  mockConnections = [
    { id: 'project-conn', connection: { type: 'postgres', name: 'warehouse' } },
    { id: 'other-conn', connection: { type: 'mysql', name: 'shop db' } },
  ];
});

describe('SQL Editor: the Data section under the file tree', () => {
  it('is added for every kind of project', () => {
    expect(projectDataSection.when).toBeUndefined();
  });

  it('opens for any .sql file in a project without dbt', () => {
    mockActiveFilePath = '/shop/models/orders.sql';
    renderSection({ project: { ...project, type: 'analytics' } });

    expect(isOpen()).toBe(true);
  });

  it('starts folded', () => {
    renderSection();

    expect(isOpen()).toBe(false);
    expect(screen.queryByLabelText('Refresh schema')).toBeNull();
  });

  it('opens by itself when a plain .sql file is open', () => {
    mockActiveFilePath = '/shop/scratch/check.sql';
    renderSection();

    expect(isOpen()).toBe(true);
    expect(JSON.parse(localStorage.getItem('dbt.dataSection.open')!)).toBe(
      true,
    );
  });

  it.each([
    '/shop/models/orders.sql',
    '/shop/analyses/orders.sql',
    '/shop/macros/cents.sql',
    '/shop/tests/positive.sql',
    '/shop/snapshots/orders.sql',
    '/shop/scratch/notes.md',
  ])('stays folded for %s', (filePath) => {
    mockActiveFilePath = filePath;
    renderSection();

    expect(isOpen()).toBe(false);
  });

  it('opens when the user switches to a plain .sql file', () => {
    mockActiveFilePath = '/shop/models/orders.sql';
    const { rerender } = renderSection();
    expect(isOpen()).toBe(false);

    mockActiveFilePath = '/shop/scratch/check.sql';
    rerender(<Section project={project} />);

    expect(isOpen()).toBe(true);
  });

  it('can be folded by hand while the plain .sql file stays open', () => {
    mockActiveFilePath = '/shop/scratch/check.sql';
    renderSection();

    fireEvent.click(toggle());

    expect(isOpen()).toBe(false);
  });

  it('remembers being open across restarts', () => {
    localStorage.setItem('dbt.dataSection.open', 'true');

    renderSection();

    expect(isOpen()).toBe(true);
  });

  it('keeps its contents mounted while folded, so nothing reloads or resets', () => {
    mockActiveFilePath = '/shop/scratch/check.sql';
    renderSection();
    fireEvent.change(screen.getByPlaceholderText('Filter tables'), {
      target: { value: 'ord' },
    });
    const schemaLoads = mockSchemaFor.mock.calls.length;

    fireEvent.click(toggle());
    fireEvent.click(toggle());

    expect(screen.getByTestId('schema-tree')).toBeInTheDocument();
    expect(mockTreeMounts).toBe(1);
    expect(screen.getByPlaceholderText('Filter tables')).toHaveValue('ord');
    // Asked again on re-render, but always for the same connection (cached)
    expect(new Set(mockSchemaFor.mock.calls.map(([id]) => id))).toEqual(
      new Set(['project-conn']),
    );
    expect(mockSchemaFor.mock.calls.length).toBeGreaterThanOrEqual(schemaLoads);
  });

  it("shows the project's own connection and its tables by default", () => {
    renderSection();

    expect(screen.getByTestId('connection-select')).toHaveValue('project-conn');
    expect(mockSchemaFor).toHaveBeenLastCalledWith('project-conn');
    expect(mockTreeProps).toEqual(
      expect.objectContaining({
        databaseName: 'warehouse',
        type: 'postgres',
        connectionId: 'project-conn',
        schema: [{ name: 'orders', schema: 'public' }],
      }),
    );
  });

  it('switches to the picked connection and remembers it', () => {
    renderSection();

    fireEvent.change(screen.getByTestId('connection-select'), {
      target: { value: 'other-conn' },
    });

    expect(mockSchemaFor).toHaveBeenLastCalledWith('other-conn');
    expect(mockTreeProps?.databaseName).toBe('shop db');
    expect(
      JSON.parse(localStorage.getItem('dbt.projectSqlConnections')!),
    ).toEqual({ p1: 'other-conn' });
  });

  it('puts the filter above the connection dropdown', () => {
    renderSection();

    const filter = screen.getByPlaceholderText('Filter tables');
    const dropdown = screen.getByTestId('connection-select');
    expect(
      // eslint-disable-next-line no-bitwise
      filter.compareDocumentPosition(dropdown) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('filters the tables by what is typed', () => {
    renderSection();

    fireEvent.change(screen.getByPlaceholderText('Filter tables'), {
      target: { value: 'ord' },
    });

    expect(mockTreeProps?.filter).toBe('ord');
  });

  it('reloads the schema from the refresh button', () => {
    localStorage.setItem('dbt.dataSection.open', 'true');
    renderSection();

    fireEvent.click(screen.getByLabelText('Refresh schema'));

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('shows no tree while the project has no connection', () => {
    renderSection({ project: { ...project, connectionId: undefined } });

    expect(screen.queryByTestId('schema-tree')).toBeNull();
  });

  describe('a project made from a DuckLake instance', () => {
    const lakeProject = { ...project, connectionId: 'lake-shop' };

    beforeEach(() => {
      mockConnections = [
        {
          id: 'lake-shop',
          connection: { type: 'ducklake', name: 'shop lake', instanceId: 'i1' },
        },
        {
          id: 'lake-other',
          connection: {
            type: 'ducklake',
            name: 'other lake',
            instanceId: 'i2',
          },
        },
        {
          id: 'project-conn',
          connection: { type: 'postgres', name: 'warehouse' },
        },
      ];
    });

    it("lists only this project's own DuckLake connection", () => {
      renderSection({ project: lakeProject });

      const options = Array.from(
        screen.getByTestId('connection-select').querySelectorAll('option'),
      ).map((option) => option.textContent);
      expect(options).toEqual(['shop lake', 'warehouse']);
    });

    it('loads its tables from the DuckLake instance', () => {
      renderSection({ project: lakeProject });

      expect(mockSchemaFor).toHaveBeenLastCalledWith('ducklake-i1');
      // Queries still go to the saved connection
      expect(mockTreeProps?.connectionId).toBe('lake-shop');
    });
  });

  describe('the divider above the section', () => {
    beforeEach(() => {
      // jsdom lays nothing out: give the sidebar column a height
      jest
        .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
        .mockReturnValue(800);
      localStorage.setItem('dbt.dataSection.open', 'true');
    });

    afterEach(() => jest.restoreAllMocks());

    it('changes the height while dragged and saves it once on release', () => {
      renderSection();
      const divider = screen.getByTestId('project-data-section-divider');

      fireEvent.mouseDown(divider, { clientY: 500 });
      act(() => {
        window.dispatchEvent(new MouseEvent('mousemove', { clientY: 400 }));
      });
      // Not saved mid-drag
      expect(JSON.parse(localStorage.getItem('dbt.dataSection.height')!)).toBe(
        280,
      );
      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup'));
      });

      // Dragged up by 100 from the default 280
      expect(JSON.parse(localStorage.getItem('dbt.dataSection.height')!)).toBe(
        380,
      );
    });

    it('keeps room for the file tree and for its own contents', () => {
      renderSection();
      const divider = screen.getByTestId('project-data-section-divider');

      fireEvent.mouseDown(divider, { clientY: 500 });
      act(() => {
        window.dispatchEvent(new MouseEvent('mousemove', { clientY: -2000 }));
        window.dispatchEvent(new MouseEvent('mouseup'));
      });
      // 800 high column, 80 kept for the file tree
      expect(JSON.parse(localStorage.getItem('dbt.dataSection.height')!)).toBe(
        720,
      );

      fireEvent.mouseDown(divider, { clientY: 0 });
      act(() => {
        window.dispatchEvent(new MouseEvent('mousemove', { clientY: 5000 }));
        window.dispatchEvent(new MouseEvent('mouseup'));
      });
      expect(JSON.parse(localStorage.getItem('dbt.dataSection.height')!)).toBe(
        120,
      );
    });

    it('starts a drag from the height as drawn, not a taller saved one', () => {
      // Saved in a taller window; drawn smaller here
      localStorage.setItem('dbt.dataSection.height', '720');
      jest
        .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
        .mockReturnValue(300);
      renderSection();
      const divider = screen.getByTestId('project-data-section-divider');

      fireEvent.mouseDown(divider, { clientY: 500 });
      act(() => {
        window.dispatchEvent(new MouseEvent('mousemove', { clientY: 400 }));
        window.dispatchEvent(new MouseEvent('mouseup'));
      });

      expect(JSON.parse(localStorage.getItem('dbt.dataSection.height')!)).toBe(
        400,
      );
    });

    it('never grows over the file tree, whatever height was saved', () => {
      renderSection();

      expect(screen.getByTestId('project-data-section')).toHaveStyle({
        maxHeight: 'calc(100% - 80px)',
      });
    });
  });
});
