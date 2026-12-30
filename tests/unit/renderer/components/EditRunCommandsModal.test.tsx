import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import theme from '../../../../src/renderer/theme';
import { EditRunCommandsModal } from '../../../../src/renderer/components/projectRun/EditRunCommandsModal';

// jsdom ignores specificity, so its computed height is not the browser's.
// This looks for the rule itself.
const growsWithText = (label: string) => {
  const box = screen.getByLabelText(label).closest('.MuiInputBase-root')!;
  return Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules) as CSSStyleRule[])
    .some(
      (rule) => rule.style?.height === 'auto' && box.matches(rule.selectorText),
    );
};

describe('EditRunCommandsModal', () => {
  it('lets the environment variables field grow with its lines', () => {
    render(
      <ThemeProvider theme={theme}>
        <EditRunCommandsModal
          isOpen
          onClose={jest.fn()}
          onSave={jest.fn()}
          projectPath="/projects/shop"
          commands={[
            {
              id: 'custom.api',
              name: 'Run API',
              command: 'python main.py',
              env: { A: '1', B: '2', C: '3' },
            },
          ]}
        />
      </ThemeProvider>,
    );

    // The theme fixes the height of every field at one line.
    expect(growsWithText('Command')).toBe(false);
    expect(growsWithText('Environment variables')).toBe(true);
  });
});
