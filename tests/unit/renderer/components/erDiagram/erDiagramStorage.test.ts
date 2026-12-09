import {
  erLayoutKey,
  loadErLastSchema,
  loadErLayout,
  loadErViewOptions,
  saveErLastSchema,
  saveErLayout,
  saveErViewOptions,
} from '../../../../../src/renderer/components/erDiagram/erDiagramStorage';
import { DEFAULT_ER_VIEW_OPTIONS } from '../../../../../src/renderer/components/erDiagram/erDiagramView';

describe('erDiagramStorage', () => {
  beforeEach(() => window.localStorage.clear());

  it('gives the defaults when no view choices were saved', () => {
    expect(loadErViewOptions()).toEqual(DEFAULT_ER_VIEW_OPTIONS);
  });

  it('remembers view choices', () => {
    const options = {
      ...DEFAULT_ER_VIEW_OPTIONS,
      detailLevel: 'names' as const,
      showViews: false,
    };
    saveErViewOptions(options);

    expect(loadErViewOptions()).toEqual(options);
  });

  it('keeps view choices apart per connection', () => {
    saveErViewOptions(
      { ...DEFAULT_ER_VIEW_OPTIONS, detailLevel: 'keys' },
      'conn-a',
    );

    expect(loadErViewOptions('conn-a').detailLevel).toBe('keys');
    expect(loadErViewOptions('conn-b')).toEqual(DEFAULT_ER_VIEW_OPTIONS);
    expect(loadErViewOptions()).toEqual(DEFAULT_ER_VIEW_OPTIONS);
  });

  it('fills in choices added after they were saved', () => {
    window.localStorage.setItem(
      'dbt-studio:er-diagram:view-options',
      JSON.stringify({ detailLevel: 'keys' }),
    );

    expect(loadErViewOptions()).toEqual({
      ...DEFAULT_ER_VIEW_OPTIONS,
      detailLevel: 'keys',
    });
  });

  it('falls back to the defaults when what was saved is broken', () => {
    window.localStorage.setItem('dbt-studio:er-diagram:view-options', '{oops');

    expect(loadErViewOptions()).toEqual(DEFAULT_ER_VIEW_OPTIONS);
  });

  it('remembers the last schema per connection', () => {
    saveErLastSchema('conn-1', 'sales');

    expect(loadErLastSchema('conn-1')).toBe('sales');
    expect(loadErLastSchema('conn-2')).toBeNull();
  });

  it('remembers a layout per connection and schema', () => {
    const layout = {
      viewport: { x: 10, y: 20, zoom: 0.5 },
      positions: { 'sales.orders': { x: 1, y: 2 } },
      hiddenTableIds: ['sales.audit'],
    };
    saveErLayout(erLayoutKey('conn-1', 'sales'), layout);

    expect(loadErLayout(erLayoutKey('conn-1', 'sales'))).toEqual(layout);
    expect(loadErLayout(erLayoutKey('conn-1', 'audit'))).toBeNull();
  });

  it('keeps layout keys apart when names contain separators', () => {
    expect(erLayoutKey('a:b', 'c')).not.toBe(erLayoutKey('a', 'b:c'));
  });

  it('still works when storage refuses to save', () => {
    const setItem = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
    try {
      expect(() => saveErLastSchema('conn-1', 'sales')).not.toThrow();
      expect(loadErLastSchema('conn-1')).toBeNull();
    } finally {
      setItem.mockRestore();
    }
  });
});
