import React from 'react';
import { act, render } from '@testing-library/react';
import { ArboristTree } from '../../../../src/renderer/components/fileTreeViewer/ArboristTree';
import { FileNode } from '../../../../src/types/backend';

const mockTreeOpen = jest.fn();
const mockTreeSelect = jest.fn();
let mockTreeHeight: number | undefined;

jest.mock('react-arborist', () => {
  // eslint-disable-next-line global-require
  const { forwardRef, useImperativeHandle } = require('react');
  return {
    Tree: forwardRef((props: { height: number }, ref: unknown) => {
      mockTreeHeight = props.height;
      useImperativeHandle(ref, () => ({
        get: () => null,
        open: mockTreeOpen,
        select: mockTreeSelect,
      }));
      return null;
    }),
  };
});

jest.mock('../../../../src/renderer/services', () => ({
  projectsServices: {},
}));

jest.mock(
  '../../../../src/renderer/components/fileTreeViewer/TreeNode',
  () => ({
    TREE_INDENT: 16,
    TreeNode: () => null,
  }),
);

jest.mock(
  '../../../../src/renderer/components/fileTreeViewer/TreeContextMenu',
  () => ({ TreeContextMenu: () => null }),
);

jest.mock(
  '../../../../src/renderer/components/fileTreeViewer/ExternalDropZone',
  () => ({
    ExternalDropZone: ({ children }: { children: unknown }) => children,
  }),
);

// The test browser has no ResizeObserver: a stand-in the tests can fire
let resizeObservers: { callback: () => void; disconnected: boolean }[] = [];
(global as any).ResizeObserver = class {
  entry: { callback: () => void; disconnected: boolean };

  constructor(callback: () => void) {
    this.entry = { callback, disconnected: false };
    resizeObservers.push(this.entry);
  }

  observe() {
    return this;
  }

  disconnect() {
    this.entry.disconnected = true;
  }
};

let mockClientHeight = 0;
jest
  .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
  .mockImplementation(() => mockClientHeight);

const FOLDER_PATH = '/projects/shop/models/staging';

const projectFolder = {
  id: '/projects/shop',
  name: 'shop',
  path: '/projects/shop',
  type: 'folder',
  children: [],
} as FileNode;

const renderTree = (props: {
  revealFolderPath?: string | null;
  onFolderRevealed?: () => void;
}) =>
  render(
    <ArboristTree
      data={projectFolder}
      fileStatuses={{}}
      onFileSelect={jest.fn()}
      onRefresh={jest.fn()}
      onCreateFile={jest.fn()}
      onCreateFolder={jest.fn()}
      onDeleteSuccess={jest.fn()}
      projectPath="/projects/shop"
      copyPath={jest.fn()}
      revealFolderPath={props.revealFolderPath}
      onFolderRevealed={props.onFolderRevealed}
    />,
  );

describe('ArboristTree revealing a folder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens and selects the folder, then says it is done', () => {
    const onFolderRevealed = jest.fn();

    renderTree({ revealFolderPath: FOLDER_PATH, onFolderRevealed });

    expect(mockTreeOpen).toHaveBeenCalledWith(FOLDER_PATH);
    expect(mockTreeSelect).toHaveBeenCalledWith(FOLDER_PATH);
    expect(onFolderRevealed).toHaveBeenCalledTimes(1);
  });

  it('does nothing when no folder was asked for', () => {
    const onFolderRevealed = jest.fn();

    renderTree({ revealFolderPath: null, onFolderRevealed });

    expect(mockTreeSelect).not.toHaveBeenCalled();
    expect(onFolderRevealed).not.toHaveBeenCalled();
  });
});

describe('ArboristTree height', () => {
  beforeEach(() => {
    resizeObservers = [];
    mockClientHeight = 0;
    mockTreeHeight = undefined;
  });

  it('takes the height of its box when it appears', () => {
    mockClientHeight = 600;

    renderTree({});

    expect(mockTreeHeight).toBe(600);
  });

  it('follows its box when something under the tree grows or shrinks', () => {
    mockClientHeight = 600;
    renderTree({});

    mockClientHeight = 250;
    act(() => resizeObservers.forEach((observer) => observer.callback()));

    expect(mockTreeHeight).toBe(250);
  });

  it('keeps its height while its box is hidden (zero high)', () => {
    mockClientHeight = 600;
    renderTree({});

    mockClientHeight = 0;
    act(() => resizeObservers.forEach((observer) => observer.callback()));

    expect(mockTreeHeight).toBe(600);
  });

  it('stops watching its box once it is gone', () => {
    const { unmount } = renderTree({});

    unmount();

    expect(resizeObservers.every((observer) => observer.disconnected)).toBe(
      true,
    );
  });
});
