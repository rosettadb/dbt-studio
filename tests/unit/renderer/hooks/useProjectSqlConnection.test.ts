import { act, renderHook } from '@testing-library/react';
import { useProjectSqlConnection } from '../../../../src/renderer/hooks/useProjectSqlConnection';

let mockConnections: { id: string; connection: { type: string } }[] | undefined;
const saved = (id: string, type = 'postgres') => ({ id, connection: { type } });

jest.mock('../../../../src/renderer/controllers', () => ({
  useGetConnections: () => ({ data: mockConnections }),
}));

describe('useProjectSqlConnection', () => {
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
    expect(JSON.parse(localStorage.getItem('projectSqlConnections')!)).toEqual({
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
  });

  it("falls back to the project's connection when the pick was deleted", () => {
    localStorage.setItem(
      'projectSqlConnections',
      JSON.stringify({ p1: 'deleted-conn' }),
    );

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
      localStorage.setItem(
        'projectSqlConnections',
        JSON.stringify({ p1: 'lake-shop' }),
      );
    });

    it('keeps the pick while the project still uses it', () => {
      const { result } = renderHook(() =>
        useProjectSqlConnection('p1', 'lake-shop'),
      );

      expect(result.current[0]).toBe('lake-shop');
    });

    it("falls back to the project's new connection after it changes", () => {
      const { result } = renderHook(() =>
        useProjectSqlConnection('p1', 'warehouse'),
      );

      expect(result.current[0]).toBe('warehouse');
    });

    it('still keeps a regular connection picked over it', () => {
      localStorage.setItem(
        'projectSqlConnections',
        JSON.stringify({ p1: 'other-conn' }),
      );

      const { result } = renderHook(() =>
        useProjectSqlConnection('p1', 'warehouse'),
      );

      expect(result.current[0]).toBe('other-conn');
    });
  });

  it('keeps the pick while the connection list is still loading', () => {
    mockConnections = undefined;
    localStorage.setItem(
      'projectSqlConnections',
      JSON.stringify({ p1: 'other-conn' }),
    );

    const { result } = renderHook(() =>
      useProjectSqlConnection('p1', 'project-conn'),
    );

    expect(result.current[0]).toBe('other-conn');
  });
});
