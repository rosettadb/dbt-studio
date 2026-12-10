import { act, renderHook } from '@testing-library/react';
import { useProjectSqlConnection } from '../../../src/extensions/sql/renderer/fileView/data/useProjectSqlConnection';

// The key is from when the dbt extension had the Data section.
const STORAGE_KEY = 'dbt.projectSqlConnections';
let mockConnections: { id: string; connection: { type: string } }[] | undefined;
const saved = (id: string, type = 'postgres') => ({ id, connection: { type } });

jest.mock('../../../src/extensionApi/studio/controllers', () => ({
  useGetConnections: () => ({ data: mockConnections }),
}));

const pick = (picks: Record<string, string>) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(picks));

describe('SQL Editor: the connection a project’s plain .sql files run against', () => {
  it('reads the tables of any other connection from the connection itself', () => {
    localStorage.clear();
    mockConnections = [saved('project-conn')];

    const { result } = renderHook(() =>
      useProjectSqlConnection('p1', 'project-conn'),
    );

    expect(result.current[3]).toBe('project-conn');
  });

  beforeEach(() => {
    localStorage.clear();
    mockConnections = [saved('project-conn'), saved('other-conn')];
  });

  it("uses the project's own connection until one is picked", () => {
    const { result } = renderHook(() =>
      useProjectSqlConnection('p1', 'project-conn'),
    );

    expect(result.current[0]).toBe('project-conn');
  });

  it('saves the pick and shares it with every user of the hook', () => {
    const sidebar = renderHook(() =>
      useProjectSqlConnection('p1', 'project-conn'),
    );
    const fileView = renderHook(() =>
      useProjectSqlConnection('p1', 'project-conn'),
    );

    act(() => sidebar.result.current[1]('other-conn'));

    expect(sidebar.result.current[0]).toBe('other-conn');
    expect(fileView.result.current[0]).toBe('other-conn');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      p1: 'other-conn',
    });
  });

  it('keeps each project its own pick', () => {
    const first = renderHook(() => useProjectSqlConnection('p1', 'a'));
    const second = renderHook(() =>
      useProjectSqlConnection('p2', 'project-conn'),
    );

    act(() => first.result.current[1]('other-conn'));

    expect(second.result.current[0]).toBe('project-conn');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      p1: 'other-conn',
    });
  });

  it('remembers the pick across restarts (read back from storage)', () => {
    pick({ p1: 'other-conn' });

    const { result } = renderHook(() =>
      useProjectSqlConnection('p1', 'project-conn'),
    );

    expect(result.current[0]).toBe('other-conn');
  });

  it('gives the type of the connection in use, for its statement splitter', () => {
    mockConnections = [saved('project-conn'), saved('other-conn', 'oracle')];
    const { result } = renderHook(() =>
      useProjectSqlConnection('p1', 'project-conn'),
    );
    expect(result.current[2]).toBe('postgres');

    act(() => result.current[1]('other-conn'));

    expect(result.current[2]).toBe('oracle');
  });

  it('keeps the pick for this session when saving it fails (storage full)', () => {
    const setItem = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
    const sidebar = renderHook(() =>
      useProjectSqlConnection('p3', 'project-conn'),
    );
    const fileView = renderHook(() =>
      useProjectSqlConnection('p3', 'project-conn'),
    );

    act(() => sidebar.result.current[1]('other-conn'));

    expect(sidebar.result.current[0]).toBe('other-conn');
    expect(fileView.result.current[0]).toBe('other-conn');
    setItem.mockRestore();
  });

  it("falls back to the project's connection when the pick was deleted", () => {
    pick({ p1: 'deleted-conn' });

    const { result } = renderHook(() =>
      useProjectSqlConnection('p1', 'project-conn'),
    );

    expect(result.current[0]).toBe('project-conn');
  });

  it('keeps the pick while the connection list is still loading', () => {
    mockConnections = undefined;
    pick({ p1: 'other-conn' });

    const { result } = renderHook(() =>
      useProjectSqlConnection('p1', 'project-conn'),
    );

    expect(result.current[0]).toBe('other-conn');
  });

  it('ignores broken saved data', () => {
    localStorage.setItem(STORAGE_KEY, '{not json');

    const { result } = renderHook(() =>
      useProjectSqlConnection('p1', 'project-conn'),
    );

    expect(result.current[0]).toBe('project-conn');
  });

  describe("a DuckLake connection, offered only while it is the project's own", () => {
    beforeEach(() => {
      mockConnections = [
        saved('lake-shop', 'ducklake'),
        saved('warehouse'),
        saved('other-conn'),
      ];
      pick({ p1: 'lake-shop' });
    });

    it('keeps the pick while the project still uses it', () => {
      const { result } = renderHook(() =>
        useProjectSqlConnection('p1', 'lake-shop'),
      );

      expect(result.current[0]).toBe('lake-shop');
    });

    it('reads its tables from the DuckLake instance, while queries stay on the saved connection', () => {
      mockConnections = [
        { id: 'lake-shop', connection: { type: 'ducklake', instanceId: 'i1' } },
        saved('warehouse'),
      ] as any;

      const { result } = renderHook(() =>
        useProjectSqlConnection('p1', 'lake-shop'),
      );

      expect(result.current[0]).toBe('lake-shop');
      expect(result.current[3]).toBe('ducklake-i1');
    });

    it("falls back to the project's new connection after it changes", () => {
      const { result } = renderHook(() =>
        useProjectSqlConnection('p1', 'warehouse'),
      );

      expect(result.current[0]).toBe('warehouse');
    });

    it('still keeps a regular connection picked over it', () => {
      pick({ p1: 'other-conn' });

      const { result } = renderHook(() =>
        useProjectSqlConnection('p1', 'warehouse'),
      );

      expect(result.current[0]).toBe('other-conn');
    });
  });
});
