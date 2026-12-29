/** StaticSitePublishDialog: first publish, publishing again, signed out. */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

const mockUseApiKey = jest.fn();
const mockUsePublished = jest.fn();
const mockMutate = jest.fn();
let mockPublish: any;

jest.mock('../../../../src/extensionApi/studio/controllers', () => ({
  useApiKey: () => mockUseApiKey(),
}));
jest.mock('../../../../src/extensionApi/studio/clipboard', () => ({
  copyText: jest.fn(() => true),
}));
jest.mock(
  '../../../../src/extensions/analytics/renderer/staticSite.controller',
  () => ({
    useGetPublishedSite: () => mockUsePublished(),
    usePublishStaticSite: () => mockPublish,
  }),
);
jest.mock(
  '../../../../src/extensions/analytics/renderer/staticSite.service',
  () => ({ StaticSiteService: { openPublished: jest.fn() } }),
);

// eslint-disable-next-line import/first
import { StaticSitePublishDialog } from '../../../../src/extensions/analytics/renderer/StaticSitePublishDialog';

const site = {
  id: 's1',
  name: 'sales',
  url: 'https://cloud.rosettadb.io/s/u1/sales/',
  visibility: 'PRIVATE',
  blocked: false,
};
const open = () =>
  render(<StaticSitePublishDialog connectionId="c1" onClose={jest.fn()} />);

beforeEach(() => {
  mockMutate.mockClear();
  mockUseApiKey.mockReturnValue({ data: 'key', isLoading: false });
  mockUsePublished.mockReturnValue({ data: null, isLoading: false });
  mockPublish = { mutate: mockMutate, isLoading: false, isSuccess: false };
});

describe('StaticSitePublishDialog', () => {
  it('warns that a new site is public and needs a valid name', () => {
    open();
    expect(screen.getByText(/The site will be public/)).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Publish' });
    expect(button).toHaveProperty('disabled', true);

    const name = screen.getByLabelText('Site name');
    fireEvent.change(name, { target: { value: 'Sales Report' } });
    expect(button).toHaveProperty('disabled', true);
    fireEvent.change(name, { target: { value: 'sales-report' } });
    fireEvent.click(button);
    expect(mockMutate).toHaveBeenCalledWith({
      connectionId: 'c1',
      name: 'sales-report',
    });
  });

  it('shows the published site and keeps its visibility', () => {
    mockUsePublished.mockReturnValue({ data: site, isLoading: false });
    open();
    expect(screen.getByText(site.url)).toBeTruthy();
    expect(screen.getByText('Private')).toBeTruthy();
    expect(screen.getByText(/It stays private/)).toBeTruthy();
    expect(screen.queryByText(/The site will be public/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Publish again' }));
    expect(mockMutate).toHaveBeenCalledWith({
      connectionId: 'c1',
      name: undefined,
    });
  });

  it('shows the message of the cloud without the prefix of Electron', () => {
    mockPublish.error = new Error(
      "Error invoking remote method 'analytics:static-site:publish': Error: Your plan allows 3 sites",
    );
    open();
    expect(screen.getByText('Your plan allows 3 sites')).toBeTruthy();
  });

  it('asks to connect to Rosetta Cloud when signed out', () => {
    mockUseApiKey.mockReturnValue({ data: null, isLoading: false });
    open();
    expect(
      screen.getByText(/Connect Studio to Rosetta Cloud first/),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });
});
