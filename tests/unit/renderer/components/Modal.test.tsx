import React from 'react';
import { render, screen } from '@testing-library/react';
import { Modal } from '../../../../src/renderer/components/modals/modal';

describe('Modal', () => {
  it('names the dialog by its title when the header is hidden', () => {
    render(
      <Modal isOpen onClose={() => {}} title="Model Lineage" hideHeader>
        content
      </Modal>,
    );

    expect(
      screen.getByRole('dialog', { name: 'Model Lineage' }),
    ).toBeInTheDocument();
  });

  it('keeps the visible title as the name when the header is shown', () => {
    render(
      <Modal isOpen onClose={() => {}} title="Delete instance">
        content
      </Modal>,
    );

    expect(
      screen.getByRole('dialog', { name: 'Delete instance' }),
    ).toBeInTheDocument();
  });
});
