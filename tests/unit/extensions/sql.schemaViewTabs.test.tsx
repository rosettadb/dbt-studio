import { act, renderHook } from '@testing-library/react';
import useSqlTabManager, {
  findSchemaViewTabsToClose,
} from '../../../src/extensions/sql/renderer/useSqlTabManager';
import type { SqlTabState } from '../../../src/extensions/sql/renderer/types';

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

  describe('closing several tabs at once', () => {
    // A SQL tab, then two schema view tabs: [sql, sales, audit].
    const openThree = async () => {
      const view = setUp();
      const ids = { sql: '', sales: '', audit: '' };
      await act(async () => {
        ids.sql = await view.result.current.openConnectionTab(warehouse);
      });
      act(() => {
        ids.sales = view.result.current.openSchemaViewTab(
          warehouse,
          er('sales'),
        );
      });
      act(() => {
        ids.audit = view.result.current.openSchemaViewTab(
          warehouse,
          er('audit'),
        );
      });
      return { ...view, ids };
    };

    it('selects a tab that is left when the open one is closed', async () => {
      const { result, ids } = await openThree();
      act(() => result.current.switchTab(ids.sales));

      act(() => result.current.closeTabs([ids.sales, ids.audit]));

      expect(result.current.tabs.map((tab) => tab.id)).toEqual([ids.sql]);
      expect(result.current.activeTabId).toBe(ids.sql);
    });

    it('moves to the next tab that is left, to the right first', async () => {
      const { result, ids } = await openThree();
      act(() => result.current.switchTab(ids.sql));

      act(() => result.current.closeTabs([ids.sql, ids.sales]));

      expect(result.current.activeTabId).toBe(ids.audit);
    });

    it('keeps the open tab when it is not closed', async () => {
      const { result, ids } = await openThree();
      act(() => result.current.switchTab(ids.sql));

      act(() => result.current.closeTabs([ids.sales, ids.audit]));

      expect(result.current.activeTabId).toBe(ids.sql);
    });

    it('selects nothing when no tab is left', async () => {
      const { result, ids } = await openThree();

      act(() => result.current.closeTabs([ids.sql, ids.sales, ids.audit]));

      expect(result.current.tabs).toEqual([]);
      expect(result.current.activeTabId).toBeNull();
    });
  });

  describe('close others / to the left / to the right', () => {
    const lake = { id: 'c2', name: 'Lake', type: 'duckdb' };
    const ids = (result: { current: ReturnType<typeof useSqlTabManager> }) =>
      result.current.tabs.map((tab) => tab.id);

    it('keeps the SQL tab of a schema view tab on Close Others', async () => {
      const { result } = setUp();
      let sql = '';
      let view = '';
      await act(async () => {
        sql = await result.current.openConnectionTab(warehouse);
      });
      act(() => {
        view = result.current.openSchemaViewTab(warehouse, er('main'));
      });
      await act(async () => {
        await result.current.openConnectionTab(lake);
      });

      act(() => result.current.closeOtherTabs(view));

      expect(ids(result)).toEqual([sql, view]);
      expect(result.current.activeTabId).toBe(view);
    });

    it('keeps the SQL tab of a schema view tab on Close to the Left', async () => {
      const { result } = setUp();
      let sql = '';
      let view = '';
      await act(async () => {
        await result.current.openConnectionTab(lake);
      });
      await act(async () => {
        sql = await result.current.openConnectionTab(warehouse);
      });
      act(() => {
        view = result.current.openSchemaViewTab(warehouse, er('main'));
      });

      act(() => result.current.closeTabsToLeft(view));

      expect(ids(result)).toEqual([sql, view]);
    });

    it('keeps the SQL tab of a schema view tab on Close to the Right', async () => {
      const { result } = setUp();
      let sql = '';
      let view = '';
      act(() => {
        view = result.current.openSchemaViewTab(warehouse, er('main'));
      });
      await act(async () => {
        sql = await result.current.openConnectionTab(warehouse);
      });
      await act(async () => {
        await result.current.openConnectionTab(lake);
      });

      act(() => result.current.closeTabsToRight(view));

      expect(ids(result)).toEqual([view, sql]);
    });

    it('closes schema view tabs too on Close Others of a SQL tab', async () => {
      const { result } = setUp();
      let sql = '';
      await act(async () => {
        sql = await result.current.openConnectionTab(warehouse);
      });
      act(() => {
        result.current.openSchemaViewTab(warehouse, er('main'));
      });
      await act(async () => {
        await result.current.openConnectionTab(lake);
      });

      act(() => result.current.closeOtherTabs(sql));

      expect(ids(result)).toEqual([sql]);
    });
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

describe('SQL tabs: which schema view tabs to close', () => {
  const tab = (
    id: string,
    connectionId: string,
    schemaView?: SqlTabState['schemaView'],
  ): SqlTabState => ({
    id,
    connectionId,
    connectionName: connectionId,
    connectionType: 'duckdb',
    query: '',
    isModified: false,
    isLoading: false,
    schemaView,
  });
  const views = ['er-diagram'];

  it('keeps schema view tabs while their SQL tab is open', () => {
    const tabs = [tab('sql', 'c1'), tab('main', 'c1', er('main'))];
    expect(findSchemaViewTabsToClose(tabs, views)).toEqual([]);
  });

  it('closes the schema view tabs of a connection whose SQL tab was closed', () => {
    const tabs = [tab('main', 'c1', er('main')), tab('pk_a', 'c1', er('pk_a'))];
    expect(findSchemaViewTabsToClose(tabs, views)).toEqual(['main', 'pk_a']);
  });

  it('closes only the tabs of the connection without a SQL tab', () => {
    const tabs = [
      tab('main-1', 'c1', er('main')),
      tab('sql-2', 'c2'),
      tab('main-2', 'c2', er('main')),
    ];
    expect(findSchemaViewTabsToClose(tabs, views)).toEqual(['main-1']);
  });

  it('closes tabs whose view went away, even with their SQL tab open', () => {
    const tabs = [tab('sql', 'c1'), tab('main', 'c1', er('main'))];
    expect(findSchemaViewTabsToClose(tabs, [])).toEqual(['main']);
  });

  it('never closes SQL tabs', () => {
    expect(findSchemaViewTabsToClose([tab('sql', 'c1')], [])).toEqual([]);
  });
});
