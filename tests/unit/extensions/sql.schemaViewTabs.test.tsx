import { act, renderHook } from '@testing-library/react';
import useSqlTabManager from '../../../src/extensions/sql/renderer/useSqlTabManager';

jest.mock('../../../src/extensionApi/studio/connectorsService', () => ({
  getConnectionQuery: jest.fn(async () => 'select 1'),
  updateConnectionQuery: jest.fn(async () => undefined),
}));

const warehouse = { id: 'c1', name: 'Warehouse', type: 'postgres' };
const er = (schema: string) => ({ viewId: 'er-diagram', schema });

const setUp = () => renderHook(() => useSqlTabManager());

describe('SQL tab manager: schema view tabs', () => {
  beforeEach(() => localStorage.clear());

  it('opens a schema view in a tab of its own and goes to it', () => {
    const { result } = setUp();
    let tabId = '';
    act(() => {
      tabId = result.current.openSchemaViewTab(warehouse, er('sales'));
    });

    expect(result.current.activeTabId).toBe(tabId);
    expect(result.current.activeTab).toMatchObject({
      connectionId: 'c1',
      connectionName: 'Warehouse',
      connectionType: 'postgres',
      schemaView: er('sales'),
    });
  });

  it('goes to the open tab for the same schema, and opens another for another', () => {
    const { result } = setUp();
    let first = '';
    let again = '';
    let other = '';
    act(() => {
      first = result.current.openSchemaViewTab(warehouse, er('sales'));
    });
    act(() => {
      other = result.current.openSchemaViewTab(warehouse, er('audit'));
    });
    act(() => {
      again = result.current.openSchemaViewTab(warehouse, er('sales'));
    });

    expect(again).toBe(first);
    expect(other).not.toBe(first);
    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.activeTabId).toBe(first);
  });

  it('counts each pick again, so the view starts fresh on its schema', () => {
    const { result } = setUp();
    act(() => {
      result.current.openSchemaViewTab(warehouse, er('sales'));
    });
    expect(result.current.activeTab?.schemaView?.opens).toBeUndefined();

    act(() => {
      result.current.openSchemaViewTab(warehouse, er('sales'));
    });
    expect(result.current.activeTab?.schemaView).toEqual({
      ...er('sales'),
      opens: 1,
    });
  });

  it('names a schema view tab after the schema its view switched to', () => {
    const { result } = setUp();
    let tabId = '';
    act(() => {
      tabId = result.current.openSchemaViewTab(warehouse, er('sales'));
    });
    act(() => {
      result.current.setSchemaViewTabSchema(tabId, 'audit');
    });
    expect(result.current.activeTab?.schemaView).toEqual(er('audit'));

    // Picking that schema in the tree goes to this tab.
    let again = '';
    act(() => {
      again = result.current.openSchemaViewTab(warehouse, er('audit'));
    });
    expect(again).toBe(tabId);
    expect(result.current.tabs).toHaveLength(1);
  });

  it('keeps the SQL tab of a connection apart from its schema view tabs', async () => {
    const { result } = setUp();
    let viewTab = '';
    act(() => {
      viewTab = result.current.openSchemaViewTab(warehouse, er('sales'));
    });
    expect(result.current.getTabByConnectionId('c1')).toBeUndefined();

    let sqlTab = '';
    await act(async () => {
      sqlTab = await result.current.openConnectionTab(warehouse);
    });

    expect(sqlTab).not.toBe(viewTab);
    expect(result.current.tabs).toHaveLength(2);
    expect(result.current.getTabByConnectionId('c1')?.id).toBe(sqlTab);
    expect(result.current.getTabByConnectionId('c1')?.query).toBe('select 1');
  });

  it('remembers schema view tabs across restarts', () => {
    const first = setUp();
    act(() => {
      first.result.current.openSchemaViewTab(warehouse, er('sales'));
    });
    first.unmount();

    const { result } = setUp();
    expect(result.current.tabs).toEqual([
      expect.objectContaining({ connectionId: 'c1', schemaView: er('sales') }),
    ]);
  });
});
