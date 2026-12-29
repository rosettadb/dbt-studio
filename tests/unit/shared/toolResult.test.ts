import {
  getToolResultError,
  isToolResultFailure,
  toolsetSwitchedOnBy,
} from '../../../src/shared/toolResult';

describe('tool result envelopes', () => {
  it('recognizes explicit dbt tool failures', () => {
    const result = {
      ok: false,
      error: 'Command failed with code 1',
      data: { exitCode: 1 },
    };

    expect(isToolResultFailure(result)).toBe(true);
    expect(getToolResultError(result)).toBe('Command failed with code 1');
  });

  it('does not mark successful envelopes as failures', () => {
    expect(isToolResultFailure({ ok: true })).toBe(false);
    expect(isToolResultFailure({ success: true })).toBe(false);
  });

  it('does not mark a call that only switched its tool set on as a failure', () => {
    const switchedOn = {
      ok: false,
      error:
        'notebooks_cell_add was not run: the Notebooks tools were not switched on',
      switchedOnToolset: 'Notebooks',
    };

    expect(toolsetSwitchedOnBy(switchedOn)).toBe('Notebooks');
    expect(isToolResultFailure(switchedOn)).toBe(false);
    // Any other result names no tool set
    expect(toolsetSwitchedOnBy({ ok: false, error: 'x' })).toBeUndefined();
    expect(toolsetSwitchedOnBy({ switchedOnToolset: '' })).toBeUndefined();
    expect(toolsetSwitchedOnBy('text')).toBeUndefined();
  });
});
