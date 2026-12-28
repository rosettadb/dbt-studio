import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { toast } from 'react-toastify';

import { NewProjectLinkListener } from '../../../../src/renderer/components/newProject/NewProjectLinkListener';
import { newProjectSources } from '../../../../src/extensionHost/renderer/contributions.renderer';
import {
  subscribeToNewProjectLinks,
  takeNewProjectLink,
} from '../../../../src/renderer/services/projects.service';

const mockNavigate = jest.fn();
let mockPathname = '/app';

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: mockPathname }),
}));

jest.mock('react-toastify', () => ({ toast: { error: jest.fn() } }));

jest.mock('../../../../src/renderer/services/projects.service', () => ({
  takeNewProjectLink: jest.fn(),
  subscribeToNewProjectLinks: jest.fn(),
}));

const link = { sourceId: 'hub', itemId: 'titanic' };
const product = { id: 'titanic', name: 'titanic' };
const load = jest.fn();
const unsubscribe = jest.fn();

describe('NewProjectLinkListener', () => {
  let source: { dispose: () => void };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/app';
    load.mockResolvedValue(product);
    (takeNewProjectLink as jest.Mock).mockResolvedValue(null);
    (subscribeToNewProjectLinks as jest.Mock).mockReturnValue(unsubscribe);
    source = newProjectSources.add({ id: 'hub', load } as any);
  });

  afterEach(() => source.dispose());

  const expectWizard = () =>
    waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('/app/select-project', {
        state: { startFrom: { sourceId: 'hub', selected: product } },
      }),
    );

  it('opens the wizard for the link that started Studio', async () => {
    (takeNewProjectLink as jest.Mock).mockResolvedValue(link);
    render(<NewProjectLinkListener />);
    await expectWizard();
    expect(load).toHaveBeenCalledWith('titanic');
  });

  it('opens the wizard for a link that comes while Studio is open', async () => {
    const { unmount } = render(<NewProjectLinkListener />);
    await waitFor(() => expect(takeNewProjectLink).toHaveBeenCalledTimes(1));
    expect(mockNavigate).not.toHaveBeenCalled();

    (takeNewProjectLink as jest.Mock).mockResolvedValue(link);
    const [onLink] = (subscribeToNewProjectLinks as jest.Mock).mock.calls[0];
    await act(async () => onLink());
    await expectWizard();

    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('opens only the newest link when an older product loads slower', async () => {
    let finishOlder: (value: unknown) => void = () => {};
    load.mockReturnValueOnce(
      new Promise((resolve) => {
        finishOlder = resolve;
      }),
    );
    (takeNewProjectLink as jest.Mock)
      .mockResolvedValueOnce({ sourceId: 'hub', itemId: 'older' })
      .mockResolvedValueOnce(link);
    render(<NewProjectLinkListener />);
    await waitFor(() => expect(load).toHaveBeenCalledWith('older'));

    const [onLink] = (subscribeToNewProjectLinks as jest.Mock).mock.calls[0];
    await act(async () => onLink());
    await expectWizard();
    await act(async () => finishOlder({ id: 'older', name: 'older' }));

    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('leaves the link waiting during the first setup', () => {
    mockPathname = '/setup';
    render(<NewProjectLinkListener />);
    expect(takeNewProjectLink).not.toHaveBeenCalled();
    expect(subscribeToNewProjectLinks).not.toHaveBeenCalled();
  });

  it('says so when the extension of the link is switched off', async () => {
    source.dispose();
    (takeNewProjectLink as jest.Mock).mockResolvedValue(link);
    render(<NewProjectLinkListener />);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining('"hub" is missing or switched off'),
      ),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows why a product could not be read', async () => {
    (takeNewProjectLink as jest.Mock).mockResolvedValue(link);
    load.mockRejectedValue(
      new Error('This product is no longer on the Rosetta Hub.'),
    );
    render(<NewProjectLinkListener />);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'This product is no longer on the Rosetta Hub.',
      ),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
