import React from 'react';
import { render, screen } from '@testing-library/react';
import { NewFileModal } from '../../../../src/renderer/components/modals/newFileModal';

jest.mock('../../../../src/renderer/services', () => ({
  projectsServices: { createFile: jest.fn(), createFolder: jest.fn() },
}));

describe('NewFileModal', () => {
  it.each([
    ['file', 'File name'],
    ['folder', 'Folder name'],
  ] as const)(
    'puts the cursor in the name field when creating a %s',
    (type, fieldLabel) => {
      render(
        <NewFileModal
          isOpen
          onClose={jest.fn()}
          type={type}
          path="/projects/shop"
        />,
      );

      expect(screen.getByLabelText(fieldLabel)).toHaveFocus();
    },
  );
});
